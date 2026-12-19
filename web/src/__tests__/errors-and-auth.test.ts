import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  confirmSignUpCognito,
  loadSession,
  signInCognito,
  signInDemo,
  signUpCognito,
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
});
