import { z } from "zod";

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
