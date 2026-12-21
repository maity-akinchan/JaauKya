import { describe, expect, it, vi } from "vitest";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { createSampleManaliTrip, matchConcernLocally, projectFamilyVersion } from "@jaaukya/shared";
import { InMemoryJaauKyaRepository } from "./in-memory-repo.js";
import { ResilientLlmService, type GeminiClientLike } from "../services/llm-provider.js";
import { AwsBedrockClient, createAssistantHandler } from "../handlers/assistant.js";
import { createFamilyHandler } from "../handlers/family.js";
import { createTripsHandler } from "../handlers/trips.js";
import { createCommunityHandler } from "../handlers/community.js";
import { createAdminHandler } from "../handlers/admin.js";
import { createMediaHandler } from "../handlers/media.js";
import { createSpotsHandler } from "../handlers/spots.js";
import { createSearchHandler } from "../handlers/search.js";
import { AwsAiSynthesisService } from "../services/ai-synthesis.js";
import type { MediaStoragePort } from "../services/media.js";

function makeEvent(opts: {
  method: string;
  path: string;
  sub: string;
  email?: string;
  name?: string;
  groups?: string[];
  pathParameters?: Record<string, string>;
  body?: unknown;
}): APIGatewayProxyEventV2 {
  return {
    version: "2.0",
    routeKey: `${opts.method} ${opts.path}`,
    rawPath: opts.path,
    rawQueryString: "",
    headers: { "content-type": "application/json" },
    pathParameters: opts.pathParameters,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    isBase64Encoded: false,
    requestContext: {
      accountId: "123456789012",
      apiId: "api-1",
      domainName: "api.test",
      domainPrefix: "api",
      http: {
        method: opts.method,
        path: opts.path,
        protocol: "HTTP/1.1",
        sourceIp: "127.0.0.1",
        userAgent: "vitest",
      },
      requestId: "req-v3",
      routeKey: `${opts.method} ${opts.path}`,
      stage: "$default",
      time: "20/Dec/2026:12:00:00 +0000",
      timeEpoch: Date.now(),
      authorizer: {
        jwt: {
          claims: {
            sub: opts.sub,
            email: opts.email ?? `${opts.sub}@jaaukya.in`,
            name: opts.name ?? opts.sub,
            "cognito:groups": opts.groups ?? ["traveler"],
          },
          scopes: [],
        },
      },
    } as never,
  };
}

const fakeMediaStorage: MediaStoragePort = {
  async presignPut({ objectKey }) {
    return `https://s3.test/put/${objectKey}`;
  },
  async presignGet({ objectKey }) {
    return `https://s3.test/get/${objectKey}`;
  },
};

