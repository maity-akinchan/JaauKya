import { describe, expect, it } from "vitest";
import { enforceUserQuota } from "../lib/quota.js";
import { HttpError } from "../lib/http.js";

describe("per-user provider quotas", () => {
  it("enforces action and user-scoped limits atomically and supplies retry guidance", async () => {
    const counts = new Map<string, number>();
    const repo = {
      async consumeUserQuota(input: { userSub: string; action: string; window: number; limit: number }) {
        const key = `${input.userSub}:${input.action}:${input.window}`;
        const count = counts.get(key) ?? 0;
        if (count >= input.limit) return false;
        counts.set(key, count + 1);
        return true;
      },
    };
    const now = 120_500;
    await Promise.all(Array.from({ length: 5 }, () => enforceUserQuota(repo, "u1", "assistant", now)));
    await expect(enforceUserQuota(repo, "u1", "assistant", now)).rejects.toMatchObject({
      statusCode: 429,
      code: "RATE_LIMITED",
      retryAfterSeconds: 60,
    } satisfies Partial<HttpError>);
    await expect(enforceUserQuota(repo, "u2", "assistant", now)).resolves.toBeUndefined();
    await expect(enforceUserQuota(repo, "u1", "search", now)).resolves.toBeUndefined();
    await expect(enforceUserQuota(repo, "u1", "assistant", now + 60_000)).resolves.toBeUndefined();
  });
});
