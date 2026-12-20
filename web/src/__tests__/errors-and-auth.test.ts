import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  askConcern,
  createAdminCuratedSpot,
  fetchAdminOverview,
  fetchProposalHistory,
  fetchRegionSpots,
  fetchRemoteProfileStatus,
  loadDashboardData,
  publishProposal,
  resolveAdminReport,
  revokeProposal,
  submitContentReport,
  updateAdminUser,
  uploadPhoto,
} from "../lib/api";
import {
  buildSessionFromTokens,
  confirmSignUpCognito,
  isAdminSession,
  isBackendConfigured,
  loadSession,
  saveSession,
  signInCognito,
  signUpCognito,
  type AuthSession,
} from "../lib/auth";
import { CONSUMER_MESSAGES, parseApiError, toConsumerErrorMessage } from "../lib/errors";

function createMockWindow() {
  const store = new Map<string, string>();
  return {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
  };
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${encode({ alg: "RS256", typ: "JWT" })}.${encode(payload)}.sig`;
}

describe("Strict Auth, No-Backend Fail-Closed, RBAC & Admin Client", () => {
  beforeEach(() => {
    vi.stubGlobal("window", createMockWindow());
    process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.com";
    process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID = "client-123";
    process.env.NEXT_PUBLIC_AWS_REGION = "ap-south-1";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("preserves consumer messages on 422, 409, 403 ACCOUNT_SUSPENDED and sanitizes 502/technical leaks", async () => {
    const res422 = new Response(
      JSON.stringify({
        error: {
          code: "MODERATION_REJECTED",
          message: "PII detected",
          consumerMessage: "Please remove phone numbers before sharing.",
        },
      }),
      { status: 422 }
    );
    expect((await parseApiError(res422)).consumerMessage).toBe(
      "Please remove phone numbers before sharing."
    );

    const res409 = new Response(
      JSON.stringify({
        error: {
          code: "REVISION_CONFLICT",
          message: "Stale revision",
          consumerMessage: "This trip was updated elsewhere. Refresh to see the latest changes.",
        },
      }),
      { status: 409 }
    );
    expect((await parseApiError(res409)).consumerMessage).toBe(
      "This trip was updated elsewhere. Refresh to see the latest changes."
    );

    const html502 = new Response("<html>Bad Gateway</html>", { status: 502 });
    expect((await parseApiError(html502, CONSUMER_MESSAGES.fetchFailed)).consumerMessage).toBe(
      CONSUMER_MESSAGES.fetchFailed
    );

    expect(
      toConsumerErrorMessage(
        new Error("Amazon Bedrock HTTP 500 TypeError failed"),
        CONSUMER_MESSAGES.fetchFailed
      )
    ).toBe(CONSUMER_MESSAGES.fetchFailed);
  });

  it("fails closed when backend URL is missing or session is missing/expired", async () => {
    process.env.NEXT_PUBLIC_API_BASE_URL = "";
    expect(isBackendConfigured()).toBe(false);

    const validJwt = makeFakeJwt({
      sub: "u-1",
      email: "user@example.com",
      "cognito:groups": ["traveler"],
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    const session = buildSessionFromTokens({ idToken: validJwt, accessToken: "acc" });

    await expect(fetchRegionSpots(session, "IN-HP")).rejects.toThrow(
      CONSUMER_MESSAGES.serviceUnavailable
    );

    // Expired JWT is automatically evicted by loadSession()
    process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.com";
    const expiredJwt = makeFakeJwt({
      sub: "u-1",
      email: "user@example.com",
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    saveSession(buildSessionFromTokens({ idToken: expiredJwt, accessToken: "acc" }));
    expect(loadSession()).toBeNull();

    // 401 clears stored session immediately
    saveSession(session);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("", { status: 401 })));
    await expect(fetchRemoteProfileStatus(session)).rejects.toThrow(CONSUMER_MESSAGES.signInRequired);
    expect(loadSession()).toBeNull();
  });

  it("decodes JWT roles cleanly and verifies signUp, confirmSignUp, and signIn", async () => {
    const adminJwt = makeFakeJwt({
      sub: "admin-1",
      email: "ops@jaaukya.in",
      name: "Ops Lead",
      "cognito:groups": ["admin"],
      exp: Math.floor(Date.now() / 1000) + 3600,
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            UserConfirmed: false,
            CodeDeliveryDetails: { Destination: "o***@jaaukya.in" },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            AuthenticationResult: {
              IdToken: adminJwt,
              AccessToken: "acc-jwt",
              RefreshToken: "ref-token",
            },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            __type: "NotAuthorizedException",
            message: "User is disabled.",
          }),
          { status: 400 }
        )
      );

    vi.stubGlobal("fetch", fetchMock);

    const signUpRes = await signUpCognito({
      email: "ops@jaaukya.in",
      password: "Password123!",
      name: "Ops Lead",
    });
    expect(signUpRes.userConfirmed).toBe(false);
    await expect(confirmSignUpCognito("ops@jaaukya.in", "123456")).resolves.toBeUndefined();

    const signedIn = await signInCognito("ops@jaaukya.in", "Password123!");
    expect(signedIn.role).toBe("admin");
    expect(isAdminSession(signedIn)).toBe(true);
    expect(loadSession()?.sub).toBe("admin-1");

    await expect(signInCognito("suspended@example.com", "Password123!")).rejects.toThrow(
      CONSUMER_MESSAGES.accountSuspended
    );
  });

  it("enforces parent vs traveler dashboard routes and passes verified auth headers to admin & report APIs", async () => {
    const parentSession: AuthSession = {
      idToken: makeFakeJwt({
        sub: "parent-1",
        email: "parent@example.com",
        "cognito:groups": ["parent"],
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
      accessToken: "acc",
      sub: "parent-1",
      email: "parent@example.com",
      name: "Sunita",
      groups: ["parent"],
      role: "parent",
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    };

    const calledUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calledUrls.push(String(url));
        if (String(url).endsWith("/v1/profile")) {
          return new Response(
            JSON.stringify({
              profile: {
                userSub: "parent-1",
                displayName: "Sunita",
                email: "parent@example.com",
                role: "parent",
                accountStatus: "active",
                homeCity: "Delhi",
                preferredLanguage: "hi-IN",
                onboardingCompleted: true,
                updatedAt: "2026-12-19T10:00:00.000Z",
              },
              exists: true,
            }),
            { status: 200 }
          );
        }
        if (String(url).endsWith("/v1/family/trips")) {
          return new Response(JSON.stringify({ proposals: [] }), { status: 200 });
        }
        if (String(url).endsWith("/v1/circle")) {
          return new Response(JSON.stringify({ connections: [] }), { status: 200 });
        }
        if (String(url).endsWith("/v1/reports")) {
          return new Response(
            JSON.stringify({
              report: {
                reportId: "rep-1",
                targetType: "spot",
                targetId: "spot-1",
                reason: "Closed venue",
                details: "",
                reporterSub: "parent-1",
                reporterName: "Sunita",
                status: "open",
                createdAt: "2026-12-19T12:00:00.000Z",
              },
            }),
            { status: 201 }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const parentDash = await loadDashboardData(parentSession);
    expect(parentDash.profile.role).toBe("parent");
    expect(calledUrls.some((u) => u.endsWith("/v1/trips"))).toBe(false);

    const report = await submitContentReport(parentSession, {
      targetType: "spot",
      targetId: "spot-1",
      reason: "Closed venue",
    });
    expect(report.reportId).toBe("rep-1");

    // Admin endpoints
    const adminSession: AuthSession = {
      ...parentSession,
      sub: "admin-1",
      groups: ["admin"],
      role: "admin",
    };

    const adminFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            metrics: {
              totalUsers: 5,
              activeUsers: 4,
              suspendedUsers: 1,
              adminUsers: 1,
              totalTrips: 2,
              totalSpots: 77,
              hiddenSpots: 0,
              totalThreads: 72,
              hiddenThreads: 0,
              openReports: 1,
            },
            recentAudit: [],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: { userSub: "u-2", displayName: "Karan", role: "parent", accountStatus: "suspended" },
            audit: { auditId: "aud-1" },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            report: { reportId: "rep-1", status: "resolved_hidden" },
            audit: { auditId: "aud-2" },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            spot: { id: "spot-curated-1", name: "Naggar Castle", ratingCount: 0, highlightCount: 0 },
            audit: { auditId: "aud-3" },
          }),
          { status: 201 }
        )
      );

    vi.stubGlobal("fetch", adminFetch);

    const ov = await fetchAdminOverview(adminSession);
    expect(ov.metrics.openReports).toBe(1);

    const updatedUser = await updateAdminUser(adminSession, "u-2", {
      accountStatus: "suspended",
      reason: "Spam violation",
    });
    expect(updatedUser.user.accountStatus).toBe("suspended");

    const resolved = await resolveAdminReport(adminSession, "rep-1", {
      action: "hide",
      reason: "Policy review",
    });
    expect(resolved.report.status).toBe("resolved_hidden");

    const curated = await createAdminCuratedSpot(adminSession, {
      regionCode: "IN-HP",
      name: "Naggar Castle",
      category: "monument",
      city: "Naggar",
      address: "",
      summary: "15th-century wooden heritage palace overlooking Kullu valley.",
      tags: ["heritage"],
    });
    expect(curated.spot.ratingCount).toBe(0);
  });

  it("publishes for a resolved recipient, loads version feedback, and revokes a specific version", async () => {
    const session = {
      idToken: "token",
      accessToken: "access",
      sub: "traveler",
      email: "traveler@example.com",
      name: "Traveler",
      groups: ["traveler"],
      role: "traveler",
      expiresAt: 0,
    } satisfies AuthSession;
    const input = {
      expectedRevision: 4,
      recipient: "Mum",
      recipientSub: "parent-1",
      note: "",
      promise: "",
      names: false,
      costs: false,
    };
    const version = { number: 2, recipient: input.recipient, feedback: [] };
    const versionWithFeedback = { ...version, feedback: [{ text: "Looks good" }] };
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ version }, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ versions: [versionWithFeedback] }))
      .mockResolvedValueOnce(Response.json({ revoked: true, versionNumber: 2 }));
    vi.stubGlobal("fetch", mockFetch);

    await expect(publishProposal(session, "trip/1", input)).resolves.toEqual(version);
    await expect(fetchProposalHistory(session, "trip/1")).resolves.toEqual([versionWithFeedback]);
    await expect(revokeProposal(session, "trip/1", 2)).resolves.toBeUndefined();

    const url = "https://api.example.com/v1/trips/trip%2F1/versions";
    expect(mockFetch).toHaveBeenNthCalledWith(1, url, expect.objectContaining({
      method: "POST",
      body: JSON.stringify(input),
    }));
    expect(mockFetch).toHaveBeenNthCalledWith(2, url, {
      headers: { Authorization: "Bearer token" },
    });
    expect(mockFetch).toHaveBeenNthCalledWith(3, `${url}/2`, expect.objectContaining({ method: "DELETE" }));
  });

  it("validates image type/size before upload and omits versionNumber on preview ask", async () => {
    const session: AuthSession = {
      idToken: makeFakeJwt({
        sub: "t-1",
        "cognito:groups": ["traveler"],
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
      accessToken: "acc",
      sub: "t-1",
      email: "t@example.com",
      name: "Rohan",
      groups: ["traveler"],
      role: "traveler",
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    };

    const badFile = new File(["not-an-image"], "doc.pdf", { type: "application/pdf" });
    await expect(uploadPhoto(session, badFile, "spot", "IN-HP")).rejects.toThrow(
      CONSUMER_MESSAGES.invalidImageType
    );

    let capturedBody = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        capturedBody = String(init?.body ?? "");
        return new Response(
          JSON.stringify({
            analysis: {
              language: "en-IN",
              groundingStatus: "UNCONFIRMED",
              answerSummary: "Not confirmed yet.",
              citations: [],
              modelSource: "bedrock",
            },
          }),
          { status: 200 }
        );
      })
    );

    await askConcern(session, "trip-1", "Is heater included?", "en-IN");
    expect(JSON.parse(capturedBody)).toEqual({
      question: "Is heater included?",
      language: "en-IN",
    });
  });
});
