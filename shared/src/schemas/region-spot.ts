import { z } from "zod";
import { SafeHttpsUrlSchema, TripSchema } from "../schemas.js";
import { ContentStatusSchema } from "./profile.js";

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
