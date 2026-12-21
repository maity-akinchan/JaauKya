import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { describe, expect, it, vi } from "vitest";
import { createSampleManaliTrip, type Feedback, type Trip, type Version } from "@jaaukya/shared";
import {
  createAssistantHandler,
  presignTranscribeWebSocketUrl,
  verifyGroundedAnalysis,
  type BedrockClientPort,
} from "../handlers/assistant.js";
import { InMemoryJaauKyaRepository } from "./in-memory-repo.js";
import { createFamilyHandler } from "../handlers/family.js";
import { createTripsHandler } from "../handlers/trips.js";
import { createReminderDispatcher, createUpdatesHandler } from "../handlers/updates.js";
import type {
  MemberGrant,
  ParentGrant,
  StoredQuickUpdate,
  StoredReminder,
  TripRepositoryPort,
} from "../lib/dynamo.js";
import { HttpError } from "../lib/http.js";
import type { ModerationPort } from "../services/moderation.js";

const approveChat: ModerationPort = {
  async moderateContent() { return { status: "APPROVED", provider: "deterministic-guard" }; },
};

class InMemoryTripRepo implements TripRepositoryPort {
  trips = new Map<string, Trip>();
  members = new Map<string, MemberGrant>();
  parents = new Map<string, ParentGrant>();
  versions = new Map<string, Version[]>();
  updates = new Map<string, StoredQuickUpdate[]>();
  reminders = new Map<string, StoredReminder>();
  quotaCounts = new Map<string, number>();

  async consumeUserQuota(input: { userSub: string; action: string; window: number; limit: number }) {
    const key = `${input.userSub}#${input.action}#${input.window}`;
    const count = this.quotaCounts.get(key) ?? 0;
    if (count >= input.limit) return false;
    this.quotaCounts.set(key, count + 1);
    return true;
  }

  async getTrip(tripId: string) {
    return this.trips.get(tripId) ?? null;
  }
  async listTravelerTripIds(userSub: string) {
    return [...this.members.values()].filter((m) => m.userSub === userSub).map((m) => m.tripId);
  }
  async listParentGrants(parentSub: string) {
    return [...this.parents.values()].filter((p) => p.parentSub === parentSub && !p.revoked);
  }
  async getMemberGrant(tripId: string, userSub: string) {
    return this.members.get(`${tripId}#${userSub}`) ?? null;
  }
  async getParentGrant(tripId: string, parentSub: string) {
    return this.parents.get(`${tripId}#${parentSub}`) ?? null;
  }
  async createTrip(trip: Trip, owner: MemberGrant) {
    const initial = { ...trip, revision: 1 };
    this.trips.set(initial.id, initial);
    this.members.set(`${initial.id}#${owner.userSub}`, owner);
    return initial;
  }
  async saveTripOptimistic(trip: Trip, expectedRevision: number) {
    const existing = this.trips.get(trip.id);
    if (!existing || existing.revision !== expectedRevision) {
      throw new HttpError(409, "REVISION_CONFLICT", "Stale revision");
    }
    const next = { ...trip, revision: expectedRevision + 1 };
    this.trips.set(trip.id, next);
    return next;
  }
  async deleteTrip(tripId: string) {
    this.trips.delete(tripId);
  }
  async putMemberGrant(grant: MemberGrant) {
    this.members.set(`${grant.tripId}#${grant.userSub}`, grant);
  }
  async putFamilyVersion(tripId: string, version: Version, parentGrant?: ParentGrant) {
    const list = this.versions.get(tripId) ?? [];
    this.versions.set(tripId, [...list, version]);
    if (parentGrant) {
      this.parents.set(`${tripId}#${parentGrant.parentSub}`, parentGrant);
    }
  }
  async getFamilyVersion(tripId: string, versionNumber: number) {
    return (this.versions.get(tripId) ?? []).find((v) => v.number === versionNumber) ?? null;
  }
  async listFamilyVersions(tripId: string) {
    return this.versions.get(tripId) ?? [];
  }
  async appendFeedback(tripId: string, versionNumber: number, feedback: Feedback) {
    const list = this.versions.get(tripId) ?? [];
    const target = list.find((v) => v.number === versionNumber);
    if (!target || target.revoked) throw new HttpError(403, "VERSION_REVOKED", "Revoked");
    target.feedback = [...target.feedback, feedback];
  }
  async revokeFamilyVersion(tripId: string, versionNumber: number, parentSub?: string) {
    const list = this.versions.get(tripId) ?? [];
    const target = list.find((v) => v.number === versionNumber);
    if (target) target.revoked = true;
    if (parentSub) {
      const grant = this.parents.get(`${tripId}#${parentSub}`);
      if (grant) grant.revoked = true;
    }
  }
  async putQuickUpdate(update: StoredQuickUpdate) {
    const list = this.updates.get(update.tripId) ?? [];
    this.updates.set(update.tripId, [update, ...list]);
  }
  async listQuickUpdates(tripId: string) {
    return this.updates.get(tripId) ?? [];
  }
  async putReminder(reminder: StoredReminder) {
    this.reminders.set(`${reminder.tripId}#${reminder.id}`, reminder);
  }
  async getReminder(tripId: string, reminderId: string) {
    return this.reminders.get(`${tripId}#${reminderId}`) ?? null;
  }
}

