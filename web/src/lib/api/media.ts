import {
  ALLOWED_IMAGE_MIMES,
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_SOCIAL_UPLOAD_BYTES,
  SOCIAL_ATTACHMENT_MIMES,
  type AllowedImageMime,
  type AllowedMediaMime,
  type MediaScope,
  type PresignMediaResponse,
} from "@jaaukya/shared";
import type { AuthSession } from "../auth";
import { CONSUMER_MESSAGES } from "../errors";
import { apiJson } from "./client";

export type ChatMediaKind = "image" | "video" | "audio";

export function validateImageFile(file: { type: string; size: number }): string | null {
  if (!(ALLOWED_IMAGE_MIMES as readonly string[]).includes(file.type)) {
    return CONSUMER_MESSAGES.invalidImageType;
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return CONSUMER_MESSAGES.imageTooLarge;
  }
  return null;
}

async function presignAndPutMedia(
  session: AuthSession,
  params: {
    file: Blob;
    scope: MediaScope;
    targetId: string;
    contentType: AllowedMediaMime;
    fileName?: string;
    fallbackError: string;
  }
): Promise<{ mediaId: string; previewUrl: string }> {
  const presigned = await apiJson<PresignMediaResponse>(session, "/v1/media/presign", {
    method: "POST",
    body: {
      scope: params.scope,
      targetId: params.targetId,
      contentType: params.contentType,
      fileSizeBytes: params.file.size,
      fileName: params.fileName,
    },
    fallbackError: params.fallbackError,
  });

  let putRes: Response;
  try {
    putRes = await fetch(presigned.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": params.contentType },
      body: params.file,
    });
  } catch {
    throw new Error(params.fallbackError);
  }
  if (!putRes.ok) {
    throw new Error(params.fallbackError);
  }
  return { mediaId: presigned.mediaId, previewUrl: presigned.previewUrl };
}

export async function uploadStoryMedia(
  session: AuthSession,
  file: File,
  regionCode: string
): Promise<{ mediaId: string; previewUrl: string }> {
  return presignAndPutMedia(session, {
    file,
    scope: "thread",
    targetId: regionCode,
    contentType: (file.type || "image/jpeg") as AllowedMediaMime,
    fileName: file.name,
    fallbackError: "Could not upload media. Try again.",
  });
}

export async function uploadPhoto(
  session: AuthSession,
  file: File,
  scope: MediaScope,
  targetId: string
): Promise<{ mediaId: string; previewUrl: string }> {
  const validationError = validateImageFile(file);
  if (validationError) throw new Error(validationError);
  return presignAndPutMedia(session, {
    file,
    scope,
    targetId,
    contentType: file.type as AllowedImageMime,
    fileName: file.name,
    fallbackError: CONSUMER_MESSAGES.uploadFailed,
  });
}

export async function uploadChatAttachment(
  session: AuthSession,
  file: Blob,
  fileName: string,
  mimeType: string,
  scope: "social" | "trip",
  targetId: string
): Promise<{ mediaId: string; mediaType: ChatMediaKind; previewUrl: string }> {
  const normalizedMime = mimeType.split(";")[0].trim() as AllowedMediaMime;
  if (!(SOCIAL_ATTACHMENT_MIMES as readonly string[]).includes(normalizedMime)) {
    throw new Error("Choose a JPG, PNG, WebP photo, MP4 video, or MP4/WebM voice note.");
  }
  if (file.size <= 0 || file.size > MAX_SOCIAL_UPLOAD_BYTES) {
    throw new Error("Attachment must be under 25 MB.");
  }
  const uploaded = await presignAndPutMedia(session, {
    file,
    scope,
    targetId,
    contentType: normalizedMime,
    fileName: fileName.slice(0, 120),
    fallbackError: CONSUMER_MESSAGES.uploadFailed,
  });
  const mediaType: ChatMediaKind = normalizedMime.startsWith("video/")
    ? "video"
    : normalizedMime.startsWith("audio/")
      ? "audio"
      : "image";
  return { ...uploaded, mediaType };
}

export async function fetchMediaPreviewUrl(session: AuthSession, mediaId: string): Promise<string> {
  const data = await apiJson<{ previewUrl?: string; url?: string }>(
    session,
    `/v1/media/${encodeURIComponent(mediaId)}`,
    { init: { cache: "no-store" }, fallbackError: CONSUMER_MESSAGES.fetchFailed }
  );
  const url = data.previewUrl || data.url || "";
  if (!url) throw new Error(CONSUMER_MESSAGES.fetchFailed);
  return url;
}
