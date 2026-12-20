import { describe, expect, it } from "vitest";
import {
  AdminAuditEntrySchema,
  AdminCurateSpotRequestSchema,
  AdminModerateContentRequestSchema,
  AdminOverviewResponseSchema,
  AdminUpdateRegionPosterRequestSchema,
  AdminUpdateUserRequestSchema,
  ApiErrorEnvelopeSchema,
  buildExportedSeedsBundle,
  calculateCost,
  ChatToolPayloadSchema,
  CircleConnectionSchema,
  CommunityCommentSchema,
  CommunityThreadSchema,
  ContentReportSchema,
  CreateCommentRequestSchema,
  CreateReportRequestSchema,
  createSampleManaliTrip,
  CreateSpotRequestSchema,
  CreateThreadRequestSchema,
  createTripFromRegionTemplate,
  EnrichPlaceRequestSchema,
  getRegionByCode,
  getRegionBySlug,
  INDIA_REGIONS,
  IndiaRegionSchema,
  isValidRegionCode,
  listStates,
  listUnionTerritories,
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_SOCIAL_UPLOAD_BYTES,
  moderateTextLocally,
  ModerationDecisionSchema,
  PlaceAttachmentSchema,
  PlaceSearchRequestSchema,
  PlaceSearchResponseSchema,
  PREDEFINED_TRIP_TEMPLATES,
  PredefinedTripPlanSchema,
  PresignMediaRequestSchema,
  PresignMediaResponseSchema,
  RateSpotRequestSchema,
  RegionPosterOverrideSchema,
  SafeHttpsUrlSchema,
  searchSeedsLocally,
  SEEDED_COMMUNITY_THREADS,
  SEEDED_SPOTS,
  SEEDED_UPCOMING_EVENTS,
  SpotSchema,
  TripSchema,
  UpcomingEventsResponseSchema,
  UpcomingEventSchema,
  UpdateProfileRequestSchema,
  UserProfileSchema,
} from "./index.js";

