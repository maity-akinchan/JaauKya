import { z } from "zod";
import { CommunityThreadSchema } from "./community.js";
import { SpotCategorySchema, SpotSchema } from "./region-spot.js";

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

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    consumerMessage: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;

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
