import {
  assertModerationApproved,
  type ModerationContext,
  type ModerationPort,
} from "../services/moderation.js";
import type { TripRepositoryPort } from "./dynamo.js";
import { HttpError } from "./http.js";
import { enforceUserQuota } from "./quota.js";

export interface ModerateWithQuotaOptions {
  moderation: ModerationPort;
  repo: Partial<Pick<TripRepositoryPort, "consumeUserQuota">>;
  userSub: string;
  text: string;
  context: ModerationContext;
}

/**
 * Enforces per-user moderation quota, runs provider moderation, rejects
 * policy-violating text with HttpError(422), and queues provider outages or
 * language-coverage gaps as `"pending"` for retry/manual review.
 */
export async function moderateWithQuota(
  opts: ModerateWithQuotaOptions
): Promise<"active" | "pending"> {
  await enforceUserQuota(opts.repo, opts.userSub, "moderation");
  try {
    const decision = await opts.moderation.moderateContent({
      text: opts.text,
      context: opts.context,
    });
    assertModerationApproved(decision);
    return decision.status === "PENDING" ? "pending" : "active";
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (process.env.MODERATION_FALLBACK_MODE !== "allow_deterministic") {
      return "pending";
    }
    throw err;
  }
}
