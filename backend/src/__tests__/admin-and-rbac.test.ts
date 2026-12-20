import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { describe, expect, it } from "vitest";
import { createAdminHandler, type AdminCognitoPort } from "../handlers/admin.js";
import { createCommunityHandler } from "../handlers/community.js";
import { createMediaHandler } from "../handlers/media.js";
import { createProfileHandler } from "../handlers/profile.js";
import { createSpotsHandler } from "../handlers/spots.js";
import { createTripsHandler } from "../handlers/trips.js";
import type { MediaStoragePort } from "../services/media.js";
import type { ModerationPort } from "../services/moderation.js";
import { InMemoryJaauKyaRepository } from "./in-memory-repo.js";

function makeEvent(opts: {
  method: string;
  path: string;
  sub?: string;
  email?: string;
  name?: string;
  groups?: string[];
  body?: unknown;
  pathParameters?: Record<string, string>;
  queryStringParameters?: Record<string, string>;
}): APIGatewayProxyEventV2 {
  const hasAuth = opts.sub !== undefined;
  return {
    version: "2.0",
    routeKey: `${opts.method} ${opts.path}`,
    rawPath: opts.path,
    rawQueryString: "",
    headers: { "content-type": "application/json" },
    pathParameters: opts.pathParameters,
    queryStringParameters: opts.queryStringParameters,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    isBase64Encoded: false,
    requestContext: {
      accountId: "123456789012",
      apiId: "test-api",
      domainName: "api.example.com",
      domainPrefix: "api",
      http: {
        method: opts.method,
        path: opts.path,
        protocol: "HTTP/1.1",
        sourceIp: "127.0.0.1",
        userAgent: "vitest",
      },
      requestId: "req-sec-1",
      routeKey: `${opts.method} ${opts.path}`,
      stage: "$default",
      time: "19/Dec/2026:12:00:00 +0000",
      timeEpoch: Date.now(),
      ...(hasAuth
        ? {
            authorizer: {
              jwt: {
                claims: {
                  sub: opts.sub!,
                  email: opts.email ?? `${opts.sub}@example.com`,
                  name: opts.name ?? opts.sub!,
                  "cognito:groups": opts.groups ?? ["traveler"],
                },
              },
            },
          }
        : {}),
    } as unknown as APIGatewayProxyEventV2["requestContext"],
  };
}

function parseRes(res: unknown) {
  const r = res as { statusCode: number; body?: string };
  return {
    statusCode: r.statusCode,
    body: r.body ? JSON.parse(r.body) : {},
  };
}

class MockAdminCognito implements AdminCognitoPort {
  roleChanges: Array<{ username: string; role: string }> = [];
  enabledChanges: Array<{ username: string; enabled: boolean }> = [];
  async setUserRoleGroup(input: { username: string; role: string }): Promise<void> {
    this.roleChanges.push(input);
  }
  async setAccountEnabled(input: { username: string; enabled: boolean }): Promise<void> {
    this.enabledChanges.push(input);
  }
}

const approveModeration: ModerationPort = {
  async moderateContent() {
    return { status: "APPROVED", provider: "deterministic-guard" };
  },
};

const mockMediaStorage: MediaStoragePort = {
  isConfigured: () => true,
  async presignPut({ objectKey }) {
    return `https://uploads.example.com/${objectKey}`;
  },
  async presignGet({ objectKey }) {
    return `https://cdn.example.com/${objectKey}`;
  },
};

