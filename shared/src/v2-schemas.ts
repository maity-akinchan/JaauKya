import { z } from "zod";
import { SafeHttpsUrlSchema, TripSchema } from "./schemas.js";

export const USER_ROLES = ["traveler", "parent", "admin"] as const;
export const UserRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof UserRoleSchema>;

/** Roles a user may select during onboarding or profile self-edit (admin can never be self-assigned). */
export const SELF_ASSIGNABLE_ROLES = ["traveler", "parent"] as const;
export const SelfAssignableRoleSchema = z.enum(SELF_ASSIGNABLE_ROLES);
export type SelfAssignableRole = z.infer<typeof SelfAssignableRoleSchema>;

export const ACCOUNT_STATUSES = ["active", "suspended"] as const;
export const AccountStatusSchema = z.enum(ACCOUNT_STATUSES);
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

export const CONTENT_STATUSES = ["active", "pending", "flagged", "hidden", "removed"] as const;
export const ContentStatusSchema = z.enum(CONTENT_STATUSES);
export type ContentStatus = z.infer<typeof ContentStatusSchema>;

export const PREFERRED_LANGUAGES = ["hi-IN", "en-IN", "bn-IN", "hinglish"] as const;
export const PreferredLanguageSchema = z.enum(PREFERRED_LANGUAGES);
export type PreferredLanguage = z.infer<typeof PreferredLanguageSchema>;

const profilePreferences = {
  bio: z.string().trim().max(160).optional(),
  theme: z.enum(["sunset", "forest", "ocean"]).optional(),
};

export const UserProfileSchema = z.object({
  userSub: z.string().min(1),
  displayName: z.string().trim().min(1).max(80),
  email: z.string().trim().max(160).default(""),
  role: UserRoleSchema.default("traveler"),
  accountStatus: AccountStatusSchema.default("active"),
  homeCity: z.string().trim().max(80).default(""),
  homeRegionCode: z.string().trim().min(4).max(10).optional(),
  ...profilePreferences,
  preferredLanguage: PreferredLanguageSchema.default("en-IN"),
  onboardingCompleted: z.boolean().default(false),
  avatarUrl: z.string().optional(),
  avatarMediaId: z.string().optional(),
  phoneHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  mobileVerified: z.boolean().optional(),
  updatedAt: z.string(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const UpdateProfileRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  email: z.string().trim().max(160).optional(),
  role: SelfAssignableRoleSchema.default("traveler"),
  homeCity: z.string().trim().max(80).default(""),
  homeRegionCode: z.string().trim().min(4).max(10).optional(),
  ...profilePreferences,
  preferredLanguage: PreferredLanguageSchema.default("en-IN"),
  onboardingCompleted: z.boolean().default(true),
  avatarUrl: z.string().optional(),
  avatarMediaId: z.string().trim().min(1).max(120).nullable().optional(),
  phoneHash: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
});
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const CIRCLE_RELATIONS = ["friend", "parent", "sibling", "guardian", "other"] as const;
export const CircleRelationSchema = z.enum(CIRCLE_RELATIONS);
export type CircleRelation = z.infer<typeof CircleRelationSchema>;

export const CircleConnectionSchema = z.object({
  connectionId: z.string().min(1),
  ownerSub: z.string().min(1),
  displayName: z.string().trim().min(1).max(80),
  email: z.string().email().optional(),
  phone: z.string().trim().max(32).optional(),
  contactSub: z.string().optional(),
  avatarUrl: z.string().optional(),
  closeFriend: z.boolean().optional(),
  relation: CircleRelationSchema.default("friend"),
  role: SelfAssignableRoleSchema.default("traveler"),
  status: z.enum(["active", "invited"]).default("active"),
  createdAt: z.string(),
});
export type CircleConnection = z.infer<typeof CircleConnectionSchema>;

export const CreateCircleConnectionRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().max(32).optional(),
  relation: CircleRelationSchema.default("friend"),
  role: SelfAssignableRoleSchema.default("traveler"),
});
export type CreateCircleConnectionRequest = z.infer<typeof CreateCircleConnectionRequestSchema>;