describe("Jaau Kya? v3.1 Resilient Gemini Fallback, Chat Polls, Region Posters & Enrichment", () => {
  it("falls back automatically from Bedrock to Gemini and opens circuit breaker after 3 failures", async () => {
    const bedrockSend = vi.fn().mockRejectedValue(new Error("ValidationException: Operation not allowed"));
    const geminiCreate = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        groundingStatus: "RECORDED",
        answerSummary: "The group shortlisted Old Manali Pine Guesthouse and a backup stay.",
        citations: [],
        followUpPrompts: ["What is the backup stay?"],
      }),
    });
    const fakeGemini: GeminiClientLike = { models: { generateContent: geminiCreate } };

    const llm = new ResilientLlmService({
      bedrockClient: { send: bedrockSend as never },
      geminiClient: fakeGemini,
      geminiModelId: "gemini-2.5-flash",
      circuitFailureThreshold: 3,
      circuitCooldownMs: 60_000,
    });

    for (let i = 0; i < 4; i++) {
      const res = await llm.generateJson({
        systemInstruction: "Test",
        userPrompt: "Hi",
        jsonSchema: { type: "object" },
        bedrockToolName: "submit",
        bedrockToolDescription: "submit",
        parse: (raw) => raw as { answerSummary: string },
      });
      expect(res?.provider).toBe("gemini");
      expect(res?.value.answerSummary).toContain("Old Manali Pine Guesthouse");
    }

    // Circuit breaker opened after 3 consecutive Bedrock failures -> 4th call skipped Bedrock!
    expect(bedrockSend).toHaveBeenCalledTimes(3);
    expect(geminiCreate).toHaveBeenCalledTimes(4);
    expect(geminiCreate.mock.calls[0][0]).toMatchObject({
      model: "gemini-2.5-flash",
      config: { responseMimeType: "application/json", responseJsonSchema: { type: "object" } },
    });
  });

  it("supports AI_ENABLED=false kill switch cleanly", async () => {
    const llm = new ResilientLlmService({
      bedrockClient: { send: vi.fn() as never },
      geminiClient: { models: { generateContent: vi.fn() } },
      enabled: false,
    });
    const res = await llm.generateText({ systemInstruction: "s", userPrompt: "u" });
    expect(res).toBeNull();
  });

  it("persists server-side multi-turn parent conversation history and returns Gemini-backed analysis", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, {
      tripId: trip.id,
      userSub: "trav-1",
      role: "OWNER",
      email: "trav@jaaukya.in",
      name: "Akinchan",
    });

    const geminiCreate = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        groundingStatus: "UNCONFIRMED",
        answerSummary: "Heating is still open on the checklist. Shall I ask the group to confirm?",
        citations: [],
        suggestedChecklistTask: { question: "Confirm room heater availability", item: "Stay" },
        followUpPrompts: ["What is the backup hotel?"],
      }),
    });
    const llm = new ResilientLlmService({
      bedrockClient: { send: vi.fn().mockRejectedValue(new Error("Operation not allowed")) as never },
      geminiClient: { models: { generateContent: geminiCreate } },
    });
    const handler = createAssistantHandler(
      repo,
      new AwsBedrockClient("qwen.qwen3-32b-v1:0", undefined, llm),
      undefined,
      { searchWeb: async () => ({ configured: false, results: [] }) }
    );

    const res = await handler(
      makeEvent({
        method: "POST",
        path: `/v1/trips/${trip.id}/ask`,
        sub: "trav-1",
        pathParameters: { tripId: trip.id },
        body: { question: "Does the hotel have heating?", language: "en-IN" },
      })
    );
    expect((res as { statusCode: number }).statusCode).toBe(200);
    const parsed = JSON.parse((res as { body: string }).body);
    expect(parsed.analysis.modelSource).toBe("gemini");
    expect(parsed.analysis.suggestedChecklistTask.question).toContain("heater");

    const turns = await repo.getConversationTurns(trip.id, "trav-1");
    expect(turns).toHaveLength(2);
    expect(turns[0].role).toBe("user");
    expect(turns[1].role).toBe("assistant");
  });

  it("applies a private organiser command and keeps a parent proposal unchanged", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, { tripId: trip.id, userSub: "owner", role: "OWNER" });
    const { version } = projectFamilyVersion(trip, { recipientSub: "mum" });
    await repo.putFamilyVersion(trip.id, version, {
      tripId: trip.id, parentSub: "mum", recipientLabel: "Mum", latestVersion: version.number,
      revoked: false, updatedAt: new Date().toISOString(),
    });
    const handler = createAssistantHandler(repo, {
      askGrounded: async ({trip, question, language}) => matchConcernLocally(trip, question, language),
    });
    const ask = (sub: string, question: string) => handler(makeEvent({
      method: "POST", path: `/v1/trips/${trip.id}/ask`, sub, pathParameters: { tripId: trip.id },
      body: { question, allowTripEdits: true },
    }));
    expect(await ask("mum", "Set destination to Pune")).toMatchObject({ statusCode: 200 });
    expect((await repo.getTrip(trip.id))?.destination).toBe(trip.destination);
    expect(await ask("owner", "Set destination to Shimla")).toMatchObject({ statusCode: 200 });
    expect((await repo.getTrip(trip.id))?.destination).toBe("Shimla");
    expect((await repo.getFamilyVersion(trip.id, version.number))?.trip.destination).toBe(trip.destination);
  });

  it("isolates proposal history, resets it and denies revoked snapshots before generation", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, { tripId: trip.id, userSub: "owner", role: "OWNER" });
    const first = projectFamilyVersion(trip, { recipientSub: "mum", costs: true });
    const second = projectFamilyVersion(first.trip, { recipientSub: "mum", costs: false });
    await repo.putFamilyVersion(trip.id, first.version);
    await repo.putFamilyVersion(trip.id, second.version, {
      tripId: trip.id, parentSub: "mum", recipientLabel: "Mum", latestVersion: 2,
      revoked: false, updatedAt: new Date().toISOString(),
    });
    const searchWeb = vi.fn();
    const askGrounded = vi.fn(async (input: Parameters<AwsBedrockClient["askGrounded"]>[0]) =>
      matchConcernLocally(input.trip, input.question, input.language)
    );
    const handler = createAssistantHandler(repo, { askGrounded }, undefined, { searchWeb });
    const ask = (question: string, versionNumber?: number, resetConversation = false) => handler(makeEvent({
      method: "POST", path: `/v1/trips/${trip.id}/ask`, sub: "mum", pathParameters: { tripId: trip.id },
      body: { question, versionNumber, resetConversation },
    }));
    await ask("Private question on v1", 1);
    const latest = await ask("Hotel reviews and heating?");
    expect(latest).toMatchObject({ statusCode: 200 });
    expect(askGrounded.mock.calls[1][0].history).toEqual([]);
    expect(searchWeb).not.toHaveBeenCalled();
    await ask("Follow up", 2);
    expect(askGrounded.mock.calls[2][0].history).toHaveLength(2);
    await ask("Start over", 2, true);
    await ask("One more", 2);
    expect(askGrounded.mock.calls[4][0].history?.map(t => t.text)).toEqual(["Start over", expect.any(String)]);
    await repo.revokeFamilyVersion(trip.id, 1, "mum");
    expect(await ask("Hotel", 1)).toMatchObject({ statusCode: 404 });
    expect(askGrounded).toHaveBeenCalledTimes(5);
  });

  it("rebuilds cited facts and rejects safety claims in generated backup cards", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, { tripId: trip.id, userSub: "owner", role: "OWNER" });
    const answer = matchConcernLocally(trip, "Is heating available?");
    answer.answerSummary = "A fabricated detail";
    answer.citations[0].answerText = "A fabricated detail";
    const handler = createAssistantHandler(repo, { askGrounded: async () => answer });
    const ask = async () => {
      const response = await handler(makeEvent({
        method: "POST", path: `/v1/trips/${trip.id}/ask`, sub: "owner",
        pathParameters: { tripId: trip.id }, body: { question: "Is heating available?" },
      }));
      return JSON.parse((response as { body: string }).body).analysis;
    };
    const recorded = await ask();
    expect(recorded.groundingStatus).toBe("RECORDED");
    expect(JSON.stringify(recorded)).not.toContain("fabricated");
    answer.backupOptionHighlight = { label: "Plan B", detail: "This road is safe." };
    const guarded = await ask();
    expect(guarded.groundingStatus).toBe("UNCONFIRMED");
    expect(guarded.backupOptionHighlight).toBeUndefined();
    expect(guarded.suggestedChecklistTask.question).toContain("advisories");
  });

  it("requires organiser review, keeps approvals versioned and accepts each request once", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, { tripId: trip.id, userSub: "owner", role: "OWNER" });
    const { version } = projectFamilyVersion(trip, { recipientSub: "mum" });
    await repo.putFamilyVersion(trip.id, version, {
      tripId: trip.id, parentSub: "mum", recipientLabel: "Mum", latestVersion: 1,
      revoked: false, updatedAt: new Date().toISOString(),
    });
    const handler = createFamilyHandler(repo, { publishFamilyEvent: async () => {} });
    const post = (sub: string, body: unknown) => handler(makeEvent({
      method: "POST", path: `/v1/trips/${trip.id}/versions/1/feedback`, sub,
      pathParameters: { tripId: trip.id, versionNumber: "1" }, body,
    }));
    expect(await post("mum", { action: "Change", item: "Return", text: "Come back by four" })).toMatchObject({ statusCode: 201 });
    expect(await post("mum", { action: "Looks good", text: "Looks good" })).toMatchObject({ statusCode: 201 });
    const notes = (await repo.getFamilyVersion(trip.id, 1))!.feedback;
    expect(notes.map(f => f.action)).toEqual(["Change", "Looks good"]);
    const accept = { action: "Accept", expectedRevision: 1, question: "Can we arrive by four?", item: "Return", feedbackId: notes[0].id };
    expect(await post("mum", accept)).toMatchObject({ statusCode: 403 });
    expect(await post("owner", { ...accept, feedbackId: notes[1].id })).toMatchObject({ statusCode: 404 });
    expect(await post("owner", accept)).toMatchObject({ statusCode: 201 });
    expect(await post("owner", accept)).toMatchObject({ statusCode: 200 });
    expect((await repo.getTrip(trip.id))?.tasks.filter(task => task.question === accept.question)).toHaveLength(1);
    expect(version.trip.tasks.some(task => task.question === accept.question)).toBe(false);

    expect(await post("mum", { action: "Change", item: "Return time", text: "18:30" })).toMatchObject({ statusCode: 201 });
    const request = (await repo.getFamilyVersion(trip.id, 1))!.feedback.at(-1)!;
    const apply = { ...accept, applyToPlan: true, expectedRevision: 2, question: "18:30", feedbackId: request.id };
    expect(await post("mum", apply)).toMatchObject({ statusCode: 403 });
    expect(await post("owner", { ...apply, question: "later" })).toMatchObject({ statusCode: 400 });
    expect(await post("owner", { ...apply, expectedRevision: 1 })).toMatchObject({ statusCode: 409 });
    expect(await post("owner", apply)).toMatchObject({ statusCode: 200 });
    const updated = (await repo.getTrip(trip.id))!;
    expect(updated.options[updated.selected].departure).toBe("18:30");
    expect((await repo.getFamilyVersion(trip.id, 1))!.trip.options[0].departure).toBe(version.trip.options[0].departure);

  });

  it("creates interactive poll messages in Trip Chat and toggles votes atomically", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, {
      tripId: trip.id,
      userSub: "trav-1",
      role: "OWNER",
      email: "trav@jaaukya.in",
      name: "Akinchan",
    });

    const tripsHandler = createTripsHandler(repo);
    const postRes = await tripsHandler(
      makeEvent({
        method: "POST",
        path: `/v1/trips/${trip.id}/messages`,
        sub: "trav-1",
        pathParameters: { tripId: trip.id },
        body: {
          topic: "Dates",
          text: "Vote on our Manali travel dates",
          toolPayload: {
            type: "poll",
            question: "Which dates work best?",
            kind: "dates",
            options: [
              { id: "opt-1", label: "26–28 Dec", votes: [] },
              { id: "opt-2", label: "2–4 Jan", votes: [] },
            ],
          },
        },
      })
    );
    expect((postRes as { statusCode: number }).statusCode).toBe(201);
    const createdMsg = JSON.parse((postRes as { body: string }).body).message;

    const vote1 = await tripsHandler(
      makeEvent({
        method: "POST",
        path: `/v1/trips/${trip.id}/messages/${createdMsg.id}/vote`,
        sub: "trav-1",
        pathParameters: { tripId: trip.id, messageId: createdMsg.id },
        body: { optionId: "opt-1" },
      })
    );
    expect((vote1 as { statusCode: number }).statusCode).toBe(200);
    expect(JSON.parse((vote1 as { body: string }).body).message.toolPayload.options[0].votes).toEqual(["trav-1"]);

    // Toggle off
    const vote2 = await tripsHandler(
      makeEvent({
        method: "POST",
        path: `/v1/trips/${trip.id}/messages/${createdMsg.id}/vote`,
        sub: "trav-1",
        pathParameters: { tripId: trip.id, messageId: createdMsg.id },
        body: { optionId: "opt-1" },
      })
    );
    expect(JSON.parse((vote2 as { body: string }).body).message.toolPayload.options[0].votes).toEqual([]);
  });

  it("enforces admin-only region poster uploads and hydrates customPosterUrl on GET /v1/regions", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const mediaHandler = createMediaHandler(repo, fakeMediaStorage);
    const adminHandler = createAdminHandler(repo);
    const spotsHandler = createSpotsHandler(repo, undefined, undefined, fakeMediaStorage);

    // Non-admin blocked from uploading region poster
    const denied = await mediaHandler(
      makeEvent({
        method: "POST",
        path: "/v1/media/presign",
        sub: "trav-1",
        groups: ["traveler"],
        body: { scope: "region", targetId: "IN-HP", contentType: "image/webp", fileSizeBytes: 2048 },
      })
    );
    expect((denied as { statusCode: number }).statusCode).toBe(403);

    // Admin uploads & saves custom poster for Himachal Pradesh (IN-HP)
    const presign = await mediaHandler(
      makeEvent({
        method: "POST",
        path: "/v1/media/presign",
        sub: "admin-1",
        groups: ["admin"],
        body: { scope: "region", targetId: "IN-HP", contentType: "image/webp", fileSizeBytes: 2048 },
      })
    );
    expect((presign as { statusCode: number }).statusCode).toBe(200);
    const { mediaId } = JSON.parse((presign as { body: string }).body);

    const savePoster = await adminHandler(
      makeEvent({
        method: "PUT",
        path: "/v1/admin/regions/IN-HP/poster",
        sub: "admin-1",
        groups: ["admin"],
        pathParameters: { regionCode: "IN-HP" },
        body: { posterMediaId: mediaId, reason: "Custom Himachal winter poster" },
      })
    );
    expect((savePoster as { statusCode: number }).statusCode).toBe(200);

    const regionsRes = await spotsHandler(
      makeEvent({ method: "GET", path: "/v1/regions", sub: "trav-1", groups: ["traveler"] })
    );
    const regionsBody = JSON.parse((regionsRes as { body: string }).body);
    const hp = regionsBody.regions.find((r: { code: string }) => r.code === "IN-HP");
    expect(hp.customPosterMediaId).toBe(mediaId);
    expect(hp.customPosterUrl).toContain("https://s3.test/get/");
  });

  it("toggles helpful votes on community threads and caches place review enrichment", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const communityHandler = createCommunityHandler(repo);
    const helpful1 = await communityHandler(
      makeEvent({
        method: "POST",
        path: "/v1/threads/thread-hp-1/helpful",
        sub: "trav-1",
        pathParameters: { threadId: "thread-hp-1" },
      })
    );
    expect((helpful1 as { statusCode: number }).statusCode).toBe(200);
    const body1 = JSON.parse((helpful1 as { body: string }).body);
    expect(body1.helpful).toBe(true);
    expect(body1.thread.likeCount).toBe(1);

    const webSearchSpy = vi.fn().mockResolvedValue({
      configured: true,
      results: [
        {
          title: "Cafe 1947 Manali Reviews",
          snippet: "Riverside seating in Old Manali with warm wood interiors.",
          url: "https://www.tripadvisor.in/Restaurant_Review-Cafe1947",
        },
      ],
    });
    const searchHandler = createSearchHandler(
      repo,
      {
        searchPlaces: async () => [],
      },
      { searchWeb: webSearchSpy },
      new AwsAiSynthesisService("qwen.qwen3-32b-v1:0", null, 3000, null),
      fakeMediaStorage
    );

    const enrich1 = await searchHandler(
      makeEvent({
        method: "POST",
        path: "/v1/places/enrich",
        sub: "trav-1",
        body: { name: "Cafe 1947", city: "Manali", regionCode: "IN-HP" },
      })
    );
    expect((enrich1 as { statusCode: number }).statusCode).toBe(200);
    expect(JSON.parse((enrich1 as { body: string }).body).sourcesUsed.cached).toBe(false);

    const enrich2 = await searchHandler(
      makeEvent({
        method: "POST",
        path: "/v1/places/enrich",
        sub: "trav-1",
        body: { name: "Cafe 1947", city: "Manali", regionCode: "IN-HP" },
      })
    );
    expect(JSON.parse((enrich2 as { body: string }).body).sourcesUsed.cached).toBe(true);
    expect(webSearchSpy).toHaveBeenCalledTimes(1);
  });

  it("activates SafarSaathi in trip group chat when mentioned with @SafarSaathi", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, { tripId: trip.id, userSub: "trav-1", role: "OWNER" });
    const askGrounded = vi.fn(async (input: Parameters<AwsBedrockClient["askGrounded"]>[0]) =>
      matchConcernLocally(input.trip, input.question, input.language)
    );
    const handler = createTripsHandler(
      repo,
      { askGrounded },
      {
        moderateContent: async () => ({ status: "APPROVED", provider: "bedrock" as const }),
      }
    );
    const res = await handler(
      makeEvent({
        method: "POST",
        path: `/v1/trips/${trip.id}/messages`,
        sub: "trav-1",
        pathParameters: { tripId: trip.id },
        body: { topic: "Chat", text: "@SafarSaathi is heating available?" },
      })
    );
    expect((res as { statusCode: number }).statusCode).toBe(201);
    const parsed = JSON.parse((res as { body: string }).body);
    expect(parsed.answer).toBeDefined();
    expect(parsed.answer.author).toBe("SafarSaathi");
    expect(askGrounded).toHaveBeenCalledTimes(1);
    expect(askGrounded.mock.calls[0][0].question).toBe("is heating available?");
  });
});
