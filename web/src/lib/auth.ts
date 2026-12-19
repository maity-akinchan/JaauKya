import type { UserRole } from "@jaaukya/shared";
import { CONSUMER_MESSAGES, sanitizeConsumerMessage } from "./errors";

export interface AuthSession {
  idToken: string;
  accessToken: string;
  email: string;
  name: string;
  role?: UserRole;
  mode: "account" | "guest";
}

// Backward-compatible type alias for existing imports
export type CognitoSession = AuthSession;

const STORAGE_KEY = "jaaukya_parent_session_v1";

export function isGuestSession(session: AuthSession | null | undefined): boolean {
  if (!session) return true;
  return session.mode === "guest";
}

export function isAuthConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_API_BASE_URL &&
      process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID &&
      process.env.NEXT_PUBLIC_AWS_REGION
  );
}

export function loadSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Record<keyof AuthSession, unknown>>;
    if (!parsed || typeof parsed !== "object") return null;
    const rawMode = String(parsed.mode ?? "");
    const normalizedMode: "account" | "guest" =
      rawMode === "guest" || rawMode === "demo" ? "guest" : "account";
    return {
      idToken: String(parsed.idToken ?? ""),
      accessToken: String(parsed.accessToken ?? ""),
      email: String(parsed.email ?? ""),
      name: String(parsed.name ?? "Traveler"),
      role: parsed.role === "parent" || parsed.role === "traveler" ? parsed.role : undefined,
      mode: normalizedMode,
    };
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession): void {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }
}

export function clearSession(): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}

export function signInDemo(name = "Guest", role: UserRole = "traveler"): AuthSession {
  const session: AuthSession = {
    idToken: "guest-token",
    accessToken: "guest-token",
    email: "guest@jaaukya.local",
    name: name.trim() || "Guest",
    role,
    mode: "guest",
  };
  saveSession(session);
  return session;
}

function getIdpConfig(): { endpoint: string; clientId: string } {
  const region = process.env.NEXT_PUBLIC_AWS_REGION ?? "ap-south-1";
  const clientId = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;
  if (!clientId) {
    throw new Error(CONSUMER_MESSAGES.authUnavailable);
  }
  return {
    endpoint: `https://cognito-idp.${region}.amazonaws.com/`,
    clientId,
  };
}

async function safeParseJson(res: Response): Promise<Record<string, unknown>> {
  try {
    const text = await res.text();
    if (!text.trim()) return {};
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function mapAuthError(payload: Record<string, unknown>, fallback: string): string {
  const rawType = typeof payload.__type === "string" ? payload.__type : "";
  const rawMsg = typeof payload.message === "string" ? payload.message : "";

  if (rawType.includes("UserNotConfirmedException")) {
    return "Please verify your email with the confirmation code first.";
  }
  if (rawType.includes("NotAuthorizedException") || rawType.includes("UserNotFoundException")) {
    return CONSUMER_MESSAGES.signInFailed;
  }
  if (rawType.includes("UsernameExistsException")) {
    return "An account with this email already exists. Try signing in instead.";
  }
  if (rawType.includes("InvalidPasswordException")) {
    return "Please choose a password with at least 8 characters, including letters and numbers.";
  }
  if (rawType.includes("CodeMismatchException") || rawType.includes("ExpiredCodeException")) {
    return CONSUMER_MESSAGES.confirmFailed;
  }
  if (rawType.includes("TooManyRequestsException") || rawType.includes("LimitExceededException")) {
    return "Too many attempts right now. Please wait a moment and try again.";
  }

  return sanitizeConsumerMessage(rawMsg, fallback);
}

/**
 * Authenticates a user account with email and password.
 */
export async function signInCognito(email: string, password: string): Promise<AuthSession> {
  const { endpoint, clientId } = getIdpConfig();
  const trimmedEmail = email.trim();

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
      },
      body: JSON.stringify({
        AuthFlow: "USER_PASSWORD_AUTH",
        ClientId: clientId,
        AuthParameters: {
          USERNAME: trimmedEmail,
          PASSWORD: password,
        },
      }),
    });
  } catch {
    throw new Error(CONSUMER_MESSAGES.signInFailed);
  }

  const payload = await safeParseJson(res);
  const authResult = payload.AuthenticationResult as
    | { IdToken?: string; AccessToken?: string }
    | undefined;

  if (!res.ok || !authResult?.IdToken) {
    throw new Error(mapAuthError(payload, CONSUMER_MESSAGES.signInFailed));
  }

  const session: AuthSession = {
    idToken: String(authResult.IdToken),
    accessToken: String(authResult.AccessToken ?? ""),
    email: trimmedEmail,
    name: trimmedEmail.split("@")[0] || "Traveler",
    mode: "account",
  };
  saveSession(session);
  return session;
}

/**
 * Creates a new user account and sends an email verification code.
 */
export async function signUpCognito(input: {
  email: string;
  password: string;
  name: string;
}): Promise<{ userConfirmed: boolean; deliveryHint?: string }> {
  const { endpoint, clientId } = getIdpConfig();
  const trimmedEmail = input.email.trim();
  const trimmedName = input.name.trim() || trimmedEmail.split("@")[0] || "Traveler";

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.SignUp",
      },
      body: JSON.stringify({
        ClientId: clientId,
        Username: trimmedEmail,
        Password: input.password,
        UserAttributes: [
          { Name: "email", Value: trimmedEmail },
          { Name: "name", Value: trimmedName },
        ],
      }),
    });
  } catch {
    throw new Error(CONSUMER_MESSAGES.signUpFailed);
  }

  const payload = await safeParseJson(res);
  if (!res.ok) {
    throw new Error(mapAuthError(payload, CONSUMER_MESSAGES.signUpFailed));
  }

  const delivery = payload.CodeDeliveryDetails as { Destination?: string } | undefined;
  return {
    userConfirmed: Boolean(payload.UserConfirmed),
    deliveryHint: delivery?.Destination,
  };
}

/**
 * Verifies a newly registered account using the email confirmation code.
 */
export async function confirmSignUpCognito(email: string, code: string): Promise<void> {
  const { endpoint, clientId } = getIdpConfig();
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.ConfirmSignUp",
      },
      body: JSON.stringify({
        ClientId: clientId,
        Username: email.trim(),
        ConfirmationCode: code.trim(),
      }),
    });
  } catch {
    throw new Error(CONSUMER_MESSAGES.confirmFailed);
  }

  const payload = await safeParseJson(res);
  if (!res.ok) {
    throw new Error(mapAuthError(payload, CONSUMER_MESSAGES.confirmFailed));
  }
}

/**
 * Resends the email verification code for an unconfirmed account.
 */
export async function resendConfirmationCode(email: string): Promise<void> {
  const { endpoint, clientId } = getIdpConfig();
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.ResendConfirmationCode",
      },
      body: JSON.stringify({
        ClientId: clientId,
        Username: email.trim(),
      }),
    });
  } catch {
    throw new Error("Unable to resend the code right now. Please try again.");
  }

  const payload = await safeParseJson(res);
  if (!res.ok) {
    throw new Error(mapAuthError(payload, "Unable to resend the code right now. Please try again."));
  }
}
