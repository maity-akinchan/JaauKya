import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CircleConnectionSchema,
  getRegionByCode,
  getRegionBySlug,
  INDIA_REGIONS,
  MAX_IMAGE_UPLOAD_BYTES,
  SEEDED_SPOTS,
} from "@jaaukya/shared";
import { uploadPhoto } from "../lib/api";
import { signInDemo } from "../lib/auth";
import { CONSUMER_MESSAGES, parseApiError, toConsumerErrorMessage } from "../lib/errors";
import {
  addLocalCircleContact,
  createAndSaveTripFromTemplate,
  getLocalTripById,
  listLocalRegionSpots,
  listLocalRegionThreads,
  loadLocalCircle,
  loadLocalProfile,
  loadLocalTrips,
  rateLocalSpot,
  removeLocalCircleContact,
  saveLocalProfile,
  toggleLocalSpotHighlight,
  validateImageFile,
  type LocalStorageAdapter,
} from "../lib/local-store";

function createMemoryStorage(initial: Record<string, string> = {}): LocalStorageAdapter {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe("Web & consumer contract edge probes (regression)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("API & error mapping boundaries", () => {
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

    it("sanitizes browser/Node network timeouts, TypeError: Failed to fetch, and non-JSON 200 SyntaxError", () => {
      expect(
        toConsumerErrorMessage(new TypeError("Failed to fetch"), CONSUMER_MESSAGES.fetchFailed)
      ).toBe(CONSUMER_MESSAGES.fetchFailed);

      expect(
        toConsumerErrorMessage(new TypeError("Load failed"), CONSUMER_MESSAGES.fetchFailed)
      ).toBe(CONSUMER_MESSAGES.fetchFailed);

      expect(
        toConsumerErrorMessage(new TypeError("fetch failed"), CONSUMER_MESSAGES.fetchFailed)
      ).toBe(CONSUMER_MESSAGES.fetchFailed);

      expect(
        toConsumerErrorMessage(
          new SyntaxError("Unexpected token '<', \"<html>502</html>\" is not valid JSON"),
          CONSUMER_MESSAGES.fetchFailed
        )
      ).toBe(CONSUMER_MESSAGES.fetchFailed);

      expect(
        toConsumerErrorMessage(
          new Error("connect ETIMEDOUT 13.232.10.1:443"),
          CONSUMER_MESSAGES.fetchFailed
        )
      ).toBe(CONSUMER_MESSAGES.fetchFailed);
    });
  });

  describe("Image validation & guest photo upload boundaries", () => {
    it("rejects oversized (>5MB), zero-byte, and unsupported MIME files (image/svg+xml, application/pdf)", async () => {
      expect(validateImageFile({ type: "image/jpeg", size: MAX_IMAGE_UPLOAD_BYTES }).valid).toBe(
        true
      );

      const oversized = validateImageFile({
        type: "image/jpeg",
        size: MAX_IMAGE_UPLOAD_BYTES + 1,
      });
      expect(oversized.valid).toBe(false);
      expect(oversized.error).toBe(CONSUMER_MESSAGES.imageTooLarge);

      const zeroByte = validateImageFile({ type: "image/png", size: 0 });
      expect(zeroByte.valid).toBe(false);

      const svgRes = validateImageFile({ type: "image/svg+xml", size: 1024 });
      expect(svgRes.valid).toBe(false);
      expect(svgRes.error).toBe(CONSUMER_MESSAGES.invalidImageType);

      const pdfRes = validateImageFile({ type: "application/pdf", size: 2048 });
      expect(pdfRes.valid).toBe(false);
      expect(pdfRes.error).toBe(CONSUMER_MESSAGES.invalidImageType);

      vi.stubGlobal("window", {
        localStorage: createMemoryStorage(),
      });
      const guest = signInDemo("Aanya", "traveler");
      const fakeSvg = { type: "image/svg+xml", size: 1024, name: "evil.svg" } as unknown as File;
      await expect(uploadPhoto(guest, fakeSvg, "spot", "IN-HP")).rejects.toThrow(
        CONSUMER_MESSAGES.invalidImageType
      );

      const fakeLarge = {
        type: "image/webp",
        size: MAX_IMAGE_UPLOAD_BYTES + 10,
        name: "huge.webp",
      } as unknown as File;
      await expect(uploadPhoto(guest, fakeLarge, "spot", "IN-HP")).rejects.toThrow(
        CONSUMER_MESSAGES.imageTooLarge
      );
    });
  });

  describe("local-store edge cases", () => {
    it("recovers safely from syntactically corrupt and wrong-shape JSON in localStorage", () => {
      const syntaxCorrupt = createMemoryStorage({
        jaaukya_profile_v2: "{not-json",
        jaaukya_circle_v2: "[broken",
        jaaukya_trips_v2: "undefined",
        jaaukya_custom_spots_v2: "{bad",
        jaaukya_spot_stats_v2: "{bad",
        jaaukya_custom_threads_v2: "{bad",
      });
      expect(loadLocalProfile(syntaxCorrupt).role).toBe("traveler");
      expect(loadLocalCircle(syntaxCorrupt)).toEqual([]);
      expect(loadLocalTrips(syntaxCorrupt)).toEqual([]);
      expect(listLocalRegionSpots("IN-HP", undefined, syntaxCorrupt).length).toBeGreaterThanOrEqual(
        2
      );
      expect(listLocalRegionThreads("IN-HP", syntaxCorrupt).length).toBeGreaterThanOrEqual(2);

      // Valid JSON but wrong shape (null / object instead of array)
      const wrongShape = createMemoryStorage({
        jaaukya_profile_v2: "null",
        jaaukya_circle_v2: "null",
        jaaukya_trips_v2: "{}",
        jaaukya_custom_spots_v2: "null",
        jaaukya_spot_stats_v2: "null",
        jaaukya_custom_threads_v2: "{}",
      });
      expect(loadLocalProfile(wrongShape).role).toBe("traveler");
      expect(loadLocalCircle(wrongShape)).toEqual([]);
      expect(loadLocalTrips(wrongShape)).toEqual([]);
      expect(() =>
        createAndSaveTripFromTemplate("IN-HP", { origin: "Delhi" }, wrongShape)
      ).not.toThrow();
      expect(listLocalRegionSpots("IN-HP", undefined, wrongShape).length).toBeGreaterThanOrEqual(2);
      expect(listLocalRegionThreads("IN-HP", wrongShape).length).toBeGreaterThanOrEqual(2);
    });

    it("supports switching roles traveler <-> parent and preserves profile fields", () => {
      const storage = createMemoryStorage();
      const asTraveler = saveLocalProfile(
        { displayName: "Aanya", role: "traveler", homeCity: "Pune", onboardingCompleted: true },
        storage
      );
      expect(asTraveler.role).toBe("traveler");

      const asParent = saveLocalProfile({ role: "parent" }, storage);
      expect(asParent.role).toBe("parent");
      expect(asParent.displayName).toBe("Aanya");
      expect(asParent.homeCity).toBe("Pune");

      const backToTraveler = saveLocalProfile({ role: "traveler" }, storage);
      expect(backToTraveler.role).toBe("traveler");
      expect(loadLocalProfile(storage).onboardingCompleted).toBe(true);
    });

    it("rejects empty circle contacts and safely handles duplicate/non-existent removal", () => {
      const storage = createMemoryStorage();

      expect(() =>
        addLocalCircleContact(
          { displayName: "   ", email: "empty@example.com", relation: "friend", role: "traveler" },
          storage
        )
      ).toThrow();

      const c1 = addLocalCircleContact(
        { displayName: "Rohan", email: "ROHAN@Example.com", relation: "friend", role: "traveler" },
        storage
      );
      expect(CircleConnectionSchema.safeParse(c1).success).toBe(true);
      expect(c1.email).toBe("rohan@example.com");

      // Removing a non-existent ID is a no-op
      expect(removeLocalCircleContact("non-existent-id", storage)).toHaveLength(1);
      expect(removeLocalCircleContact(c1.connectionId, storage)).toHaveLength(0);
    });

    it("clones predefined or region-synthesized templates into trips for all 36 regions and rates/highlights seeded spots", () => {
      const storage = createMemoryStorage();

      for (const region of INDIA_REGIONS) {
        const trip = createAndSaveTripFromTemplate(region.code, { origin: "Delhi" }, storage);
        expect(trip.regionCode).toBe(region.code);
        expect(trip.origin).toBe("Delhi");
        expect(getLocalTripById(trip.id, storage)?.id).toBe(trip.id);
      }
      expect(loadLocalTrips(storage)).toHaveLength(36);

      const seededSpot = SEEDED_SPOTS.find((s) => s.regionCode === "IN-HP")!;
      expect(seededSpot).toBeDefined();

      const hl = toggleLocalSpotHighlight(seededSpot, storage);
      expect(hl.highlighted).toBe(true);
      expect(hl.spot.highlightCount).toBe(seededSpot.highlightCount + 1);

      const rated = rateLocalSpot(hl.spot, 5, storage);
      expect(rated.ratingCount).toBe(seededSpot.ratingCount + 1);

      const rerated = rateLocalSpot(rated, 2, storage);
      expect(rerated.ratingCount).toBe(seededSpot.ratingCount + 1);

      const listed = listLocalRegionSpots("IN-HP", undefined, storage).find(
        (s) => s.id === seededSpot.id
      );
      expect(listed?.highlightedByUser).toBe(true);
      expect(listed?.ratingCount).toBe(seededSpot.ratingCount + 1);
    });
  });

  describe("36 IndiaRegion slug parity across shared, Android seeds, and docs", () => {
    it("resolves every IN-* slug cleanly across shared/, jaaukya_seeds.json, and docs/state-artwork-prompts.md", () => {
      const rootDir = path.resolve(__dirname, "../../..");
      const androidSeeds = JSON.parse(
        fs.readFileSync(path.join(rootDir, "app/src/main/res/raw/jaaukya_seeds.json"), "utf8")
      ) as {
        regions: Array<{ code: string; slug: string; name: string }>;
      };
      const promptsMd = fs.readFileSync(
        path.join(rootDir, "docs/state-artwork-prompts.md"),
        "utf8"
      );

      expect(INDIA_REGIONS).toHaveLength(36);
      expect(androidSeeds.regions).toHaveLength(36);

      const androidByCode = new Map(androidSeeds.regions.map((r) => [r.code, r]));
      const androidBySlug = new Map(androidSeeds.regions.map((r) => [r.slug, r]));

      for (const region of INDIA_REGIONS) {
        expect(getRegionBySlug(region.slug)?.code).toBe(region.code);
        expect(getRegionByCode(region.code)?.slug).toBe(region.slug);

        const androidRegion = androidByCode.get(region.code);
        expect(androidRegion?.slug).toBe(region.slug);
        expect(androidBySlug.get(region.slug)?.code).toBe(region.code);

        expect(promptsMd).toContain(`(\`${region.code}\`)`);
        expect(promptsMd).toContain(`\`${region.slug}.webp\``);
        expect(promptsMd).toContain(`\`region_${region.slug.replace(/-/g, "_")}.webp\``);
      }
    });
  });
});
