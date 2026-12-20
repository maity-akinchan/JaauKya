import crypto from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import {
  SafetyCheckInRequestSchema, SafetyLocationRequestSchema, SafetyMapRequestSchema,
  SafetyRouteRequestSchema, SafetySharingRequestSchema,
  type SafetyCheckIn, type SafetyLocation, type SafetyOverview, type SafetySharing,
} from "@jaaukya/shared";
import { requireActiveAuth } from "../lib/auth.js";
import { defaultRepo, type TripRepositoryPort, type ProfileRepositoryPort } from "../lib/dynamo.js";
import { HttpError, handleHttp, jsonResponse, parseJsonBody, rateLimitError } from "../lib/http.js";
import { DynamoSafetyRepository, type SafetyRepositoryPort, type StoredSafetySharing } from "../lib/safety.js";
import { AwsSafetyLocationService, type SafetyLocationService } from "../services/safety-location.js";

type AccessRepo = TripRepositoryPort & Partial<Pick<ProfileRepositoryPort, "getProfile" | "listCircleConnections">>;
const disabledSharing = (): SafetySharing => ({ enabled: false, shareWithMembers: false, guardianSubs: [] });
const active = (row: StoredSafetySharing | undefined | null, now: number): row is StoredSafetySharing =>
  !!row && row.sharing.enabled && row.expiresAt > Math.floor(now / 1000);

async function activeGuardian(repo: AccessRepo, tripId: string, userSub: string): Promise<boolean> {
  const grant = await repo.getParentGrant(tripId, userSub);
  if (!grant || grant.revoked) return false;
  const version = await repo.getFamilyVersion(tripId, grant.latestVersion);
  return !!version && !version.revoked && version.recipientSub === userSub;
}

async function eligibleGuardians(
  repo: AccessRepo, tripId: string, memberSub: string, isOwner: boolean,
): Promise<{ userSub: string; displayName: string }[]> {
  const names = new Map<string, string>();
  if (isOwner) {
    for (const version of await repo.listFamilyVersions(tripId)) {
      if (!version.revoked && version.recipientSub && version.recipientSub !== memberSub) {
        names.set(version.recipientSub, version.recipient);
      }
    }
  } else {
    // Ordinary members should not learn the organizer's private guardian list.
    for (const contact of await repo.listCircleConnections?.(memberSub) ?? []) {
      if (contact.status === "active" && contact.contactSub && contact.contactSub !== memberSub) {
        names.set(contact.contactSub, contact.displayName);
      }
    }
  }
  const candidates = await Promise.all([...names].map(async ([userSub, displayName]) =>
    await activeGuardian(repo, tripId, userSub) ? { userSub, displayName } : null));
  return candidates.filter((p): p is { userSub: string; displayName: string } => !!p);
}

function validateRecipients(subs: string[], eligible: { userSub: string }[]): string[] {
  const allowed = new Set(eligible.map(g => g.userSub));
  const result = [...new Set(subs)];
  if (result.some(sub => !allowed.has(sub))) throw new HttpError(403, "GUARDIAN_NOT_AUTHORIZED", "Choose a guardian with active access to this trip.");
  return result;
}

async function rateLimit(repo: AccessRepo, userSub: string, action: string, limit: number, timestamp: number) {
  if (!repo.consumeUserQuota) throw new Error("Atomic safety quotas unavailable.");
  const window = Math.floor(timestamp / 60000);
  const ok = await repo.consumeUserQuota({ userSub, action: "safety_" + action, window, limit,
    expiresAt: (window + 2) * 60 });
  if (!ok) throw rateLimitError(Math.ceil(((window + 1) * 60000 - timestamp) / 1000));
}