export const REGION_TYPES = ["state", "ut"] as const;
export const RegionTypeSchema = z.enum(REGION_TYPES);
export type RegionType = z.infer<typeof RegionTypeSchema>;

export const REGION_MACRO_ZONES = [
  "North",
  "South",
  "East",
  "West",
  "Northeast",
  "Central",
  "Islands",
] as const;
export const RegionMacroZoneSchema = z.enum(REGION_MACRO_ZONES);
export type RegionMacroZone = z.infer<typeof RegionMacroZoneSchema>;

export const REGION_MOTIFS = [
  "himalayan_peaks",
  "coastal_palms",
  "royal_fort",
  "tea_hills",
  "backwaters",
  "river_ghat",
  "island_lagoon",
  "plateau_falls",
  "heritage_arch",
  "meadow_valley",
] as const;
export const RegionMotifSchema = z.enum(REGION_MOTIFS);
export type RegionMotif = z.infer<typeof RegionMotifSchema>;

export const RegionVisualThemeSchema = z.object({
  skyHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  hillBackHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  hillFrontHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  accentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  sunHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  motif: RegionMotifSchema,
});
export type RegionVisualTheme = z.infer<typeof RegionVisualThemeSchema>;

export const IndiaRegionSchema = z.object({
  code: z.string().regex(/^IN-[A-Z]{2}$/),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1).max(80),
  type: RegionTypeSchema,
  capital: z.string().min(1).max(80),
  macroZone: RegionMacroZoneSchema,
  tagline: z.string().min(1).max(160),
  bestMonths: z.string().min(1).max(60),
  centroid: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
  highlights: z.array(z.string().min(1).max(80)).min(2).max(6),
  artIndex: z.number().int().min(0),
  visualTheme: RegionVisualThemeSchema,
  customPosterMediaId: z.string().optional(),
  customPosterUrl: z.string().optional(),
});
export type IndiaRegion = z.infer<typeof IndiaRegionSchema>;

export const SPOT_CATEGORIES = [
  "hotel",
  "monument",
  "restaurant",
  "cafe",
  "nature",
  "spiritual",
  "market",
  "other",
] as const;
export const SpotCategorySchema = z.enum(SPOT_CATEGORIES);
export type SpotCategory = z.infer<typeof SpotCategorySchema>;

export const SPOT_SOURCES = ["curated", "community", "amazon-location"] as const;
export const SpotSourceSchema = z.enum(SPOT_SOURCES);
export type SpotSource = z.infer<typeof SpotSourceSchema>;

export const SpotSchema = z.object({
  catalogRevision: z.number().int().positive().optional(),
  id: z.string().min(1),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/),
  name: z.string().trim().min(1).max(120),
  category: SpotCategorySchema,
  city: z.string().trim().max(80),
  address: z.string().trim().max(240).default(""),
  summary: z.string().trim().max(600),
  source: SpotSourceSchema,
  externalPlaceId: z.string().optional(),
  coordinates: z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    })
    .optional(),
  averageRating: z.number().min(0).max(5).default(0),
  ratingCount: z.number().int().nonnegative().default(0),
  ratingSum: z.number().int().nonnegative().default(0),
  highlightCount: z.number().int().nonnegative().default(0),
  highlightedByUser: z.boolean().optional(),
  tags: z.array(z.string()).default([]),
  mediaIds: z.array(z.string()).default([]),
  photoUrls: z.array(z.string()).default([]),
  authorSub: z.string().optional(),
  authorName: z.string().optional(),
  isCuratedStarter: z.boolean().default(false),
  moderationStatus: ContentStatusSchema.default("active"),
  mapUrl: SafeHttpsUrlSchema.optional(),
  reviewUrl: SafeHttpsUrlSchema.optional(),
  listingTier: z.enum(["featured", "standard"]).optional(),
  partnerMeta: z
    .object({
      label: z.string().trim().max(80).optional(),
      externalUrl: SafeHttpsUrlSchema.optional(),
    })
    .optional(),
  createdAt: z.string(),
});
export type Spot = z.infer<typeof SpotSchema>;

