import { describe, expect, it } from "vitest";
import {
  buildExportedSeedsBundle,
  calculateCost,
  createTripFromRegionTemplate,
  INDIA_REGIONS,
  listStates,
  listUnionTerritories,
  moderateTextLocally,
  PREDEFINED_TRIP_TEMPLATES,
  projectFamilyVersion,
  SEEDED_COMMUNITY_THREADS,
  SEEDED_SPOTS,
  SEEDED_UPCOMING_EVENTS,
} from "./index.js";

describe("Jaau Kya? v2 Regression & Differential Parity Probes", () => {
  it("enforces exact 28 states + 8 UTs, contiguous artIndex 0..35, and zero duplicate IDs across all seeds", () => {
    expect(INDIA_REGIONS).toHaveLength(36);
    expect(listStates()).toHaveLength(28);
    expect(listUnionTerritories()).toHaveLength(8);

    const artIndexes = INDIA_REGIONS.map((r) => r.artIndex).sort((a, b) => a - b);
    expect(artIndexes).toEqual(Array.from({ length: 36 }, (_, i) => i));

    const names = new Set(INDIA_REGIONS.map((r) => r.name.toLowerCase()));
    const codes = new Set(INDIA_REGIONS.map((r) => r.code));
    const slugs = new Set(INDIA_REGIONS.map((r) => r.slug));
    expect(names.size).toBe(36);
    expect(codes.size).toBe(36);
    expect(slugs.size).toBe(36);

    for (const region of INDIA_REGIONS) {
      expect(region.centroid.lat).toBeGreaterThanOrEqual(6);
      expect(region.centroid.lat).toBeLessThanOrEqual(38);
      expect(region.centroid.lng).toBeGreaterThanOrEqual(68);
      expect(region.centroid.lng).toBeLessThanOrEqual(98);
    }

    expect(PREDEFINED_TRIP_TEMPLATES.length).toBeGreaterThanOrEqual(12);
    expect(new Set(PREDEFINED_TRIP_TEMPLATES.map((t) => t.templateId)).size).toBe(
      PREDEFINED_TRIP_TEMPLATES.length
    );

    expect(SEEDED_SPOTS.length).toBeGreaterThanOrEqual(77);
    expect(new Set(SEEDED_SPOTS.map((s) => s.id)).size).toBe(SEEDED_SPOTS.length);

    expect(SEEDED_COMMUNITY_THREADS.length).toBeGreaterThanOrEqual(72);
    expect(new Set(SEEDED_COMMUNITY_THREADS.map((t) => t.id)).size).toBe(
      SEEDED_COMMUNITY_THREADS.length
    );

    expect(SEEDED_UPCOMING_EVENTS.length).toBeGreaterThanOrEqual(36);
    expect(new Set(SEEDED_UPCOMING_EVENTS.map((e) => e.id)).size).toBe(
      SEEDED_UPCOMING_EVENTS.length
    );
  });

  it("verifies seeded spot ratingSum/ratingCount/averageRating parity and template family projections", () => {
    for (const spot of SEEDED_SPOTS) {
      const expectedAvg =
        spot.ratingCount > 0 ? Number((spot.ratingSum / spot.ratingCount).toFixed(2)) : 0;
      expect(Math.abs(spot.averageRating - expectedAvg)).toBeLessThanOrEqual(0.011);
    }

    for (const tpl of PREDEFINED_TRIP_TEMPLATES) {
      expect(calculateCost(tpl.trip).total).toBeGreaterThan(0);
      const { version } = projectFamilyVersion(tpl.trip, { names: false, costs: false });
      expect(version.trip.options).toHaveLength(1);
      expect(version.trip.options[0].prices).toEqual([]);
      expect(version.trip.budget).toBe(0);
      expect(version.trip.checkIns).toEqual([]);
    }

    for (const region of INDIA_REGIONS) {
      const trip = createTripFromRegionTemplate(region.code);
      expect(trip.regionCode).toBe(region.code);
      expect(calculateCost(trip).total).toBeGreaterThan(0);
    }
  });

  it("confirms zero weather/safety commitments or AWS infrastructure strings across exported seeds", () => {
    const serialized = JSON.stringify(buildExportedSeedsBundle());
    const forbidden: RegExp[] = [
      /\bweather\b/i,
      /\bforecast\b/i,
      /\brainy\b/i,
      /\bsunny\b/i,
      /\bcelsius\b/i,
      /\bfahrenheit\b/i,
      /\d+\s?°\s?[CF]\b/i,
      /\bsafe\b/i,
      /\bsafety\b/i,
      /\bguaranteed\b/i,
      /\baws\b/i,
      /\bamazon\b/i,
      /\bcognito\b/i,
      /\bdynamodb\b/i,
      /\bbedrock\b/i,
      /\bcomprehend\b/i,
    ];
    for (const pattern of forbidden) {
      expect(serialized).not.toMatch(pattern);
    }
  });

  it("moderates Hinglish/English toxicity, PII (phone/email/Aadhaar/PAN), and weather/safety commitments", () => {
    expect(moderateTextLocally("madarchod scammer hai yeh").reasonCode).toBe("TOXIC_CONTENT");
    expect(moderateTextLocally("behenchod bakwas jagah").reasonCode).toBe("TOXIC_CONTENT");
    expect(moderateTextLocally("You are a bastard and asshole").reasonCode).toBe("TOXIC_CONTENT");

    expect(moderateTextLocally("Ping +91 9876543210 for cab").reasonCode).toBe("PII_DETECTED");
    expect(moderateTextLocally("Email me at test.user@example.com").reasonCode).toBe("PII_DETECTED");
    expect(moderateTextLocally("My Aadhaar is 1234-5678-9012").reasonCode).toBe("PII_DETECTED");
    expect(moderateTextLocally("PAN ABCDE1234F").reasonCode).toBe("PII_DETECTED");

    expect(moderateTextLocally("100% safe road guaranteed").reasonCode).toBe("UNRELIABLE_COMMITMENT");
    expect(moderateTextLocally("32°C rainy forecast").reasonCode).toBe("UNRELIABLE_COMMITMENT");
    expect(moderateTextLocally("Peaceful sunrise near Pangong Tso in June.").status).toBe("APPROVED");
  });
});
