import crypto from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  ALLOWED_IMAGE_MIMES,
  AllowedMediaMimeSchema,
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_SOCIAL_UPLOAD_BYTES,
  SOCIAL_ATTACHMENT_MIMES,
  type AllowedMediaMime,
  type CommunityThread,
  type MediaScope,
  type PresignMediaResponse,
  type Spot,
} from "@jaaukya/shared";
import type { MediaRepositoryPort, StoredMediaRecord } from "../lib/dynamo.js";
import { HttpError, logStructured } from "../lib/http.js";

export const DEFAULT_MEDIA_URL_TTL_SECONDS = 900; // 15 minutes

const MIME_TO_EXT: Record<AllowedMediaMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "audio/mp4": "m4a",
  "audio/webm": "webm",
};

export interface MediaStoragePort {
  isConfigured(): boolean;
  presignPut(input: {
    objectKey: string;
    contentType: AllowedMediaMime;
    expiresInSeconds?: number;
  }): Promise<string>;
  presignGet(input: { objectKey: string; expiresInSeconds?: number; noStore?: boolean }): Promise<string>;
}

export class AwsMediaStorageService implements MediaStoragePort {
  constructor(
    private readonly bucketName: string = process.env.MEDIA_BUCKET ?? "",
    private readonly s3: S3Client = new S3Client({}),
    private readonly signFn: typeof getSignedUrl = getSignedUrl
  ) {}

  isConfigured(): boolean {
    return this.bucketName.trim().length > 0;
  }

  async presignPut(input: {
    objectKey: string;
    contentType: AllowedMediaMime;
    expiresInSeconds?: number;
  }): Promise<string> {
    if (!this.isConfigured()) {
      throw new HttpError(
        503,
        "MEDIA_UNAVAILABLE",
        "MEDIA_BUCKET environment variable is not configured.",
        undefined,
        "Unable to upload photo right now, try again later."
      );
    }
    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: input.objectKey,
      ContentType: input.contentType,
    });
    return this.signFn(this.s3, command, {
      expiresIn: input.expiresInSeconds ?? DEFAULT_MEDIA_URL_TTL_SECONDS,
    });
  }

  async presignGet(input: { objectKey: string; expiresInSeconds?: number; noStore?: boolean }): Promise<string> {
    if (!this.isConfigured()) {
      throw new HttpError(
        503,
        "MEDIA_UNAVAILABLE",
        "MEDIA_BUCKET environment variable is not configured.",
        undefined,
        "Unable to load photo right now, try again later."
      );
    }
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: input.objectKey,
      ResponseCacheControl: input.noStore ? "private, no-store" : undefined,
    });
    return this.signFn(this.s3, command, {
      expiresIn: input.expiresInSeconds ?? DEFAULT_MEDIA_URL_TTL_SECONDS,
    });
  }
}

export function sanitizeTargetSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) || "item";
}

export async function createPresignedUpload(input: {
  ownerSub: string;
  scope: MediaScope;
  targetId: string;
  contentType: AllowedMediaMime;
  fileSizeBytes: number;
  viewOnce?: boolean;
  repo: MediaRepositoryPort;
  storage: MediaStoragePort;
}): Promise<PresignMediaResponse> {
  const mimeCheck = AllowedMediaMimeSchema.safeParse(input.contentType);
  const privateChat = input.scope === "social" || input.scope === "trip";
  const allowedTypes = privateChat ? SOCIAL_ATTACHMENT_MIMES : ALLOWED_IMAGE_MIMES;
  if (input.viewOnce && (!privateChat || !input.contentType.startsWith("image/"))) {
    throw new HttpError(400, "INVALID_MEDIA_MODE", "View-once is only available for private chat photos.");
  }
  if (!mimeCheck.success || !allowedTypes.some((type) => type === input.contentType)) {
    throw new HttpError(
      400,
      "INVALID_MEDIA_TYPE",
      `Unsupported content type: ${input.contentType}`,
      { allowed: allowedTypes },
      privateChat
        ? "Choose an image, MP4 video, or supported audio recording."
        : "Please choose a JPG, PNG, or WebP photo."
    );
  }
  const maxBytes = privateChat && !input.viewOnce ? MAX_SOCIAL_UPLOAD_BYTES : MAX_IMAGE_UPLOAD_BYTES;
  if (!Number.isInteger(input.fileSizeBytes) || input.fileSizeBytes <= 0 || input.fileSizeBytes > maxBytes) {
    throw new HttpError(
      400,
      "FILE_TOO_LARGE",
      `File size ${input.fileSizeBytes} exceeds ${maxBytes} bytes.`,
      { maxBytes },
      privateChat
        && !input.viewOnce ? "Choose a file smaller than 25 MB."
        : "Please choose a photo smaller than 5 MB."
    );
  }

  const mediaId = `med-${crypto.randomUUID()}`;
  const ext = MIME_TO_EXT[mimeCheck.data];
  const safeSub = sanitizeTargetSegment(input.ownerSub);
  const safeTarget = sanitizeTargetSegment(input.targetId);
  const objectKey = `media/${input.scope}/${safeSub}/${safeTarget}/${mediaId}.${ext}`;

  const [uploadUrl, previewUrl] = await Promise.all([
    input.storage.presignPut({
      objectKey,
      contentType: mimeCheck.data,
      expiresInSeconds: DEFAULT_MEDIA_URL_TTL_SECONDS,
    }),
    input.viewOnce ? Promise.resolve("") : input.storage.presignGet({
      objectKey,
      expiresInSeconds: DEFAULT_MEDIA_URL_TTL_SECONDS,
    }),
  ]);

  const record: StoredMediaRecord = {
    mediaId,
    objectKey,
    scope: input.scope,
    targetId: input.targetId,
    contentType: mimeCheck.data,
    fileSizeBytes: input.fileSizeBytes,
    ownerSub: input.ownerSub,
    ...(input.viewOnce ? { viewOnce: true } : {}),
    createdAt: new Date().toISOString(),
  };

  await input.repo.putMediaRecord(record);

  return {
    mediaId,
    objectKey,
    uploadUrl,
    previewUrl,
    ...(input.viewOnce ? { viewOnce: true } : {}),
    expiresAt: new Date(Date.now() + DEFAULT_MEDIA_URL_TTL_SECONDS * 1000).toISOString(),
  };
}

