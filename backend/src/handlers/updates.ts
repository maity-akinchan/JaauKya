import { notifyTrip } from "../services/notices.js";
import crypto from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { CreateScheduleCommand, SchedulerClient } from "@aws-sdk/client-scheduler";
import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import { QuickUpdateRequestSchema } from "@jaaukya/shared";
import { extractAuth, resolveEffectiveRoles } from "../lib/auth.js";
import {
  defaultRepo,
  type ProfileRepositoryPort,
  type TripRepositoryPort,
} from "../lib/dynamo.js";
import { handleHttp, HttpError, jsonResponse, logStructured, parseJsonBody } from "../lib/http.js";

export interface SchedulerPort {
  scheduleCheckInReminder(input: {
    scheduleName: string;
    dueAtIso: string;
    payload: { tripId: string; reminderId: string; authorName: string; createdAt: string };
  }): Promise<void>;
}

export interface UpdatesNotifierPort {
  publishUpdate(subject: string, message: string): Promise<void>;
}

class AwsSchedulerPort implements SchedulerPort {
  constructor(
    private readonly groupName: string = process.env.SCHEDULER_GROUP_NAME ?? "jaaukya-reminders",
    private readonly targetArn: string | undefined = process.env.REMINDER_LAMBDA_ARN,
    private readonly roleArn: string | undefined = process.env.SCHEDULER_ROLE_ARN,
    private readonly client: SchedulerClient = new SchedulerClient({})
  ) {}

  async scheduleCheckInReminder(input: {
    scheduleName: string;
    dueAtIso: string;
    payload: { tripId: string; reminderId: string; authorName: string; createdAt: string };
  }): Promise<void> {
    if (!this.targetArn || !this.roleArn) throw new Error("Scheduler is not configured");
    // EventBridge at() expression uses YYYY-MM-DDThh:mm:ss without trailing Z
    const atTimestamp = input.dueAtIso.replace(/\.\d{3}Z$/, "").replace(/Z$/, "");
    await this.client.send(
      new CreateScheduleCommand({
        Name: input.scheduleName,
        GroupName: this.groupName,
        ScheduleExpression: `at(${atTimestamp})`,
        ScheduleExpressionTimezone: "UTC",
        FlexibleTimeWindow: { Mode: "OFF" },
        ActionAfterCompletion: "DELETE",
        Target: {
          Arn: this.targetArn,
          RoleArn: this.roleArn,
          Input: JSON.stringify(input.payload),
        },
      })
    );
  }
}

class AwsSnsNotifier implements UpdatesNotifierPort {
  constructor(
    private readonly topicArn: string | undefined = process.env.SNS_TOPIC_ARN,
    private readonly sns: SNSClient = new SNSClient({})
  ) {}

  async publishUpdate(subject: string, message: string): Promise<void> {
    if (!this.topicArn) return;
    await this.sns.send(
      new PublishCommand({
        TopicArn: this.topicArn,
        Subject: subject.slice(0, 100),
        Message: message,
      })
    );
  }
}