export const CreateSpotRequestSchema = z.object({
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/),
  name: z.string().trim().min(1).max(120),
  category: SpotCategorySchema,
  city: z.string().trim().min(1).max(80),
  address: z.string().trim().max(240).default(""),
  summary: z.string().trim().min(3).max(600),
  tags: z.array(z.string().trim().min(1).max(32)).max(10).default([]),
  mediaIds: z.array(z.string().min(1)).max(8).default([]),
  mapUrl: SafeHttpsUrlSchema.optional(),
  reviewUrl: SafeHttpsUrlSchema.optional(),
});
export type CreateSpotRequest = z.infer<typeof CreateSpotRequestSchema>;

export const RateSpotRequestSchema = z.object({
  rating: z.number().int().min(1).max(5),
  note: z.string().trim().max(240).optional(),
});
export type RateSpotRequest = z.infer<typeof RateSpotRequestSchema>;

export const MEDIA_SCOPES = ["spot", "trip", "thread", "profile", "region", "social"] as const;
export const MediaScopeSchema = z.enum(MEDIA_SCOPES);
export type MediaScope = z.infer<typeof MediaScopeSchema>;

export const ALLOWED_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export const AllowedImageMimeSchema = z.enum(ALLOWED_IMAGE_MIMES);
export type AllowedImageMime = z.infer<typeof AllowedImageMimeSchema>;

export const MAX_IMAGE_UPLOAD_BYTES = 5_242_880; // 5 MiB
export const SOCIAL_ATTACHMENT_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "audio/mp4",
  "audio/webm",
] as const;
export const ALLOWED_MEDIA_MIMES = SOCIAL_ATTACHMENT_MIMES;
export const AllowedMediaMimeSchema = z.enum(ALLOWED_MEDIA_MIMES);
export type AllowedMediaMime = z.infer<typeof AllowedMediaMimeSchema>;
export const MAX_SOCIAL_UPLOAD_BYTES = 26_214_400; // 25 MiB

export const PresignMediaRequestSchema = z.object({
  scope: MediaScopeSchema,
  targetId: z.string().trim().min(1).max(120),
  contentType: AllowedMediaMimeSchema,
  fileSizeBytes: z.number().int().positive(),
  fileName: z.string().trim().max(160).optional(),
}).superRefine((request, ctx) => {
  const allowsRichMedia = request.scope === "social" || request.scope === "trip";
  const allowsThreadVideo = request.scope === "thread" && request.contentType === "video/mp4";
  const allowedTypes = allowsRichMedia
    ? SOCIAL_ATTACHMENT_MIMES
    : request.scope === "thread"
      ? [...ALLOWED_IMAGE_MIMES, "video/mp4"]
      : ALLOWED_IMAGE_MIMES;
  const maxBytes = allowsRichMedia || allowsThreadVideo ? MAX_SOCIAL_UPLOAD_BYTES : MAX_IMAGE_UPLOAD_BYTES;
  if (!(allowedTypes as readonly string[]).includes(request.contentType)) {
    ctx.addIssue({ code: "custom", path: ["contentType"], message: "Unsupported media type for this scope." });
  }
  if (request.fileSizeBytes > maxBytes) {
    ctx.addIssue({ code: "custom", path: ["fileSizeBytes"], message: `File exceeds the ${maxBytes}-byte limit.` });
  }
});
export type PresignMediaRequest = z.infer<typeof PresignMediaRequestSchema>;

export const PresignMediaResponseSchema = z.object({
  mediaId: z.string().min(1),
  objectKey: z.string().min(1),
  uploadUrl: z.string().url(),
  previewUrl: z.string().url(),
  expiresAt: z.string(),
});
export type PresignMediaResponse = z.infer<typeof PresignMediaResponseSchema>;

export const COMMUNITY_POST_TYPES = ["discussion", "tip", "spot_highlight"] as const;
export const CommunityPostTypeSchema = z.enum(COMMUNITY_POST_TYPES);
export type CommunityPostType = z.infer<typeof CommunityPostTypeSchema>;

export const AUTHOR_TYPES = ["curated_starter", "traveler", "parent", "admin"] as const;
export const AuthorTypeSchema = z.enum(AUTHOR_TYPES);
export type AuthorType = z.infer<typeof AuthorTypeSchema>;

export const GalleryVisibilitySchema = z.enum(["public", "friends", "close_friends", "private"]);
export type GalleryVisibility = z.infer<typeof GalleryVisibilitySchema>;

