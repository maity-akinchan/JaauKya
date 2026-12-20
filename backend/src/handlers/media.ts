import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import {
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_SOCIAL_UPLOAD_BYTES,
  MediaScopeSchema,
  AllowedMediaMimeSchema,
} from "@jaaukya/shared";
import { z } from "zod";
import { galleryAccess } from "../services/gallery.js";
import { requireActiveAuth } from "../lib/auth.js";
import {
  defaultRepo,
  type CommunityRepositoryPort,
  type MediaRepositoryPort,
  type ProfileRepositoryPort,
  type TripRepositoryPort,
} from "../lib/dynamo.js";
import { handleHttp, HttpError, jsonResponse, logStructured, parseJsonBody } from "../lib/http.js";
import {
  AwsMediaStorageService,
  createPresignedUpload,
  DEFAULT_MEDIA_URL_TTL_SECONDS,
  type MediaStoragePort,
} from "../services/media.js";

const PresignInputPrecheckSchema = z.object({
  scope: MediaScopeSchema,
  targetId: z.string().trim().min(1).max(120),
  contentType: z.string().trim().min(1),
  fileSizeBytes: z.number(),
  fileName: z.string().trim().max(160).optional(),
  viewOnce: z.boolean().optional(),
});

export type MediaHandlerRepo = MediaRepositoryPort &
  Partial<Pick<CommunityRepositoryPort, "getThread">> &
  Partial<Pick<ProfileRepositoryPort, "getProfile" | "listCircleConnections">> &
  Partial<Pick<TripRepositoryPort, "getMemberGrant" | "getParentGrant" | "canReadSocialRoom">>;

