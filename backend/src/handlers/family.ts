import { notifyAccount, notifyTrip } from "../services/notices.js";
import { isVerifiedContact } from "../lib/identity.js";
import crypto from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import {
  computeDiff,
  TaskSchema,
  draftPlanEdit,
  type Version,
  formatNow,
  projectFamilyVersion,
  PublishVersionRequestSchema,
} from "@jaaukya/shared";
import { z } from "zod";
import { extractAuth, resolveEffectiveRoles } from "../lib/auth.js";
import {
  defaultRepo,
  type ProfileRepositoryPort,
  type TripRepositoryPort,
} from "../lib/dynamo.js";
import { handleHttp, HttpError, jsonResponse, logStructured, parseJsonBody } from "../lib/http.js";

// Compare only mutually visible fields. Hiding a quote is not a price drop,
// and withdrawing a checklist item must not echo its private text.
function familyDiff(previous: Version, current: Version) {
  const costs = previous.costs && current.costs;
  const visible = new Set(current.trip.tasks.map((task) => task.id));
  const comparable = ({ trip }: Version) => ({
    ...trip,
    members: trip.members.map((person, index) => ({ ...person, name: `Traveler ${index + 1}` })),
    budget: costs ? trip.budget : 0,
    options: costs ? trip.options : trip.options.map((plan) => ({ ...plan, prices: [] })),
    tasks: trip.tasks.filter((task) => visible.has(task.id) && (costs || task.item !== "Budget"))
      .map((task) => ({ ...task, answers: costs ? task.answers : [] })),
  });
  return computeDiff(comparable(previous), comparable(current));
}

const SubmitFeedbackSchema = z.union([z.object({
  action: z.literal("Accept"),
  applyToPlan: z.boolean().optional(),
  feedbackId: z.string().min(1),
  expectedRevision: z.number().int().positive(),
  question: z.string().trim().min(1).max(240),
  item: z.string().trim().min(1).max(60),
}), z.object({
  item: z.string().min(1).max(60).default("Plan"),
  text: z.string().min(1).max(500),
  action: z.enum(["Ask", "Change", "Looks good", "Let’s talk"]).default("Ask"),
})]);

export interface NotificationPort {
  publishFamilyEvent(subject: string, message: string): Promise<void>;
}

class SnsNotificationPort implements NotificationPort {
  constructor(
    private readonly topicArn: string | undefined,
    private readonly sns: SNSClient = new SNSClient({})
  ) {}