describe("RBAC, Security Integrity, Media Isolation & Admin Control Portal", () => {
  it("returns explicit admin user continuation tokens instead of truncating the result set", async () => {
    const repo = new InMemoryJaauKyaRepository();
    for (const userSub of ["u-1", "u-2", "u-3"]) {
      await repo.putProfile({
        userSub,
        displayName: userSub,
        email: `${userSub}@example.com`,
        role: "traveler",
        accountStatus: "active",
        homeCity: "",
        preferredLanguage: "en-IN",
        onboardingCompleted: true,
        updatedAt: new Date().toISOString(),
      });
    }
    const handler = createAdminHandler(repo, new MockAdminCognito(), approveModeration);
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const response = parseRes(await handler(makeEvent({
        method: "GET",
        path: "/v1/admin/users",
        sub: "admin",
        groups: ["admin"],
        queryStringParameters: { limit: "1", ...(cursor ? { cursor } : {}) },
      })));
      seen.push(...response.body.users.map((user: { userSub: string }) => user.userSub));
      cursor = response.body.nextCursor;
      expect(response.body.hasMore).toBe(Boolean(cursor));
    } while (cursor);
    expect(new Set(seen)).toEqual(new Set(["u-1", "u-2", "u-3"]));
  });

  it("persists community content as pending on moderation outages and supports an admin retry", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const unavailable: ModerationPort = {
      async moderateContent() { throw new Error("moderation provider unavailable"); },
    };
    const community = createCommunityHandler(repo, unavailable, mockMediaStorage);
    const created = parseRes(await community(makeEvent({
      method: "POST",
      path: "/v1/regions/IN-HP/threads",
      pathParameters: { regionCode: "IN-HP" },
      sub: "writer",
      groups: ["traveler"],
      body: { title: "A useful travel tip", body: "Visit the museum early for quieter galleries." },
    })));
    expect(created.statusCode).toBe(201);
    const threadId = created.body.thread.id as string;
    expect(repo.threads.get(threadId)?.moderationStatus).toBe("pending");
    const publicThreads = parseRes(await community(makeEvent({
      method: "GET",
      path: "/v1/regions/IN-HP/threads",
      pathParameters: { regionCode: "IN-HP" },
      sub: "reader",
      groups: ["traveler"],
    })));
    expect(publicThreads.body.threads.some((thread: { id: string }) => thread.id === threadId)).toBe(false);

    const retryAdmin = createAdminHandler(repo, new MockAdminCognito(), approveModeration);
    const retried = parseRes(await retryAdmin(makeEvent({
      method: "POST",
      path: `/v1/admin/content/thread/${threadId}/moderate`,
      pathParameters: { targetType: "thread", targetId: threadId },
      sub: "admin",
      groups: ["admin"],
      body: { action: "retry", reason: "Provider recovered; recheck pending content" },
    })));
    expect(retried.statusCode).toBe(200);
    expect(repo.threads.get(threadId)?.moderationStatus).toBe("active");
  });

  it("blocks unauthenticated requests and prevents privilege escalation via profile or DynamoDB tampering", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const cognito = new MockAdminCognito();
    const adminHandler = createAdminHandler(repo, cognito, approveModeration);
    const profileHandler = createProfileHandler(repo, { syncUserRoleGroup: async () => {} });

    // Unauthenticated call -> 401
    const unauth = parseRes(
      await adminHandler(makeEvent({ method: "GET", path: "/v1/admin/overview" }))
    );
    expect(unauth.statusCode).toBe(401);

    // Traveler cannot self-assign admin via PUT /v1/profile -> 400 validation error
    const escalateProfile = parseRes(
      await profileHandler(
        makeEvent({
          method: "PUT",
          path: "/v1/profile",
          sub: "user-t1",
          groups: ["traveler"],
          body: {
            displayName: "Sneaky User",
            role: "admin",
            homeCity: "Delhi",
            preferredLanguage: "en-IN",
            onboardingCompleted: true,
          },
        })
      )
    );
    expect(escalateProfile.statusCode).toBe(400);

    // Even if DynamoDB profile somehow has role: "admin", missing Cognito JWT admin group -> 403
    await repo.putProfile({
      userSub: "user-tampered",
      displayName: "Tampered",
      email: "tampered@example.com",
      role: "admin",
      accountStatus: "active",
      homeCity: "Delhi",
      preferredLanguage: "en-IN",
      onboardingCompleted: true,
      updatedAt: new Date().toISOString(),
    });
    const deniedOverview = parseRes(
      await adminHandler(
        makeEvent({
          method: "GET",
          path: "/v1/admin/overview",
          sub: "user-tampered",
          groups: ["traveler"],
        })
      )
    );
    expect(deniedOverview.statusCode).toBe(403);
    expect(deniedOverview.body.error.code).toBe("ADMIN_ROLE_REQUIRED");
  });

  it("enforces suspended account blocks across all handlers and protects against admin self-lockout", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const cognito = new MockAdminCognito();
    const adminHandler = createAdminHandler(repo, cognito, approveModeration);
    const profileHandler = createProfileHandler(repo, { syncUserRoleGroup: async () => {} });
    const tripsHandler = createTripsHandler(repo);

    await repo.putProfile({
      userSub: "admin-1",
      displayName: "Ops Lead",
      email: "admin@jaaukya.in",
      role: "admin",
      accountStatus: "active",
      homeCity: "Bengaluru",
      preferredLanguage: "en-IN",
      onboardingCompleted: true,
      updatedAt: new Date().toISOString(),
    });
    await repo.putProfile({
      userSub: "user-1",
      displayName: "Rohan",
      email: "rohan@example.com",
      role: "traveler",
      accountStatus: "active",
      homeCity: "Pune",
      preferredLanguage: "en-IN",
      onboardingCompleted: true,
      updatedAt: new Date().toISOString(),
    });

    // Admin cannot suspend themselves
    const selfLockout = parseRes(
      await adminHandler(
        makeEvent({
          method: "PUT",
          path: "/v1/admin/users/admin-1",
          pathParameters: { userSub: "admin-1" },
          sub: "admin-1",
          groups: ["admin"],
          body: { accountStatus: "suspended", reason: "Accidental click" },
        })
      )
    );
    expect(selfLockout.statusCode).toBe(400);
    expect(selfLockout.body.error.code).toBe("ADMIN_SELF_LOCKOUT");

    // Admin suspends user-1
    const suspendRes = parseRes(
      await adminHandler(
        makeEvent({
          method: "PUT",
          path: "/v1/admin/users/user-1",
          pathParameters: { userSub: "user-1" },
          sub: "admin-1",
          groups: ["admin"],
          body: { accountStatus: "suspended", reason: "Repeated spam violations" },
        })
      )
    );
    expect(suspendRes.statusCode).toBe(200);
    expect(suspendRes.body.user.accountStatus).toBe("suspended");
    expect(cognito.enabledChanges).toEqual([{ username: "rohan@example.com", enabled: false }]);

    // Suspended user is immediately blocked from profile and trips
    const blockedProfile = parseRes(
      await profileHandler(
        makeEvent({ method: "GET", path: "/v1/profile", sub: "user-1", groups: ["traveler"] })
      )
    );
    expect(blockedProfile.statusCode).toBe(403);
    expect(blockedProfile.body.error.code).toBe("ACCOUNT_SUSPENDED");

    const blockedTrips = parseRes(
      await tripsHandler(
        makeEvent({ method: "GET", path: "/v1/trips", sub: "user-1", groups: ["traveler"] })
      )
    );
    expect(blockedTrips.statusCode).toBe(403);
    expect(blockedTrips.body.error.code).toBe("ACCOUNT_SUSPENDED");

    // Admin reactivates user-1 and promotes to parent
    const reactivate = parseRes(
      await adminHandler(
        makeEvent({
          method: "PUT",
          path: "/v1/admin/users/user-1",
          pathParameters: { userSub: "user-1" },
          sub: "admin-1",
          groups: ["admin"],
          body: { role: "parent", accountStatus: "active", reason: "Appeal reviewed and approved" },
        })
      )
    );
    expect(reactivate.statusCode).toBe(200);
    expect(cognito.roleChanges).toEqual([{ username: "rohan@example.com", role: "parent" }]);
    expect(cognito.enabledChanges[1]).toEqual({ username: "rohan@example.com", enabled: true });

    // Audit trail captures both actions
    const auditRes = parseRes(
      await adminHandler(
        makeEvent({ method: "GET", path: "/v1/admin/audit", sub: "admin-1", groups: ["admin"] })
      )
    );
    expect(auditRes.statusCode).toBe(200);
    expect(auditRes.body.audits).toHaveLength(2);
  });

  it("limits destination edits to administrators and publishes only approved catalogue images", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const admin = createAdminHandler(repo,new MockAdminCognito(),approveModeration);
    const spots = createSpotsHandler(repo,approveModeration,{searchPlaces:async()=>[]},mockMediaStorage);
    const regionCode = "IN-HP";
    const form = {name:"Lake walk",city:"Mandi",category:"nature",regionCode,summary:"A lakeside walk.",tags:["lakes"]};
    const write = async (body:object,spotId?:string,sub="admin") => parseRes(await admin(makeEvent({
      method:spotId?"PUT":"POST",path:"/v1/admin/spots"+(spotId?"/"+spotId:""),sub,groups:[sub],
      pathParameters:spotId?{spotId}:undefined,body:{...form,...body},
    })));
    const read = async () => parseRes(await spots(makeEvent({method:"GET",path:"/v1/regions/IN-HP/spots",
      sub:"traveller",groups:["traveler"],pathParameters:{regionCode}}))).body.spots;
    for (const [mediaId,ownerSub,scope] of [["cover","admin","spot"],["other","traveller","spot"],["secret","admin","trip"]] as const) {
      await repo.putMediaRecord({mediaId,ownerSub,scope,objectKey:mediaId+".webp",targetId:"catalog-IN-HP",
        contentType:"image/webp",fileSizeBytes:1000,createdAt:new Date().toISOString()});
    }
    for (const id of ["other","secret","unknown"]) expect((await write({mediaIds:[id]})).statusCode).toBe(403);
    const result = await write({published:false,mediaIds:["cover"]});
    expect(result.statusCode).toBe(201);
    const id = result.body.spot.id;
    expect((await read()).some((s:{id:string})=>s.id===id)).toBe(false);
    expect((await write({expectedRevision:1},id,"traveler")).statusCode).toBe(403);
    expect((await write({expectedRevision:1,published:true,mediaIds:["cover"]},id)).statusCode).toBe(200);
    expect((await read()).find((s:{id:string})=>s.id===id).photoUrls).toEqual(["https://cdn.example.com/cover.webp"]);
    expect((await write({expectedRevision:1},id)).statusCode).toBe(409);
    expect((await write({expectedRevision:2,published:false,mediaIds:[]},id)).body.spot.mediaIds).toEqual([]);
    expect((await read()).some((s:{id:string})=>s.id===id)).toBe(false);
  });

  it("runs full report -> admin moderation -> hide/restore lifecycle and curates official spots", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const cognito = new MockAdminCognito();
    const communityHandler = createCommunityHandler(repo, approveModeration, mockMediaStorage);
    const spotsHandler = createSpotsHandler(
      repo,
      approveModeration,
      { searchPlaces: async () => [] },
      mockMediaStorage
    );
    const adminHandler = createAdminHandler(repo, cognito, approveModeration);

    // Traveler posts a thread
    const createThread = parseRes(
      await communityHandler(
        makeEvent({
          method: "POST",
          path: "/v1/regions/IN-HP/threads",
          pathParameters: { regionCode: "IN-HP" },
          sub: "trav-1",
          name: "Meera",
          groups: ["traveler"],
          body: {
            title: "Questionable promo post",
            body: "Check out this unverified private booking agent.",
            postType: "tip",
          },
        })
      )
    );
    expect(createThread.statusCode).toBe(201);
    const threadId: string = createThread.body.thread.id;

    // Another user reports the thread
    const reportRes = parseRes(
      await communityHandler(
        makeEvent({
          method: "POST",
          path: "/v1/reports",
          sub: "parent-1",
          name: "Sunita",
          groups: ["parent"],
          body: {
            targetType: "thread",
            targetId: threadId,
            regionCode: "IN-HP",
            reason: "Commercial promotion",
            details: "Looks like a paid tour ad.",
          },
        })
      )
    );
    expect(reportRes.statusCode).toBe(201);
    const reportId: string = reportRes.body.report.reportId;

    // Admin sees 1 open report in overview and moderation queue
    const overview = parseRes(
      await adminHandler(
        makeEvent({ method: "GET", path: "/v1/admin/overview", sub: "admin-1", groups: ["admin"] })
      )
    );
    expect(overview.statusCode).toBe(200);
    expect(overview.body.metrics.openReports).toBe(1);

    // Admin hides the reported thread
    const resolve = parseRes(
      await adminHandler(
        makeEvent({
          method: "POST",
          path: `/v1/admin/moderation/reports/${reportId}/resolve`,
          pathParameters: { reportId },
          sub: "admin-1",
          groups: ["admin"],
          body: { action: "hide", reason: "Hidden pending commercial policy review" },
        })
      )
    );
    expect(resolve.statusCode).toBe(200);
    expect(resolve.body.report.status).toBe("resolved_hidden");

    // Non-admin traveler no longer sees the hidden thread
    const travelerList = parseRes(
      await communityHandler(
        makeEvent({
          method: "GET",
          path: "/v1/regions/IN-HP/threads",
          pathParameters: { regionCode: "IN-HP" },
          sub: "trav-1",
          groups: ["traveler"],
        })
      )
    );
    expect(travelerList.body.threads.some((t: { id: string }) => t.id === threadId)).toBe(false);

    // Admin can restore it via direct content moderation
    const restore = parseRes(
      await adminHandler(
        makeEvent({
          method: "POST",
          path: `/v1/admin/content/thread/${threadId}/moderate`,
          pathParameters: { targetType: "thread", targetId: threadId },
          sub: "admin-1",
          groups: ["admin"],
          body: { action: "restore", reason: "Verified organic traveler note" },
        })
      )
    );
    expect(restore.statusCode).toBe(200);
    expect(restore.body.thread.moderationStatus).toBe("active");

    // Admin publishes a curated official spot with honest 0 initial ratings
    const curated = parseRes(
      await adminHandler(
        makeEvent({
          method: "POST",
          path: "/v1/admin/spots",
          sub: "admin-1",
          groups: ["admin"],
          body: {
            regionCode: "IN-HP",
            name: "Naggar Castle Courtyard",
            category: "monument",
            city: "Naggar",
            summary: "15th-century timber-and-stone heritage castle overlooking Kullu valley.",
            tags: ["heritage", "kullu"],
          },
        })
      )
    );
    expect(curated.statusCode).toBe(201);
    expect(curated.body.spot.ratingCount).toBe(0);
    expect(curated.body.spot.highlightCount).toBe(0);

    // Regular user sees the newly published official curated spot
    const regionSpots = parseRes(
      await spotsHandler(
        makeEvent({
          method: "GET",
          path: "/v1/regions/IN-HP/spots",
          pathParameters: { regionCode: "IN-HP" },
          sub: "trav-1",
          groups: ["traveler"],
        })
      )
    );
    expect(regionSpots.body.spots.some((s: { name: string }) => s.name === "Naggar Castle Courtyard")).toBe(true);
  });

  it("prevents IDOR on private profile and trip media objects", async () => {
    const repo = new InMemoryJaauKyaRepository();
    const mediaHandler = createMediaHandler(repo, mockMediaStorage);

    await repo.putMediaRecord({
      mediaId: "med-priv-profile",
      objectKey: "users/owner-1/profile/med-priv-profile.jpg",
      scope: "profile",
      targetId: "owner-1",
      contentType: "image/jpeg",
      fileSizeBytes: 50_000,
      ownerSub: "owner-1",
      createdAt: new Date().toISOString(),
    });
    await repo.putMediaRecord({
      mediaId: "med-priv-trip",
      objectKey: "users/owner-1/trip/med-priv-trip.jpg",
      scope: "trip",
      targetId: "trip-secret",
      contentType: "image/jpeg",
      fileSizeBytes: 50_000,
      ownerSub: "owner-1",
      createdAt: new Date().toISOString(),
    });
    await repo.putMemberGrant({ tripId: "trip-secret", userSub: "owner-1", role: "OWNER" });
    await repo.putMemberGrant({ tripId: "trip-secret", userSub: "friend-1", role: "MEMBER" });

    // Stranger cannot read owner's private profile photo or private trip photo
    const strangerProfile = parseRes(
      await mediaHandler(
        makeEvent({
          method: "GET",
          path: "/v1/media/med-priv-profile",
          pathParameters: { mediaId: "med-priv-profile" },
          sub: "stranger-9",
          groups: ["traveler"],
        })
      )
    );
    expect(strangerProfile.statusCode).toBe(403);

    const strangerTrip = parseRes(
      await mediaHandler(
        makeEvent({
          method: "GET",
          path: "/v1/media/med-priv-trip",
          pathParameters: { mediaId: "med-priv-trip" },
          sub: "stranger-9",
          groups: ["traveler"],
        })
      )
    );
    expect(strangerTrip.statusCode).toBe(403);

    // Authorized trip member CAN read trip photo, and Admin CAN read any media for moderation
    const memberTrip = parseRes(
      await mediaHandler(
        makeEvent({
          method: "GET",
          path: "/v1/media/med-priv-trip",
          pathParameters: { mediaId: "med-priv-trip" },
          sub: "friend-1",
          groups: ["traveler"],
        })
      )
    );
    expect(memberTrip.statusCode).toBe(200);

    const adminProfile = parseRes(
      await mediaHandler(
        makeEvent({
          method: "GET",
          path: "/v1/media/med-priv-profile",
          pathParameters: { mediaId: "med-priv-profile" },
          sub: "admin-1",
          groups: ["admin"],
        })
      )
    );
    expect(adminProfile.statusCode).toBe(200);
  });
});
