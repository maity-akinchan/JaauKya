import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { describe, expect, it, vi } from "vitest";
import {
  ApiErrorEnvelopeSchema,
  createSampleManaliTrip,
  MAX_IMAGE_UPLOAD_BYTES,
  PlaceSearchResponseSchema,
  UpcomingEventsResponseSchema,
} from "@jaaukya/shared";
import { createCommunityHandler } from "../handlers/community.js";
import { createFamilyHandler } from "../handlers/family.js";
import { createMediaHandler } from "../handlers/media.js";
import { createProfileHandler } from "../handlers/profile.js";
import { createSearchHandler } from "../handlers/search.js";
import { createSpotsHandler } from "../handlers/spots.js";
import { createTripsHandler } from "../handlers/trips.js";
import { DynamoTripRepository } from "../lib/dynamo.js";
import { AwsAiSynthesisService } from "../services/ai-synthesis.js";
import { AwsLocationPlacesService } from "../services/location.js";
import type { MediaStoragePort } from "../services/media.js";
import { AwsModerationService } from "../services/moderation.js";
import { ConfigurableWebSearchService } from "../services/web-search.js";
import { InMemoryJaauKyaRepository } from "./in-memory-repo.js";

function mockEvent(opts: {
  method: string;
  path: string;
  sub?: string;
  groups?: string[];
  name?: string;
  email?: string;
  pathParameters?: Record<string, string>;
  queryStringParameters?: Record<string, string>;
  body?: unknown;
}): APIGatewayProxyEventV2 {
  return {
    version: "2.0",
    routeKey: `${opts.method} ${opts.path}`,
    rawPath: opts.path,
    rawQueryString: "",
    headers: {},
    pathParameters: opts.pathParameters,
    queryStringParameters: opts.queryStringParameters,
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
      requestId: "req-regression",
      routeKey: `${opts.method} ${opts.path}`,
      stage: "$default",
      time: "19/Dec/2026:12:00:00 +0000",
      timeEpoch: Date.now(),
      authorizer: {
        jwt: {
          claims: {
            sub: opts.sub ?? "user-1",
            email_verified: true,
            email: opts.email ?? `${opts.sub ?? "user-1"}@example.com`,
            name: opts.name ?? "User One",
            "cognito:username": opts.sub ?? "user-1",
            "cognito:groups": opts.groups ?? [],
          },
          scopes: [],
        },
      },
    } as unknown as APIGatewayProxyEventV2["requestContext"],
  };
}

class MockMediaStorage implements MediaStoragePort {
  isConfigured() {
    return true;
  }
  async presignPut(input: { objectKey: string; contentType: string }) {
    return `https://mock-s3.local/put/${encodeURIComponent(input.objectKey)}?ct=${encodeURIComponent(input.contentType)}`;
  }
  async presignGet(input: { objectKey: string }) {
    return `https://mock-s3.local/get/${encodeURIComponent(input.objectKey)}?sig=fresh`;
  }
}