export function createSafetyHandler(
  repo: AccessRepo = defaultRepo(),
  store: SafetyRepositoryPort = new DynamoSafetyRepository(),
  locationService: SafetyLocationService = new AwsSafetyLocationService(),
  clock: () => number = Date.now,
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await requireActiveAuth(event, repo);
      const tripId = event.pathParameters?.tripId;
      if (!tripId) throw new HttpError(404, "NOT_FOUND", "Trip not found.");
      const method = event.requestContext.http.method.toUpperCase();
      const member = await repo.getMemberGrant(tripId, auth.sub);
      const guardian = !member && await activeGuardian(repo, tripId, auth.sub);
      if (!member && !guardian) throw new HttpError(403, "ACCESS_DENIED", "No active access to this trip.");
      const isOwner = member?.role === "OWNER";
      const now = clock();
      const nowIso = new Date(now).toISOString();
      const action = event.rawPath.match(/\/safety(?:\/([^/]+))?$/)?.[1] ?? "";

      if (method === "GET" && !action) {
        await rateLimit(repo, auth.sub, "read", 40, now);
        const [rows, checks, availableGuardians] = await Promise.all([
          store.listSharing(tripId), store.listCheckIns(tripId),
          member ? eligibleGuardians(repo, tripId, auth.sub, isOwner) : Promise.resolve([]),
        ]);
        const own = rows.find(row => row.ownerSub === auth.sub);
        const allAuthors = [...new Set([...rows.map(r => r.ownerSub), ...checks.map(r => r.checkIn.userSub)])];
        const verifiedMembers = new Set((await Promise.all(allAuthors.map(async sub =>
          await repo.getMemberGrant(tripId, sub) ? sub : null))).filter((sub): sub is string => !!sub));
        const locations: SafetyLocation[] = [];
        for (const row of rows) {
          if (!active(row, now) || !row.location || Date.parse(row.location.expiresAt) <= now || !verifiedMembers.has(row.ownerSub)) continue;
          if ((member && (row.ownerSub === auth.sub || row.sharing.shareWithMembers)) ||
            (guardian && row.sharing.guardianSubs.includes(auth.sub))) {
            locations.push(row.location);
          }
        }
        const checkIns = checks.filter(row => verifiedMembers.has(row.checkIn.userSub) &&
          (member || (guardian && row.guardianSubs.includes(auth.sub)))).map(row => row.checkIn);
        // Recheck reader access just before returning private data.
        if (member ? !await repo.getMemberGrant(tripId, auth.sub) : !await activeGuardian(repo, tripId, auth.sub)) {
          throw new HttpError(403, "ACCESS_DENIED", "Trip access changed.");
        }
        const result: SafetyOverview = {
          isMember: !!member, isOwner, availableGuardians, locations,
          sharing: member && active(own, now) ? own.sharing : disabledSharing(), checkIns,
        };
        return jsonResponse(200, result);
      }

      if (method === "POST" && action === "route") {
        await rateLimit(repo, auth.sub, "route", 8, now);
        const request = parseJsonBody(event, SafetyRouteRequestSchema);
        return jsonResponse(200, await locationService.estimateRoute(request));
      }
      if (method === "POST" && action === "map") {
        await rateLimit(repo, auth.sub, "map", 8, now);
        const body = parseJsonBody(event, SafetyMapRequestSchema);
        const image = await locationService.staticMap(body.points);
        if (!image) throw new HttpError(503, "MAP_UNAVAILABLE", "Map image unavailable right now.", undefined, "Map unavailable. Your saved locations are still available.");
        return jsonResponse(200, image);
      }

      if (!member) throw new HttpError(403, "ACCESS_DENIED", "Only trip members can send location or check-ins.");

      if (method === "PUT" && !action) {
        await rateLimit(repo, auth.sub, "consent", 10, now);
        const body = parseJsonBody(event, SafetySharingRequestSchema);
        if (!body.enabled) {
          await store.setSharing(tripId, auth.sub);
          return jsonResponse(200, { sharing: disabledSharing() });
        }
        const eligible = await eligibleGuardians(repo, tripId, auth.sub, isOwner);
        const guardianSubs = validateRecipients(body.guardianSubs, eligible);
        const expiresAt = Math.floor(now / 1000) + body.durationMinutes * 60;
        const sharing = { enabled: true, shareWithMembers: body.shareWithMembers,
          guardianSubs, expiresAt: new Date(expiresAt * 1000).toISOString() };
        await store.setSharing(tripId, auth.sub, { ownerSub: auth.sub,
          version: crypto.randomUUID(), expiresAt, sharing });
        return jsonResponse(200, { sharing });
      }
      if (method === "POST" && action === "location") {
        await rateLimit(repo, auth.sub, "location", 20, now);
        const body = parseJsonBody(event, SafetyLocationRequestSchema);
        const share = await store.getSharing(tripId, auth.sub);
        if (!active(share, now)) throw new HttpError(403, "LOCATION_NOT_ENABLED", "Turn on location sharing first.", undefined, "Turn on location sharing first.");
        const location: SafetyLocation = {
          ...body, userSub: auth.sub, displayName: auth.name, observedAt: nowIso,
          expiresAt: new Date(Math.min(now + 15 * 60000, share.expiresAt * 1000)).toISOString(),
        };
        await store.setLocation(tripId, auth.sub, share.version, location, Math.floor(now / 1000));
        return jsonResponse(201, { location });
      }
      if (method === "POST" && action === "check-ins") {
        await rateLimit(repo, auth.sub, "checkin", 10, now);
        const body = parseJsonBody(event, SafetyCheckInRequestSchema);
        const eligible = await eligibleGuardians(repo, tripId, auth.sub, isOwner);
        const guardianSubs = validateRecipients(body.guardianSubs ?? [], eligible);
        const checkIn: SafetyCheckIn = {
          id: crypto.randomUUID(), userSub: auth.sub, displayName: auth.name,
          kind: body.kind, message: body.message, waypointTitle: body.waypointTitle, createdAt: nowIso,
        };
        await store.addCheckIn(tripId, { checkIn, guardianSubs });
        // This is an authorized in-app update, not a broadcast SNS event. No coordinates are recorded in check-ins.
        return jsonResponse(201, { checkIn });
      }
      throw new HttpError(404, "NOT_FOUND", "Unknown safety route.");
    });
}
export const handler = createSafetyHandler();
