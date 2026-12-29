import { z } from "zod";
import { ContentStatusSchema, UserRoleSchema } from "./profile.js";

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