describe("Jaau Kya? v2 Shared Contracts & Seeds", () => {
  it("preserves v1 TripSchema compatibility while supporting optional v2 fields", () => {
    const v1Trip = createSampleManaliTrip();
    const parsedV1 = TripSchema.parse(v1Trip);
    expect(parsedV1.id).toBe("trip-manali-demo");
    expect(parsedV1.isPredefined).toBe(false);

    const parsedV2 = TripSchema.parse({
      ...v1Trip,
      regionCode: "IN-HP",
      isPredefined: true,
      templateId: "tpl-in-hp-manali",
      heroPhotoUrl: "https://example.com/manali.jpg",
    });
    expect(parsedV2.regionCode).toBe("IN-HP");
    expect(parsedV2.isPredefined).toBe(true);
    expect(parsedV2.templateId).toBe("tpl-in-hp-manali");
    expect(parsedV2.heroPhotoUrl).toBe("https://example.com/manali.jpg");
  });

  it("contains exact 28 Indian states and 8 union territories (36 regions total)", () => {
    expect(INDIA_REGIONS).toHaveLength(36);
    const states = listStates();
    const uts = listUnionTerritories();
    expect(states).toHaveLength(28);
    expect(uts).toHaveLength(8);

    expect(uts.map((u) => u.name).sort()).toEqual([
      "Andaman and Nicobar Islands",
      "Chandigarh",
      "Dadra and Nagar Haveli and Daman and Diu",
      "Delhi",
      "Jammu and Kashmir",
      "Ladakh",
      "Lakshadweep",
      "Puducherry",
    ]);

    const codes = new Set<string>();
    const slugs = new Set<string>();
    const artIndexes = new Set<number>();

    for (const region of INDIA_REGIONS) {
      const parsed = IndiaRegionSchema.parse(region);
      codes.add(parsed.code);
      slugs.add(parsed.slug);
      artIndexes.add(parsed.artIndex);
      expect(getRegionByCode(parsed.code.toLowerCase())?.code).toBe(parsed.code);
      expect(getRegionBySlug(parsed.slug)?.code).toBe(parsed.code);
      expect(isValidRegionCode(parsed.code)).toBe(true);
    }

    expect(codes.size).toBe(36);
    expect(slugs.size).toBe(36);
    expect(artIndexes.size).toBe(36);
    expect(isValidRegionCode("IN-XX")).toBe(false);
  });

  it("provides >= 12 predefined trip plans and template generator for all 36 regions", () => {
    expect(PREDEFINED_TRIP_TEMPLATES.length).toBeGreaterThanOrEqual(12);
    for (const tpl of PREDEFINED_TRIP_TEMPLATES) {
      const parsed = PredefinedTripPlanSchema.parse(tpl);
      expect(isValidRegionCode(parsed.regionCode)).toBe(true);
      expect(parsed.trip.isPredefined).toBe(true);
      expect(calculateCost(parsed.trip).total).toBeGreaterThan(0);
    }

    for (const region of INDIA_REGIONS) {
      const trip = createTripFromRegionTemplate(region.code);
      const parsed = TripSchema.parse(trip);
      expect(parsed.regionCode).toBe(region.code);
      expect(parsed.isPredefined).toBe(true);
      expect(parsed.options.length).toBeGreaterThanOrEqual(1);
      expect(calculateCost(parsed).total).toBeGreaterThan(0);
    }

    expect(() => createTripFromRegionTemplate("IN-ZZ")).toThrow();
  });

  it("seeds >= 72 curated spots across all 36 regions and core categories", () => {
    expect(SEEDED_SPOTS.length).toBeGreaterThanOrEqual(72);

    const byRegion = new Map<string, number>();
    const categories = new Set<string>();
    const spotIds = new Set<string>();

    for (const spot of SEEDED_SPOTS) {
      const parsed = SpotSchema.parse(spot);
      expect(parsed.isCuratedStarter).toBe(true);
      expect(parsed.source).toBe("curated");
      expect(isValidRegionCode(parsed.regionCode)).toBe(true);
      spotIds.add(parsed.id);
      categories.add(parsed.category);
      byRegion.set(parsed.regionCode, (byRegion.get(parsed.regionCode) ?? 0) + 1);
    }

    expect(spotIds.size).toBe(SEEDED_SPOTS.length);
    for (const region of INDIA_REGIONS) {
      expect(byRegion.get(region.code) ?? 0).toBeGreaterThanOrEqual(2);
    }

    for (const requiredCategory of [
      "hotel",
      "monument",
      "restaurant",
      "cafe",
      "nature",
      "spiritual",
      "market",
    ]) {
      expect(categories.has(requiredCategory)).toBe(true);
    }
  });

  it("seeds >= 72 curated starter community threads across all 36 regions", () => {
    expect(SEEDED_COMMUNITY_THREADS.length).toBeGreaterThanOrEqual(72);

    const spotIds = new Set(SEEDED_SPOTS.map((s) => s.id));
    const byRegion = new Map<string, number>();
    const postTypes = new Set<string>();

    for (const thread of SEEDED_COMMUNITY_THREADS) {
      const parsed = CommunityThreadSchema.parse(thread);
      expect(parsed.isCuratedStarter).toBe(true);
      expect(parsed.authorType).toBe("curated_starter");
      expect(isValidRegionCode(parsed.regionCode)).toBe(true);
      if (parsed.spotId) {
        expect(spotIds.has(parsed.spotId)).toBe(true);
      }
      postTypes.add(parsed.postType);
      byRegion.set(parsed.regionCode, (byRegion.get(parsed.regionCode) ?? 0) + 1);
    }

    for (const region of INDIA_REGIONS) {
      expect(byRegion.get(region.code) ?? 0).toBeGreaterThanOrEqual(2);
    }
    expect(postTypes.has("discussion")).toBe(true);
    expect(postTypes.has("tip")).toBe(true);
    expect(postTypes.has("spot_highlight")).toBe(true);
  });

  it("seeds cultural/seasonal upcoming events across all 36 regions", () => {
    expect(SEEDED_UPCOMING_EVENTS.length).toBeGreaterThanOrEqual(36);
    const regionsCovered = new Set<string>();
    for (const evt of SEEDED_UPCOMING_EVENTS) {
      const parsed = UpcomingEventSchema.parse(evt);
      expect(isValidRegionCode(parsed.regionCode)).toBe(true);
      regionsCovered.add(parsed.regionCode);
    }
    expect(regionsCovered.size).toBe(36);
  });

  it("contains zero weather forecasts, safety guarantees, or AWS branding in exported seeds", () => {
    const bundle = buildExportedSeedsBundle();
    const serialized = JSON.stringify(bundle);

    const forbiddenPatterns: RegExp[] = [
      /\bAWS\b/i,
      /\bAmazon\b/i,
      /\bCognito\b/i,
      /\bDynamoDB\b/i,
      /\bBedrock\b/i,
      /\bComprehend\b/i,
      /\bweather forecast\b/i,
      /\brain forecast\b/i,
      /\bsnow forecast\b/i,
      /\btemperature\b/i,
      /\b\d+\s?°\s?[CF]\b/,
      /\bsafety score\b/i,
      /\b100%\s*safe\b/i,
      /\bguaranteed safe\b/i,
      /\broad-safety guarantee\b/i,
    ];

    for (const pattern of forbiddenPatterns) {
      expect(serialized).not.toMatch(pattern);
    }

    // Verify deterministic bundle structure
    expect(JSON.stringify(buildExportedSeedsBundle())).toBe(serialized);
  });

  it("validates all v2 API & media contracts cleanly", () => {
    expect(
      UserProfileSchema.parse({
        userSub: "sub-123",
        displayName: "Aanya Sharma",
        email: "aanya@example.com",
        role: "traveler",
        homeCity: "Delhi",
        homeRegionCode: "IN-DL",
        preferredLanguage: "hinglish",
        onboardingCompleted: true,
        updatedAt: "2026-02-01T10:00:00.000Z",
      }).role
    ).toBe("traveler");

    expect(
      CircleConnectionSchema.parse({
        connectionId: "conn-1",
        ownerSub: "sub-123",
        displayName: "Maa",
        email: "maa@example.com",
        relation: "parent",
        role: "parent",
        status: "invited",
        createdAt: "2026-02-01T10:00:00.000Z",
      }).relation
    ).toBe("parent");

    expect(
      CreateSpotRequestSchema.parse({
        regionCode: "IN-HP",
        name: "Mall Road Book Cafe",
        category: "cafe",
        city: "Manali",
        summary: "Warm tea and quiet reading tables near Mall Road.",
        mediaIds: ["media-1"],
      }).category
    ).toBe("cafe");

    expect(RateSpotRequestSchema.parse({ rating: 5 }).rating).toBe(5);
    expect(() => RateSpotRequestSchema.parse({ rating: 6 })).toThrow();

    expect(
      PresignMediaRequestSchema.parse({
        scope: "spot",
        targetId: "spot-1",
        contentType: "image/jpeg",
        fileSizeBytes: 1_024_000,
      }).scope
    ).toBe("spot");
    expect(() =>
      PresignMediaRequestSchema.parse({
        scope: "spot",
        targetId: "spot-1",
        contentType: "image/jpeg",
        fileSizeBytes: MAX_IMAGE_UPLOAD_BYTES + 1,
      })
    ).toThrow();
    expect(
      PresignMediaRequestSchema.parse({
        scope: "social",
        targetId: "room-1",
        contentType: "video/mp4",
        fileSizeBytes: MAX_IMAGE_UPLOAD_BYTES + 1,
      }).contentType
    ).toBe("video/mp4");
    expect(() =>
      PresignMediaRequestSchema.parse({
        scope: "spot",
        targetId: "spot-1",
        contentType: "video/mp4",
        fileSizeBytes: 1_024,
      })
    ).toThrow();
    expect(() =>
      PresignMediaRequestSchema.parse({
        scope: "social",
        targetId: "room-1",
        contentType: "video/mp4",
        fileSizeBytes: MAX_SOCIAL_UPLOAD_BYTES + 1,
      })
    ).toThrow();

    expect(
      PresignMediaResponseSchema.parse({
        mediaId: "media-1",
        objectKey: "users/sub-123/spot/media-1.jpg",
        uploadUrl: "https://media.example.com/put",
        previewUrl: "https://media.example.com/get",
        expiresAt: "2026-02-01T10:15:00.000Z",
      }).mediaId
    ).toBe("media-1");

    expect(
      CreateThreadRequestSchema.parse({
        regionCode: "IN-GA",
        title: "Morning walk in Fontainhas",
        body: "Quiet lanes before 9 AM and fresh poi from the corner bakery.",
        postType: "tip",
      }).postType
    ).toBe("tip");

    expect(
      CommunityCommentSchema.parse({
        id: "cmt-1",
        threadId: "thread-ga-1",
        regionCode: "IN-GA",
        body: "Confirmed the bakery opens at 7:30 AM!",
        authorSub: "sub-123",
        authorName: "Riya",
        authorRole: "traveler",
        authorType: "traveler",
        isCuratedStarter: false,
        createdAt: "2026-02-01T10:00:00.000Z",
      }).authorType
    ).toBe("traveler");

    expect(CreateCommentRequestSchema.parse({ body: "Helpful tip!" }).body).toBe("Helpful tip!");

    expect(
      ModerationDecisionSchema.parse({
        status: "APPROVED",
        provider: "bedrock",
      }).status
    ).toBe("APPROVED");

    expect(
      PlaceSearchRequestSchema.parse({ query: "cafes in Manali", regionCode: "IN-HP" }).regionCode
    ).toBe("IN-HP");

    expect(
      PlaceSearchResponseSchema.parse({
        query: "cafes",
        regionCode: "IN-HP",
        aiOverview: "Top cafes in Himachal Pradesh.",
        spots: [SEEDED_SPOTS[0]],
        communityMentions: [SEEDED_COMMUNITY_THREADS[0]],
        externalResults: [],
        sourcesUsed: {
          community: true,
          locationPlaces: false,
          webSearch: false,
          aiSynthesis: true,
        },
      }).sourcesUsed.community
    ).toBe(true);

    expect(
      UpcomingEventsResponseSchema.parse({
        regionCode: "IN-HP",
        regionName: "Himachal Pradesh",
        aiOverview: "Seasonal cultural gatherings in Himachal Pradesh.",
        events: [SEEDED_UPCOMING_EVENTS[8]],
        externalSearchConfigured: false,
        notice: "Showing curated regional calendar.",
      }).externalSearchConfigured
    ).toBe(false);

    expect(
      ApiErrorEnvelopeSchema.parse({
        error: {
          code: "MODERATION_REJECTED",
          message: "Rejected by moderation",
          consumerMessage: "Please keep posts respectful.",
        },
      }).error.consumerMessage
    ).toBe("Please keep posts respectful.");
  });

  it("moderates text locally against toxicity, PII, spam, and weather/safety claims", () => {
    expect(
      moderateTextLocally("Great filter coffee and calm courtyard seating near Fort Kochi.").status
    ).toBe("APPROVED");
    expect(
      moderateTextLocally("Old Manali mein Cedar Trail cafe accha hai, subah jaana.").status
    ).toBe("APPROVED");

    expect(moderateTextLocally("   ").reasonCode).toBe("EMPTY_CONTENT");
    expect(moderateTextLocally("Call me at 9876543210 for cab").reasonCode).toBe("PII_DETECTED");
    expect(moderateTextLocally("Ping 98765 43210 or 98765-43210 for details").reasonCode).toBe("PII_DETECTED");
    expect(moderateTextLocally("Reach out at traveler@example.com").reasonCode).toBe("PII_DETECTED");
    expect(moderateTextLocally("You are a complete idiot and asshole").reasonCode).toBe("TOXIC_CONTENT");
    expect(moderateTextLocally("This is a fucking scam").reasonCode).toBe("TOXIC_CONTENT");
    for (const devanagariSlur of [
      "मादरचोद",
      "बहनचोद",
      "चूतिया",
      "हरामी",
      "भोसड़ीके",
      "रंडी",
      "गांडू",
    ]) {
      expect(moderateTextLocally(`यह ${devanagariSlur} है`).reasonCode).toBe("TOXIC_CONTENT");
    }
    expect(
      moderateTextLocally("Join our crypto giveaway https://a.example https://b.example").reasonCode
    ).toBe("SPAM_DETECTED");
    expect(
      moderateTextLocally("Guaranteed sunshine with 22°C and no rain guaranteed next week").reasonCode
    ).toBe("UNRELIABLE_COMMITMENT");
    expect(moderateTextLocally("Heavy rainy forecast tomorrow").reasonCode).toBe(
      "UNRELIABLE_COMMITMENT"
    );
    expect(moderateTextLocally("sunny forecast ahead").reasonCode).toBe("UNRELIABLE_COMMITMENT");
    expect(
      moderateTextLocally("This highway has a safety score 95 and is 100% safe").reasonCode
    ).toBe("UNRELIABLE_COMMITMENT");
    expect(moderateTextLocally("safe road guaranteed all winter").reasonCode).toBe(
      "UNRELIABLE_COMMITMENT"
    );
  });

  it("searches seeded spots, community threads, and events locally", () => {
    const manaliResults = searchSeedsLocally({ query: "Manali cafe", regionCode: "IN-HP" });
    expect(manaliResults.spots.some((s) => s.id === "spot-hp-old-manali-cafe")).toBe(true);
    expect(manaliResults.communityMentions.some((t) => t.regionCode === "IN-HP")).toBe(true);

    const coffeeAcrossIndia = searchSeedsLocally({ query: "coffee", category: "cafe" });
    expect(coffeeAcrossIndia.spots.length).toBeGreaterThanOrEqual(2);
    expect(coffeeAcrossIndia.spots.every((s) => s.category === "cafe")).toBe(true);

    const kutchEvents = searchSeedsLocally({ query: "Rann", regionCode: "IN-GJ" });
    expect(kutchEvents.events.some((e) => e.id === "evt-gj-rann-utsav")).toBe(true);
  });

  it("enforces realistic zero-vote seed integrity and non-escalatable RBAC & admin schemas", () => {
    for (const spot of SEEDED_SPOTS) {
      expect(spot.ratingCount).toBe(0);
      expect(spot.ratingSum).toBe(0);
      expect(spot.averageRating).toBe(0);
      expect(spot.highlightCount).toBe(0);
      expect(spot.moderationStatus).toBe("active");
    }

    for (const thread of SEEDED_COMMUNITY_THREADS) {
      expect(thread.likeCount).toBe(0);
      expect(thread.commentCount).toBe(0);
      expect(thread.moderationStatus).toBe("active");
    }

    for (const tpl of PREDEFINED_TRIP_TEMPLATES) {
      expect(tpl.trip.members.map((m) => m.name)).toEqual(["You"]);
      for (const task of tpl.trip.tasks) {
        expect(task.answers).toHaveLength(0);
      }
    }

    // Regular users cannot self-assign admin via UpdateProfileRequestSchema
    expect(() =>
      UpdateProfileRequestSchema.parse({
        displayName: "Attacker",
        role: "admin",
        homeCity: "Delhi",
        preferredLanguage: "en-IN",
        onboardingCompleted: true,
      })
    ).toThrow();

    // Admin schemas validate cleanly
    expect(
      AdminUpdateUserRequestSchema.parse({
        role: "admin",
        accountStatus: "active",
        reason: "Promoted verified community operations lead",
      }).role
    ).toBe("admin");

    expect(
      AdminModerateContentRequestSchema.parse({
        action: "hide",
        reason: "Contains unverified commercial spam",
      }).action
    ).toBe("hide");

    expect(
      CreateReportRequestSchema.parse({
        targetType: "thread",
        targetId: "thread-1",
        regionCode: "IN-HP",
        reason: "Spam link",
        details: "Promotional tour operator advertisement",
      }).targetType
    ).toBe("thread");

    expect(
      ContentReportSchema.parse({
        reportId: "rep-1",
        targetType: "spot",
        targetId: "spot-1",
        reason: "Closed venue",
        reporterSub: "sub-1",
        reporterName: "Rohan",
        createdAt: "2026-12-19T12:00:00.000Z",
      }).status
    ).toBe("open");

    expect(
      AdminAuditEntrySchema.parse({
        auditId: "aud-1",
        actorSub: "admin-1",
        actorEmail: "admin@jaaukya.in",
        actorName: "Ops Admin",
        action: "USER_ROLE_UPDATED",
        targetType: "user",
        targetId: "sub-2",
        reason: "Verified moderator role",
        createdAt: "2026-12-19T12:00:00.000Z",
      }).action
    ).toBe("USER_ROLE_UPDATED");

    expect(
      AdminCurateSpotRequestSchema.parse({
        regionCode: "IN-HP",
        name: "Hadimba Cedar Trail",
        category: "nature",
        city: "Manali",
        summary: "Shaded forest walking trail beside the historic cedar sanctuary.",
      }).regionCode
    ).toBe("IN-HP");

    expect(
      AdminOverviewResponseSchema.parse({
        metrics: {
          totalUsers: 12,
          activeUsers: 11,
          suspendedUsers: 1,
          adminUsers: 1,
          totalTrips: 5,
          totalSpots: 77,
          hiddenSpots: 0,
          totalThreads: 72,
          hiddenThreads: 0,
          openReports: 2,
        },
        recentAudit: [],
      }).metrics.openReports
    ).toBe(2);
  });

  it("validates v3.1 safe https URLs, place attachments, chat tools, region posters & enrich requests", () => {
    expect(SafeHttpsUrlSchema.safeParse("https://maps.google.com/?q=Manali").success).toBe(true);
    expect(SafeHttpsUrlSchema.safeParse("").success).toBe(true);
    expect(SafeHttpsUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
    expect(SafeHttpsUrlSchema.safeParse("data:text/html,hi").success).toBe(false);
    expect(SafeHttpsUrlSchema.safeParse("http://insecure.example.com").success).toBe(false);

    const place = PlaceAttachmentSchema.parse({
      id: "plc-1",
      name: "Old Manali Pine Guesthouse",
      category: "backup_stay",
      city: "Manali",
      mapUrl: "https://maps.google.com/?q=Old+Manali",
      reviewUrl: "https://www.tripadvisor.in/Hotel_Review-g297618",
      reviewSourceLabel: "TripAdvisor",
    });
    expect(place.category).toBe("backup_stay");

    const poll = ChatToolPayloadSchema.parse({
      type: "poll",
      question: "Which dates work for everyone?",
      kind: "dates",
      options: [
        { id: "o1", label: "26-28 Dec", votes: ["u1"] },
        { id: "o2", label: "2-4 Jan", votes: [] },
      ],
    });
    expect(poll.type).toBe("poll");

    expect(
      AdminUpdateRegionPosterRequestSchema.parse({
        posterMediaId: "med-hp-poster-1",
        reason: "Updated Himachal winter landscape poster",
      }).posterMediaId
    ).toBe("med-hp-poster-1");

    expect(
      RegionPosterOverrideSchema.parse({
        regionCode: "IN-HP",
        posterMediaId: "med-hp-poster-1",
        updatedAt: "2026-12-20T12:00:00.000Z",
      }).regionCode
    ).toBe("IN-HP");

    expect(
      EnrichPlaceRequestSchema.parse({
        name: "Cafe 1947",
        city: "Manali",
        regionCode: "IN-HP",
      }).name
    ).toBe("Cafe 1947");
  });
});
