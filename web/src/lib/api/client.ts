import { clearSession, isTokenExpired, type AuthSession } from "../auth";
import { ApiClientError, CONSUMER_MESSAGES, parseApiError } from "../errors";

function getApiBase(): string {
  return process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, "") ?? "";
}

function requireBackendAndSession(session: AuthSession | null | undefined): {
  baseUrl: string;
  token: string;
} {
  const baseUrl = getApiBase();
  if (!baseUrl) {
    throw new ApiClientError(503, CONSUMER_MESSAGES.serviceUnavailable, "BACKEND_UNAVAILABLE");
  }
  if (!session?.idToken?.trim() || isTokenExpired(session.expiresAt)) {
    clearSession();
    throw new ApiClientError(401, CONSUMER_MESSAGES.signInRequired, "UNAUTHORIZED");
  }
  return { baseUrl, token: session.idToken };
}

export async function safeResponseJson<T>(
  res: Response,
  fallbackError: string = CONSUMER_MESSAGES.fetchFailed
): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(fallbackError);
  }
}

export async function apiFetch(
  session: AuthSession,
  path: string,
  init: RequestInit = {},
  fallbackError: string = CONSUMER_MESSAGES.fetchFailed
): Promise<Response> {
  const { baseUrl, token } = requireBackendAndSession(session);
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError(503, fallbackError, "NETWORK_UNAVAILABLE");
  }
  if (!res.ok) {
    if (res.status === 401) {
      clearSession();
    }
    throw await parseApiError(res, fallbackError);
  }
  return res;
}

export async function apiJson<T>(
  session: AuthSession,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    init?: RequestInit;
    fallbackError?: string;
  } = {}
): Promise<T> {
  const fallback = options.fallbackError ?? CONSUMER_MESSAGES.fetchFailed;
  const init: RequestInit = {
    ...(options.init ?? {}),
    ...(options.method ? { method: options.method } : {}),
    ...(options.body !== undefined
      ? {
          headers: {
            "Content-Type": "application/json",
            ...(options.init?.headers ?? {}),
          },
          body: JSON.stringify(options.body),
        }
      : {}),
  };
  const res = await apiFetch(session, path, init, fallback);
  return safeResponseJson<T>(res, fallback);
}
