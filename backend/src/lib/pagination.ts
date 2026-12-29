import { HttpError } from "./http.js";

export function encodeCursor(lastKey?: Record<string, unknown>): string | undefined {
  return lastKey ? Buffer.from(JSON.stringify(lastKey)).toString("base64url") : undefined;
}

export function decodeCursor(cursor?: string): Record<string, unknown> | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Cursor must be an object");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "INVALID_CURSOR", "Invalid pagination cursor.");
  }
}

export function parseLimitParam(
  raw: string | undefined,
  defaultLimit = 50,
  maxLimit = 200
): number {
  if (raw === undefined || raw.trim() === "") return defaultLimit;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return defaultLimit;
  return Math.min(maxLimit, Math.floor(parsed));
}