const galleryFields = {
  visibility: GalleryVisibilitySchema.optional(),
  audienceSubs: z.array(z.string().trim().min(1).max(128)).max(100).optional(),
  taggedSubs: z.array(z.string().trim().min(1).max(128)).max(12).optional(),
};

export const CommunityThreadSchema = z.object({
  ...galleryFields,
  liked: z.boolean().optional(),
  authorAvatarUrl: z.string().optional(),
  taggedNames: z.array(z.string()).optional(),
  tripHighlight: z.boolean().optional(),
  albumId: z.string().optional(),
  tripSummary: z.object({
    destination: z.string(),
    nights: z.number().int().positive(),
    stops: z.array(z.object({ day: z.number().int().positive(), title: z.string() })),
  }).optional(),
  id: z.string().min(1),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/),
  title: z.string().trim().min(3).max(140),
  body: z.string().trim().min(3).max(1500),
  postType: CommunityPostTypeSchema,
  authorSub: z.string().min(1),
  authorName: z.string().trim().min(1).max(80),
  authorRole: UserRoleSchema,
  authorType: AuthorTypeSchema,
  isCuratedStarter: z.boolean().default(false),
  moderationStatus: ContentStatusSchema.default("active"),
  spotId: z.string().optional(),
  spotName: z.string().optional(),
  mediaIds: z.array(z.string()).default([]),
  photoUrls: z.array(z.string()).default([]),
  mediaTypes: z.array(z.enum(["image", "video"])).optional(),
  tags: z.array(z.string()).default([]),
  likeCount: z.number().int().nonnegative().default(0),
  commentCount: z.number().int().nonnegative().default(0),
  createdAt: z.string(),
});
export type CommunityThread = z.infer<typeof CommunityThreadSchema>;

export const CreateThreadRequestSchema = z.object({
  ...galleryFields,
  tripId: z.string().trim().min(1).max(128).optional(),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/),
  title: z.string().trim().min(3).max(140),
  body: z.string().trim().min(3).max(1500),
  postType: CommunityPostTypeSchema.default("discussion"),
  spotId: z.string().trim().min(1).optional(),
  spotName: z.string().trim().min(1).max(120).optional(),
  mediaIds: z.array(z.string().min(1)).max(8).default([]),
  tags: z.array(z.string().trim().min(1).max(32)).max(10).default([]),
});
export type CreateThreadRequest = z.infer<typeof CreateThreadRequestSchema>;

export const UpdateThreadRequestSchema = z.object({
  title: z.string().trim().min(3).max(140).optional(),
  body: z.string().trim().min(3).max(1500).optional(),
  spotName: z.string().trim().max(120).nullable().optional(),
  visibility: GalleryVisibilitySchema.optional(),
  audienceSubs: z.array(z.string().trim().min(1).max(128)).max(100).optional(),
  taggedSubs: z.array(z.string().trim().min(1).max(128)).max(12).optional(),
});
export type UpdateThreadRequest = z.infer<typeof UpdateThreadRequestSchema>;

export const CommunityCommentSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/),
  body: z.string().trim().min(1).max(600),
  authorSub: z.string().min(1),
  authorName: z.string().trim().min(1).max(80),
  authorRole: UserRoleSchema,
  authorType: AuthorTypeSchema,
  isCuratedStarter: z.boolean().default(false),
  moderationStatus: ContentStatusSchema.default("active"),
  createdAt: z.string(),
});
export type CommunityComment = z.infer<typeof CommunityCommentSchema>;

export const CreateCommentRequestSchema = z.object({
  body: z.string().trim().min(1).max(600),
});
export type CreateCommentRequest = z.infer<typeof CreateCommentRequestSchema>;

export const ModerationDecisionSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED", "PENDING"]),
  reasonCode: z.string().optional(),
  consumerMessage: z.string().optional(),
  provider: z.enum(["bedrock", "gemini", "comprehend", "deterministic-guard"]),
});
export type ModerationDecision = z.infer<typeof ModerationDecisionSchema>;

export const PlaceSearchRequestSchema = z.object({
  query: z.string().trim().min(1).max(200),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/).optional(),
  category: SpotCategorySchema.optional(),
});
export type PlaceSearchRequest = z.infer<typeof PlaceSearchRequestSchema>;

