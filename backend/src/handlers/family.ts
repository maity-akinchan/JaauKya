import crypto from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import {
  computeDiff,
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

const SubmitFeedbackSchema = z.object({
  item: z.string().min(1).max(60).default("Plan"),
  text: z.string().min(1).max(500),
  action: z.enum(["Ask", "Change", "Looks good", "Let’s talk"]).default("Ask"),
});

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
  repo: TripRepositoryPort & Partial<Pick<ProfileRepositoryPort, "getProfile">> = defaultRepo(),
  notifier: NotificationPort = new SnsNotificationPort(process.env.SNS_TOPIC_ARN)
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await resolveEffectiveRoles(extractAuth(event), repo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const tripId = event.pathParameters?.tripId;
      const versionParam = event.pathParameters?.versionNumber;

      // GET /v1/family/trips — Parent Inbox (strictly returns only active, non-revoked snapshots)
      if (method === "GET" && path === "/v1/family/trips") {
        if (!auth.isParent && !auth.isTraveler) {
          throw new HttpError(403, "FORBIDDEN", "Parent or traveler role required.");
        }
        const grants = await repo.listParentGrants(auth.sub);
        const inbox = await Promise.all(
          grants.map(async (grant) => {
            const versions = (await repo.listFamilyVersions(grant.tripId)).filter((v) => !v.revoked);
            const latest = versions[versions.length - 1];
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

      // POST /v1/trips/{tripId}/versions — Traveler publishes immutable privacy-projected snapshot
      if (method === "POST" && path.endsWith("/versions")) {
        if (!auth.isTraveler) {
          throw new HttpError(403, "TRAVELER_ROLE_REQUIRED", "Only travelers can publish family proposals.");
        }
        const member = await repo.getMemberGrant(tripId, auth.sub);
        if (!member) throw new HttpError(403, "NOT_A_MEMBER", "Not a member of this trip.");

        const body = parseJsonBody(event, PublishVersionRequestSchema);
        const current = await repo.getTrip(tripId);
        if (!current) throw new HttpError(404, "TRIP_NOT_FOUND", "Trip not found.");

        const existingVersions = await repo.listFamilyVersions(tripId);
        const hydratedTrip = { ...current, versions: existingVersions };
        const { version } = projectFamilyVersion(hydratedTrip, {
          recipient: body.recipient,
          recipientEmail: body.recipientEmail,
          recipientSub: body.recipientSub,
          note: body.note,
          promise: body.promise,
          names: body.names,
          costs: body.costs,
        });

        const parentGrant = body.recipientSub
          ? {
              tripId,
              parentSub: body.recipientSub,
              parentEmail: body.recipientEmail,
              recipientLabel: version.recipient,
              latestVersion: version.number,
              revoked: false,
              updatedAt: new Date().toISOString(),
            }
          : undefined;

        await repo.putFamilyVersion(tripId, version, parentGrant);
        await notifier.publishFamilyEvent(
          `Jaau Kya? · ${version.trip.title} proposal v${version.number}`,
          `${auth.name} shared trip proposal v${version.number} (${version.trip.destination}, ${version.trip.dates}) for ${version.recipient}.`
        );
        logStructured("INFO", "family_version_published", {
          tripId,
          version: version.number,
          parentSub: body.recipientSub ?? null,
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
        const isMember = (await repo.getMemberGrant(tripId, auth.sub)) !== null;
        const parentGrant = await repo.getParentGrant(tripId, auth.sub);
        const hasParentAccess = parentGrant !== null && !parentGrant.revoked;

        if (!isMember && !hasParentAccess) {
          throw new HttpError(403, "ACCESS_DENIED", "You do not have permission to view this family proposal.");
        }

        const version = await repo.getFamilyVersion(tripId, versionNumber);
        if (!version || (version.revoked && !isMember)) {
          throw new HttpError(404, "VERSION_NOT_FOUND", "Proposal version not found or revoked.");
        }

        const allVersions = (await repo.listFamilyVersions(tripId)).filter((v) => !v.revoked);
        const previous = allVersions
          .filter((v) => v.number < version.number && v.recipient === version.recipient)
          .pop();

        const diffSincePrevious = previous ? computeDiff(previous.trip, version.trip) : null;
        return jsonResponse(200, {
          version,
          previousVersionNumber: previous?.number ?? null,
          diffSincePrevious,
          updates: await repo.listQuickUpdates(tripId),
        });
      }

      // POST /v1/trips/{tripId}/versions/{versionNumber}/feedback
      if (method === "POST" && path.endsWith("/feedback")) {
        const isMember = (await repo.getMemberGrant(tripId, auth.sub)) !== null;
        const parentGrant = await repo.getParentGrant(tripId, auth.sub);
        if (!isMember && (!parentGrant || parentGrant.revoked)) {
          throw new HttpError(403, "ACCESS_DENIED", "Parent access has been revoked or was not granted.");
        }
        const body = parseJsonBody(event, SubmitFeedbackSchema);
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
        await notifier.publishFamilyEvent(
          `Jaau Kya? · Feedback on v${versionNumber}`,
          `${auth.name} (${body.action} · ${body.item}): ${body.text}`
        );
        return jsonResponse(201, { feedback });
      }

      // DELETE /v1/trips/{tripId}/versions/{versionNumber} — Revoke proposal immediately
      if (method === "DELETE") {
        if (!auth.isTraveler) {
          throw new HttpError(403, "TRAVELER_ROLE_REQUIRED", "Only travelers can revoke a shared version.");
        }
        const member = await repo.getMemberGrant(tripId, auth.sub);
        if (!member) throw new HttpError(403, "NOT_A_MEMBER", "Not a member of this trip.");
        const existing = await repo.getFamilyVersion(tripId, versionNumber);
        if (!existing) throw new HttpError(404, "VERSION_NOT_FOUND", "Version not found.");
        await repo.revokeFamilyVersion(tripId, versionNumber, existing.recipientSub);
        return jsonResponse(200, { revoked: true, versionNumber });
      }

      throw new HttpError(404, "NOT_FOUND", `Route not handled: ${method} ${path}`);
    });
}

export const handler = createFamilyHandler();