  async publishFamilyEvent(subject: string, message: string): Promise<void> {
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

export function createFamilyHandler(
  repo: TripRepositoryPort & Partial<Pick<ProfileRepositoryPort, "circleStore" | "getProfile" | "listCircleConnections">> = defaultRepo(),
  notifier: NotificationPort = new SnsNotificationPort(process.env.SNS_TOPIC_ARN)
) {
  async function notify(subject: string, message: string) {
    try {
      await notifier.publishFamilyEvent(subject, message);
    } catch {
      logStructured("WARN", "family_notification_failed", {});
    }
  }

  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await resolveEffectiveRoles(extractAuth(event), repo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const tripId = event.pathParameters?.tripId;
      const versionParam = event.pathParameters?.versionNumber;

      // GET /v1/family/trips — Parent Inbox (strictly returns only active, non-revoked snapshots)
      if (method === "GET" && path === "/v1/family/trips") {
        const grants = await repo.listParentGrants(auth.sub);
        const inbox = await Promise.all(
          grants.map(async (grant) => {
            const active = await repo.getParentGrant(grant.tripId, auth.sub);
            if (!active || active.revoked || active.latestVersion !== grant.latestVersion) return null;
            const candidate = await repo.getFamilyVersion(grant.tripId, grant.latestVersion);
            const latest = candidate?.recipientSub === auth.sub && !candidate.revoked ? candidate : null;
            return latest
              ? {
                  tripId: grant.tripId,
                  latestVersion: latest.number,
                  recipient: latest.recipient,
                  date: latest.date,
                  title: latest.trip.title,
                  destination: latest.trip.destination,
                  origin: latest.trip.origin,
                  dates: latest.trip.dates,
                  art: latest.trip.art,
                  openQuestions: latest.trip.tasks.filter((t) => t.frozenStatus !== "Answered").length,
                  travelerCount: latest.trip.members.length,
                }
              : null;
          })
        );
        return jsonResponse(200, { proposals: inbox.filter(Boolean) });
      }

      if (!tripId) throw new HttpError(404, "NOT_FOUND", "Missing tripId.");

      if (method === "GET" && path.endsWith("/versions")) {
        if ((await repo.getMemberGrant(tripId, auth.sub))?.role !== "OWNER") {
          throw new HttpError(403, "ACCESS_DENIED", "Only trip owners can review proposal history.");
        }
        return jsonResponse(200, { versions: await repo.listFamilyVersions(tripId) });
      }

      // POST /v1/trips/{tripId}/versions — Traveler publishes immutable privacy-projected snapshot
      if (method === "POST" && path.endsWith("/versions")) {
        const member = await repo.getMemberGrant(tripId, auth.sub);
        if (member?.role !== "OWNER") throw new HttpError(403, "OWNER_ONLY", "Only the organiser can manage family sharing.");

        const body = parseJsonBody(event, PublishVersionRequestSchema);
        const current = await repo.getTrip(tripId);
        if (!current) throw new HttpError(404, "TRIP_NOT_FOUND", "Trip not found.");

        if (body.expectedRevision !== current.revision) {
          throw new HttpError(409, "REVISION_CONFLICT", "The trip changed. Review the latest plan before sharing.");
        }

        const contacts = await repo.listCircleConnections?.(auth.sub);
        const recipient = contacts?.find((contact) =>
          contact.status === "active" && contact.contactSub === body.recipientSub
        );
        if (!recipient || !repo.getProfile || !isVerifiedContact(await repo.getProfile(body.recipientSub), recipient.email)) {
          throw new HttpError(403, "CONTACT_REQUIRED", "Choose a connected person from your circle.");
        }

        const existingVersions = await repo.listFamilyVersions(tripId);
        const hydratedTrip = {
          ...current,
          versions: existingVersions,
          // Only the server may freeze the status of a published check.
          tasks: current.tasks.map((task) => ({ ...task, frozenStatus: null })),
        };
        const { version } = projectFamilyVersion(hydratedTrip, {
          recipient: recipient.displayName,
          recipientSub: body.recipientSub,
          note: body.note,
          promise: body.promise,
          names: body.names,
          costs: body.costs,
        });

        const parentGrant = {
          tripId,
          parentSub: body.recipientSub,
          parentEmail: recipient.email,
          recipientLabel: version.recipient,
          latestVersion: version.number,
          revoked: false,
          updatedAt: new Date().toISOString(),
        };

        await repo.putFamilyVersion(tripId, version, parentGrant);
        await notifyAccount(repo,body.recipientSub,"A new family review is ready");
        await notify("Jaau Kya? · Proposal shared", "A family proposal was published. Open Jaau Kya? to review.");
        logStructured("INFO", "family_version_published", {
          tripId,
          version: version.number,
        });
        return jsonResponse(201, { version });
      }

      // Read / Feedback / Revoke specific version
      const versionNumber = Number(versionParam);
      if (!Number.isInteger(versionNumber) || versionNumber <= 0) {
        throw new HttpError(400, "INVALID_VERSION", "Version number must be a positive integer.");
      }

      // GET /v1/trips/{tripId}/versions/{versionNumber}
      if (method === "GET") {
        const isMember = (await repo.getMemberGrant(tripId, auth.sub))?.role === "OWNER";
        const parentGrant = await repo.getParentGrant(tripId, auth.sub);
        const hasParentAccess = parentGrant !== null && !parentGrant.revoked;

        if (!isMember && !hasParentAccess) {
          throw new HttpError(403, "ACCESS_DENIED", "You do not have permission to view this family proposal.");
        }

        const version = await repo.getFamilyVersion(tripId, versionNumber);
        if (!version || (!isMember && (version.revoked || version.recipientSub !== auth.sub))) {
          throw new HttpError(404, "VERSION_NOT_FOUND", "Proposal version not found or revoked.");
        }

        const allVersions = (await repo.listFamilyVersions(tripId)).filter((v) => !v.revoked);
        const previous = allVersions
          .filter((v) => v.number < version.number && (version.recipientSub
            ? v.recipientSub === version.recipientSub
            : !v.recipientSub && v.recipient === version.recipient))
          .pop();

        const diffSincePrevious = previous ? familyDiff(previous, version) : null;
        return jsonResponse(200, {
          version,
          previousVersionNumber: previous?.number ?? null,
          diffSincePrevious,
          // Live check-ins use the separately authorized updates endpoint.
          updates: isMember ? await repo.listQuickUpdates(tripId) : [],
        });
      }

      // POST /v1/trips/{tripId}/versions/{versionNumber}/feedback
      if (method === "POST" && path.endsWith("/feedback")) {
        const body = parseJsonBody(event, SubmitFeedbackSchema);
        if (body.action === "Accept") {
          const member = await repo.getMemberGrant(tripId, auth.sub);
          if (member?.role !== "OWNER") {
            throw new HttpError(403, "OWNER_ONLY", "Only the organiser can accept requests.");
          }
          const version = await repo.getFamilyVersion(tripId, versionNumber);
          const request = version?.feedback.find((entry) => entry.id === body.feedbackId);
          if (!version || version.revoked || !request || !["Ask", "Change"].includes(request.action)) {
            throw new HttpError(404, "REQUEST_NOT_FOUND", "No active request found.");
          }
          const trip = await repo.getTrip(tripId);
          if (!trip) throw new HttpError(404, "TRIP_NOT_FOUND", "Trip not found.");
          if (body.applyToPlan) {
            const edit = request.action === "Change" && draftPlanEdit(trip, request.item, body.question);
            if (!edit) throw new HttpError(400, "INVALID_EDIT", "Choose a supported plan change with a valid value.");
            if (edit.before === edit.value) return jsonResponse(200, { trip: { ...trip, versions: [] } });
            const saved = await repo.saveTripOptimistic(edit.trip, body.expectedRevision);
            return jsonResponse(200, { trip: { ...saved, versions: [] } });
          }
          // Stable IDs make retries idempotent. Only the reviewed checklist
          // wording is added. The original family note stays on its version.
          const id = `family-${versionNumber}-${body.feedbackId}`;
          if (trip.tasks.some((task) => task.id === id)) {
            return jsonResponse(200, { trip: { ...trip, versions: [] } });
          }
          const task = TaskSchema.parse({ id, question: body.question, item: body.item });
          const saved = await repo.saveTripOptimistic({ ...trip, tasks: [...trip.tasks, task] }, body.expectedRevision);
          return jsonResponse(201, { trip: { ...saved, versions: [] } });
        }
        const parentGrant = await repo.getParentGrant(tripId, auth.sub);
        if (!parentGrant || parentGrant.revoked) {
          throw new HttpError(403, "ACCESS_DENIED", "Parent access has been revoked or was not granted.");
        }
        const version = await repo.getFamilyVersion(tripId, versionNumber);
        if (!version || version.revoked || version.recipientSub !== auth.sub) {
          throw new HttpError(404, "VERSION_NOT_FOUND", "Proposal version not found or revoked.");
        }
        const feedback = {
          id: `fb-${crypto.randomUUID()}`,
          item: body.item,
          text: body.text,
          action: body.action,
          date: formatNow(),
          authorSub: auth.sub,
          authorName: auth.name,
        };
        await repo.appendFeedback(tripId, versionNumber, feedback);
        await notifyTrip(repo,tripId,auth.sub,"feedback");
        await notify("Jaau Kya? · New feedback", "A proposal has new feedback. Open Jaau Kya? to review.");
        return jsonResponse(201, { feedback });
      }

      // DELETE /v1/trips/{tripId}/versions/{versionNumber} — Revoke proposal immediately
      if (method === "DELETE") {
        const member = await repo.getMemberGrant(tripId, auth.sub);
        if (member?.role !== "OWNER") throw new HttpError(403, "OWNER_ONLY", "Only the organiser can manage family sharing.");
        const existing = await repo.getFamilyVersion(tripId, versionNumber);
        if (!existing) throw new HttpError(404, "VERSION_NOT_FOUND", "Version not found.");
        await repo.revokeFamilyVersion(tripId, versionNumber, existing.recipientSub);
        return jsonResponse(200, { revoked: true, versionNumber });
      }

      throw new HttpError(404, "NOT_FOUND", `Route not handled: ${method} ${path}`);
    });
}

export const handler = createFamilyHandler();