export const ExternalSearchResultSchema = z.object({
  title: z.string().min(1),
  snippet: z.string(),
  url: z.string(),
});
export type ExternalSearchResult = z.infer<typeof ExternalSearchResultSchema>;

export const PlaceSearchResponseSchema = z.object({
  query: z.string(),
  regionCode: z.string().optional(),
  aiOverview: z.string(),
  spots: z.array(SpotSchema),
  communityMentions: z.array(CommunityThreadSchema),
  externalResults: z.array(ExternalSearchResultSchema),
  sourcesUsed: z.object({
    community: z.boolean(),
    locationPlaces: z.boolean(),
    webSearch: z.boolean(),
    aiSynthesis: z.boolean(),
  }),
  searchNotice: z.string().optional(),
});
export type PlaceSearchResponse = z.infer<typeof PlaceSearchResponseSchema>;

export const EVENT_CATEGORIES = [
  "festival",
  "cultural",
  "fair",
  "music",
  "food",
  "exhibition",
] as const;
export const EventCategorySchema = z.enum(EVENT_CATEGORIES);
export type EventCategory = z.infer<typeof EventCategorySchema>;

export const UpcomingEventSchema = z.object({
  id: z.string().min(1),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/),
  title: z.string().min(1).max(140),
  dateLabel: z.string().min(1).max(80),
  venue: z.string().min(1).max(140),
  category: EventCategorySchema,
  summary: z.string().min(1).max(400),
  sourceType: z.enum(["web_search", "curated_calendar", "community"]),
  sourceUrl: z.string().optional(),
});
export type UpcomingEvent = z.infer<typeof UpcomingEventSchema>;

export const UpcomingEventsResponseSchema = z.object({
  regionCode: z.string(),
  regionName: z.string(),
  aiOverview: z.string(),
  events: z.array(UpcomingEventSchema),
  externalSearchConfigured: z.boolean(),
  notice: z.string().optional(),
});
export type UpcomingEventsResponse = z.infer<typeof UpcomingEventsResponseSchema>;

export const PredefinedTripPlanSchema = z.object({
  templateId: z.string().min(1),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/),
  tagline: z.string().min(1).max(160),
  listingTier: z.enum(["featured", "standard"]).optional(),
  partnerMeta: z
    .object({
      label: z.string().trim().max(80).optional(),
      externalUrl: SafeHttpsUrlSchema.optional(),
    })
    .optional(),
  trip: TripSchema,
});
export type PredefinedTripPlan = z.infer<typeof PredefinedTripPlanSchema>;

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    consumerMessage: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;

// ============================================================================
// Content Reporting & Admin Control Portal Schemas
// ============================================================================

export const REPORT_TARGET_TYPES = ["spot", "thread", "comment", "user"] as const;
export const ReportTargetTypeSchema = z.enum(REPORT_TARGET_TYPES);
export type ReportTargetType = z.infer<typeof ReportTargetTypeSchema>;

export const REPORT_STATUSES = [
  "open",
  "resolved_approved",
  "resolved_hidden",
  "resolved_removed",
  "dismissed",
] as const;
export const ReportStatusSchema = z.enum(REPORT_STATUSES);
export type ReportStatus = z.infer<typeof ReportStatusSchema>;

export const ContentReportSchema = z.object({
  reportId: z.string().min(1),
  targetType: ReportTargetTypeSchema,
  targetId: z.string().min(1),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/).optional(),
  reason: z.string().trim().min(3).max(120),
  details: z.string().trim().max(600).default(""),
  reporterSub: z.string().min(1),
  reporterName: z.string().trim().min(1).max(80),
  status: ReportStatusSchema.default("open"),
  resolutionNote: z.string().max(400).optional(),
  resolvedBySub: z.string().optional(),
  resolvedAt: z.string().optional(),
  createdAt: z.string(),
});
export type ContentReport = z.infer<typeof ContentReportSchema>;