describe("Jaau Kya? Backend Boundary & Regression Probes", () => {
  it("rejects invalid regionCode (IN-XX), invalid/oversized media presign, and unauthorized/missing mediaId injection", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const storage = new MockMediaStorage();
    const offlineMod = new AwsModerationService(
      "amazon.nova-lite-v1:0",
      { send: vi.fn().mockRejectedValue(new Error("offline")) },
      null
    );
    const mediaHandler = createMediaHandler(repo, storage);
    const spotsHandler = createSpotsHandler(
      repo,
      offlineMod,
      new AwsLocationPlacesService(null, false),
      storage
    );
    const communityHandler = createCommunityHandler(repo, offlineMod, storage);
    const profileHandler = createProfileHandler(repo, { syncUserRoleGroup: async () => {} });
    const searchHandler = createSearchHandler(
      repo,
      new AwsLocationPlacesService(null, false),
      new ConfigurableWebSearchService("", "tavily", vi.fn()),
      new AwsAiSynthesisService("amazon.nova-lite-v1:0", null),
      storage
    );

    // Invalid regionCode IN-XX across all regional endpoints
    const badEndpoints = [
      await spotsHandler(
        mockEvent({
          method: "POST",
          path: "/v1/regions/IN-XX/spots",
          pathParameters: { regionCode: "IN-XX" },
          body: {
            regionCode: "IN-XX",
            name: "Cafe",
            category: "cafe",
            city: "Nowhere",
            summary: "Good coffee spot",
          },
        })
      ),
      await communityHandler(
        mockEvent({
          method: "POST",
          path: "/v1/regions/IN-XX/threads",
          pathParameters: { regionCode: "IN-XX" },
          body: {
            regionCode: "IN-XX",
            title: "Question",
            body: "Where to eat in town?",
          },
        })
      ),
      await searchHandler(
        mockEvent({
          method: "POST",
          path: "/v1/search/places",
          body: { query: "tea", regionCode: "IN-XX" },
        })
      ),
      await profileHandler(
        mockEvent({
          method: "PUT",
          path: "/v1/profile",
          body: { displayName: "Dev", homeRegionCode: "IN-XX" },
        })
      ),
    ];
    for (const raw of badEndpoints) {
      const res = raw as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(400);
      expect(ApiErrorEnvelopeSchema.parse(JSON.parse(res.body!)).error.code).toBe("INVALID_REGION");
    }

    // Media presign MIME + size boundaries (image/gif, 0, -1, >5MB, exact 5MB)
    const gifRes = (await mediaHandler(
      mockEvent({
        method: "POST",
        path: "/v1/media/presign",
        sub: "owner-1",
        body: {
          scope: "spot",
          targetId: "IN-HP",
          contentType: "image/gif",
          fileSizeBytes: 1024,
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(gifRes.statusCode).toBe(400);
    expect(JSON.parse(gifRes.body!).error.code).toBe("INVALID_MEDIA_TYPE");

    for (const badSize of [0, -10, MAX_IMAGE_UPLOAD_BYTES + 1]) {
      const badSizeRes = (await mediaHandler(
        mockEvent({
          method: "POST",
          path: "/v1/media/presign",
          sub: "owner-1",
          body: {
            scope: "spot",
            targetId: "IN-HP",
            contentType: "image/jpeg",
            fileSizeBytes: badSize,
          },
        })
      )) as APIGatewayProxyStructuredResultV2;
      expect(badSizeRes.statusCode).toBe(400);
      expect(JSON.parse(badSizeRes.body!).error.code).toBe("FILE_TOO_LARGE");
    }

    const exactLimitRes = (await mediaHandler(
      mockEvent({
        method: "POST",
        path: "/v1/media/presign",
        sub: "owner-1",
        body: {
          scope: "thread",
          targetId: "IN-HP",
          contentType: "image/png",
          fileSizeBytes: MAX_IMAGE_UPLOAD_BYTES,
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(exactLimitRes.statusCode).toBe(200);
    const ownerMediaId = JSON.parse(exactLimitRes.body!).mediaId as string;

    // Cross-user mediaId ownership theft on spot & thread creation -> 403 MEDIA_OWNERSHIP_MISMATCH
    const stealSpot = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/regions/IN-HP/spots",
        pathParameters: { regionCode: "IN-HP" },
        sub: "attacker-2",
        body: {
          regionCode: "IN-HP",
          name: "Stolen Photo Cafe",
          category: "cafe",
          city: "Manali",
          summary: "Trying to attach another user's photo.",
          mediaIds: [ownerMediaId],
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(stealSpot.statusCode).toBe(403);
    expect(JSON.parse(stealSpot.body!).error.code).toBe("MEDIA_OWNERSHIP_MISMATCH");

    const stealThread = (await communityHandler(
      mockEvent({
        method: "POST",
        path: "/v1/regions/IN-HP/threads",
        pathParameters: { regionCode: "IN-HP" },
        sub: "attacker-2",
        body: {
          regionCode: "IN-HP",
          title: "Stolen Photo Thread",
          body: "Trying to attach another user's photo.",
          mediaIds: [ownerMediaId],
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(stealThread.statusCode).toBe(403);
    expect(JSON.parse(stealThread.body!).error.code).toBe("MEDIA_OWNERSHIP_MISMATCH");

    // Unknown mediaId injection on thread creation -> 400 INVALID_MEDIA_REFERENCE
    const missingThreadMedia = (await communityHandler(
      mockEvent({
        method: "POST",
        path: "/v1/regions/IN-HP/threads",
        pathParameters: { regionCode: "IN-HP" },
        sub: "owner-1",
        body: {
          regionCode: "IN-HP",
          title: "Missing Photo Thread",
          body: "Trying to attach nonexistent mediaId.",
          mediaIds: ["med-missing-123"],
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(missingThreadMedia.statusCode).toBe(400);
    expect(JSON.parse(missingThreadMedia.body!).error.code).toBe("INVALID_MEDIA_REFERENCE");
  });

  it("maintains exact ratingSum, ratingCount, and averageRating across multi-user and repeated user re-ratings", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const spotsHandler = createSpotsHandler(
      repo,
      new AwsModerationService("amazon.nova-lite-v1:0", { send: vi.fn().mockRejectedValue(new Error("offline")) }, null),
      new AwsLocationPlacesService(null, false),
      new MockMediaStorage()
    );

    const rate = async (sub: string, rating: number) => {
      const res = (await spotsHandler(
        mockEvent({
          method: "POST",
          path: "/v1/spots/spot-ap-araku-coffee/rate",
          pathParameters: { spotId: "spot-ap-araku-coffee" },
          sub,
          body: { rating },
        })
      )) as APIGatewayProxyStructuredResultV2;
      expect(res.statusCode).toBe(200);
      return JSON.parse(res.body!).spot as {
        ratingSum: number;
        ratingCount: number;
        averageRating: number;
      };
    };

    // Initial curated spot starts honestly at sum=0, count=0
    const s1 = await rate("user-1", 5); // 5 / 1
    expect(s1).toMatchObject({ ratingSum: 5, ratingCount: 1, averageRating: 5 });

    const s2 = await rate("user-1", 1); // 1 / 1 (re-rate)
    expect(s2).toMatchObject({ ratingSum: 1, ratingCount: 1, averageRating: 1 });

    const s3 = await rate("user-2", 4); // 5 / 2
    expect(s3).toMatchObject({ ratingSum: 5, ratingCount: 2, averageRating: 2.5 });

    const s4 = await rate("user-3", 2); // 7 / 3
    expect(s4).toMatchObject({ ratingSum: 7, ratingCount: 3, averageRating: 2.33 });

    const s5 = await rate("user-1", 5); // 11 / 3 (re-rate again)
    expect(s5).toMatchObject({
      ratingSum: 11,
      ratingCount: 3,
      averageRating: Number((11 / 3).toFixed(2)),
    });

    // DynamoTripRepository retries cleanly on TransactionCanceledException
    let attempts = 0;
    let ddbSpot = {
      id: "spot-ap-araku-coffee",
      regionCode: "IN-AP",
      name: "Araku",
      category: "cafe" as const,
      city: "Araku Valley",
      address: "",
      summary: "Coffee",
      source: "curated" as const,
      averageRating: 4.6,
      ratingCount: 10,
      ratingSum: 46,
      highlightCount: 34,
      tags: [],
      mediaIds: [],
      photoUrls: [],
      isCuratedStarter: true,
      createdAt: "2026-01-10T09:00:00.000Z",
    };
    const ddb = new DynamoTripRepository("JaauKyaTable", undefined, {
      send: vi.fn(async (cmd: { constructor: { name: string } }) => {
        if (cmd.constructor.name === "QueryCommand") return { Items: [{ spot: { ...ddbSpot } }] };
        if (cmd.constructor.name === "GetCommand") return { Item: { rating: 4 } };
        if (cmd.constructor.name === "TransactWriteCommand") {
          attempts++;
          if (attempts === 1) {
            ddbSpot = { ...ddbSpot, ratingSum: 51, ratingCount: 11, averageRating: 4.64 };
            const err = new Error("Transaction cancelled");
            err.name = "TransactionCanceledException";
            throw err;
          }
          return {};
        }
        return {};
      }),
    } as never);
    const retried = await ddb.rateSpot({ spotId: "spot-ap-araku-coffee", userSub: "user-1", rating: 2 });
    expect(attempts).toBe(2);
    expect(retried.ratingSum).toBe(49);
    expect(retried.ratingCount).toBe(11);
    expect(retried.averageRating).toBe(4.45);
  });

  it("blocks toxic Hinglish, PII, and weather/safety commitments on spot/thread/comment creation", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const moderation = new AwsModerationService(
      "amazon.nova-lite-v1:0",
      { send: vi.fn().mockRejectedValue(new Error("offline")) },
      null
    );
    const spotsHandler = createSpotsHandler(
      repo,
      moderation,
      new AwsLocationPlacesService(null, false),
      new MockMediaStorage()
    );
    const communityHandler = createCommunityHandler(repo, moderation, new MockMediaStorage());

    const spotPii = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/regions/IN-HP/spots",
        pathParameters: { regionCode: "IN-HP" },
        body: {
          regionCode: "IN-HP",
          name: "Cab Stand",
          category: "other",
          city: "Manali",
          summary: "Call driver at 9876543210 or email cab@example.com",
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(spotPii.statusCode).toBe(422);
    expect(ApiErrorEnvelopeSchema.parse(JSON.parse(spotPii.body!)).error.code).toBe("MODERATION_REJECTED");

    const threadWeather = (await communityHandler(
      mockEvent({
        method: "POST",
        path: "/v1/regions/IN-HP/threads",
        pathParameters: { regionCode: "IN-HP" },
        body: {
          regionCode: "IN-HP",
          title: "Road update",
          body: "32°C rainy forecast tomorrow but 100% safe road guaranteed!",
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(threadWeather.statusCode).toBe(422);
    expect(JSON.parse(threadWeather.body!).error.code).toBe("MODERATION_REJECTED");

    const commentToxic = (await communityHandler(
      mockEvent({
        method: "POST",
        path: "/v1/threads/thread-ap-1/comments",
        pathParameters: { threadId: "thread-ap-1" },
        body: { body: "madarchod scammer hai yeh" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(commentToxic.statusCode).toBe(422);
    expect(JSON.parse(commentToxic.body!).error.code).toBe("MODERATION_REJECTED");
  });

  it("handles SEARCH_API_KEY empty, malformed external JSON, and timeouts without crashing or leaking raw errors", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const location = new AwsLocationPlacesService(null, false);
    const offlineAi = new AwsAiSynthesisService("amazon.nova-lite-v1:0", null);
    const storage = new MockMediaStorage();

    const searchTimeout = new ConfigurableWebSearchService(
      "configured-key",
      "tavily",
      ((_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("The operation was aborted", "AbortError"))
          );
        })) as never,
      15
    );
    const searchMalformed = new ConfigurableWebSearchService("configured-key", "tavily", (async () => ({
      ok: true,
      json: async () => {
        throw new SyntaxError("Unexpected token < in JSON at position 0");
      },
    })) as never);
    const searchNullPayload = new ConfigurableWebSearchService("configured-key", "tavily", (async () => ({
      ok: true,
      json: async () => null,
    })) as never);

    for (const webSearch of [
      new ConfigurableWebSearchService("", "tavily", vi.fn()),
      searchTimeout,
      searchMalformed,
      searchNullPayload,
    ]) {
      const handler = createSearchHandler(repo, location, webSearch, offlineAi, storage);

      const placesRes = (await handler(
        mockEvent({
          method: "POST",
          path: "/v1/search/places",
          body: { query: "Hornbill", regionCode: "IN-NL" },
        })
      )) as APIGatewayProxyStructuredResultV2;
      expect(placesRes.statusCode).toBe(200);
      const places = PlaceSearchResponseSchema.parse(JSON.parse(placesRes.body!));
      expect(places.externalResults).toEqual([]);
      expect(placesRes.body).not.toMatch(/SyntaxError|AbortError|Unexpected token/i);

      const eventsRes = (await handler(
        mockEvent({
          method: "GET",
          path: "/v1/events",
          queryStringParameters: { regionCode: "IN-NL" },
        })
      )) as APIGatewayProxyStructuredResultV2;
      expect(eventsRes.statusCode).toBe(200);
      const events = UpcomingEventsResponseSchema.parse(JSON.parse(eventsRes.body!));
      expect(events.events.length).toBeGreaterThan(0);
      expect(eventsRes.body).not.toMatch(/SyntaxError|AbortError|Unexpected token/i);
    }
  });

  it("honors DynamoDB profile role fallback on /v1/trips and /v1/family/trips with empty cognito:groups and enforces v1 privacy boundary", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const profileHandler = createProfileHandler(repo, { syncUserRoleGroup: async () => {} });
    const tripsHandler = createTripsHandler(repo);
    const familyHandler = createFamilyHandler(repo, { publishFamilyEvent: async () => {} });

    await profileHandler(
      mockEvent({
        method: "PUT",
        path: "/v1/profile",
        sub: "trav-empty-jwt",
        groups: [],
        body: {
          displayName: "Dev",
          role: "traveler",
          homeCity: "Pune",
          homeRegionCode: "IN-MH",
          preferredLanguage: "en-IN",
          onboardingCompleted: true,
        },
      })
    );

    const trip = createSampleManaliTrip();
    trip.id = "trip-privacy-probe";
    trip.members = [
      { name: "Dev", going: true, consent: true },
      { name: "Unconsented Friend", going: true, consent: false },
      { name: "Not Going Friend", going: false, consent: true },
    ];
    trip.tasks[0] = { ...trip.tasks[0], visible: false };
    trip.options[0].prices[0] = {
      ...trip.options[0].prices[0],
      link: "https://private-booking.example/secret",
    };

    const createRes = (await tripsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/trips",
        sub: "trav-empty-jwt",
        groups: [],
        body: trip,
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(createRes.statusCode).toBe(201);

    await repo.putCircleConnection({
      email: await saveVerifiedParent(repo,"parent-empty-jwt"), ownerSub: "trav-empty-jwt", contactSub: "parent-empty-jwt", connectionId: "mum",
      displayName: "Mum", relation: "parent", role: "parent", status: "active",
      createdAt: new Date().toISOString(),
    });
    const pubRes = (await familyHandler(
      mockEvent({
        method: "POST",
        path: `/v1/trips/${trip.id}/versions`,
        pathParameters: { tripId: trip.id },
        sub: "trav-empty-jwt",
        groups: [],
        body: {
          recipient: "Mum",
          recipientSub: "parent-empty-jwt",
          expectedRevision: 1,
          names: true,
          costs: false,
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(pubRes.statusCode).toBe(201);

    await profileHandler(
      mockEvent({
        method: "PUT",
        path: "/v1/profile",
        sub: "parent-empty-jwt",
        groups: [],
        body: {
          displayName: "Mum",
          role: "parent",
          homeCity: "Delhi",
          preferredLanguage: "hi-IN",
          onboardingCompleted: true,
        },
      })
    );

    const inboxRes = (await familyHandler(
      mockEvent({
        method: "GET",
        path: "/v1/family/trips",
        sub: "parent-empty-jwt",
        groups: [],
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(inboxRes.statusCode).toBe(200);
    expect(JSON.parse(inboxRes.body!).proposals).toHaveLength(1);

    const viewRes = (await familyHandler(
      mockEvent({
        method: "GET",
        path: `/v1/trips/${trip.id}/versions/1`,
        pathParameters: { tripId: trip.id, versionNumber: "1" },
        sub: "parent-empty-jwt",
        groups: [],
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(viewRes.statusCode).toBe(200);
    expect(viewRes.body).not.toContain("Unconsented Friend");
    expect(viewRes.body).not.toContain("Not Going Friend");
    expect(viewRes.body).not.toContain("private-booking.example");

    const projected = JSON.parse(viewRes.body!).version.trip;
    expect(projected.options).toHaveLength(1);
    expect(projected.options[0].prices).toEqual([]);
    expect(projected.budget).toBe(0);
    expect(projected.checkIns).toEqual([]);
    expect(projected.members.map((m: { name: string }) => m.name)).toEqual(["Dev", "Traveler 2"]);
    expect(projected.tasks.some((t: { id: string }) => t.id === trip.tasks[0].id)).toBe(false);

    // Parent access does not prevent this account from creating a separate trip.
    const parentTripAttempt = (await tripsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/trips",
        sub: "parent-empty-jwt",
        groups: [],
        body: { ...trip, id: "trip-parent-created" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(parentTripAttempt.statusCode).toBe(201);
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
