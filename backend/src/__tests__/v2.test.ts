import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { describe, expect, it, vi } from "vitest";
import {
  ApiErrorEnvelopeSchema,
  createSampleManaliTrip,
  getRegionByCode,
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_SOCIAL_UPLOAD_BYTES,
  PlaceSearchResponseSchema,
  PresignMediaResponseSchema,
  UpcomingEventsResponseSchema,
} from "@jaaukya/shared";
import { createCommunityHandler } from "../handlers/community.js";
import { createFamilyHandler } from "../handlers/family.js";
import { createMediaHandler } from "../handlers/media.js";
import { createProfileHandler, type CognitoGroupSyncPort } from "../handlers/profile.js";
import { createSearchHandler } from "../handlers/search.js";
import { createSpotsHandler } from "../handlers/spots.js";
import { createTripsHandler } from "../handlers/trips.js";
import { createUpdatesHandler } from "../handlers/updates.js";
import { DynamoTripRepository } from "../lib/dynamo.js";
import { AwsAiSynthesisService, buildDeterministicOverview } from "../services/ai-synthesis.js";
import { AwsLocationPlacesService } from "../services/location.js";
import {
  AwsMediaStorageService,
  createPresignedUpload,
  type MediaStoragePort,
} from "../services/media.js";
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
  emailVerified?: boolean | string;
  pathParameters?: Record<string, string>;
  queryStringParameters?: Record<string, string>;
  body?: unknown;
  rawBody?: string;
  omitJwt?: boolean;
}): APIGatewayProxyEventV2 {
  const body =
    opts.rawBody !== undefined
      ? opts.rawBody
      : opts.body !== undefined
        ? JSON.stringify(opts.body)
        : undefined;
  return {
    version: "2.0",
    routeKey: `${opts.method} ${opts.path}`,
    rawPath: opts.path,
    rawQueryString: "",
    headers: {},
    pathParameters: opts.pathParameters,
    queryStringParameters: opts.queryStringParameters,
    body,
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
      requestId: "req-v2-test",
      routeKey: `${opts.method} ${opts.path}`,
      stage: "$default",
      time: "19/Dec/2026:12:00:00 +0000",
      timeEpoch: Date.now(),
      authorizer: opts.omitJwt
        ? undefined
        : {
            jwt: {
              claims: {
                sub: opts.sub ?? "user-1",
                email: opts.email ?? `${opts.sub ?? "user-1"}@example.com`,
                email_verified: opts.emailVerified ?? true,
                name: opts.name ?? opts.sub ?? "User One",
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

describe("Jaau Kya? v2 Backend Services & Lambdas", () => {
  it("always emits ApiErrorEnvelopeSchema with calm consumerMessage", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const spotsHandler = createSpotsHandler(repo);

    // 401 unauthorized
    const unauth = (await spotsHandler(
      mockEvent({ method: "GET", path: "/v1/regions", omitJwt: true })
    )) as APIGatewayProxyStructuredResultV2;
    expect(unauth.statusCode).toBe(401);
    const unauthEnv = ApiErrorEnvelopeSchema.parse(JSON.parse(unauth.body!));
    expect(unauthEnv.error.consumerMessage).not.toMatch(/aws|cognito|jwt|dynamo/i);

    // 400 INVALID_REGION
    const badRegion = (await spotsHandler(
      mockEvent({
        method: "GET",
        path: "/v1/regions/IN-ZZ/spots",
        pathParameters: { regionCode: "IN-ZZ" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(badRegion.statusCode).toBe(400);
    const regionEnv = ApiErrorEnvelopeSchema.parse(JSON.parse(badRegion.body!));
    expect(regionEnv.error.code).toBe("INVALID_REGION");
    expect(regionEnv.error.consumerMessage).toBe("Selected region was not found.");

    // 500 unexpected server error
    const brokenRepo = {
      ...repo,
      listRegionSpots: async () => {
        throw new Error("Simulated DynamoDB crash");
      },
    };
    const brokenSpots = createSpotsHandler(brokenRepo as never);
    const err500 = (await brokenSpots(
      mockEvent({
        method: "GET",
        path: "/v1/regions/IN-HP/spots",
        pathParameters: { regionCode: "IN-HP" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(err500.statusCode).toBe(500);
    const env500 = ApiErrorEnvelopeSchema.parse(JSON.parse(err500.body!));
    expect(env500.error.consumerMessage).not.toMatch(/dynamo|aws|crash/i);
  });

  it("indexes a mobile only after Cognito verifies it for the signed-in account", async () => {
    const prevFlag = process.env.ENABLE_MOBILE_OTP;
    delete process.env.ENABLE_MOBILE_OTP;
    const repo = new InMemoryJaauKyaRepository();
    let phone = "";
    let verified = false;
    let identity = "someone-else";
    const send = vi.fn(async (command: { constructor: { name: string } }) => {
      switch (command.constructor.name) {
        case "GetUserCommand":
          return { UserAttributes: [
            { Name: "sub", Value: identity },
            { Name: "phone_number", Value: phone },
            { Name: "phone_number_verified", Value: String(verified) },
          ] };
        case "UpdateUserAttributesCommand": phone = "+919876543210"; return {};
        case "VerifyUserAttributeCommand": verified = true; return {};
        default: throw new Error("Unexpected Cognito command");
      }
    });
    const handler = createProfileHandler(repo, { syncUserRoleGroup: async () => {} },
      { send } as unknown as NonNullable<Parameters<typeof createProfileHandler>[2]>);
    await handler(mockEvent({
      method: "PUT", path: "/v1/profile", sub: "traveler",
      body: { displayName: "Traveler", phoneHash: "e".repeat(64), mobileVerified: true },
    }));
    expect((await repo.getProfile("traveler"))?.mobileVerified).toBe(false);
    expect((await repo.getProfile("traveler"))?.phoneHash).toBeUndefined();
    const mobile = (code?: string) => handler(mockEvent({
      method: "POST", path: "/v1/profile/mobile", sub: "traveler",
      body: { phone: "9876543210", accessToken: "token", code },
    }));
    expect(await mobile()).toMatchObject({ statusCode: 503 });
    process.env.ENABLE_MOBILE_OTP = "true";
    try {
      expect(await mobile()).toMatchObject({ statusCode: 403 });
      expect(phone).toBe("");
      identity = "traveler";
      expect(await mobile()).toMatchObject({ statusCode: 200, body: '{"verified":false}' });
      expect((await repo.getProfile("traveler"))?.phoneHash).toBeUndefined();
      expect(await mobile("123456")).toMatchObject({ statusCode: 200, body: '{"verified":true}' });
      expect(await repo.getProfile("traveler")).toMatchObject({ mobileVerified: true, phoneHash: expect.stringMatching(/^[a-f0-9]{64}$/) });
    } finally {
      if (prevFlag === undefined) delete process.env.ENABLE_MOBILE_OTP;
      else process.env.ENABLE_MOBILE_OTP = prevFlag;
    }
  });

  it("uses the verified identity for circle discovery and ignores editable emails", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const profile = createProfileHandler(repo, { syncUserRoleGroup: async () => {} });
    const save = (email: string, emailVerified: boolean | string) => profile(mockEvent({
      method: "PUT", path: "/v1/profile", sub: "friend", email, emailVerified,
      body: { displayName: "Friend", email: "unrelated@example.com", role: "traveler" },
    }));
    const connect = async (email: string) => {
      const response = await profile(mockEvent({
        method: "POST", path: "/v1/circle", sub: "organiser",
        body: { displayName: "Friend", email },
      })) as APIGatewayProxyStructuredResultV2;
      expect(response.statusCode).toBe(201);
      return JSON.parse(response.body!).connection;
    };

    await save("Friend@example.com", "true");
    expect((await repo.getProfile("friend"))?.email).toBe("friend@example.com");
    expect((await connect("unrelated@example.com")).contactSub).toBeUndefined();
    expect((await connect("friend@example.com")).contactSub).toBeUndefined();
    await repo.putCircleConnection({ownerSub:"organiser",contactSub:"friend",connectionId:"legacy",displayName:"Friend",
      email:"friend@example.com",relation:"friend",role:"traveler",status:"active",createdAt:"today"});

    await save("new@example.com", true);
    expect((await connect("friend@example.com")).contactSub).toBeUndefined();
    const contacts = await profile(mockEvent({
      method: "GET", path: "/v1/circle", sub: "organiser",
    })) as APIGatewayProxyStructuredResultV2;
    expect(JSON.parse(contacts.body!).connections).not.toContainEqual(
      expect.objectContaining({ contactSub: "friend" })
    );

    await save("new@example.com", "false");
    expect((await repo.getProfile("friend"))?.email).toBe("");
    expect((await connect("new@example.com")).contactSub).toBeUndefined();
  });

  it("supports profile role fallback on v1 routes, Cognito group sync, and unlinked email contacts", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const synced: Array<{ username: string; role: string }> = [];
    const groupSync: CognitoGroupSyncPort = {
      syncUserRoleGroup: async (input) => {
        synced.push(input);
      },
    };

    const profileHandler = createProfileHandler(repo, groupSync);
    const tripsHandler = createTripsHandler(repo);
    const familyHandler = createFamilyHandler(repo, {
      publishFamilyEvent: async () => {},
    });

    // Self-registered traveler with empty cognito:groups completes onboarding
    const getInit = (await profileHandler(
      mockEvent({ method: "GET", path: "/v1/profile", sub: "self-user-1", groups: [] })
    )) as APIGatewayProxyStructuredResultV2;
    expect(getInit.statusCode).toBe(200);
    expect(JSON.parse(getInit.body!).profile.onboardingCompleted).toBe(false);

    const putTraveler = (await profileHandler(
      mockEvent({
        method: "PUT",
        path: "/v1/profile",
        sub: "self-user-1",
        groups: [],
        email: "Aanya.Sharma@Example.com",
        body: {
          displayName: "Aanya Sharma",
          role: "traveler",
          homeCity: "Delhi",
          homeRegionCode: "IN-DL",
          preferredLanguage: "hinglish",
          onboardingCompleted: true,
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(putTraveler.statusCode).toBe(200);
    expect(synced).toEqual([{ username: "self-user-1", role: "traveler" }]);

    // Now v1 trips route allows self-registered user without waiting for JWT refresh
    const manali = createSampleManaliTrip();
    const createRes = (await tripsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/trips",
        sub: "self-user-1",
        groups: [],
        body: manali,
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(createRes.statusCode).toBe(201);

    // Register a parent user so circle email resolution finds contactSub
    await profileHandler(
      mockEvent({
        method: "PUT",
        path: "/v1/profile",
        sub: "parent-sub-99",
        groups: [],
        email: "mum.sharma@example.com",
        body: {
          displayName: "Kavita Sharma",
          role: "parent",
          homeCity: "Delhi",
          preferredLanguage: "hi-IN",
          onboardingCompleted: true,
        },
      })
    );

    const addMatchedRes = (await profileHandler(
      mockEvent({
        method: "POST",
        path: "/v1/circle",
        sub: "self-user-1",
        body: {
          displayName: "Mum",
          email: "MUM.SHARMA@example.com",
          relation: "parent",
          role: "parent",
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(addMatchedRes.statusCode).toBe(201);
    const matchedConn = JSON.parse(addMatchedRes.body!).connection;
    expect(matchedConn.contactSub).toBeUndefined();
    expect(matchedConn.status).toBe("invited");

    const addInvitedRes = (await profileHandler(
      mockEvent({
        method: "POST",
        path: "/v1/circle",
        sub: "self-user-1",
        body: {
          displayName: "Riya",
          email: "riya@example.com",
          relation: "friend",
          role: "traveler",
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(addInvitedRes.statusCode).toBe(201);
    const invitedConn = JSON.parse(addInvitedRes.body!).connection;
    expect(invitedConn.contactSub).toBeUndefined();
    expect(invitedConn.status).toBe("invited");

    const label = async (sub: string, relation: string) => await profileHandler(mockEvent({
      method: "POST", path: "/v1/circle/" + invitedConn.connectionId, sub,
      pathParameters: { connectionId: invitedConn.connectionId }, body: { relation, closeFriend: true },
    })) as APIGatewayProxyStructuredResultV2;
    expect((await label("other", "friend")).statusCode).toBe(404);
    expect(JSON.parse((await label("self-user-1", "friend")).body!).connection.closeFriend).toBe(true);
    expect(JSON.parse((await label("self-user-1", "sibling")).body!).connection.closeFriend).toBe(false);
    expect((await label("self-user-1", "admin")).statusCode).toBe(400);

    // Delete circle connection
    const delRes = (await profileHandler(
      mockEvent({
        method: "DELETE",
        path: `/v1/circle/${invitedConn.connectionId}`,
        sub: "self-user-1",
        pathParameters: { connectionId: invitedConn.connectionId },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(delRes.statusCode).toBe(200);

    // Parent role switch does not remove traveler grants or prevent a second trip.
    await profileHandler(
      mockEvent({
        method: "PUT",
        path: "/v1/profile",
        sub: "self-user-1",
        groups: ["traveler"], // stale JWT still says traveler
        body: {
          displayName: "Aanya Sharma",
          role: "parent",
          homeCity: "Delhi",
          preferredLanguage: "en-IN",
          onboardingCompleted: true,
        },
      })
    );
    const blockedTrip = (await tripsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/trips",
        sub: "self-user-1",
        groups: ["traveler"],
        body: { ...manali, id: "trip-parent-role" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(blockedTrip.statusCode).toBe(201);

    const familyInbox = (await familyHandler(
      mockEvent({
        method: "GET",
        path: "/v1/family/trips",
        sub: "self-user-1",
        groups: [],
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(familyInbox.statusCode).toBe(200);
  });

  it("moderates content via Comprehend DetectPiiEntities + Bedrock Converse + deterministic fallback (never DetectToxicContent)", async () => {
    const comprehendSend = vi.fn().mockResolvedValue({ Entities: [] });
    const bedrockSend = vi.fn().mockResolvedValue({
      output: {
        message: {
          content: [
            {
              toolUse: {
                name: "submit_moderation_verdict",
                input: { status: "APPROVED" },
              },
            },
          ],
        },
      },
    });

    const moderation = new AwsModerationService(
      "amazon.nova-lite-v1:0",
      { send: bedrockSend },
      { send: comprehendSend }
    );

    // 1. Clean text passes
    const clean = await moderation.moderateContent({
      text: "Great morning chai near Mall Road in Manali.",
      context: "thread",
    });
    expect(clean.status).toBe("APPROVED");
    expect(clean.provider).toBe("bedrock");
    expect(comprehendSend).toHaveBeenCalledTimes(1);
    const sentCmd = comprehendSend.mock.calls[0][0];
    expect(sentCmd.constructor.name).toBe("DetectPiiEntitiesCommand");

    // 2. Comprehend PII detection allows generic public ADDRESS landmarks (e.g. "Manu Temple road")
    // while still blocking sensitive personal identifiers (PHONE, EMAIL, IN_AADHAAR)
    comprehendSend.mockResolvedValueOnce({
      Entities: [{ Type: "ADDRESS", Score: 0.99, BeginOffset: 44, EndOffset: 60 }],
    });
    const publicLandmarkAllowed = await moderation.moderateContent({
      text: "Old Manali morning walks: Early walks along Manu Temple road are peaceful before shops open.",
      context: "thread",
    });
    expect(publicLandmarkAllowed.status).toBe("APPROVED");

    const repoForMod = new InMemoryJaauKyaRepository();
    const communityModHandler = createCommunityHandler(repoForMod, moderation, new MockMediaStorage());
    comprehendSend.mockResolvedValueOnce({
      Entities: [{ Type: "ADDRESS", Score: 0.99, BeginOffset: 44, EndOffset: 60 }],
    });
    const allowedThreadRes = (await communityModHandler(
      mockEvent({
        method: "POST",
        path: "/v1/regions/IN-HP/threads",
        pathParameters: { regionCode: "IN-HP" },
        body: {
          regionCode: "IN-HP",
          title: "Old Manali morning walks",
          body: "Early walks along Manu Temple road are peaceful before shops open.",
          postType: "tip",
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(allowedThreadRes.statusCode).toBe(201);

    for (const piiType of ["PHONE", "IN_AADHAAR", "EMAIL"] as const) {
      comprehendSend.mockResolvedValueOnce({
        Entities: [{ Type: piiType, Score: 0.96, BeginOffset: 0, EndOffset: 14 }],
      });
      const rejectedPiiRes = (await communityModHandler(
        mockEvent({
          method: "POST",
          path: "/v1/regions/IN-HP/threads",
          pathParameters: { regionCode: "IN-HP" },
          body: {
            regionCode: "IN-HP",
            title: "Contact info",
            body: "Reach out directly using the attached private detail.",
            postType: "discussion",
          },
        })
      )) as APIGatewayProxyStructuredResultV2;
      expect(rejectedPiiRes.statusCode).toBe(422);
      const errBody = ApiErrorEnvelopeSchema.parse(JSON.parse(rejectedPiiRes.body!));
      expect(errBody.error.code).toBe("MODERATION_REJECTED");
    }

    // 3. Weather / safety commitment blocked deterministically before AWS calls
    const weatherBlocked = await moderation.moderateContent({
      text: "Zero chance of rain tomorrow, 100% safe road guaranteed!",
      context: "thread",
    });
    expect(weatherBlocked.status).toBe("REJECTED");
    expect(weatherBlocked.reasonCode).toBe("UNRELIABLE_COMMITMENT");
    expect(weatherBlocked.provider).toBe("deterministic-guard");

    // 4. Bedrock rejection returns 422 in handler
    bedrockSend.mockResolvedValueOnce({
      output: {
        message: {
          content: [
            {
              toolUse: {
                name: "submit_moderation_verdict",
                input: {
                  status: "REJECTED",
                  reasonCode: "HARASSMENT",
                  consumerMessage: "Please keep comments respectful.",
                },
              },
            },
          ],
        },
      },
    });
    const repo = new InMemoryJaauKyaRepository();
    const communityHandler = createCommunityHandler(repo, moderation, new MockMediaStorage());
    const rejectedRes = (await communityHandler(
      mockEvent({
        method: "POST",
        path: "/v1/regions/IN-HP/threads",
        pathParameters: { regionCode: "IN-HP" },
        body: {
          regionCode: "IN-HP",
          title: "Subtle rude post",
          body: "Subtle personal attack that needs semantic moderation.",
          postType: "discussion",
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(rejectedRes.statusCode).toBe(422);
    const errEnv = ApiErrorEnvelopeSchema.parse(JSON.parse(rejectedRes.body!));
    expect(errEnv.error.consumerMessage).toBe("Please keep comments respectful.");

    // 5. Provider failures fail closed so handlers retain submissions as pending.
    comprehendSend.mockRejectedValueOnce(new Error("AccessDeniedException"));
    await expect(moderation.moderateContent({
      text: "Visit Hidimba Temple early morning for peaceful cedar views.",
      context: "spot",
    })).rejects.toMatchObject({ name: "ModerationUnavailableError", provider: "comprehend" });
  });

  it("discovers places via @aws-sdk/client-geo-places and degrades cleanly on failure", async () => {
    const send = vi.fn().mockResolvedValue({
      ResultItems: [
        {
          PlaceId: "gp-123-manali",
          PlaceType: "PointOfInterest",
          Title: "Johnson's Cafe & Hotel",
          Position: [77.1887, 32.2432],
          Address: {
            Label: "Circuit House Road, Manali, Himachal Pradesh 175131",
            Locality: "Manali",
            Region: { Code: "HP", Name: "Himachal Pradesh" },
          },
          Categories: [{ Id: "cafe", Name: "Cafe" }],
        },
      ],
    });
    const service = new AwsLocationPlacesService({ send });

    const places = await service.searchPlaces({
      query: "cafes",
      regionCode: "IN-HP",
      limit: 5,
    });
    expect(places).toHaveLength(1);
    expect(places[0].source).toBe("amazon-location");
    expect(places[0].regionCode).toBe("IN-HP");
    expect(places[0].category).toBe("cafe");
    expect(places[0].externalPlaceId).toBe("gp-123-manali");
    const cmdInput = send.mock.calls[0][0].input;
    expect(cmdInput.Filter).toEqual({ IncludeCountries: ["IND"] });
    expect(cmdInput.BiasPosition).toHaveLength(2);

    // Transient error returns []
    send.mockRejectedValueOnce(new Error("ServiceUnavailable"));
    const emptyOnError = await service.searchPlaces({ query: "cafes", regionCode: "IN-HP" });
    expect(emptyOnError).toEqual([]);
  });

  it("presigns media uploads (<= 5MB, valid MIME), validates mediaIds, and re-signs photoUrls on read", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const storage = new MockMediaStorage();
    const mediaHandler = createMediaHandler(repo, storage);
    const spotsHandler = createSpotsHandler(
      repo,
      new AwsModerationService("amazon.nova-lite-v1:0", {
        send: vi.fn().mockRejectedValue(new Error("offline")),
      }, null),
      new AwsLocationPlacesService(null, false),
      storage
    );

    // Rejects invalid MIME
    const badMime = (await mediaHandler(
      mockEvent({
        method: "POST",
        path: "/v1/media/presign",
        sub: "aanya-1",
        body: {
          scope: "spot",
          targetId: "IN-HP",
          contentType: "image/svg+xml",
          fileSizeBytes: 2048,
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(badMime.statusCode).toBe(400);
    expect(JSON.parse(badMime.body!).error.code).toBe("INVALID_MEDIA_TYPE");

    // Rejects > 5MB
    const tooLarge = (await mediaHandler(
      mockEvent({
        method: "POST",
        path: "/v1/media/presign",
        sub: "aanya-1",
        body: {
          scope: "spot",
          targetId: "IN-HP",
          contentType: "image/jpeg",
          fileSizeBytes: MAX_IMAGE_UPLOAD_BYTES + 1,
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(tooLarge.statusCode).toBe(400);
    expect(JSON.parse(tooLarge.body!).error.code).toBe("FILE_TOO_LARGE");

    // Valid presign
    const okPresign = (await mediaHandler(
      mockEvent({
        method: "POST",
        path: "/v1/media/presign",
        sub: "aanya-1",
        body: {
          scope: "spot",
          targetId: "IN-HP",
          contentType: "image/webp",
          fileSizeBytes: 120_000,
          fileName: "old-manali.webp",
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(okPresign.statusCode).toBe(200);
    const presigned = PresignMediaResponseSchema.parse(JSON.parse(okPresign.body!));
    expect(presigned.uploadUrl).toContain("ct=image%2Fwebp");

    // GET /v1/media/{mediaId} re-signs URL (and ?redirect=true returns 302)
    const getMedia = (await mediaHandler(
      mockEvent({
        method: "GET",
        path: `/v1/media/${presigned.mediaId}`,
        pathParameters: { mediaId: presigned.mediaId },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(getMedia.statusCode).toBe(200);
    expect(JSON.parse(getMedia.body!).url).toContain("sig=fresh");

    const redirectMedia = (await mediaHandler(
      mockEvent({
        method: "GET",
        path: `/v1/media/${presigned.mediaId}`,
        pathParameters: { mediaId: presigned.mediaId },
        queryStringParameters: { redirect: "true" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(redirectMedia.statusCode).toBe(302);
    expect(redirectMedia.headers?.location).toContain("sig=fresh");

    // Reject unknown mediaId when creating spot
    const badRef = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/regions/IN-HP/spots",
        pathParameters: { regionCode: "IN-HP" },
        sub: "aanya-1",
        body: {
          regionCode: "IN-HP",
          name: "Cafe 1947",
          category: "cafe",
          city: "Manali",
          summary: "Riverside cafe in Old Manali.",
          mediaIds: ["med-does-not-exist"],
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(badRef.statusCode).toBe(400);
    expect(JSON.parse(badRef.body!).error.code).toBe("INVALID_MEDIA_REFERENCE");

    // Create spot with valid mediaId -> stored spot has mediaIds, read hydrates fresh photoUrls
    const createdSpotRes = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/regions/IN-HP/spots",
        pathParameters: { regionCode: "IN-HP" },
        sub: "aanya-1",
        body: {
          regionCode: "IN-HP",
          name: "Cafe 1947",
          category: "cafe",
          city: "Manali",
          summary: "Riverside cafe in Old Manali.",
          mediaIds: [presigned.mediaId],
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(createdSpotRes.statusCode).toBe(201);
    const createdSpot = JSON.parse(createdSpotRes.body!).spot;
    expect(createdSpot.mediaIds).toEqual([presigned.mediaId]);
    expect(createdSpot.photoUrls).toHaveLength(1);
    expect(createdSpot.photoUrls[0]).toContain("sig=fresh");
    // Stored record in repo does not persist expiring photoUrls
    const rawStored = await repo.getSpot(createdSpot.id);
    expect(rawStored?.photoUrls).toEqual([]);
  });

  it("materializes seeded & Location spots on first rating/highlight and performs idempotent re-rating", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const spotsHandler = createSpotsHandler(
      repo,
      new AwsModerationService("amazon.nova-lite-v1:0", {
        send: vi.fn().mockRejectedValue(new Error("offline")),
      }, null),
      new AwsLocationPlacesService({
        send: vi.fn().mockResolvedValue({
          ResultItems: [
            {
              PlaceId: "gp-shimla-1",
              PlaceType: "PointOfInterest",
              Title: "Jakhoo Ropeway Station",
              Position: [77.184, 31.101],
              Address: { Label: "Jakhoo Hill, Shimla", Locality: "Shimla" },
              Categories: [{ Id: "nature", Name: "Viewpoint" }],
            },
          ],
        }),
      }),
      new MockMediaStorage()
    );

    // 36 regions returned
    const regionsRes = (await spotsHandler(
      mockEvent({ method: "GET", path: "/v1/regions" })
    )) as APIGatewayProxyStructuredResultV2;
    expect(regionsRes.statusCode).toBe(200);
    expect(JSON.parse(regionsRes.body!).regions).toHaveLength(36);

    // Curated starter spot begins with honest zero counts: ratingSum=0, ratingCount=0, highlightCount=0
    const rate1 = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/spots/spot-ap-araku-coffee/rate",
        pathParameters: { spotId: "spot-ap-araku-coffee" },
        sub: "user-a",
        body: { rating: 5 },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(rate1.statusCode).toBe(200);
    const s1 = JSON.parse(rate1.body!).spot;
    expect(s1.ratingSum).toBe(5);
    expect(s1.ratingCount).toBe(1);

    // Same user re-rates from 5 -> 3: ratingCount stays 1, ratingSum becomes 3
    const rate2 = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/spots/spot-ap-araku-coffee/rate",
        pathParameters: { spotId: "spot-ap-araku-coffee" },
        sub: "user-a",
        body: { rating: 3 },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(rate2.statusCode).toBe(200);
    const s2 = JSON.parse(rate2.body!).spot;
    expect(s2.ratingSum).toBe(3);
    expect(s2.ratingCount).toBe(1);
    expect(s2.averageRating).toBe(3);

    // Toggle highlight ON then OFF on seeded spot (0 -> 1 -> 0)
    const hlOn = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/spots/spot-ap-araku-coffee/highlight",
        pathParameters: { spotId: "spot-ap-araku-coffee" },
        sub: "user-a",
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(hlOn.statusCode).toBe(200);
    expect(JSON.parse(hlOn.body!).highlighted).toBe(true);
    expect(JSON.parse(hlOn.body!).spot.highlightCount).toBe(1);

    const hlOff = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/spots/spot-ap-araku-coffee/highlight",
        pathParameters: { spotId: "spot-ap-araku-coffee" },
        sub: "user-a",
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(hlOff.statusCode).toBe(200);
    expect(JSON.parse(hlOff.body!).highlighted).toBe(false);
    expect(JSON.parse(hlOff.body!).spot.highlightCount).toBe(0);

    // Discovered Location spot materializes on first highlight without 404
    const discoverRes = (await spotsHandler(
      mockEvent({
        method: "GET",
        path: "/v1/regions/IN-HP/spots",
        pathParameters: { regionCode: "IN-HP" },
        queryStringParameters: { discover: "true" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    const discoveredSpot = JSON.parse(discoverRes.body!).spots.find(
      (s: { source: string }) => s.source === "amazon-location"
    );
    expect(discoveredSpot).toBeDefined();

    const rateLoc = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: `/v1/spots/${discoveredSpot.id}/rate`,
        pathParameters: { spotId: discoveredSpot.id },
        sub: "user-b",
        body: { rating: 4, spot: discoveredSpot },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(rateLoc.statusCode).toBe(200);
    expect(JSON.parse(rateLoc.body!).spot.ratingCount).toBe(1);
    expect(JSON.parse(rateLoc.body!).spot.ratingSum).toBe(4);
  });

  it("merges curated starter threads with user posts and materializes starter threads on comment", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const moderation = new AwsModerationService(
      "amazon.nova-lite-v1:0",
      { send: vi.fn().mockRejectedValue(new Error("offline")) },
      null
    );
    const communityHandler = createCommunityHandler(repo, moderation, new MockMediaStorage());

    // Invalid region rejected
    const badRegion = (await communityHandler(
      mockEvent({
        method: "GET",
        path: "/v1/regions/INVALID/threads",
        pathParameters: { regionCode: "INVALID" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(badRegion.statusCode).toBe(400);

    // Comment on seeded starter thread thread-ap-1 materializes it and increments commentCount
    const cmtRes = (await communityHandler(
      mockEvent({
        method: "POST",
        path: "/v1/threads/thread-ap-1/comments",
        pathParameters: { threadId: "thread-ap-1" },
        sub: "parent-1",
        groups: ["parent"],
        name: "Kavita",
        body: { body: "Very helpful train timing tip, thank you!" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(cmtRes.statusCode).toBe(201);
    const cmtBody = JSON.parse(cmtRes.body!);
    expect(cmtBody.comment.authorType).toBe("parent");
    expect(cmtBody.comment.moderationStatus).toBe("pending");
    expect(cmtBody.thread.commentCount).toBe(0);

    // List threads for IN-AP reflects updated commentCount and curated starter flags
    const listThreads = (await communityHandler(
      mockEvent({
        method: "GET",
        path: "/v1/regions/IN-AP/threads",
        pathParameters: { regionCode: "IN-AP" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(listThreads.statusCode).toBe(200);
    const threads = JSON.parse(listThreads.body!).threads;
    const starter = threads.find((t: { id: string }) => t.id === "thread-ap-1");
    expect(starter.isCuratedStarter).toBe(true);
    expect(starter.authorType).toBe("curated_starter");
    expect(starter.commentCount).toBe(0);
    const publicComments = (await communityHandler(
      mockEvent({
        method: "GET",
        path: "/v1/threads/thread-ap-1/comments",
        pathParameters: { threadId: "thread-ap-1" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(JSON.parse(publicComments.body!).comments).toEqual([]);
  });

  it("handles SEARCH_API_KEY missing vs configured gracefully and synthesizes places & events", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const location = new AwsLocationPlacesService({
      send: vi.fn().mockResolvedValue({
        ResultItems: [
          {
            PlaceId: "gp-jaipur-1",
            PlaceType: "PointOfInterest",
            Title: "Tapri Central Cafe",
            Position: [75.805, 26.902],
            Address: { Label: "C Scheme, Jaipur", Locality: "Jaipur" },
            Categories: [{ Id: "cafe", Name: "Cafe" }],
          },
        ],
      }),
    });

    // 1. Missing SEARCH_API_KEY: immediate graceful fallback, never throws
    const unconfiguredSearch = new ConfigurableWebSearchService("", "tavily", vi.fn());
    const offlineBedrock = new AwsAiSynthesisService("amazon.nova-lite-v1:0", null);
    const searchHandlerNoKey = createSearchHandler(
      repo,
      location,
      unconfiguredSearch,
      offlineBedrock,
      new MockMediaStorage()
    );

    const placesNoKey = (await searchHandlerNoKey(
      mockEvent({
        method: "POST",
        path: "/v1/search/places",
        body: { query: "cafe", regionCode: "IN-RJ" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(placesNoKey.statusCode).toBe(200);
    const placesData = PlaceSearchResponseSchema.parse(JSON.parse(placesNoKey.body!));
    expect(placesData.sourcesUsed.webSearch).toBe(false);
    expect(placesData.sourcesUsed.locationPlaces).toBe(true);
    expect(placesData.searchNotice).toBeTruthy();
    expect(placesData.searchNotice).not.toMatch(/SEARCH_API_KEY|AWS|Tavily/i);

    const eventsNoKey = (await searchHandlerNoKey(
      mockEvent({
        method: "GET",
        path: "/v1/events",
        queryStringParameters: { regionCode: "IN-RJ" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(eventsNoKey.statusCode).toBe(200);
    const eventsData = UpcomingEventsResponseSchema.parse(JSON.parse(eventsNoKey.body!));
    expect(eventsData.externalSearchConfigured).toBe(false);
    expect(eventsData.events.length).toBeGreaterThan(0);
    expect(eventsData.notice).toBeTruthy();

    // 2. Invalid region on /v1/events returns 400 INVALID_REGION
    const badEventsRegion = (await searchHandlerNoKey(
      mockEvent({
        method: "GET",
        path: "/v1/events",
        queryStringParameters: { regionCode: "IN-XX" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(badEventsRegion.statusCode).toBe(400);

    // 3. Configured SEARCH_API_KEY (Tavily) + Bedrock synthesis
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            title: "Jaipur Literature Festival Seasonal Schedule",
            content: "Annual winter gathering of authors and music in Jaipur.",
            url: "https://example.org/jlf",
          },
        ],
      }),
    });
    const configuredSearch = new ConfigurableWebSearchService("tvly-test-key", "tavily", mockFetch as never);
    const workingBedrock = new AwsAiSynthesisService("amazon.nova-lite-v1:0", {
      send: vi.fn().mockResolvedValue({
        output: {
          message: {
            content: [
              {
                text: "Jaipur hosts cultural winter gatherings alongside cozy C Scheme cafes during Oct–Mar.",
              },
            ],
          },
        },
      }),
    });
    const searchHandlerLive = createSearchHandler(
      repo,
      location,
      configuredSearch,
      workingBedrock,
      new MockMediaStorage()
    );

    const eventsLive = (await searchHandlerLive(
      mockEvent({
        method: "GET",
        path: "/v1/events",
        queryStringParameters: { regionCode: "IN-RJ", query: "literature" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(eventsLive.statusCode).toBe(200);
    const liveData = UpcomingEventsResponseSchema.parse(JSON.parse(eventsLive.body!));
    expect(liveData.externalSearchConfigured).toBe(true);
    expect(liveData.events.some((e) => e.sourceType === "web_search")).toBe(true);
    expect(liveData.aiOverview).toContain("Jaipur");

    // 4. Serper & Brave providers + timeout/error resilience + AI synthesis weather/safety guard
    const serperSearch = new ConfigurableWebSearchService(
      "serper-key",
      "serper",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          organic: [{ title: "Hornbill Festival", snippet: "Cultural week in Nagaland", link: "https://example.org/hb" }],
        }),
      }) as never
    );
    const serperRes = await serperSearch.searchWeb({ query: "Hornbill Nagaland" });
    expect(serperRes.configured).toBe(true);
    expect(serperRes.results[0].title).toBe("Hornbill Festival");

    const braveSearch = new ConfigurableWebSearchService(
      "brave-key",
      "brave",
      vi.fn().mockRejectedValue(new Error("Network error")) as never
    );
    const braveErr = await braveSearch.searchWeb({ query: "Kerala backwaters" });
    expect(braveErr).toEqual({ configured: true, results: [] });

    const unsafeBedrock = new AwsAiSynthesisService("amazon.nova-lite-v1:0", {
      send: vi.fn().mockResolvedValue({
        output: {
          message: {
            content: [{ text: "Weather forecast shows zero chance of rain and 100% safe road." }],
          },
        },
      }),
    });
    const sanitized = await unsafeBedrock.synthesizePlacesAndEvents({
      mode: "places",
      query: "cafes",
      spots: [],
      communityMentions: [],
      externalResults: [],
    });
    expect(sanitized.usedAi).toBe(false);
    expect(sanitized.aiOverview).not.toMatch(/weather forecast|100% safe/i);
  });

  it("constructs accurate DynamoDB single-table keys for profile EMAIL# GSI1 and spot rating transactions", async () => {
    const sentCommands: Array<{ name: string; input: Record<string, unknown> }> = [];
    const fakeDocClient = {
      send: vi.fn(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
        sentCommands.push({ name: cmd.constructor.name, input: cmd.input });
        if (cmd.constructor.name === "QueryCommand") {
          return {
            Items: [
              {
                spot: {
                  id: "spot-ap-araku-coffee",
                  regionCode: "IN-AP",
                  name: "Araku Tribal Coffee House",
                  category: "cafe",
                  city: "Araku Valley",
                  address: "Padmapuram Main Road",
                  summary: "Single-origin coffee.",
                  source: "curated",
                  averageRating: 4.6,
                  ratingCount: 10,
                  ratingSum: 46,
                  highlightCount: 34,
                  tags: ["coffee"],
                  mediaIds: [],
                  photoUrls: [],
                  isCuratedStarter: true,
                  createdAt: "2026-01-10T09:00:00.000Z",
                },
              },
            ],
          };
        }
        if (cmd.constructor.name === "GetCommand") {
          return { Item: undefined };
        }
        return {};
      }),
    };

    const ddbRepo = new DynamoTripRepository("JaauKyaTable", undefined, fakeDocClient as never);
    await ddbRepo.putProfile({
      userSub: "sub-123",
      displayName: "Aanya",
      email: "AANYA@Example.COM",
      role: "traveler",
      homeCity: "Pune",
      preferredLanguage: "en-IN",
      onboardingCompleted: true,
      updatedAt: "2026-12-19T12:00:00.000Z",
    });

    const putProfileCmd = sentCommands.find((c) => c.name === "PutCommand");
    expect(putProfileCmd?.input.Item).toMatchObject({
      PK: "USER#sub-123",
      SK: "PROFILE",
      GSI1PK: "EMAIL#aanya@example.com",
      GSI1SK: "PROFILE",
    });

    const rated = await ddbRepo.rateSpot({
      spotId: "spot-ap-araku-coffee",
      userSub: "sub-123",
      rating: 5,
    });
    expect(rated.ratingSum).toBe(51);
    expect(rated.ratingCount).toBe(11);
    const txCmd = sentCommands.find((c) => c.name === "TransactWriteCommand");
    expect(txCmd).toBeDefined();
  });

  it("supports DynamoDB profile role fallback on /v1/trips/{tripId}/updates", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const profileHandler = createProfileHandler(repo, { syncUserRoleGroup: async () => {} });
    const updatesHandler = createUpdatesHandler(
      repo,
      { scheduleCheckInReminder: async () => {} },
      { publishUpdate: async () => {} }
    );

    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, { tripId: trip.id, userSub: "self-traveler-1", role: "OWNER" });

    // The existing trip membership grant authorizes posting without a workspace role.
    const beforeOnboard = (await updatesHandler(
      mockEvent({
        method: "POST",
        path: `/v1/trips/${trip.id}/updates`,
        pathParameters: { tripId: trip.id },
        sub: "self-traveler-1",
        groups: [],
        body: { kind: "hotel_checkin", message: "Reached hotel safely." },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(beforeOnboard.statusCode).toBe(201);

    // Save traveler profile -> updates handler honors PROFILE.role with empty cognito:groups
    await profileHandler(
      mockEvent({
        method: "PUT",
        path: "/v1/profile",
        sub: "self-traveler-1",
        groups: [],
        body: {
          displayName: "Aanya",
          role: "traveler",
          homeCity: "Delhi",
          preferredLanguage: "en-IN",
          onboardingCompleted: true,
        },
      })
    );

    const afterOnboard = (await updatesHandler(
      mockEvent({
        method: "POST",
        path: `/v1/trips/${trip.id}/updates`,
        pathParameters: { tripId: trip.id },
        sub: "self-traveler-1",
        groups: [],
        body: { kind: "hotel_checkin", message: "Reached hotel!" },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(afterOnboard.statusCode).toBe(201);

    // Switching role to parent does not revoke this trip's member grant.
    await profileHandler(
      mockEvent({
        method: "PUT",
        path: "/v1/profile",
        sub: "self-traveler-1",
        groups: ["traveler"],
        body: {
          displayName: "Aanya",
          role: "parent",
          homeCity: "Delhi",
          preferredLanguage: "en-IN",
          onboardingCompleted: true,
        },
      })
    );
    const afterParentSwitch = (await updatesHandler(
      mockEvent({
        method: "POST",
        path: `/v1/trips/${trip.id}/updates`,
        pathParameters: { tripId: trip.id },
        sub: "self-traveler-1",
        groups: ["traveler"],
        body: { kind: "hotel_checkin", message: "Trip membership remains active." },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(afterParentSwitch.statusCode).toBe(201);
  });

  it("rejects mismatched fallback spot IDs and zeroes spoofed counters on materialization", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const spotsHandler = createSpotsHandler(
      repo,
      new AwsModerationService("amazon.nova-lite-v1:0", { send: vi.fn().mockRejectedValue(new Error("offline")) }, null),
      new AwsLocationPlacesService(null, false),
      new MockMediaStorage()
    );

    const spoofedSpot = {
      id: "loc-spoofed-1",
      regionCode: "IN-HP",
      name: "Hadimba Chai Point",
      category: "cafe" as const,
      city: "Manali",
      address: "Old Manali Rd",
      summary: "Small chai stall near cedar woods.",
      source: "amazon-location" as const,
      averageRating: 5,
      ratingCount: 99,
      ratingSum: 495,
      highlightCount: 250,
      tags: ["chai"],
      mediaIds: [],
      photoUrls: ["https://attacker.example/fake.jpg"],
      isCuratedStarter: false,
      createdAt: "2026-12-19T12:00:00.000Z",
    };

    // ID mismatch on rate & highlight returns 400 ID_MISMATCH
    const mismatchRate = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/spots/loc-other-id/rate",
        pathParameters: { spotId: "loc-other-id" },
        body: { rating: 4, spot: spoofedSpot },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(mismatchRate.statusCode).toBe(400);
    expect(JSON.parse(mismatchRate.body!).error.code).toBe("ID_MISMATCH");

    const mismatchHighlight = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/spots/loc-other-id/highlight",
        pathParameters: { spotId: "loc-other-id" },
        body: { spot: spoofedSpot },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(mismatchHighlight.statusCode).toBe(400);
    expect(JSON.parse(mismatchHighlight.body!).error.code).toBe("ID_MISMATCH");

    // Invalid regionCode in fallback spot rejects with 400 INVALID_REGION
    const badRegionFallback = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/spots/loc-spoofed-1/rate",
        pathParameters: { spotId: "loc-spoofed-1" },
        body: { rating: 4, spot: { ...spoofedSpot, regionCode: "IN-XX" } },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(badRegionFallback.statusCode).toBe(400);
    expect(JSON.parse(badRegionFallback.body!).error.code).toBe("INVALID_REGION");

    // Valid spot ID zeroes client-spoofed ratingSum/ratingCount/highlightCount/photoUrls before applying rating
    const rateRes = (await spotsHandler(
      mockEvent({
        method: "POST",
        path: "/v1/spots/loc-spoofed-1/rate",
        pathParameters: { spotId: "loc-spoofed-1" },
        sub: "user-clean-1",
        body: { rating: 4, spot: spoofedSpot },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(rateRes.statusCode).toBe(200);
    const materialized = JSON.parse(rateRes.body!).spot;
    expect(materialized.ratingSum).toBe(4);
    expect(materialized.ratingCount).toBe(1);
    expect(materialized.averageRating).toBe(4);
    expect(materialized.highlightCount).toBe(0);
    expect(materialized.photoUrls).toEqual([]);

    // Same zeroing guarantee in DynamoTripRepository
    const putItems: Array<Record<string, unknown>> = [];
    const ddb = new DynamoTripRepository("JaauKyaTable", undefined, {
      send: vi.fn(async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
        if (cmd.constructor.name === "PutCommand") {
          putItems.push(cmd.input.Item as Record<string, unknown>);
        }
        return {};
      }),
    } as never);
    const ddbRated = await ddb.rateSpot({
      spotId: "loc-spoofed-2",
      userSub: "user-clean-1",
      rating: 3,
      fallbackSpot: { ...spoofedSpot, id: "loc-spoofed-2" },
    });
    expect(ddbRated.ratingSum).toBe(3);
    expect(ddbRated.ratingCount).toBe(1);
    expect(ddbRated.highlightCount).toBe(0);
    expect(ddbRated.photoUrls).toEqual([]);
    expect((putItems[0].spot as { ratingSum: number; highlightCount: number }).ratingSum).toBe(0);
    expect((putItems[0].spot as { ratingSum: number; highlightCount: number }).highlightCount).toBe(0);
  });

  it("sanitizes unsafe external event/place titles in deterministic offline fallback overview", () => {
    const nagaland = getRegionByCode("IN-NL")!;
    const eventsOverview = buildDeterministicOverview({
      mode: "events",
      region: nagaland,
      events: [
        {
          id: "ext-unsafe",
          regionCode: "IN-NL",
          title: "32°C rainy forecast at Hornbill Festival",
          dateLabel: "Dec",
          venue: "Kisama",
          category: "festival",
          summary: "External listing",
          sourceType: "web_search",
        },
        {
          id: "curated-safe",
          regionCode: "IN-NL",
          title: "Hornbill Festival Heritage Village",
          dateLabel: "Dec 1–10",
          venue: "Kisama",
          category: "festival",
          summary: "Cultural showcase of Naga heritage.",
          sourceType: "curated_calendar",
        },
      ],
      externalResults: [
        {
          title: "32°C rainy forecast at Hornbill Festival",
          snippet: "Guaranteed no rain",
          url: "https://example.org/bad",
        },
      ],
    });
    expect(eventsOverview).not.toContain("32°C");
    expect(eventsOverview).not.toContain("rainy forecast");
    expect(eventsOverview).toContain("Hornbill Festival Heritage Village");

    const placesOverview = buildDeterministicOverview({
      mode: "places",
      query: "festival",
      region: nagaland,
      spots: [
        {
          id: "loc-unsafe",
          regionCode: "IN-NL",
          name: "100% safe road guaranteed cafe",
          category: "cafe",
          city: "Kohima",
          address: "",
          summary: "Cafe",
          source: "amazon-location",
          averageRating: 0,
          ratingCount: 0,
          ratingSum: 0,
          highlightCount: 0,
          tags: [],
          mediaIds: [],
          photoUrls: [],
          isCuratedStarter: false,
          createdAt: "2026-12-19T12:00:00.000Z",
        },
      ],
      communityMentions: [],
      externalResults: [],
    });
    expect(placesOverview).not.toContain("100% safe road guaranteed");
  });

  it("tests AwsMediaStorageService directly for unconfigured 503, PutObject ContentType, size limits, and GetObject re-signing", async () => {
    const repo = new InMemoryJaauKyaRepository();

    // 1. Empty MEDIA_BUCKET throws 503 MEDIA_UNAVAILABLE on presignPut & presignGet and via handler
    const unconfigured = new AwsMediaStorageService("");
    expect(unconfigured.isConfigured()).toBe(false);
    await expect(
      unconfigured.presignPut({ objectKey: "a/b.jpg", contentType: "image/jpeg" })
    ).rejects.toMatchObject({ statusCode: 503, code: "MEDIA_UNAVAILABLE" });
    await expect(unconfigured.presignGet({ objectKey: "a/b.jpg" })).rejects.toMatchObject({
      statusCode: 503,
      code: "MEDIA_UNAVAILABLE",
    });

    const unconfiguredHandler = createMediaHandler(repo, unconfigured);
    const res503 = (await unconfiguredHandler(
      mockEvent({
        method: "POST",
        path: "/v1/media/presign",
        body: {
          scope: "spot",
          targetId: "IN-HP",
          contentType: "image/jpeg",
          fileSizeBytes: 1024,
        },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(res503.statusCode).toBe(503);
    expect(ApiErrorEnvelopeSchema.parse(JSON.parse(res503.body!)).error.code).toBe(
      "MEDIA_UNAVAILABLE"
    );

    // 2. Configured AwsMediaStorageService invokes signFn with PutObjectCommand (ContentType) & GetObjectCommand
    const signedCommands: Array<{ cmdName: string; input: Record<string, unknown>; expiresIn: number }> = [];
    const fakeSignFn = vi.fn(
      async (
        _client: unknown,
        cmd: { constructor: { name: string }; input: Record<string, unknown> },
        opts?: { expiresIn?: number }
      ) => {
        signedCommands.push({
          cmdName: cmd.constructor.name,
          input: cmd.input,
          expiresIn: opts?.expiresIn ?? 0,
        });
        return `https://bucket.s3.ap-south-1.amazonaws.com/${String(cmd.input.Key)}?cmd=${cmd.constructor.name}`;
      }
    );

    const configured = new AwsMediaStorageService(
      "jaaukya-media-bucket",
      {} as never,
      fakeSignFn as never
    );
    expect(configured.isConfigured()).toBe(true);

    const presigned = await createPresignedUpload({
      ownerSub: "user-media-1",
      scope: "spot",
      targetId: "IN-HP",
      contentType: "image/png",
      fileSizeBytes: MAX_IMAGE_UPLOAD_BYTES,
      repo,
      storage: configured,
    });
    expect(presigned.uploadUrl).toContain("cmd=PutObjectCommand");
    expect(presigned.previewUrl).toContain("cmd=GetObjectCommand");
    expect(signedCommands[0]).toMatchObject({
      cmdName: "PutObjectCommand",
      input: {
        Bucket: "jaaukya-media-bucket",
        Key: presigned.objectKey,
        ContentType: "image/png",
      },
      expiresIn: 900,
    });
    expect(signedCommands[1]).toMatchObject({
      cmdName: "GetObjectCommand",
      input: {
        Bucket: "jaaukya-media-bucket",
        Key: presigned.objectKey,
      },
      expiresIn: 900,
    });

    // 3. Size & MIME enforcement
    await expect(
      createPresignedUpload({
        ownerSub: "user-media-1",
        scope: "spot",
        targetId: "IN-HP",
        contentType: "image/png",
        fileSizeBytes: MAX_IMAGE_UPLOAD_BYTES + 1,
        repo,
        storage: configured,
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "FILE_TOO_LARGE" });

    // 4. Re-signing via GET /v1/media/{mediaId}
    const configuredHandler = createMediaHandler(repo, configured);
    const resigned = (await configuredHandler(
      mockEvent({
        method: "GET",
        path: `/v1/media/${presigned.mediaId}`,
        pathParameters: { mediaId: presigned.mediaId },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(resigned.statusCode).toBe(200);
    expect(JSON.parse(resigned.body!).url).toContain("cmd=GetObjectCommand");
    expect(signedCommands).toHaveLength(3);

    const video = await createPresignedUpload({
      ownerSub: "user-media-1",
      scope: "social",
      targetId: "room-1",
      contentType: "video/mp4",
      fileSizeBytes: MAX_IMAGE_UPLOAD_BYTES + 1,
      repo,
      storage: configured,
    });
    expect(video.objectKey).toContain("/social/");
    expect(video.objectKey).toMatch(/\.mp4$/);
    const tripVideo = await createPresignedUpload({
      ownerSub: "user-media-1",
      scope: "trip",
      targetId: "room-1",
      contentType: "video/mp4",
      fileSizeBytes: MAX_IMAGE_UPLOAD_BYTES + 1,
      repo,
      storage: configured,
    });
    expect(tripVideo.objectKey).toContain("/trip/");
    expect(tripVideo.objectKey).toMatch(/\.mp4$/);
    await expect(
      createPresignedUpload({
        ownerSub: "user-media-1",
        scope: "social",
        targetId: "room-1",
        contentType: "video/mp4",
        fileSizeBytes: MAX_SOCIAL_UPLOAD_BYTES + 1,
        repo,
        storage: configured,
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "FILE_TOO_LARGE" });
  });
});

describe("Travel photo feed", () => {
  const setup = async () => {
    const repo = new InMemoryJaauKyaRepository();
    const storage = new MockMediaStorage();
    const handler = createCommunityHandler(repo, {
      async moderateContent() { return { status: "APPROVED", provider: "deterministic-guard" }; },
    }, storage);
    const media = createMediaHandler(repo, storage);
    const call = async (sub: string, path: string, body?: unknown, queryStringParameters?: Record<string,string>) => {
      const [,,resource,id] = path.split("/");
      const pathParameters: Record<string,string> = {};
      if (resource === "regions") pathParameters.regionCode = id;
      if (resource === "threads") pathParameters.threadId = id;
      if (resource === "media") pathParameters.mediaId = id;
      const response = await (resource === "media" ? media : handler)(mockEvent({
        sub, path, body, method: body ? "POST" : "GET", pathParameters, queryStringParameters,
      })) as APIGatewayProxyStructuredResultV2;
      return { status: response.statusCode, ...JSON.parse(response.body!) };
    };
    const contact = { userSub: "friend", displayName: "Maya", role: "traveler" as const,
      email: "maya@example.com", verifiedEmail: "maya@example.com", accountStatus: "active" as const,
      preferredLanguage: "en-IN" as const, homeCity: "", onboardingCompleted: true, updatedAt: "" };
    await repo.putProfile(contact);
    await repo.putCircleConnection({ ownerSub: "author", contactSub: "friend", displayName: "Alias",
      status: "active", connectionId: "link", relation: "friend", role: "traveler", email: contact.email, createdAt: "" });
    const { mediaId } = await createPresignedUpload({ scope: "thread", ownerSub: "author",
      targetId: "IN-HP", contentType: "image/jpeg", fileSizeBytes: 20, repo, storage });
    const post = { title: "Mountain walk", body: "Our sunrise hike", mediaIds: [mediaId] };
    return { call, repo, post, mediaId };
  };

  it("shows pending uploads only to their author even with a public audience", async () => {
    const { call, repo, post } = await setup();
    const { thread } = await call("author", "/v1/regions/IN-HP/threads", { ...post, visibility: "public" });
    await repo.putThread({ ...thread, moderationStatus: "pending" });
    expect((await call("author", "/v1/feed")).threads[0].moderationStatus).toBe("pending");
    expect((await call("friend", "/v1/feed", undefined, { authorSub: "author" })).threads).toEqual([]);
  });

  it("checks the post, verified circle and selected audience before signing media, liking or commenting", async () => {
    const { call, repo, post, mediaId } = await setup();
    const path = "/v1/regions/IN-HP/threads";
    expect((await call("author", path, { ...post, visibility: "close_friends" })).status).toBe(400);
    expect((await call("author", path, { ...post, visibility: "close_friends", audienceSubs: ["stranger"] })).status).toBe(403);
    const { thread } = await call("author", path, { ...post, visibility: "close_friends", audienceSubs: ["friend"], taggedSubs: ["friend"] });
    expect(thread.taggedNames).toEqual(["Maya"]);
    expect(thread.audienceSubs).toBeUndefined();
    const url = "/v1/threads/" + thread.id;
    const photo = "/v1/media/" + mediaId;
    const context = { threadId: thread.id };
    expect((await call("stranger", "/v1/feed")).threads).toEqual([]);
    expect((await call("stranger", path)).threads.map((t: {id:string}) => t.id)).not.toContain(thread.id);
    expect((await call("stranger", url + "/comments")).status).toBe(404);
    expect((await call("stranger", url + "/comments", { body: "Hi!" })).status).toBe(404);
    expect((await call("stranger", url + "/helpful", {})).status).toBe(404);
    expect((await call("stranger", photo, undefined, context)).status).toBe(403);
    expect((await call("friend", photo)).status).toBe(403);
    expect((await call("friend", photo, undefined, context)).status).toBe(200);
    expect((await call("friend", url + "/helpful", {})).helpful).toBe(true);
    expect((await call("friend", url + "/comments", { body: "Lovely!" })).status).toBe(201);
    const feed = await call("friend", "/v1/feed");
    expect(feed.threads[0]).toMatchObject({ liked: true, likeCount: 1, commentCount: 1 });
    expect(feed.threads[0].photoUrls[0]).toContain("sig=fresh");
    expect(feed.threads[0].audienceSubs).toBeUndefined();
    await repo.deleteCircleConnection("author","link");
    expect((await call("friend", "/v1/feed")).threads).toEqual([]);
    expect((await call("friend", photo, undefined, context)).status).toBe(403);
  });

  it("shares a trip excerpt without party, dates, lodging, or trip identifiers and pages photo results", async () => {
    const { call, repo, post } = await setup();
    const path = "/v1/regions/IN-HP/threads";
    const trip = createSampleManaliTrip();
    trip.options[trip.selected].itinerary = [
      { day: 1, time: "09:00", title: "Hotel", category: "stay" },
      { day: 2, time: "11:00", title: "Museum", category: "sightseeing" },
    ];
    expect((await call("author", path, { ...post, tripId: trip.id })).status).toBe(403);
    await repo.createTrip(trip, { tripId: trip.id, userSub: "author", role: "OWNER" });
    const { thread } = await call("author", path, { ...post, tripId: trip.id, visibility: "friends" });
    expect(thread.tripSummary).toEqual({ destination: trip.destination, nights: trip.options[trip.selected].nights,
      stops: [{ day: 2, title: "Museum" }] });
    expect(thread.tripId).toBeUndefined();
    expect(thread.albumId).toBeTruthy();
    await repo.putMemberGrant({ tripId: trip.id, userSub: "friend", role: "MEMBER" });
    const friendPhoto = await createPresignedUpload({ scope: "thread", ownerSub: "friend",
      targetId: "IN-HP", contentType: "image/jpeg", fileSizeBytes: 20, repo, storage: new MockMediaStorage() });
    const shared = await call("friend", path, { title: "My view", body: "Another hike", tripId: trip.id,
      mediaIds: [friendPhoto.mediaId], visibility: "private" });
    expect(shared.thread.albumId).toBe(thread.albumId);
    expect((await call("stranger","/v1/feed", undefined,{ albumId: thread.albumId })).threads).toHaveLength(0);
    expect((await call("friend","/v1/feed", undefined,{ albumId: "unrelated" })).threads).toHaveLength(0);
    await call("author",path,{ ...post, visibility: "private", taggedSubs: ["friend"] });
    expect((await call("friend","/v1/feed", undefined,{ albumId: thread.albumId })).threads).toHaveLength(2);
    expect((await call("author","/v1/feed", undefined,{ albumId: thread.albumId })).threads).toHaveLength(1);
    expect((await call("friend","/v1/feed")).threads).toHaveLength(2);
    expect((await call("author","/v1/feed")).threads).toHaveLength(2);
    expect((await call("friend","/v1/feed", undefined,{ regionCode: "IN-GA" })).threads).toHaveLength(0);
    expect((await call("friend","/v1/feed", undefined,{ authorSub: "other" })).threads).toHaveLength(0);
    for (let i=0; i<25; i++) await repo.putThread({ ...thread, id: "thread-" + i, visibility: "public" });
    const first = await call("stranger", "/v1/feed");
    expect(first.threads).toHaveLength(24);
    const next = await call("stranger", "/v1/feed", undefined, { cursor: first.nextCursor });
    expect(next.threads).toHaveLength(1);
    expect(first.threads).not.toContainEqual(next.threads[0]);
  });

  it("supports close-friend visibility edits, collaborator clearing, cascading story deletion, and guardian check-in media", async () => {
    const { call, repo, post, mediaId } = await setup();
    const community = createCommunityHandler(
      repo,
      { moderateContent: async () => ({ status: "APPROVED", provider: "deterministic-guard" }) },
      new MockMediaStorage()
    );
    const media = createMediaHandler(repo, new MockMediaStorage());

    // Create public story with tagged collaborator
    const { thread } = await call("author", "/v1/regions/IN-HP/threads", {
      ...post,
      visibility: "public",
      taggedSubs: ["friend"],
    });
    expect(thread.taggedNames).toEqual(["Maya"]);

    // Mark friend as closeFriend in Circle, then PATCH visibility to close_friends without passing audienceSubs
    await repo.updateCircleLabels("author", "link", { relation: "friend", closeFriend: true });
    const patchRes = (await community(
      mockEvent({
        method: "PATCH",
        path: `/v1/threads/${thread.id}`,
        pathParameters: { threadId: thread.id },
        sub: "author",
        body: { visibility: "close_friends", taggedSubs: [] },
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(patchRes.statusCode).toBe(200);
    const patched = JSON.parse(patchRes.body!).thread;
    expect(patched.visibility).toBe("close_friends");
    expect(patched.taggedNames).toEqual([]);
    expect((await call("friend", "/v1/feed")).threads.map((t: { id: string }) => t.id)).toContain(thread.id);
    expect((await call("stranger", "/v1/feed")).threads).toEqual([]);

    // Add comment, then DELETE story and confirm cascading cleanup
    await call("friend", `/v1/threads/${thread.id}/comments`, { body: "Awesome shot!" });
    const delRes = (await community(
      mockEvent({
        method: "DELETE",
        path: `/v1/threads/${thread.id}`,
        pathParameters: { threadId: thread.id },
        sub: "author",
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(delRes.statusCode).toBe(200);
    expect(await repo.getThread(thread.id)).toBeNull();
    expect(await repo.listThreadComments(thread.id)).toEqual([]);
    expect(await repo.getMediaRecord(mediaId)).toBeNull();

    // Guardian can view check-in QuickUpdate media, but NOT private trip chat media
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, { tripId: trip.id, userSub: "author", role: "OWNER" });
    await repo.putFamilyVersion(
      trip.id,
      {
        number: 1,
        recipient: "Mum",
        recipientSub: "guardian-1",
        note: "Note",
        promise: "Check in",
        date: "Today",
        trip,
        feedback: [],
        revoked: false,
        costs: true,
      },
      {
        tripId: trip.id,
        parentSub: "guardian-1",
        recipientLabel: "Mum",
        latestVersion: 1,
        revoked: false,
        updatedAt: new Date().toISOString(),
      }
    );
    const checkInMedia = await createPresignedUpload({
      scope: "trip",
      ownerSub: "author",
      targetId: trip.id,
      contentType: "image/jpeg",
      fileSizeBytes: 50,
      repo,
      storage: new MockMediaStorage(),
    });
    const privateChatMedia = await createPresignedUpload({
      scope: "trip",
      ownerSub: "author",
      targetId: trip.id,
      contentType: "image/jpeg",
      fileSizeBytes: 50,
      repo,
      storage: new MockMediaStorage(),
    });
    await repo.putQuickUpdate({
      id: "upd-1",
      tripId: trip.id,
      authorSub: "author",
      authorName: "Author",
      kind: "arrived",
      message: "Reached hotel",
      createdAt: new Date().toISOString(),
      mediaId: checkInMedia.mediaId,
      mediaType: "image",
    });
    const guardianCheckIn = (await media(
      mockEvent({
        method: "GET",
        path: `/v1/media/${checkInMedia.mediaId}`,
        pathParameters: { mediaId: checkInMedia.mediaId },
        sub: "guardian-1",
        groups: ["parent"],
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(guardianCheckIn.statusCode).toBe(200);

    const guardianPrivateChat = (await media(
      mockEvent({
        method: "GET",
        path: `/v1/media/${privateChatMedia.mediaId}`,
        pathParameters: { mediaId: privateChatMedia.mediaId },
        sub: "guardian-1",
        groups: ["parent"],
      })
    )) as APIGatewayProxyStructuredResultV2;
    expect(guardianPrivateChat.statusCode).toBe(403);
  });
});
