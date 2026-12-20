import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { describe, expect, it } from "vitest";
import { createSampleManaliTrip, type SafetyLocation } from "@jaaukya/shared";
import { createSafetyHandler } from "../handlers/safety.js";
import { type SafetyRepositoryPort, type StoredSafetyCheckIn, type StoredSafetySharing } from "../lib/safety.js";
import { directDistanceMeters } from "../services/safety-location.js";
import { InMemoryJaauKyaRepository } from "./in-memory-repo.js";

class SafetyMemory implements SafetyRepositoryPort {
  rows = new Map<string, StoredSafetySharing>();
  checks: StoredSafetyCheckIn[] = [];
  async setSharing(tripId: string, userSub: string, row?: StoredSafetySharing) {
    if (row) this.rows.set(tripId + "#" + userSub, row);
    else this.rows.delete(tripId + "#" + userSub);
  }
  async getSharing(tripId: string, userSub: string) {
    return this.rows.get(tripId + "#" + userSub) ?? null;
  }
  async listSharing(tripId: string) {
    return [...this.rows.entries()].filter(([key]) => key.startsWith(tripId + "#")).map(([, value]) => value);
  }
  async setLocation(tripId: string, userSub: string, version: string, location: SafetyLocation, now: number) {
    const row = await this.getSharing(tripId, userSub);
    if (!row || row.version !== version || row.expiresAt <= now) throw new Error("Expired consent");
    row.location = location;
  }
  async addCheckIn(_tripId: string, row: StoredSafetyCheckIn) { this.checks.unshift(row); }
  async listCheckIns(_tripId: string) { return this.checks; }
}

function event(tripId: string, sub: string, method: string, action = "", body?: unknown): APIGatewayProxyEventV2 {
  const rawPath = `/v1/trips/${tripId}/safety${action ? "/" + action : ""}`;
  return {
    version: "2.0", routeKey: method + " " + rawPath, rawPath,
    rawQueryString: "", headers: {}, isBase64Encoded: false,
    pathParameters: { tripId }, body: body === undefined ? undefined : JSON.stringify(body),
    requestContext: {
      requestId: "test", http: { method, path: rawPath },
      authorizer: { jwt: { claims: { sub, name: sub } } },
    },
  } as unknown as APIGatewayProxyEventV2;
}

async function fixture() {
  const repo = new InMemoryJaauKyaRepository();
  const trip = createSampleManaliTrip();
  const tripId = trip.id;
  await repo.createTrip(trip, { tripId, userSub: "owner", role: "OWNER" });
  await repo.putMemberGrant({ tripId, userSub: "friend", role: "MEMBER" });
  for (const [number, sub] of ["guardian", "other-guardian"].entries()) {
    await repo.putFamilyVersion(tripId, {
      number: number + 1, recipient: sub, recipientSub: sub, note: "", promise: "", date: "Dec 20", trip,
      feedback: [], revoked: false, costs: false,
    }, { tripId, parentSub: sub, recipientLabel: sub, latestVersion: number + 1, revoked: false, updatedAt: new Date().toISOString() });
  }
  let timestamp = Date.now();
  const memory = new SafetyMemory();
  const handler = createSafetyHandler(repo, memory, {
    async estimateRoute(input) { return { distanceMeters: directDistanceMeters(input.origin, input.destination), source: "straight-line" }; },
    async staticMap() { return null; },
  }, () => timestamp);
  const request = async (sub: string, method: string, action = "", body?: unknown) => {
    const result = await handler(event(tripId, sub, method, action, body)) as APIGatewayProxyStructuredResultV2;
    return { status: result.statusCode, data: JSON.parse(result.body ?? "{}") };
  };
  return { repo, tripId, request, memory, advance: (ms: number) => { timestamp += ms; } };
}

