import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getRegionByCode,
  getRegionBySlug,
  INDIA_REGIONS,
  MAX_IMAGE_UPLOAD_BYTES,
  SEEDED_COMMUNITY_THREADS,
  SEEDED_SPOTS,
} from "@jaaukya/shared";
import { validateImageFile } from "../lib/api";
import { CONSUMER_MESSAGES, parseApiError, toConsumerErrorMessage } from "../lib/errors";

describe("Web & consumer contract security & realism regression tests", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("handles HTML 502 error pages, empty bodies across status codes, 422 moderation, and 409 conflicts", async () => {
    const html502 = new Response("<html><head><title>502 Bad Gateway</title></head></html>", {
      status: 502,
      headers: { "Content-Type": "text/html" },
    });
    const err502 = await parseApiError(html502, CONSUMER_MESSAGES.fetchFailed);
    expect(err502.statusCode).toBe(502);
    expect(err502.consumerMessage).toBe(CONSUMER_MESSAGES.fetchFailed);

    const empty500 = new Response("", { status: 500 });
    expect((await parseApiError(empty500, CONSUMER_MESSAGES.saveFailed)).consumerMessage).toBe(
      CONSUMER_MESSAGES.saveFailed
    );

    const empty422 = new Response("", { status: 422 });
    const errEmpty422 = await parseApiError(empty422);
    expect(errEmpty422.code).toBe("MODERATION_REJECTED");
    expect(errEmpty422.consumerMessage).toBe(CONSUMER_MESSAGES.moderationDefault);

    const empty409 = new Response("", { status: 409 });
    const errEmpty409 = await parseApiError(empty409);
    expect(errEmpty409.code).toBe("REVISION_CONFLICT");
    expect(errEmpty409.consumerMessage).toBe(CONSUMER_MESSAGES.revisionConflict);

    const leaky422 = new Response(
      JSON.stringify({
        error: {
          code: "MODERATION_REJECTED",
          message: "Bedrock blocked text",
          consumerMessage: "Amazon Bedrock rejected this post",
        },
      }),
      { status: 422 }
    );
    expect((await parseApiError(leaky422)).consumerMessage).toBe(
      CONSUMER_MESSAGES.moderationDefault
    );
  });

  it("sanitizes browser/Node network failures and validates image uploads", () => {
    expect(
      toConsumerErrorMessage(new TypeError("Failed to fetch"), CONSUMER_MESSAGES.fetchFailed)
    ).toBe(CONSUMER_MESSAGES.fetchFailed);
    expect(
      toConsumerErrorMessage(new SyntaxError("Unexpected token < in JSON"), CONSUMER_MESSAGES.fetchFailed)
    ).toBe(CONSUMER_MESSAGES.fetchFailed);

    expect(validateImageFile({ type: "image/jpeg", size: 512_000 })).toBeNull();
    expect(validateImageFile({ type: "image/gif", size: 100 })).toBe(
      CONSUMER_MESSAGES.invalidImageType
    );
    expect(validateImageFile({ type: "image/png", size: MAX_IMAGE_UPLOAD_BYTES + 1 })).toBe(
      CONSUMER_MESSAGES.imageTooLarge
    );
  });

  it("verifies all 36 regions resolve cleanly with honest zero-fake-vote starter data", () => {
    expect(INDIA_REGIONS).toHaveLength(36);
    for (const region of INDIA_REGIONS) {
      expect(getRegionByCode(region.code)?.slug).toBe(region.slug);
      expect(getRegionBySlug(region.slug)?.code).toBe(region.code);
    }
    expect(SEEDED_SPOTS.every((s) => s.ratingCount === 0 && s.highlightCount === 0)).toBe(true);
    expect(SEEDED_COMMUNITY_THREADS.every((t) => t.likeCount === 0 && t.commentCount === 0)).toBe(true);
  });

  it("ensures zero guest bypass or signInDemo references remain anywhere in web/src", () => {
    const webSrc = path.resolve(__dirname, "..");
    const stack = [webSrc];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "__tests__" || entry.name === "fonts") continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const content = fs.readFileSync(full, "utf8");
          expect(content, `Found signInDemo in ${full}`).not.toContain("signInDemo");
          expect(content, `Found guest-token in ${full}`).not.toContain("guest-token");
        }
      }
    }
  });
});
