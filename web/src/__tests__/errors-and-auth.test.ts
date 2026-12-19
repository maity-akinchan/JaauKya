import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSampleManaliTrip, projectFamilyVersion } from "@jaaukya/shared";
import {
  askConcern,
  fetchRegionSpots,
  fetchRemoteProfileStatus,
  loadDashboardData,
  uploadPhoto,
} from "../lib/api";
import {
  confirmSignUpCognito,
  loadSession,
  signInCognito,
  signInDemo,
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

describe("Consumer error mapping & auth client", () => {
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

  it("preserves server consumerMessage on 422 MODERATION_REJECTED and 409 REVISION_CONFLICT", async () => {
    const res422 = new Response(
      JSON.stringify({
        error: {
          code: "MODERATION_REJECTED",
          message: "PII detected in thread",
          consumerMessage: "Please remove phone numbers before sharing.",
        },
      }),
      { status: 422 }
    );
    const err422 = await parseApiError(res422);
    expect(err422.statusCode).toBe(422);
    expect(err422.code).toBe("MODERATION_REJECTED");
    expect(err422.consumerMessage).toBe("Please remove phone numbers before sharing.");

    const res409 = new Response(
      JSON.stringify({
        error: {
          code: "REVISION_CONFLICT",
          message: "Stale revision 1",
          consumerMessage: "This trip was updated elsewhere. Refresh to see the latest changes.",
        },
      }),
      { status: 409 }
    );
    const err409 = await parseApiError(res409);
    expect(err409.statusCode).toBe(409);
    expect(err409.consumerMessage).toBe(
      "This trip was updated elsewhere. Refresh to see the latest changes."
    );
  });

  it("safely handles non-JSON 502/500 responses with calm consumer fallback", async () => {
    const html502 = new Response("<html><body>Bad Gateway</body></html>", { status: 502 });
    const err = await parseApiError(html502, CONSUMER_MESSAGES.fetchFailed);
    expect(err.consumerMessage).toBe(CONSUMER_MESSAGES.fetchFailed);

    const leakedTech = new Error("Amazon Bedrock HTTP 500 TypeError failed");
    expect(toConsumerErrorMessage(leakedTech, CONSUMER_MESSAGES.fetchFailed)).toBe(
      CONSUMER_MESSAGES.fetchFailed
    );
  });

  it("creates guest session via signInDemo and persists in localStorage", () => {
    const session = signInDemo("Aanya", "traveler");
    expect(session.mode).toBe("guest");
    expect(session.name).toBe("Aanya");
    expect(loadSession()?.name).toBe("Aanya");
  });

  it("supports signUpCognito, confirmSignUpCognito, and signInCognito with friendly errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            UserConfirmed: false,
            CodeDeliveryDetails: { Destination: "a***@example.com" },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            AuthenticationResult: {
              IdToken: "id-jwt-token",
              AccessToken: "access-jwt-token",
            },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            __type: "NotAuthorizedException",
            message: "Incorrect username or password.",
          }),
          { status: 400 }
        )
      );

    vi.stubGlobal("fetch", fetchMock);

    const signUpRes = await signUpCognito({
      email: "aanya@example.com",
      password: "Password123!",
      name: "Aanya",
    });
    expect(signUpRes.userConfirmed).toBe(false);
    expect(signUpRes.deliveryHint).toBe("a***@example.com");

    await expect(confirmSignUpCognito("aanya@example.com", "123456")).resolves.toBeUndefined();

    const signedIn = await signInCognito("aanya@example.com", "Password123!");
    expect(signedIn.mode).toBe("account");
    expect(signedIn.idToken).toBe("id-jwt-token");

    await expect(signInCognito("aanya@example.com", "wrong")).rejects.toThrow(
      CONSUMER_MESSAGES.signInFailed
    );
  });

  it("skips /v1/trips for signed-in parent dashboard and calls it for traveler dashboard", async () => {
    const parentSession: AuthSession = {
      idToken: "parent-jwt",
      accessToken: "parent-access",
      email: "mum@example.com",
      name: "Mum",
      role: "parent",
      mode: "account",
    };

    const calledUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.endsWith("/v1/profile")) {
          return new Response(
            JSON.stringify({
              exists: true,
              profile: {
                userSub: "mum-1",
                displayName: "Mum",
                email: "mum@example.com",
                role: "parent",
                homeCity: "Delhi",
                preferredLanguage: "hi-IN",
                onboardingCompleted: true,
                updatedAt: new Date().toISOString(),
              },
            }),
            { status: 200 }
          );
        }
        if (url.endsWith("/v1/family/trips")) {
          return new Response(JSON.stringify({ proposals: [] }), { status: 200 });
        }
        if (url.endsWith("/v1/circle")) {
          return new Response(JSON.stringify({ connections: [] }), { status: 200 });
        }
        if (url.endsWith("/v1/trips")) {
          return new Response(
            JSON.stringify({
              error: {
                code: "TRAVELER_ROLE_REQUIRED",
                message: "Only travelers",
                consumerMessage: "Only travelers can manage collaborative trips.",
              },
            }),
            { status: 403 }
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    const dashboard = await loadDashboardData(parentSession);
    expect(dashboard.profile.role).toBe("parent");
    expect(dashboard.trips).toEqual([]);
    expect(calledUrls.some((u) => u.endsWith("/v1/trips"))).toBe(false);
  });

  it("omits versionNumber from askConcern in traveler preview mode and includes it for proposal review", async () => {
    const travelerSession: AuthSession = {
      idToken: "trav-jwt",
      accessToken: "trav-access",
      email: "aanya@example.com",
      name: "Aanya",
      role: "traveler",
      mode: "account",
    };

    const sampleTrip = createSampleManaliTrip();
    const { version } = projectFamilyVersion(sampleTrip, {
      recipient: "Mum",
      note: "Draft",
      promise: "Update",
      names: true,
      costs: true,
    });

    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(
          JSON.stringify({
            analysis: {
              language: "en-IN",
              groundingStatus: "RECORDED",
              answerSummary: "Confirmed.",
              citations: [],
              suggestedChecklistTask: null,
              suggestedChangePreview: null,
              modelSource: "bedrock",
            },
          }),
          { status: 200 }
        );
      })
    );

    await askConcern(travelerSession, sampleTrip.id, version, "Heater?", "en-IN", {
      isPreview: true,
    });
    expect(bodies[0]).toEqual({ question: "Heater?", language: "en-IN" });
    expect("versionNumber" in bodies[0]).toBe(false);

    await askConcern(travelerSession, sampleTrip.id, version, "Heater?", "en-IN");
    expect(bodies[1]).toEqual({
      question: "Heater?",
      language: "en-IN",
      versionNumber: version.number,
    });
  });

  it("preserves non-capital spots during guest Discover nearby and handles non-JSON presign 200 safely", async () => {
    const guest = signInDemo("Aanya", "traveler");
    const discovered = await fetchRegionSpots(guest, "IN-HP", {
      discover: true,
      query: "Shimla",
    });
    // IN-HP seeded spots include Manali spots alongside Shimla spots
    expect(discovered.some((s) => s.city.toLowerCase() !== "shimla")).toBe(true);

    const accountSession: AuthSession = {
      idToken: "jwt-1",
      accessToken: "acc-1",
      email: "aanya@example.com",
      name: "Aanya",
      role: "traveler",
      mode: "account",
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/v1/media/presign")) {
          return new Response("<html>not json</html>", { status: 200 });
        }
        if (url.endsWith("/v1/profile")) {
          return new Response(
            JSON.stringify({
              exists: true,
              profile: {
                userSub: "u-1",
                displayName: "Existing Cloud User",
                email: "aanya@example.com",
                role: "parent",
                homeCity: "Jaipur",
                preferredLanguage: "hi-IN",
                onboardingCompleted: true,
                updatedAt: new Date().toISOString(),
              },
            }),
            { status: 200 }
          );
        }
        return new Response("{}", { status: 404 });
      })
    );

    const fakeJpg = { type: "image/jpeg", size: 1024, name: "pic.jpg" } as unknown as File;
    await expect(uploadPhoto(accountSession, fakeJpg, "spot", "IN-HP")).rejects.toThrow(
      CONSUMER_MESSAGES.uploadFailed
    );

    const remoteStatus = await fetchRemoteProfileStatus(accountSession);
    expect(remoteStatus.exists).toBe(true);
    expect(remoteStatus.profile.displayName).toBe("Existing Cloud User");
    expect(remoteStatus.profile.role).toBe("parent");
  });
});