describe("consented trip safety", () => {
  it("does not expose location by default and denies outsiders across all safety routes", async () => {
    const { request } = await fixture();
    const position = { latitude: 30.6, longitude: 76.7 };
    expect((await request("owner", "GET")).data.sharing.enabled).toBe(false);
    expect((await request("owner", "POST", "location", position)).status).toBe(403);
    for (const [method, action] of [["GET", ""], ["PUT", ""], ["POST", "location"], ["POST", "check-ins"], ["POST", "route"], ["POST", "map"]]) {
      expect((await request("outsider", method, action, {})).status).toBe(403);
    }
    expect((await request("guardian", "PUT", "", { enabled: true, shareWithMembers: true })).status).toBe(403);
    expect((await request("owner", "PUT", "", { enabled: true, guardianSubs: ["outsider"] })).status).toBe(403);
  });

  it("enforces selected audience, expires stale fixes and erases the last fix when sharing stops", async () => {
    const { request, advance, repo, tripId } = await fixture();
    expect((await request("owner", "PUT", "", { enabled: true, guardianSubs: ["guardian"], durationMinutes: 60 })).status).toBe(200);
    expect((await request("owner", "POST", "location", { latitude: 30.6, longitude: 76.7 })).status).toBe(201);
    expect((await request("guardian", "GET")).data.locations).toHaveLength(1);
    expect((await request("friend", "GET")).data.locations).toEqual([]);
    expect((await request("other-guardian", "GET")).data.locations).toEqual([]);
    expect((await request("guardian", "GET")).data.availableGuardians).toEqual([]);
    advance(16 * 60000);
    expect((await request("guardian", "GET")).data.locations).toEqual([]);
    expect((await request("owner", "GET")).data.sharing.enabled).toBe(true);
    expect((await request("owner", "POST", "location", { latitude: 30.7, longitude: 76.8 })).status).toBe(201);
    expect((await request("owner", "PUT", "", { enabled: false })).status).toBe(200);
    expect((await request("guardian", "GET")).data.locations).toEqual([]);
    expect((await request("owner", "POST", "location", { latitude: 30.6, longitude: 76.7 })).status).toBe(403);
    await request("owner", "PUT", "", { enabled: true, guardianSubs: ["guardian"], durationMinutes: 60 });
    await request("owner", "POST", "location", { latitude: 30.6, longitude: 76.7 });
    await repo.revokeFamilyVersion(tripId, 1, "guardian");
    expect((await request("guardian", "GET")).status).toBe(403);
  });

  it("supports separately consented manual guardian check-ins without exposing coordinates", async () => {
    const { request, repo, tripId } = await fixture();
    const base = { kind: "arrived", message: "Reached our accommodation" };
    expect((await request("owner", "POST", "check-ins", base)).status).toBe(201);
    expect((await request("guardian", "GET")).data.checkIns).toEqual([]);
    expect((await request("owner", "POST", "check-ins", { ...base, guardianSubs: ["guardian"], latitude: 30.7, longitude: 76.8 })).status).toBe(201);
    const guardian = (await request("guardian", "GET")).data;
    expect(guardian.checkIns).toHaveLength(1);
    expect(guardian.checkIns[0]).not.toHaveProperty("latitude");
    expect(guardian.checkIns[0]).not.toHaveProperty("guardianSubs");
    expect(guardian.locations).toEqual([]);
    expect((await request("other-guardian", "GET")).data.checkIns).toEqual([]);
    expect((await request("friend", "GET")).data.checkIns).toHaveLength(2);
    await repo.revokeFamilyVersion(tripId, 1, "guardian");
    expect((await request("guardian", "GET")).status).toBe(403);
  });

  it("validates coordinates and labels straight-line distance without fabricated duration", async () => {
    const { request } = await fixture();
    const origin = { latitude: 28.6, longitude: 77.2 };
    const destination = { latitude: 28.7, longitude: 77.2 };
    expect((await request("owner", "POST", "route", { origin: { latitude: 100, longitude: 0 }, destination })).status).toBe(400);
    const result = await request("owner", "POST", "route", { origin, destination });
    expect(result.status).toBe(200);
    expect(result.data.distanceMeters).toBeGreaterThan(10000);
    expect(result.data.source).toBe("straight-line");
    expect(result.data).not.toHaveProperty("durationSeconds");
  });
});