function mockEvent(opts: {
  method: string;
  path: string;
  sub: string;
  groups: string[];
  name?: string;
  pathParameters?: Record<string, string>;
  body?: unknown;
}): APIGatewayProxyEventV2 {
  return {
    version: "2.0",
    routeKey: `${opts.method} ${opts.path}`,
    rawPath: opts.path,
    rawQueryString: "",
    headers: {},
    pathParameters: opts.pathParameters,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    isBase64Encoded: false,
    requestContext: {
      accountId: "123456789012",
      apiId: "test",
      domainName: "api.example.com",
      domainPrefix: "api",
      http: {
        method: opts.method,
        path: opts.path,
        protocol: "HTTP/1.1",
        sourceIp: "127.0.0.1",
        userAgent: "vitest",
      },
      requestId: "req-1",
      routeKey: `${opts.method} ${opts.path}`,
      stage: "$default",
      time: "19/Dec/2026:12:00:00 +0000",
      timeEpoch: Date.now(),
      authorizer: {
        jwt: {
          claims: {
            sub: opts.sub,
            email: `${opts.sub}@example.com`,
            name: opts.name ?? opts.sub,
            "cognito:groups": opts.groups,
          },
          scopes: [],
        },
      },
    } as unknown as APIGatewayProxyEventV2["requestContext"],
  };
}