export async function validateMediaIds(
  mediaIds: string[],
  ownerSub: string,
  repo: MediaRepositoryPort,
  expectedScope?: MediaScope
): Promise<string[]> {
  const uniqueIds = [...new Set(mediaIds.map((id) => id.trim()).filter(Boolean))];
  if (uniqueIds.length === 0) return [];

  const records = await Promise.all(uniqueIds.map((id) => repo.getMediaRecord(id)));
  for (let i = 0; i < uniqueIds.length; i++) {
    const rec = records[i];
    if (!rec) {
      throw new HttpError(
        400,
        "INVALID_MEDIA_REFERENCE",
        `Unknown mediaId: ${uniqueIds[i]}`,
        { mediaId: uniqueIds[i] },
        "One or more selected photos are unavailable. Please upload them again."
      );
    }
    if (rec.ownerSub !== ownerSub || rec.viewOnce || (expectedScope && rec.scope !== expectedScope) || rec.targetId.startsWith("catalog-")) {
      throw new HttpError(
        403,
        "MEDIA_OWNERSHIP_MISMATCH",
        `Media ${uniqueIds[i]} belongs to another user.`,
        { mediaId: uniqueIds[i] },
        "One or more selected photos cannot be attached to this post."
      );
    }
  }
  return uniqueIds;
}

export async function hydratePhotoUrlsForMediaIds(
  mediaIds: string[],
  repo: MediaRepositoryPort,
  storage: MediaStoragePort
): Promise<string[]> {
  if (!mediaIds || mediaIds.length === 0 || !storage.isConfigured()) {
    return [];
  }
  const urls = await Promise.all(
    mediaIds.map(async (mediaId) => {
      try {
        const rec = await repo.getMediaRecord(mediaId);
        if (!rec || rec.viewOnce) return null;
        return await storage.presignGet({
          objectKey: rec.objectKey,
          expiresInSeconds: DEFAULT_MEDIA_URL_TTL_SECONDS,
        });
      } catch (err) {
        logStructured("WARN", "media_presign_get_failed", {
          mediaId,
          reason: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    })
  );
  return urls.filter((u): u is string => Boolean(u));
}

export async function hydrateSpotPhotos(
  spot: Spot,
  repo: MediaRepositoryPort,
  storage: MediaStoragePort
): Promise<Spot> {
  if (!spot.mediaIds || spot.mediaIds.length === 0) {
    return { ...spot, photoUrls: spot.photoUrls ?? [] };
  }
  const photoUrls = await hydratePhotoUrlsForMediaIds(spot.mediaIds, repo, storage);
  return { ...spot, photoUrls };
}

export async function hydrateThreadPhotos(
  thread: CommunityThread,
  repo: MediaRepositoryPort,
  storage: MediaStoragePort
): Promise<CommunityThread> {
  if (!thread.mediaIds || thread.mediaIds.length === 0) {
    return { ...thread, photoUrls: thread.photoUrls ?? [] };
  }
  const photoUrls = await hydratePhotoUrlsForMediaIds(thread.mediaIds, repo, storage);
  return { ...thread, photoUrls };
}
