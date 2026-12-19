export interface CognitoSession {
  idToken: string;
  accessToken: string;
  email: string;
  name: string;
  mode: "aws" | "demo";
}

const STORAGE_KEY = "jaaukya_parent_session_v1";

export function isAwsConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_API_BASE_URL &&
      process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID &&
      process.env.NEXT_PUBLIC_AWS_REGION
  );
}

export function loadSession(): CognitoSession | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CognitoSession;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}

export function signInDemo(name = "Mum"): CognitoSession {
  const session: CognitoSession = {
    idToken: "demo-token",
    accessToken: "demo-token",
    email: "mum@demo.jaaukya",
    name,
    mode: "demo",
  };
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }
  return session;
}

/**
 * Authenticates a Cognito parent account using USER_PASSWORD_AUTH against
 * Amazon Cognito Identity Provider (no secret required for public SPA clients).
 */
export async function signInCognito(email: string, password: string): Promise<CognitoSession> {
  const region = process.env.NEXT_PUBLIC_AWS_REGION ?? "ap-south-1";
  const clientId = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID;
  if (!clientId) {
    throw new Error("Cognito client ID is not configured.");
  }

  const endpoint = `https://cognito-idp.${region}.amazonaws.com/`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
    },
    body: JSON.stringify({
      AuthFlow: "USER_PASSWORD_AUTH",
      ClientId: clientId,
      AuthParameters: {
        USERNAME: email.trim(),
        PASSWORD: password,
      },
    }),
  });

  const payload = await res.json();
  if (!res.ok || !payload.AuthenticationResult?.IdToken) {
    throw new Error(payload.message ?? "Sign in failed. Check email and password.");
  }

  const idToken = String(payload.AuthenticationResult.IdToken);
  const accessToken = String(payload.AuthenticationResult.AccessToken);
  const session: CognitoSession = {
    idToken,
    accessToken,
    email: email.trim(),
    name: email.split("@")[0],
    mode: "aws",
  };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  return session;
}