export const CreateReportRequestSchema = z.object({
  targetType: ReportTargetTypeSchema,
  targetId: z.string().trim().min(1).max(120),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/).optional(),
  reason: z.string().trim().min(3).max(120),
  details: z.string().trim().max(600).default(""),
});
export type CreateReportRequest = z.infer<typeof CreateReportRequestSchema>;

export const AdminAuditEntrySchema = z.object({
  auditId: z.string().min(1),
  actorSub: z.string().min(1),
  actorEmail: z.string().default(""),
  actorName: z.string().min(1),
  action: z.string().min(1).max(80),
  targetType: z.string().min(1).max(40),
  targetId: z.string().min(1).max(120),
  reason: z.string().trim().min(3).max(400),
  createdAt: z.string(),
});
export type AdminAuditEntry = z.infer<typeof AdminAuditEntrySchema>;

export const AdminUpdateUserRequestSchema = z
  .object({
    role: UserRoleSchema.optional(),
    accountStatus: AccountStatusSchema.optional(),
    reason: z.string().trim().min(3).max(300),
  })
  .refine((v) => v.role !== undefined || v.accountStatus !== undefined, {
    message: "Specify a role or account status change.",
  });
export type AdminUpdateUserRequest = z.infer<typeof AdminUpdateUserRequestSchema>;

export const ADMIN_MODERATION_ACTIONS = ["approve", "hide", "remove", "restore", "dismiss", "retry"] as const;
export const AdminModerationActionSchema = z.enum(ADMIN_MODERATION_ACTIONS);
export type AdminModerationAction = z.infer<typeof AdminModerationActionSchema>;

export const AdminModerateContentRequestSchema = z.object({
  action: AdminModerationActionSchema,
  reason: z.string().trim().min(3).max(300),
});
export type AdminModerateContentRequest = z.infer<typeof AdminModerateContentRequestSchema>;

export const AdminCurateSpotRequestSchema = z.object({
  expectedRevision: z.number().int().nonnegative().optional(),
  mediaIds: z.array(z.string().min(1).max(120)).max(6).optional(),
  published: z.boolean().optional(),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/),
  name: z.string().trim().min(2).max(120),
  category: SpotCategorySchema,
  city: z.string().trim().min(1).max(80),
  address: z.string().trim().max(240).default(""),
  summary: z.string().trim().min(5).max(600),
  tags: z.array(z.string().trim().min(1).max(32)).max(10).default([]),
  coordinates: z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    })
    .optional(),
});
export type AdminCurateSpotRequest = z.infer<typeof AdminCurateSpotRequestSchema>;

export const AdminOverviewResponseSchema = z.object({
  metrics: z.object({
    totalUsers: z.number().int().nonnegative(),
    activeUsers: z.number().int().nonnegative(),
    suspendedUsers: z.number().int().nonnegative(),
    adminUsers: z.number().int().nonnegative(),
    totalTrips: z.number().int().nonnegative(),
    totalSpots: z.number().int().nonnegative(),
    hiddenSpots: z.number().int().nonnegative(),
    totalThreads: z.number().int().nonnegative(),
    hiddenThreads: z.number().int().nonnegative(),
    openReports: z.number().int().nonnegative(),
  }),
  recentAudit: z.array(AdminAuditEntrySchema),
});

// ============================================================================
// v3.1 Interactive Trip Chat Tools, State Poster Overrides & Review Enrichment
// ============================================================================

export const ChatPollOptionSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().trim().min(1).max(100),
  votes: z.array(z.string().min(1)).default([]),
});
export type ChatPollOption = z.infer<typeof ChatPollOptionSchema>;