export function createMediaHandler(
  repo: MediaHandlerRepo = defaultRepo(),
  storage: MediaStoragePort = new AwsMediaStorageService()
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await requireActiveAuth(event, repo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const mediaId = event.pathParameters?.mediaId;

      // POST /v1/media/presign
      if (method === "POST" && path === "/v1/media/presign") {
        const body = parseJsonBody(event, PresignInputPrecheckSchema);
        if (body.targetId.startsWith("catalog-") && (!auth.isAdmin || body.scope !== "spot")) {
          throw new HttpError(403, "ADMIN_REQUIRED", "Only administrators can upload catalogue artwork.");
        }
        if (body.scope === "region" && !auth.isAdmin) {
          throw new HttpError(403, "ADMIN_REQUIRED", "Only administrators can upload regional poster artwork.");
        }
        if (body.scope === "trip" && !(await repo.getMemberGrant?.(body.targetId, auth.sub))) {
          throw new HttpError(403, "MEDIA_ACCESS_DENIED", "Trip access required.");
        }
        if (body.scope === "social" && !(await repo.canReadSocialRoom?.(body.targetId, auth.sub))) {
          throw new HttpError(403, "MEDIA_ACCESS_DENIED", "Conversation access required.");
        }
        const contentType = AllowedMediaMimeSchema.safeParse(body.contentType);
        if (!contentType.success) {
          throw new HttpError(
            400,
            "INVALID_MEDIA_TYPE",
            `Unsupported content type: ${body.contentType}`,
            undefined,
            "Choose a supported photo, video, or audio file."
          );
        }
        const presigned = await createPresignedUpload({
          ownerSub: auth.sub,
          scope: body.scope,
          targetId: body.targetId,
          contentType: contentType.data,
          fileSizeBytes: body.fileSizeBytes,
          viewOnce: body.viewOnce,
          repo,
          storage,
        });
        logStructured("INFO", "media_upload_presigned", {
          mediaId: presigned.mediaId,
          scope: body.scope,
          ownerSub: auth.sub,
          maxBytes: body.scope === "social" || body.scope === "trip" ? MAX_SOCIAL_UPLOAD_BYTES : MAX_IMAGE_UPLOAD_BYTES,
        });
        return jsonResponse(200, presigned);
      }

      // GET reads normal media or view-once status; POST explicitly consumes the one-time view.
      if ((method === "GET" || method === "POST") && mediaId) {
        const record = await repo.getMediaRecord(mediaId);
        if (!record) {
          throw new HttpError(
            404,
            "MEDIA_NOT_FOUND",
            `Media not found: ${mediaId}`,
            undefined,
            "That photo could not be found."
          );
        }

        if (record.targetId.startsWith("catalog-") && !auth.isAdmin) {
          throw new HttpError(403, "MEDIA_ACCESS_DENIED", "Use the published place to view its artwork.");
        }
        // An upload target may just be a region. Only the published thread grants access.
        if (record.scope === "thread" && record.ownerSub !== auth.sub) {
          const threadId = event.queryStringParameters?.threadId;
          const thread = threadId && await repo.getThread?.(threadId);
          if (!thread || thread.authorSub !== record.ownerSub || !thread.mediaIds.includes(mediaId) ||
              thread.moderationStatus !== "active" || !(await galleryAccess(repo, auth.sub).canRead(thread))) {
            throw new HttpError(403, "MEDIA_ACCESS_DENIED", "Access to the photo post is required.");
          }
        }
        if (record.scope === "social" && !(await repo.canReadSocialRoom?.(record.targetId, auth.sub))) {
          throw new HttpError(403, "MEDIA_ACCESS_DENIED", "Conversation access required.");
        }
        // Enforce strict per-scope object authorization (prevents private trip/profile media IDOR)
        const isOwnerOrAdmin = record.ownerSub === auth.sub || auth.isAdmin;
        if (!isOwnerOrAdmin || record.scope === "trip") {
          if (record.scope === "profile") {
            throw new HttpError(
              403,
              "MEDIA_ACCESS_DENIED",
              "Profile media is private to its owner.",
              undefined,
              "You do not have permission to view this photo."
            );
          }
          if (record.scope === "trip") {
            const member = repo.getMemberGrant
              ? await repo.getMemberGrant(record.targetId, auth.sub)
              : null;
            if (!member) {
              throw new HttpError(
                403,
                "MEDIA_ACCESS_DENIED",
                "Trip media is restricted to authorized trip members.",
                undefined,
                "You do not have permission to view this photo."
              );
            }
          }
        }

        if (record.viewOnce) {
          // Never issue a view-once URL from a thumbnail, redirect, preload, or unrelated scope.
          if (record.scope !== "trip" && record.scope !== "social") {
            throw new HttpError(403, "MEDIA_ACCESS_DENIED", "View-once media requires private chat access.");
          }
          if (!repo.hasOpenedMedia || !repo.consumeMediaView) {
            throw new HttpError(503, "MEDIA_UNAVAILABLE", "View-once viewing is unavailable.");
          }
          if (method === "GET") {
            return jsonResponse(200, {
              mediaId: record.mediaId,
              contentType: record.contentType,
              viewOnce: true,
              opened: await repo.hasOpenedMedia(mediaId, auth.sub),
            });
          }
          const expiresInSeconds = 60;
          // Prepare the URL before claiming the receipt, so a storage signing failure does not
          // consume the viewer's photo. Only the winning atomic claimant receives the URL.
          const url = await storage.presignGet({ objectKey: record.objectKey, expiresInSeconds, noStore: true });
          if (!(await repo.consumeMediaView(mediaId, auth.sub))) {
            throw new HttpError(409, "MEDIA_ALREADY_OPENED", "This photo has already been opened.", undefined, "This photo has already been opened.");
          }
          return jsonResponse(200, {
            mediaId: record.mediaId,
            contentType: record.contentType,
            viewOnce: true,
            opened: true,
            url,
            expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
          });
        }
        if (method !== "GET") throw new HttpError(400, "INVALID_MEDIA_MODE", "This attachment does not use view-once.");

        const url = await storage.presignGet({
          objectKey: record.objectKey,
          expiresInSeconds: DEFAULT_MEDIA_URL_TTL_SECONDS,
        });
        if (event.queryStringParameters?.redirect === "true") {
          return {
            statusCode: 302,
            headers: {
              location: url,
              "cache-control": "no-store",
            },
            body: "",
          };
        }
        return jsonResponse(200, {
          mediaId: record.mediaId,
          contentType: record.contentType,
          url,
          expiresAt: new Date(Date.now() + DEFAULT_MEDIA_URL_TTL_SECONDS * 1000).toISOString(),
        });
      }

      throw new HttpError(404, "NOT_FOUND", `Route not handled: ${method} ${path}`);
    });
}

export const handler = createMediaHandler();
