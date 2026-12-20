import type { UserRole } from "@jaaukya/shared";
import { CONSUMER_MESSAGES, sanitizeConsumerMessage } from "./errors";

export interface AuthSession {
  idToken: string;
  accessToken: string;
  refreshToken?: string;
  sub: string;
  email: string;
  name: string;
  groups: string[];
  role: UserRole;
  expiresAt: number; // unix epoch seconds (0 when non-JWT test token)
}

export type CognitoSession = AuthSession;

const STORAGE_KEY = "jaaukya_session_v2";
const LEGACY_STORAGE_KEY = "jaaukya_parent_session_v1";

interface DecodedJwtPayload {
  sub?: string;
  email?: string;
  name?: string;
  "cognito:username"?: string;
  "cognito:groups"?: string[] | string;
  exp?: number;
}

export function decodeJwtPayload(token: string): DecodedJwtPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const json =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("utf8");
    return JSON.parse(json) as DecodedJwtPayload;
  } catch {
    return null;
  }
}

function parseGroups(raw: string[] | string | undefined): string[] {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (typeof raw === "string") {
    return raw
      .replace(/^\[|\]$/g, "")
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function deriveRoleFromGroups(groups: string[], fallback?: UserRole): UserRole {
  if (groups.includes("admin")) return "admin";
  if (groups.includes("parent") && !groups.includes("traveler")) return "parent";
  if (groups.includes("traveler")) return "traveler";
  return fallback ?? "traveler";
}

export function isTokenExpired(expiresAt: number, skewSeconds = 30): boolean {
  if (!expiresAt || expiresAt <= 0) return false;
  return Date.now() / 1000 >= expiresAt - skewSeconds;
}

export function isAdminSession(session: AuthSession | null | undefined): boolean {
  if (!session) return false;
  return session.groups.includes("admin");
}

export function isBackendConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_API_BASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID?.trim() &&
      process.env.NEXT_PUBLIC_AWS_REGION?.trim()
  );
}

export const isAuthConfigured = isBackendConfigured;

export function buildSessionFromTokens(input: {
  idToken: string;
  accessToken: string;
  refreshToken?: string;
  emailFallback?: string;
  nameFallback?: string;
  roleFallback?: UserRole;
}): AuthSession {
  const claims = decodeJwtPayload(input.idToken);
  const groups = parseGroups(claims?.["cognito:groups"]);
  const email = (claims?.email ?? input.emailFallback ?? "").trim().toLowerCase();
  const name =
    claims?.name?.trim() ||
    claims?.["cognito:username"]?.trim() ||
    input.nameFallback?.trim() ||
    email.split("@")[0] ||
    "Member";

  return {
    idToken: input.idToken,
    accessToken: input.accessToken,
    refreshToken: input.refreshToken,
    sub: claims?.sub ?? email,
    email,
    name,
    groups,
    role: deriveRoleFromGroups(groups, input.roleFallback),
    expiresAt: typeof claims?.exp === "number" ? claims.exp : 0,
  };
}

export function loadSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (!parsed || typeof parsed !== "object" || !parsed.idToken?.trim()) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    const expiresAt = typeof parsed.expiresAt === "number" ? parsed.expiresAt : 0;
    if (isTokenExpired(expiresAt)) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    const groups = Array.isArray(parsed.groups) ? parsed.groups.map(String) : [];
    const role: UserRole =
      parsed.role === "admin" || parsed.role === "parent" || parsed.role === "traveler"
        ? parsed.role
        : deriveRoleFromGroups(groups);
    return {
      idToken: String(parsed.idToken),
      accessToken: String(parsed.accessToken ?? ""),
      refreshToken: parsed.refreshToken ? String(parsed.refreshToken) : undefined,
      sub: String(parsed.sub ?? ""),
      email: String(parsed.email ?? ""),
      name: String(parsed.name ?? "Member"),
      groups,
      role: groups.includes("admin") ? "admin" : role === "admin" ? "traveler" : role,
      expiresAt,
    };
  } catch {
    window.localStorage.removeItem(STORAGE_KEY);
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
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  }
}