export const ChatToolPayloadSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("stay_proposal"),
    role: z.enum(["primary", "backup"]).default("primary"),
    name: z.string().trim().min(1).max(120),
    city: z.string().trim().max(80).default(""),
    amountPaise: z.number().int().nonnegative().nullable().default(null),
    mapUrl: SafeHttpsUrlSchema.default(""),
    reviewUrl: SafeHttpsUrlSchema.default(""),
    notes: z.string().trim().max(260).default(""),
  }),
  z.object({
    type: z.literal("route_proposal"),
    role: z.enum(["primary", "backup"]).default("primary"),
    mode: z.string().trim().min(1).max(40).default("Bus"),
    summary: z.string().trim().min(1).max(160),
    departure: z.string().trim().max(20).default(""),
    amountPaise: z.number().int().nonnegative().nullable().default(null),
    notes: z.string().trim().max(260).default(""),
  }),
  z.object({
    type: z.literal("spot_drop"),
    spotId: z.string().max(120).optional(),
    name: z.string().trim().min(1).max(120),
    category: z.string().trim().max(40).default("sightseeing"),
    day: z.number().int().min(1).max(365).default(1),
    time: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/).default("10:00"),
    mapUrl: SafeHttpsUrlSchema.default(""),
    reviewUrl: SafeHttpsUrlSchema.default(""),
  }),
  z.object({
    type: z.literal("poll"),
    question: z.string().trim().min(3).max(180),
    kind: z.enum(["dates", "stay", "budget", "general"]).default("general"),
    options: z.array(ChatPollOptionSchema).min(2).max(4),
  }),
  z.object({
    type: z.literal("check_assign"),
    question: z.string().trim().min(3).max(200),
    item: z.string().trim().max(40).default("Stay"),
    assignee: z.string().trim().max(80).default(""),
  }),
  z.object({
    type: z.literal("expense_split"),
    title: z.string().trim().min(1).max(120),
    totalPaise: z.number().int().positive(),
    travelers: z.number().int().min(1).max(50),
    notes: z.string().trim().max(240).default(""),
  }),
  z.object({
    type: z.literal("map_location"),
    label: z.string().trim().min(1).max(120),
    mapUrl: SafeHttpsUrlSchema,
    notes: z.string().trim().max(240).default(""),
  }),
]);
export type ChatToolPayload = z.infer<typeof ChatToolPayloadSchema>;

export const RegionPosterOverrideSchema = z.object({
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/),
  posterMediaId: z.string().min(1).max(120).nullable().default(null),
  posterUrl: z.string().optional(),
  updatedBySub: z.string().optional(),
  updatedAt: z.string(),
});
export type RegionPosterOverride = z.infer<typeof RegionPosterOverrideSchema>;

export const AdminUpdateRegionPosterRequestSchema = z.object({
  posterMediaId: z.string().trim().min(1).max(120).nullable(),
  reason: z.string().trim().min(3).max(300).default("Updated regional poster artwork"),
});
export type AdminUpdateRegionPosterRequest = z.infer<typeof AdminUpdateRegionPosterRequestSchema>;

export const EnrichPlaceRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().max(80).default(""),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/).optional(),
  category: z.string().trim().max(40).optional(),
});
export type EnrichPlaceRequest = z.infer<typeof EnrichPlaceRequestSchema>;

export const EnrichPlaceResponseSchema = z.object({
  name: z.string(),
  city: z.string(),
  mapUrl: z.string().optional(),
  coordinates: z
    .object({
      lat: z.number(),
      lng: z.number(),
    })
    .optional(),
  externalReviews: z.array(ExternalSearchResultSchema).default([]),
  aiSummary: z.string(),
  sourcesUsed: z.object({
    locationPlaces: z.boolean(),
    webSearch: z.boolean(),
    aiSynthesis: z.boolean(),
    cached: z.boolean().default(false),
  }),
});
export type EnrichPlaceResponse = z.infer<typeof EnrichPlaceResponseSchema>;
export type AdminOverviewResponse = z.infer<typeof AdminOverviewResponseSchema>;

/**
 * Normalizes an Indian mobile number to uniform E.164 format (+91XXXXXXXXXX).
 * Returns null if the input is not a valid 10-digit Indian mobile number (starting with 6-9).
 */
export function normalizeIndianPhone(raw: string): string | null {
  const digits = raw.replace(/[\s\-()]/g, "");
  const match = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(digits);
  return match ? `+91${match[1]}` : null;
}

export const MatchContactsRequestSchema = z.object({
  hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(1),
});
export type MatchContactsRequest = z.infer<typeof MatchContactsRequestSchema>;

export const MatchedContactSchema = z.object({
  userSub: z.string().min(1),
  displayName: z.string().min(1),
  avatarUrl: z.string().optional(),
  phoneHash: z.string().regex(/^[a-f0-9]{64}$/),
});
export type MatchedContact = z.infer<typeof MatchedContactSchema>;
