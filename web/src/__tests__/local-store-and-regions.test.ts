import { describe, expect, it } from "vitest";
import {
  getRegionBySlug,
  INDIA_REGIONS,
  listStates,
  listUnionTerritories,
  MAX_IMAGE_UPLOAD_BYTES,
} from "@jaaukya/shared";
import {
  addLocalCircleContact,
  createAndSaveTripFromTemplate,
  createCustomLocalTrip,
  createLocalComment,
  createLocalSpot,
  createLocalThread,
  getLocalTripById,
  listLocalRegionSpots,
  listLocalRegionThreads,
  listLocalThreadComments,
  loadLocalCircle,
  loadLocalProfile,
  rateLocalSpot,
  removeLocalCircleContact,
  saveLocalProfile,
  toggleLocalSpotHighlight,
  validateImageFile,
  type LocalStorageAdapter,
} from "../lib/local-store";

function createMemoryStorage(): LocalStorageAdapter {
  const map = new Map<string, string>();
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

describe("36-region coverage & local guest store helpers", () => {
  it("covers all 28 Indian states and 8 union territories with valid visual themes", () => {
    expect(INDIA_REGIONS).toHaveLength(36);
    expect(listStates()).toHaveLength(28);
    expect(listUnionTerritories()).toHaveLength(8);

    for (const region of INDIA_REGIONS) {
      expect(getRegionBySlug(region.slug)?.code).toBe(region.code);
      expect(region.visualTheme.skyHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(region.visualTheme.hillBackHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(region.visualTheme.hillFrontHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(region.visualTheme.accentHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(region.visualTheme.sunHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });

  it("persists onboarding, role switching, and Family & Friends circle locally", () => {
    const storage = createMemoryStorage();
    const initial = loadLocalProfile(storage);
    expect(initial.onboardingCompleted).toBe(false);

    const saved = saveLocalProfile(
      {
        displayName: "Mum",
        role: "parent",
        homeCity: "Delhi",
        homeRegionCode: "IN-DL",
        preferredLanguage: "hi-IN",
        onboardingCompleted: true,
      },
      storage
    );
    expect(saved.role).toBe("parent");
    expect(saved.onboardingCompleted).toBe(true);
    expect(loadLocalProfile(storage).homeCity).toBe("Delhi");

    const c1 = addLocalCircleContact(
      { displayName: "Aanya", email: "aanya@example.com", relation: "sibling", role: "traveler" },
      storage
    );
    expect(loadLocalCircle(storage)).toHaveLength(1);
    removeLocalCircleContact(c1.connectionId, storage);
    expect(loadLocalCircle(storage)).toHaveLength(0);
  });

  it("creates predefined and custom trips locally for trip plan preview", () => {
    const storage = createMemoryStorage();
    const fromTemplate = createAndSaveTripFromTemplate("IN-GA", { origin: "Pune" }, storage);
    expect(fromTemplate.origin).toBe("Pune");
    expect(getLocalTripById(fromTemplate.id, storage)?.title).toBe(fromTemplate.title);

    const custom = createCustomLocalTrip(
      {
        title: "Lakshadweep Escape",
        origin: "Kochi",
        destination: "Agatti Island",
        dates: "3 nights · Feb 2027",
        regionCode: "IN-LD",
      },
      storage
    );
    expect(getLocalTripById(custom.id, storage)?.destination).toBe("Agatti Island");
  });

  it("supports spot creation, moderation, idempotent re-rating, highlights, and community threads", () => {
    const storage = createMemoryStorage();

    expect(() =>
      createLocalSpot(
        {
          regionCode: "IN-HP",
          name: "Spam Spot",
          category: "cafe",
          city: "Manali",
          summary: "WhatsApp me at 9876543210 for deals",
        },
        storage
      )
    ).toThrow(/privacy|phone/i);

    const spot = createLocalSpot(
      {
        regionCode: "IN-HP",
        name: "Cedar View Cafe",
        category: "cafe",
        city: "Manali",
        summary: "Warm wooden seating overlooking pine trees.",
      },
      storage
    );
    expect(listLocalRegionSpots("IN-HP", "cafe", storage).some((s) => s.id === spot.id)).toBe(true);

    const rated1 = rateLocalSpot(spot, 5, storage);
    const rated2 = rateLocalSpot(rated1, 3, storage);
    expect(rated2.ratingCount).toBe(1);
    expect(rated2.averageRating).toBe(3);

    const hl1 = toggleLocalSpotHighlight(rated2, storage);
    expect(hl1.highlighted).toBe(true);
    expect(hl1.spot.highlightCount).toBe(1);

    const thread = createLocalThread(
      {
        regionCode: "IN-HP",
        title: "Morning bus from Chandigarh",
        body: "Early buses leave on schedule and reach before sunset.",
        postType: "tip",
      },
      storage
    );
    expect(listLocalRegionThreads("IN-HP", storage).some((t) => t.id === thread.id)).toBe(true);

    createLocalComment(thread.id, "IN-HP", "Thanks for sharing this timing!", storage);
    expect(listLocalThreadComments(thread.id, storage)).toHaveLength(1);
  });

  it("validates guest image file type and 5 MB size bounds", () => {
    expect(validateImageFile({ type: "image/jpeg", size: 1024 }).valid).toBe(true);
    expect(validateImageFile({ type: "image/png", size: 2048 }).valid).toBe(true);
    expect(validateImageFile({ type: "image/webp", size: 4096 }).valid).toBe(true);
    expect(validateImageFile({ type: "image/gif", size: 1024 }).valid).toBe(false);
    expect(validateImageFile({ type: "image/jpeg", size: MAX_IMAGE_UPLOAD_BYTES + 1 }).valid).toBe(
      false
    );
  });
});
