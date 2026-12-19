import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { MAX_IMAGE_UPLOAD_BYTES, MediaScopeSchema } from "@jaaukya/shared";
import { z } from "zod";
import { extractAuth } from "../lib/auth.js";
import { defaultRepo, type MediaRepositoryPort } from "../lib/dynamo.js";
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

export function createMediaHandler(
  repo: MediaRepositoryPort = defaultRepo(),
  storage: MediaStoragePort = new AwsMediaStorageService()
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = extractAuth(event);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const mediaId = event.pathParameters?.mediaId;

      // POST /v1/media/presign
      if (method === "POST" && path === "/v1/media/presign") {
        const body = parseJsonBody(event, PresignInputPrecheckSchema);
        const presigned = await createPresignedUpload({
          ownerSub: auth.sub,
          scope: body.scope,
          targetId: body.targetId,
          contentType: body.contentType as "image/jpeg" | "image/png" | "image/webp",
          fileSizeBytes: body.fileSizeBytes,
          repo,
          storage,
        });
        logStructured("INFO", "media_upload_presigned", {
          mediaId: presigned.mediaId,
          scope: body.scope,
          ownerSub: auth.sub,
          maxBytes: MAX_IMAGE_UPLOAD_BYTES,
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
