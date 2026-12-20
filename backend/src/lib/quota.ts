import type { TripRepositoryPort } from "./dynamo.js";
import { logStructured, rateLimitError } from "./http.js";

export type ExpensiveAction =
  | "social"
  | "assistant"
  | "search"
  | "moderation"
  | "trip_assistant"
  | "circle_invite"
  | "mobile_sms"
  | "mobile_verify"
  | "phone_lookup";

const DEFAULT_LIMITS: Record<ExpensiveAction, number> = {
  social: 40,
  assistant: 5,
  search: 10,
  moderation: 12,
  trip_assistant: 5,
  circle_invite: 10,
  mobile_sms: 2,
  mobile_verify: 8,
  phone_lookup: 6,
};

function configuredLimit(action: ExpensiveAction): number {
  const raw = Number(process.env[`QUOTA_${action.toUpperCase()}_PER_MINUTE`]);
  return Number.isSafeInteger(raw) && raw > 0 ? Math.min(raw, 10_000) : DEFAULT_LIMITS[action];
}

export async function enforceUserQuota(
  repo: Partial<Pick<TripRepositoryPort, "consumeUserQuota">>,
  userSub: string,
  action: ExpensiveAction,
  nowMs = Date.now()
): Promise<void> {
  if (!repo.consumeUserQuota) {
    throw new Error("Atomic user quotas are unavailable.");
  }
  const window = Math.floor(nowMs / 60_000);
  const retryAfterSeconds = Math.max(1, Math.ceil(((window + 1) * 60_000 - nowMs) / 1000));
  const allowed = await repo.consumeUserQuota({
    userSub,
    action,
    window,
    limit: configuredLimit(action),
    expiresAt: Math.ceil(((window + 2) * 60_000) / 1000),
  });
  if (!allowed) {
    logStructured("WARN", "user_quota_exceeded", { action });
    throw rateLimitError(retryAfterSeconds);
  }
}