describe("Jaau Kya? AWS Lambda Backend Handlers", () => {
  it("rejects malformed drafts before writing them", async () => {
    const repo = new InMemoryTripRepo();
    const handler = createTripsHandler(repo);
    const trip = createSampleManaliTrip();
    for (const patch of [{ selected: trip.options.length }, { startDate: "2027-02-29" },
      { startDate: "2027-02-20", endDate: "2027-02-19" }, { tasks: [trip.tasks[0], trip.tasks[0]] }]) {
      const response = await handler(mockEvent({ method: "POST", path: "/v1/trips", sub: "owner",
        groups: ["traveler"], body: { ...trip, ...patch } })) as APIGatewayProxyStructuredResultV2;
      expect(response.statusCode).toBe(400);
    }
    expect(repo.trips.size).toBe(0);
  });

  it("restricts the trip room to members and rejects forged authors", async () => {
    const repo = Object.assign(new InMemoryTripRepo(), {
      recentMessages: vi.fn(async () => []),
      postMessage: vi.fn(async () => undefined),
    });

    const handler = createTripsHandler(repo, undefined, approveChat);
    const tripId = "manali";
    repo.members.set("manali#owner", {tripId, userSub:"owner", role:"OWNER"});
    const request = async (sub:string, body?:Record<string,string>) => {
      const response = await handler(mockEvent({
        path: "/v1/trips/manali/messages", pathParameters:{tripId},
        method: body ? "POST" : "GET", sub, groups:["traveler"], body,
      })) as APIGatewayProxyStructuredResultV2;
      return response.statusCode;
    };
    expect(await request("other")).toBe(403);
    expect(repo.recentMessages).not.toHaveBeenCalled();
    expect(await request("owner")).toBe(200);
    expect(await request("owner",{topic:"Stay",text:"Coorg",author:"Other"})).toBe(400);
    expect(await request("owner",{topic:"Dates",text:"Next weekend"})).toBe(201);
    expect(repo.postMessage).toHaveBeenCalledTimes(1);
  });

  it("moderates trip assistant questions before persistence or SafarSaathi invocation", async () => {
    const repo = Object.assign(new InMemoryJaauKyaRepository(), {
      recentMessages: async () => [],
      postMessage: vi.fn(async () => undefined),
    });
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, { tripId: trip.id, userSub: "owner", role: "OWNER" });
    const guide: BedrockClientPort = { askGrounded: vi.fn(async () => ({
      answerSummary: "answer",
      language: "en-IN",
      modelSource: "bedrock",
      citations: [],
      groundingStatus: "UNCONFIRMED",
      suggestedChangePreview: null,
      suggestedChecklistTask: null,
    })) };
    const moderation: ModerationPort = { async moderateContent() { throw new Error("provider unavailable"); } };
    const handler = createTripsHandler(repo, guide, moderation);
    const response = await handler(mockEvent({
      method: "POST",
      path: `/v1/trips/${trip.id}/messages`,
      pathParameters: { tripId: trip.id },
      sub: "owner",
      groups: ["traveler"],
      body: { topic: "SafarSaathi", text: "Should we visit the fort?" },
    })) as APIGatewayProxyStructuredResultV2;
    expect(response.statusCode).toBe(202);
    expect(guide.askGrounded).not.toHaveBeenCalled();
    expect(repo.postMessage).toHaveBeenCalledWith(
      trip.id,
      expect.objectContaining({ moderationStatus: "pending" }),
      "owner"
    );
  });

  it("returns 429 before invoking the assistant provider when a per-user quota is exhausted", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, { tripId: trip.id, userSub: "owner", role: "OWNER" });
    repo.consumeUserQuota = async () => false;
    const model: BedrockClientPort = {
      askGrounded: vi.fn(async () => {
        throw new Error("provider must not be called");
      }),
    };
    const handler = createAssistantHandler(repo, model);
    const response = await handler(mockEvent({
      method: "POST",
      path: `/v1/trips/${trip.id}/ask`,
      pathParameters: { tripId: trip.id },
      sub: "owner",
      groups: ["traveler"],
      body: { question: "Can we visit the fort?", language: "en-IN" },
    })) as APIGatewayProxyStructuredResultV2;
    expect(response.statusCode).toBe(429);
    expect(model.askGrounded).not.toHaveBeenCalled();
    expect(response.headers?.["retry-after"]).toBeDefined();
  });

  it("uses trip grants for access and preserves server-owned fields in trip updates", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const trip = createSampleManaliTrip();
    const ownerTrip = await repo.createTrip(trip, { tripId: trip.id, userSub: "owner", role: "OWNER" });
    await repo.putMemberGrant({ tripId: trip.id, userSub: "parent", role: "MEMBER" });
    await repo.putProfile({
      userSub: "parent",
      displayName: "Parent",
      email: "parent@example.com",
      role: "parent",
      accountStatus: "active",
      homeCity: "",
      preferredLanguage: "en-IN",
      onboardingCompleted: true,
      updatedAt: new Date().toISOString(),
    });
    const handler = createTripsHandler(repo, undefined, approveChat);
    const parentRead = await handler(mockEvent({
      method: "GET",
      path: `/v1/trips/${trip.id}`,
      pathParameters: { tripId: trip.id },
      sub: "parent",
      groups: ["parent"],
    })) as APIGatewayProxyStructuredResultV2;
    expect(parentRead.statusCode).toBe(200);

    const edited = {
      ...ownerTrip,
      title: "Revised trip",
      tasks: [...ownerTrip.tasks, { id: "new-check", question: "Confirm return pickup", item: "Return", answers: [] }],
      checkIns: ["forged"],
      versions: [],
    };
    const ownerUpdate = await handler(mockEvent({
      method: "PUT",
      path: `/v1/trips/${trip.id}`,
      pathParameters: { tripId: trip.id },
      sub: "owner",
      groups: ["traveler"],
      body: { expectedRevision: ownerTrip.revision, trip: edited },
    })) as APIGatewayProxyStructuredResultV2;
    expect(ownerUpdate.statusCode).toBe(200);
    const saved = JSON.parse(ownerUpdate.body!).trip as Trip;
    expect(saved.title).toBe("Revised trip");
    expect(saved.tasks.at(-1)).toMatchObject({
      id: "new-check",
      question: "Confirm return pickup",
      item: "Return",
    });
    expect(saved.checkIns).toEqual(ownerTrip.checkIns);
    expect(saved.versions).toEqual(ownerTrip.versions);
  });

  it("separates private questions, shared assistant answers and membership revocation", async () => {
    const trip = createSampleManaliTrip();
    const tripId = trip.id;
    const rows: unknown[] = [];
    const repo = Object.assign(new InMemoryJaauKyaRepository(), {
      recentMessages: async () => [],
      postMessage: async (_trip:string, message:unknown, _sub:string, answer?:unknown) => {
        rows.push(message,answer);
      },
      removeMember: async (id:string,sub:string) => { repo.members.delete(id+"#"+sub); },
    });
    await repo.createTrip(trip, {tripId,userSub:"owner",role:"OWNER"});
    const guide: BedrockClientPort = {askGrounded:async input=>({
      answerSummary:input.question, language:input.language, modelSource:"bedrock",
      citations:[],groundingStatus:"UNCONFIRMED",suggestedChangePreview:null,suggestedChecklistTask:null,
    })};
    const chat = createTripsHandler(repo,guide,approveChat);
    const ask = createAssistantHandler(repo,guide);
    const send = async (sub:string,route:string,method:string,body?:unknown) => {
      const event = mockEvent({method,sub,groups:["traveler"],body,
        path:"/v1/trips/"+tripId+"/"+route,pathParameters:{tripId}});
      if (method==="DELETE") event.queryStringParameters = {userSub:"friend"};
      return (await (route==="ask"?ask:chat)(event) as APIGatewayProxyStructuredResultV2).statusCode;
    };
    const invite = {userSub:"friend",name:"Friend"};
    expect(await send("owner","members","POST",invite)).toBe(403);
    const friend = {userSub:"friend",email:"friend@example.com",verifiedEmail:"friend@example.com",
      displayName:"Friend",role:"traveler" as const,accountStatus:"active" as const,homeCity:"",
      preferredLanguage:"en-IN" as const,onboardingCompleted:true,updatedAt:new Date().toISOString()};
    await repo.putProfile(friend);
    await repo.putCircleConnection({ownerSub:"owner",connectionId:"1",contactSub:"friend",displayName:"Friend",
      relation:"friend",role:"traveler",status:"active",email:friend.email,createdAt:friend.updatedAt});
    expect(await send("owner","members","POST",invite)).toBe(201);
    expect(await send("friend","ask","POST",{question:"private question"})).toBe(200);
    expect(rows).toHaveLength(0);
    expect(await send("friend","messages","POST",{topic:"SafarSaathi",text:"shared question"})).toBe(201);
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain("private question");
    expect(await send("friend","members","DELETE")).toBe(403);
    expect(await send("owner","members","DELETE")).toBe(200);
    expect(await send("friend","messages","GET")).toBe(403);
    expect(await send("friend","ask","POST",{question:"private question"})).toBe(403);
  });

  it("enforces optimistic concurrency control and allows trip creation independently of workspace role", async () => {
    const repo = new InMemoryTripRepo();
    const tripsHandler = createTripsHandler(repo);
    const manali = createSampleManaliTrip();

    // A parent workspace account can also create a trip and receive its owner grant.
    const parentTripRes = (await tripsHandler(
      mockEvent({ method: "POST", path: "/v1/trips", sub: "mum-1", groups: ["parent"], body: { ...manali, id: "parent-trip" } })
    )) as APIGatewayProxyStructuredResultV2;
    expect(parentTripRes.statusCode).toBe(201);

    // Traveler creates trip (revision 1)
    const createRes = (await tripsHandler(
      mockEvent({ method: "POST", path: "/v1/trips", sub: "aanya-1", groups: ["traveler"], name: "Aanya", body: manali })
    )) as APIGatewayProxyStructuredResultV2;
    expect(createRes.statusCode).toBe(201);

    // Valid optimistic update (revision 1 -> 2)
    const updateOk = (await tripsHandler(
      mockEvent({
        method: "PUT",
        path: `/v1/trips/${manali.id}`,
        pathParameters: { tripId: manali.id },
        sub: "aanya-1",
        groups: ["traveler"],
        body: { expectedRevision: 1, trip: { ...manali, title: "Manali Winter" } },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(updateOk.statusCode).toBe(200);

    // Stale revision update fails with 409 Conflict
    const staleRes = (await tripsHandler(
      mockEvent({
        method: "PUT",
        path: `/v1/trips/${manali.id}`,
        pathParameters: { tripId: manali.id },
        sub: "aanya-1",
        groups: ["traveler"],
        body: { expectedRevision: 1, trip: { ...manali, title: "Stale write" } },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(staleRes.statusCode).toBe(409);
  });

  it("enforces privacy boundary and immediate revocation for parent versions", async () => {
    const repo = new InMemoryJaauKyaRepository();
    await repo.putCircleConnection({
      email: await saveVerifiedParent(repo,"mum-1"), ownerSub: "aanya-1", contactSub: "mum-1", connectionId: "mum",
      displayName: "Mum", relation: "parent", role: "parent", status: "active",
      createdAt: new Date().toISOString(),
    });
    const events: string[] = [];
    const familyHandler = createFamilyHandler(repo, {
      publishFamilyEvent: async (subject) => {
        events.push(subject);
      },
    });
    const manali = createSampleManaliTrip();
    await repo.createTrip(manali, { tripId: manali.id, userSub: "aanya-1", role: "OWNER" });

    // Publish version 1 to parent mum-1
    const pubRes = (await familyHandler(
      mockEvent({
        method: "POST",
        path: `/v1/trips/${manali.id}/versions`,
        pathParameters: { tripId: manali.id },
        sub: "aanya-1",
        groups: ["traveler"],
        name: "Aanya",
        body: { expectedRevision: 1, recipient: "Mum", recipientSub: "mum-1", names: false, costs: true },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(pubRes.statusCode).toBe(201);
    expect(events).toHaveLength(1);

    // Parent reads v1 — receives anonymized Traveler names and only 1 selected option
    const readRes = (await familyHandler(
      mockEvent({
        method: "GET",
        path: `/v1/trips/${manali.id}/versions/1`,
        pathParameters: { tripId: manali.id, versionNumber: "1" },
        sub: "mum-1",
        groups: ["parent"],
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(readRes.statusCode).toBe(200);
    expect(readRes.body).not.toContain("Riya");
    expect(JSON.parse(readRes.body!).version.trip.options).toHaveLength(1);

    // Unrelated parent is denied
    const intruderRes = (await familyHandler(
      mockEvent({
        method: "GET",
        path: `/v1/trips/${manali.id}/versions/1`,
        pathParameters: { tripId: manali.id, versionNumber: "1" },
        sub: "stranger-9",
        groups: ["parent"],
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(intruderRes.statusCode).toBe(403);

    // Traveler revokes v1 -> Parent immediately loses access
    const revokeRes = (await familyHandler(
      mockEvent({
        method: "DELETE",
        path: `/v1/trips/${manali.id}/versions/1`,
        pathParameters: { tripId: manali.id, versionNumber: "1" },
        sub: "aanya-1",
        groups: ["traveler"],
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(revokeRes.statusCode).toBe(200);

    const afterRevoke = (await familyHandler(
      mockEvent({
        method: "GET",
        path: `/v1/trips/${manali.id}/versions/1`,
        pathParameters: { tripId: manali.id, versionNumber: "1" },
        sub: "mum-1",
        groups: ["parent"],
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(afterRevoke.statusCode).toBe(403);
  });

  it("strips hallucinated Bedrock citations and generates valid Transcribe SigV4 WebSocket URLs", async () => {
    const manali = createSampleManaliTrip();
    const hallucinated = verifyGroundedAnalysis(manali, {
      language: "en-IN",
      groundingStatus: "RECORDED",
      answerSummary: "Hotel has a swimming pool and verified road clearance.",
      citations: [
        {
          taskId: "non-existent-id",
          question: "Made up",
          answerText: "Yes",
          owner: "Fake",
          source: "Invented",
          date: "19 Dec",
        },
      ],
      suggestedChecklistTask: null,
      suggestedChangePreview: null,
      modelSource: "bedrock",
    });
    expect(hallucinated.groundingStatus).toBe("UNCONFIRMED");
    expect(hallucinated.answerSummary).not.toContain("swimming pool");
    expect(hallucinated.suggestedChangePreview).toBeNull();
    expect(hallucinated.citations).toHaveLength(0);
    expect(hallucinated.suggestedChecklistTask).not.toBeNull();

    // Presigned Transcribe Streaming WebSocket URL test (with mock STS creds)
    const signed = await presignTranscribeWebSocketUrl({
      region: "ap-south-1",
      languageCode: "bn-IN",
      sampleRate: 16000,
      expiresInSeconds: 120,
      credentialsProvider: async () => ({
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        sessionToken: "IQoJb3JpZ2luX2VjEEXAMPLETOKEN",
      }),
    });
    const parsedUrl = new URL(signed.url);
    expect(parsedUrl.protocol).toBe("wss:");
    expect(parsedUrl.host).toBe("transcribestreaming.ap-south-1.amazonaws.com:8443");
    expect(parsedUrl.pathname).toBe("/stream-transcription-websocket");
    expect(parsedUrl.searchParams.get("language-code")).toBe("bn-IN");
    expect(parsedUrl.searchParams.get("X-Amz-Expires")).toBe("120");
    expect(parsedUrl.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(parsedUrl.searchParams.get("X-Amz-Security-Token")).toBe("IQoJb3JpZ2luX2VjEEXAMPLETOKEN");

    // Assistant handler falls back deterministically if Bedrock throws
    const repo = new InMemoryTripRepo();
    await repo.createTrip(manali, { tripId: manali.id, userSub: "aanya-1", role: "OWNER" });
    const failingBedrock: BedrockClientPort = {
      askGrounded: async () => {
        throw new Error("ThrottlingException");
      },
    };
    const askHandler = createAssistantHandler(repo, failingBedrock);
    const res = (await askHandler(
      mockEvent({
        method: "POST",
        path: `/v1/trips/${manali.id}/ask`,
        pathParameters: { tripId: manali.id },
        sub: "aanya-1",
        groups: ["traveler"],
        body: { question: "Hotel mein heater hai?", language: "hinglish" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body!);
    expect(body.analysis.groundingStatus).toBe("RECORDED");
    expect(body.analysis.modelSource).toBe("deterministic-fallback");
  });

  it("handles EventBridge Scheduler check-in reminders idempotently", async () => {
    const repo = new InMemoryTripRepo();
    const manali = createSampleManaliTrip();
    await repo.createTrip(manali, { tripId: manali.id, userSub: "aanya-1", role: "OWNER" });

    const scheduled: string[] = [];
    const failedScheduler = createUpdatesHandler(repo, {
      scheduleCheckInReminder:async()=>{throw new Error("unavailable");}
    },{publishUpdate:async()=>{}});
    const send = async(message:string,nextUpdateAtIso:string)=>await failedScheduler(mockEvent({
      method:"POST",path:"/v1/trips/"+manali.id+"/updates",pathParameters:{tripId:manali.id},
      sub:"aanya-1",groups:["traveler"],body:{message,nextUpdateAtIso}
    })) as APIGatewayProxyStructuredResultV2;
    expect((await send("Late","2000-01-01T00:00:00Z")).statusCode).toBe(400);
    expect((await send("   ",new Date(Date.now()+3600000).toISOString())).statusCode).toBe(400);
    const partial=await send("  Arrived  ",new Date(Date.now()+3600000).toISOString());
    expect(partial.statusCode).toBe(201);
    expect(JSON.parse(partial.body!)).toMatchObject({reminderId:null,update:{message:"Arrived"}});
    expect(await repo.listQuickUpdates(manali.id)).toHaveLength(1);
    const notifications: string[] = [];
    const updatesHandler = createUpdatesHandler(
      repo,
      { scheduleCheckInReminder: async ({ scheduleName }) => { scheduled.push(scheduleName); } },
      { publishUpdate: async (subject, body) => { notifications.push(subject + " " + body); } }
    );
    const dispatcher = createReminderDispatcher(repo, {
      publishUpdate: async (subject) => { notifications.push(subject); },
    });

    const postRes = (await updatesHandler(
      mockEvent({
        method: "POST",
        path: `/v1/trips/${manali.id}/updates`,
        pathParameters: { tripId: manali.id },
        sub: "aanya-1",
        groups: ["traveler"],
        name: "Aanya",
        body: {
          kind: "away",
          message: "Going for snow activities, will check in around 4 PM.",
          nextUpdateAtIso: new Date(Date.now()+7200000).toISOString(),
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(postRes.statusCode).toBe(201);
    const { update, reminderId } = JSON.parse(postRes.body!);
    expect(reminderId).toBeTruthy();
    expect(scheduled).toHaveLength(1);
    expect(notifications[0]).toBe("Jaau Kya? · Trip update Open Jaau Kya? to check for updates.");

    // If no newer check-in arrived, reminder dispatches calmly
    const dispatched = await dispatcher({
      tripId: manali.id,
      reminderId,
      authorName: "Aanya",
      createdAt: update.createdAt,
    });
    expect(dispatched.dispatched).toBe(true);

    // If traveler sends a newer update, reminder is an idempotent no-op
    await repo.putQuickUpdate({
      id: "upd-newer",
      tripId: manali.id,
      authorSub: "aanya-1",
      authorName: "Aanya",
      kind: "hotel_checkin",
      message: "Back at hotel!",
      createdAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const skipped = await dispatcher({
      tripId: manali.id,
      reminderId,
      authorName: "Aanya",
      createdAt: update.createdAt,
    });
    expect(skipped.dispatched).toBe(false);
    expect(skipped.reason).toBe("already_updated");
  });
});

describe("Family proposal access", () => {
  async function setup() {
    const repo = new InMemoryJaauKyaRepository();
    const trip = createSampleManaliTrip();
    const tripId = trip.id;
    await repo.createTrip(trip, { tripId, userSub: "owner", role: "OWNER" });
    for (const contactSub of ["one", "two", "pending"]) {
      await repo.putCircleConnection({
        email: await saveVerifiedParent(repo,contactSub), ownerSub: "owner", contactSub, connectionId: contactSub,
        displayName: "Parent", relation: "parent", role: "parent",
        status: contactSub === "pending" ? "invited" : "active",
        createdAt: new Date().toISOString(),
      });
    }
    const publishFamilyEvent = vi.fn(async () => {});
    const family = createFamilyHandler(repo, { publishFamilyEvent });
    const askGrounded = vi.fn<BedrockClientPort["askGrounded"]>().mockRejectedValue(new Error("offline"));
    const assistant = createAssistantHandler(repo, { askGrounded });

    async function request(sub: string, method: string, route: string, body?: unknown) {
      const versionNumber = route.match(/^versions\/(\d+)/)?.[1];
      const event = mockEvent({
        sub, method, body,
        groups: [sub === "owner" || sub === "nonmember" ? "traveler" : "parent"],
        path: route === "inbox" ? "/v1/family/trips" : `/v1/trips/${tripId}/${route}`,
        pathParameters: versionNumber ? { tripId, versionNumber } : { tripId },
      });
      const handler = route === "ask" ? assistant : family;
      const result = await handler(event) as APIGatewayProxyStructuredResultV2;
      return { status: result.statusCode, data: JSON.parse(result.body!) };
    }

    async function publish(recipientSub: string) {
      const result = await request("owner", "POST", "versions", {
        recipient: "Parent", recipientSub, expectedRevision: 1, costs: false, names: false,
      });
      expect(result.status).toBe(201);
      return result.data.version as Version;
    }
    return { repo, trip, publishFamilyEvent, askGrounded, request, publish };
  }

  it("uses the linked name and keeps live updates separate from an immutable proposal", async () => {
    const { request, repo, trip } = await setup();
    const result = await request("owner","POST","versions",{recipient:"Wrong person",recipientSub:"one",expectedRevision:1});
    expect(result.data.version.recipient).toBe("Parent");
    await repo.putQuickUpdate({tripId:trip.id,id:"u",kind:"custom",authorName:"Owner",authorSub:"owner",message:"Arrived",createdAt:new Date().toISOString()});
    const updates=createUpdatesHandler(repo);
    const read=async (sub:string)=>await updates(mockEvent({sub,groups:["parent"],method:"GET",path:"/v1/trips/"+trip.id+"/updates",pathParameters:{tripId:trip.id}})) as APIGatewayProxyStructuredResultV2;
    expect((await request("one","GET","versions/1")).data.updates).toEqual([]);
    const checkIn = JSON.parse((await read("one")).body!).updates[0];
    expect(checkIn).toMatchObject({message:"Arrived",authorName:"Trip member"});
    expect(checkIn.authorSub).toBeUndefined();
    const grant = await repo.getParentGrant(trip.id,"one");
    grant!.latestVersion = 999;
    expect((await read("one")).statusCode).toBe(403);
    grant!.latestVersion = 1;
    expect((await read("two")).statusCode).toBe(403);
    await request("owner","DELETE","versions/1");
    expect((await read("one")).statusCode).toBe(403);
  });

  it("requires a reviewed revision and an active connection before granting access", async () => {
    const { repo, trip, request, publishFamilyEvent } = await setup();
    const post = (body: unknown) => request("owner", "POST", "versions", body);
    expect((await post({ recipientSub: "one" })).status).toBe(400);
    expect((await post({ expectedRevision: 1 })).status).toBe(400);
    for (const recipientSub of ["unknown", "pending"]) {
      expect((await post({ recipientSub, expectedRevision: 1 })).status).toBe(403);
    }
    await repo.saveTripOptimistic(trip, 1);
    expect((await post({ recipientSub: "one", expectedRevision: 1 })).status).toBe(409);
    expect(await repo.listFamilyVersions(trip.id)).toEqual([]);
    expect(repo.parents.size).toBe(0);
    expect(publishFamilyEvent).not.toHaveBeenCalled();
  });

  it("does not echo hidden prices, names or withdrawn checks through the comparison", async () => {
    const { repo, trip, request } = await setup();
    const old = await request("owner", "POST", "versions", {
      recipientSub: "one", expectedRevision: 1, costs: true, names: true,
    });
    expect(old.status).toBe(201);
    const updated = { ...trip, tasks: trip.tasks.slice(1), destination: "Shimla" };
    await repo.saveTripOptimistic(updated, 1);
    const next = await request("owner", "POST", "versions", {
      recipientSub: "one", expectedRevision: 2, costs: false, names: false,
    });
    expect(next.status).toBe(201);
    const { data } = await request("one", "GET", "versions/2");
    const diff = JSON.stringify(data.diffSincePrevious);
    expect(diff).toContain("Shimla");
    expect(diff).not.toMatch(/Target|Known share|Missing prices|Cost breakdown|₹|Travelers/);
    expect(diff).not.toContain(trip.tasks[0].question);
  });

  it("keeps family discussions out of a fellow traveller's workspace", async () => {
    const {repo,trip,publish,request,askGrounded} = await setup();
    await publish("one");
    await repo.putMemberGrant({tripId:trip.id, userSub:"nonmember",role:"MEMBER"});
    for (const [method,path] of [["GET","versions"],["GET","versions/1"],["DELETE","versions/1"],["POST","versions/1/feedback"],["POST","ask"]]) {
      expect((await request("nonmember",method,path,{question:"Stay?",versionNumber:1,text:"Hello"})).status).toBe(403);
    }
    expect(askGrounded).not.toHaveBeenCalled();
  });

  it("isolates reads, feedback, diffs and assistant facts even with identical recipient labels", async () => {
    const { request, publish, askGrounded, repo, trip } = await setup();
    const first = await publish("one");
    await publish("two");
    await publish("one");
    expect((await request("one", "GET", "versions/2")).status).toBe(404);
    expect((await request("one", "POST", "versions/2/feedback", { text: "Hello" })).status).toBe(404);
    expect((await repo.getFamilyVersion(trip.id, 2))?.feedback).toEqual([]);
    expect((await request("two", "GET", "versions/2")).data.previousVersionNumber).toBeNull();
    expect((await request("one", "GET", "versions/3")).data.previousVersionNumber).toBe(1);

    const question = "What does the hotel cost?";
    expect((await request("one", "POST", "ask", { question, versionNumber: 2 })).status).toBe(404);
    const grant = await repo.getParentGrant(trip.id, "two");
    grant!.latestVersion = 3;
    expect((await request("two", "GET", "inbox")).data.proposals).toEqual([]);
    expect((await request("two", "POST", "ask", { question })).status).toBe(404);
    expect(askGrounded).not.toHaveBeenCalled();
    for (const sub of ["one", "owner"]) {
      expect((await request(sub, "POST", "ask", { question, versionNumber: 1 })).status).toBe(200);
      expect(askGrounded).toHaveBeenLastCalledWith(expect.objectContaining({ trip: first.trip }));
    }
  });

  it("preserves committed shares and feedback when SNS fails", async () => {
    const { request, publish, publishFamilyEvent, repo, trip } = await setup();
    publishFamilyEvent.mockRejectedValue(new Error("SNS unavailable"));
    await publish("one");
    const response = await request("one", "POST", "versions/1/feedback", { text: "Private question" });
    expect(response.status).toBe(201);
    expect((await repo.getFamilyVersion(trip.id, 1))?.feedback).toEqual([response.data.feedback]);
    expect(publishFamilyEvent).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(publishFamilyEvent.mock.calls)).not.toContain("Private question");
  });

  it("limits history to members and keeps each recipient's latest active proposal after revocation", async () => {
    const { request, publish } = await setup();
    await publish("one");
    await publish("two");
    await publish("one");
    expect((await request("owner", "DELETE", "versions/3")).status).toBe(200);
    for (const sub of ["one", "nonmember"]) {
      expect((await request(sub, "GET", "versions")).status).toBe(403);
    }
    const history = await request("owner", "GET", "versions");
    expect(history.status).toBe(200);
    expect(history.data.versions).toMatchObject([
      { number: 1, revoked: false }, { number: 2, revoked: false }, { number: 3, revoked: true },
    ]);
    expect((await request("one", "GET", "versions/3")).status).toBe(404);
    expect((await request("one", "GET", "inbox")).data.proposals).toMatchObject([{ latestVersion: 1 }]);
    expect((await request("two", "GET", "inbox")).data.proposals).toMatchObject([{ latestVersion: 2 }]);
  });
});

async function saveVerifiedParent(repo: InMemoryJaauKyaRepository, userSub: string) {
  const email = userSub + "@example.com";
  const profile = { userSub, email, verifiedEmail: email, displayName: "Parent", role: "parent" as const,
    accountStatus: "active" as const, homeCity: "", preferredLanguage: "en-IN" as const,
    onboardingCompleted: true, updatedAt: new Date().toISOString() };
  await repo.putProfile(profile);
  return email;
}

it("only mints live voice tokens for authorized trips and limits the context to the family snapshot", async () => {
  const repo = new InMemoryTripRepo();
  const trip = createSampleManaliTrip();
  await repo.createTrip(trip, { tripId: trip.id, userSub: "owner", role: "OWNER" });
  const snapshot = { ...trip, title: "Family snapshot", destination: "Visible destination" };
  await repo.putFamilyVersion(trip.id, {
    ...((await import("@jaaukya/shared")).projectFamilyVersion(trip, { recipientSub: "parent" }).version),
    number: 1, trip: snapshot,
  }, { tripId: trip.id, parentSub: "parent", latestVersion: 1, revoked: false, recipientLabel: "Parent", updatedAt: new Date().toISOString() });
  const fetchMock = vi.fn(async (_url: unknown, _init: unknown) => new Response(JSON.stringify({ name: "short-lived-token" }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  try {
    const handler = createAssistantHandler(repo);
    const call = (sub: string, body: unknown) => handler(mockEvent({ sub, method: "POST", path: "/v1/voice/live", groups: ["traveler"], body })) as Promise<APIGatewayProxyStructuredResultV2>;
    expect((await call("stranger", { tripId: trip.id, language: "hi-IN" })).statusCode).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    const response = await call("parent", { tripId: trip.id, versionNumber: 1, language: "hi-IN" });
    expect(response.statusCode).toBe(200);
    const sent = JSON.stringify(fetchMock.mock.calls[0][1]);
    expect(sent).toContain("Family snapshot");
    expect(sent).toContain("Visible destination");
    expect(JSON.parse(response.body!)).not.toHaveProperty("apiKey");
    await repo.revokeFamilyVersion(trip.id, 1, "parent");
    expect((await call("parent", { tripId: trip.id, versionNumber: 1, language: "hi-IN" })).statusCode).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