export function createUpdatesHandler(
  repo: TripRepositoryPort & Partial<Pick<ProfileRepositoryPort, "circleStore" | "getProfile">> & Partial< { getMediaRecord: (mediaId: string) => Promise<{ scope: string; targetId: string; ownerSub: string; contentType: string } | null> } > = defaultRepo(),
  scheduler: SchedulerPort = new AwsSchedulerPort(),
  notifier: UpdatesNotifierPort = new AwsSnsNotifier()
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await resolveEffectiveRoles(extractAuth(event), repo);
      const method = event.requestContext.http.method.toUpperCase();
      const tripId = event.pathParameters?.tripId;
      if (!tripId) throw new HttpError(404, "NOT_FOUND", "Missing tripId.");

      if (method === "GET") {
        const isMember = (await repo.getMemberGrant(tripId, auth.sub)) !== null;
        if (isMember) return jsonResponse(200, { updates: await repo.listQuickUpdates(tripId) });
        const grant = await repo.getParentGrant(tripId, auth.sub);
        const version = grant && !grant.revoked ? await repo.getFamilyVersion(tripId, grant.latestVersion) : null;
        if (!version || version.revoked || version.recipientSub !== auth.sub) {
          throw new HttpError(403, "ACCESS_DENIED", "Not authorized to read updates for this trip.");
        }
        // Don't reveal member identities or view-once receipts through a family review.
        const updates = (await repo.listQuickUpdates(tripId)).map(({ authorSub, authorName, viewedBy, ...update }) =>
          ({ ...update, authorName: "Trip member" }));
        return jsonResponse(200, { updates });
      }

      if (method === "POST") {
        const member = await repo.getMemberGrant(tripId, auth.sub);
        if (!member) throw new HttpError(403, "NOT_A_MEMBER", "Not a member of this trip.");

        const body = parseJsonBody(event, QuickUpdateRequestSchema);
        const nowIso = new Date().toISOString();
        if (body.nextUpdateAtIso && Date.parse(body.nextUpdateAtIso) <= Date.parse(nowIso))
          throw new HttpError(400, "INVALID_REMINDER", "Choose a future check-in time.");
        if (body.mediaId && repo.getMediaRecord) {
          const rec = await repo.getMediaRecord(body.mediaId);
          const expectedPrefix = `${body.mediaType ?? "image"}/`;
          if (
            !rec ||
            rec.scope !== "trip" ||
            rec.targetId !== tripId ||
            rec.ownerSub !== auth.sub ||
            !rec.contentType.startsWith(expectedPrefix)
          ) {
            throw new HttpError(403, "MEDIA_ACCESS_DENIED", "Attachment isn't available for this trip.");
          }
        }
        const update = {
          id: `upd-${crypto.randomUUID()}`,
          tripId,
          authorSub: auth.sub,
          authorName: auth.name,
          kind: body.kind,
          message: body.message,
          createdAt: nowIso,
          nextUpdateAtIso: body.nextUpdateAtIso,
          latitude: body.latitude,
          longitude: body.longitude,
          accuracyMeters: body.accuracyMeters,
          checkpointName: body.checkpointName,
          autoDetected: body.autoDetected,
          mediaId: body.mediaId,
          mediaType: body.mediaType,
          viewOnce: body.viewOnce,
          viewedBy: body.viewOnce ? [] : undefined,
        };
        await repo.putQuickUpdate(update);

        if (body.kind !== "live_location") await notifyTrip(repo,tripId,auth.sub,"update");
        try {
          await notifier.publishUpdate("Jaau Kya? · Trip update", "Open Jaau Kya? to check for updates.");
        } catch {
          logStructured("WARN", "update_notification_failed", {});
        }

        let reminderId: string | null = null;
        if (body.nextUpdateAtIso) {
          try {
            reminderId = `rem-${crypto.randomUUID().slice(0, 12)}`;
            const scheduleName = `jk-${reminderId}`;
            await repo.putReminder({
              id: reminderId,
              tripId,
              scheduleName,
              dueAtIso: body.nextUpdateAtIso,
              createdAt: nowIso,
              authorName: auth.name,
              cancelled: false,
            });
            await scheduler.scheduleCheckInReminder({
              scheduleName,
              dueAtIso: body.nextUpdateAtIso,
              payload: {
                tripId,
                reminderId,
                authorName: auth.name,
                createdAt: nowIso,
              },
            });
          } catch {
            // The update is already durable. A retry would duplicate the check-in.
            logStructured("WARN","reminder_schedule_failed",{tripId,updateId:update.id});
            reminderId = null;
          }
        }

        logStructured("INFO", "quick_update_recorded", { tripId, updateId: update.id, reminderId });
        return jsonResponse(201, { update, reminderId });
      }

      throw new HttpError(404, "NOT_FOUND", `Route not handled: ${method}`);
    });
}

export interface ReminderDispatchEvent {
  tripId: string;
  reminderId: string;
  authorName: string;
  createdAt: string;
}

/**
 * Idempotent EventBridge Scheduler target:
 * Checks DynamoDB first — if the traveler already posted a newer update, silently exits
 * instead of triggering a false reminder. Uses calm, non-alarmist wording.
 */
export function createReminderDispatcher(
  repo: TripRepositoryPort = defaultRepo(),
  notifier: UpdatesNotifierPort = new AwsSnsNotifier()
) {
  return async (event: ReminderDispatchEvent): Promise<{ dispatched: boolean; reason: string }> => {
    const reminder = await repo.getReminder(event.tripId, event.reminderId);
    if (!reminder || reminder.cancelled) {
      return { dispatched: false, reason: "cancelled_or_missing" };
    }

    const updates = await repo.listQuickUpdates(event.tripId);
    const hasNewerUpdate = updates.some((u) => u.createdAt > event.createdAt);
    if (hasNewerUpdate) {
      logStructured("INFO", "reminder_skipped_already_checked_in", {
        tripId: event.tripId,
        reminderId: event.reminderId,
      });
      return { dispatched: false, reason: "already_updated" };
    }

    await notifier.publishUpdate(
      `Jaau Kya? · Planned check-in reminder`,
      "Open Jaau Kya? to check for updates."
    );
    logStructured("INFO", "reminder_dispatched", {
      tripId: event.tripId,
      reminderId: event.reminderId,
    });
    return { dispatched: true, reason: "dispatched" };
  };
}

export const handler = createUpdatesHandler();
export const reminderDispatcher = createReminderDispatcher();