function getIdpConfig(admin = false): { endpoint: string; clientId: string } {
  const region = process.env.NEXT_PUBLIC_AWS_REGION?.trim();
  const clientId = (admin
    ? process.env.NEXT_PUBLIC_ADMIN_COGNITO_CLIENT_ID
    : process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID)?.trim();
  if (!clientId || !region || !process.env.NEXT_PUBLIC_API_BASE_URL?.trim()) {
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
  if (rawType.includes("NotAuthorizedException") && /disabled/i.test(rawMsg)) {
    return CONSUMER_MESSAGES.accountSuspended;
  }
  if (rawType.includes("NotAuthorizedException") || rawType.includes("UserNotFoundException")) {
    return CONSUMER_MESSAGES.signInFailed;
  }
  if (rawType.includes("UsernameExistsException")) {
    return "An account with this email already exists. Try signing in instead.";
  }
  if (rawType.includes("InvalidPasswordException")) {
    return "Please choose a password with at least 8 characters, including upper/lowercase letters and numbers.";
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
  const trimmedEmail = email.trim().toLowerCase();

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
    | { IdToken?: string; AccessToken?: string; RefreshToken?: string }
    | undefined;

  if (!res.ok || !authResult?.IdToken) {
    throw new Error(mapAuthError(payload, CONSUMER_MESSAGES.signInFailed));
  }

  const session = buildSessionFromTokens({
    idToken: String(authResult.IdToken),
    accessToken: String(authResult.AccessToken ?? ""),
    refreshToken: authResult.RefreshToken ? String(authResult.RefreshToken) : undefined,
    emailFallback: trimmedEmail,
  });
  saveSession(session);
  return session;
}

export async function signInAdminCognito(
  email: string,
  password: string,
  totpCode?: string
): Promise<{ session?: AuthSession; needsMfa: boolean }> {
  const region = process.env.NEXT_PUBLIC_AWS_REGION?.trim();
  const clientId = process.env.NEXT_PUBLIC_ADMIN_COGNITO_CLIENT_ID?.trim();
  if (!region || !clientId) throw new Error(CONSUMER_MESSAGES.authUnavailable);
  const endpoint = `https://cognito-idp.${region}.amazonaws.com/`;
  const trimmedEmail = email.trim().toLowerCase();
  const headers = {
    "Content-Type": "application/x-amz-json-1.1",
    "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
  };
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        AuthFlow: "USER_PASSWORD_AUTH",
        ClientId: clientId,
        AuthParameters: { USERNAME: trimmedEmail, PASSWORD: password },
      }),
    });
  } catch {
    throw new Error(CONSUMER_MESSAGES.signInFailed);
  }
  const challenge = await safeParseJson(response);
  if (!response.ok) throw new Error(mapAuthError(challenge, CONSUMER_MESSAGES.signInFailed));
  if (challenge.ChallengeName === "SOFTWARE_TOKEN_MFA") {
    if (!totpCode?.trim()) return { needsMfa: true };
    const challengeSession = typeof challenge.Session === "string" ? challenge.Session : "";
    let mfaResponse: Response;
    try {
      mfaResponse = await fetch(endpoint, {
        method: "POST",
        headers: {
          ...headers,
          "X-Amz-Target": "AWSCognitoIdentityProviderService.RespondToAuthChallenge",
        },
        body: JSON.stringify({
          ChallengeName: "SOFTWARE_TOKEN_MFA",
          ClientId: clientId,
          Session: challengeSession,
          ChallengeResponses: { USERNAME: trimmedEmail, SOFTWARE_TOKEN_MFA_CODE: totpCode.trim() },
        }),
      });
    } catch {
      throw new Error(CONSUMER_MESSAGES.signInFailed);
    }
    const result = await safeParseJson(mfaResponse);
    if (!mfaResponse.ok) throw new Error(mapAuthError(result, CONSUMER_MESSAGES.signInFailed));
    const authResult = result.AuthenticationResult as { IdToken?: string; AccessToken?: string; RefreshToken?: string } | undefined;
    if (!authResult?.IdToken) throw new Error(CONSUMER_MESSAGES.signInFailed);
    const session = buildSessionFromTokens({
      idToken: authResult.IdToken,
      accessToken: String(authResult.AccessToken ?? ""),
      refreshToken: authResult.RefreshToken,
      emailFallback: trimmedEmail,
    });
    if (!session.groups.includes("admin")) throw new Error(CONSUMER_MESSAGES.adminRequired);
    saveSession(session);
    return { session, needsMfa: false };
  }
  if (challenge.ChallengeName) {
    throw new Error("Admin sign-in requires a registered authenticator app. Contact the account operator.");
  }
  const authResult = challenge.AuthenticationResult as { IdToken?: string; AccessToken?: string; RefreshToken?: string } | undefined;
  if (!authResult?.IdToken) throw new Error(CONSUMER_MESSAGES.signInFailed);
  const session = buildSessionFromTokens({
    idToken: authResult.IdToken,
    accessToken: String(authResult.AccessToken ?? ""),
    refreshToken: authResult.RefreshToken,
    emailFallback: trimmedEmail,
  });
  if (!session.groups.includes("admin")) throw new Error(CONSUMER_MESSAGES.adminRequired);
  saveSession(session);
  return { session, needsMfa: false };
}

/**
 * Refreshes an active session using its refresh token.
 */
export async function refreshAuthSession(current: AuthSession): Promise<AuthSession | null> {
  if (!current.refreshToken) return null;
  const { endpoint, clientId } = getIdpConfig(isAdminSession(current));
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
      },
      body: JSON.stringify({
        AuthFlow: "REFRESH_TOKEN_AUTH",
        ClientId: clientId,
        AuthParameters: {
          REFRESH_TOKEN: current.refreshToken,
        },
      }),
    });
    const payload = await safeParseJson(res);
    const authResult = payload.AuthenticationResult as
      | { IdToken?: string; AccessToken?: string }
      | undefined;
    if (!res.ok || !authResult?.IdToken) {
      clearSession();
      return null;
    }
    const next = buildSessionFromTokens({
      idToken: String(authResult.IdToken),
      accessToken: String(authResult.AccessToken ?? current.accessToken),
      refreshToken: current.refreshToken,
      emailFallback: current.email,
      nameFallback: current.name,
      roleFallback: current.role,
    });
    saveSession(next);
    return next;
  } catch {
    return null;
  }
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
  const trimmedEmail = input.email.trim().toLowerCase();
  const trimmedName = input.name.trim() || trimmedEmail.split("@")[0] || "Member";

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
 * Confirms a newly created account with the emailed verification code.
 */
export async function confirmSignUpCognito(email: string, code: string): Promise<void> {
  const { endpoint, clientId } = getIdpConfig();
  const trimmedEmail = email.trim().toLowerCase();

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
        Username: trimmedEmail,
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
 * Resends the email verification code.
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
        Username: email.trim().toLowerCase(),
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
