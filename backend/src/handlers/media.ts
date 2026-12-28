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
});

export type MediaHandlerRepo = MediaRepositoryPort &
  Partial<Pick<CommunityRepositoryPort, "getThread">> &
  Partial<Pick<ProfileRepositoryPort, "circleStore" | "getProfile" | "listCircleConnections">> &
  Partial<Pick<TripRepositoryPort, "getMemberGrant" | "getParentGrant" | "listQuickUpdates" | "canReadSocialRoom">> & {
    isViewOnceConsumed?: (scope: "social" | "trip", targetId: string, mediaId: string, viewerSub: string) => Promise<boolean>;
  };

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
        const contentType = AllowedMediaMimeSchema.safeParse(body.contentType.split(";")[0].trim().toLowerCase());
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

      // GET /v1/media/{mediaId}
      if (method === "GET" && mediaId) {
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
            let allowedGuardianUpdate = false;
            if (!member && repo.getParentGrant && repo.listQuickUpdates) {
              const parentGrant = await repo.getParentGrant(record.targetId, auth.sub);
              if (parentGrant && !parentGrant.revoked) {
                const updates = await repo.listQuickUpdates(record.targetId);
                allowedGuardianUpdate = updates.some((u) => u.mediaId === record.mediaId);
              }
            }
            if (!member && !allowedGuardianUpdate) {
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
        if (
          (record.scope === "social" || record.scope === "trip") &&
          record.ownerSub !== auth.sub &&
          repo.isViewOnceConsumed &&
          (await repo.isViewOnceConsumed(record.scope, record.targetId, record.mediaId, auth.sub))
        ) {
          throw new HttpError(
            410,
            "VIEW_ONCE_EXPIRED",
            "View-once media already consumed.",
            undefined,
            "This view-once photo has already been opened."
          );
        }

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
