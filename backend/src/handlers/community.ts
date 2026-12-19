import crypto from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import {
  CreateCommentRequestSchema,
  CreateThreadRequestSchema,
  SEEDED_COMMUNITY_THREADS,
  type CommunityComment,
  type CommunityThread,
  type UserRole,
} from "@jaaukya/shared";
import { z } from "zod";
import { extractAuth, resolveEffectiveRoles } from "../lib/auth.js";
import {
  defaultRepo,
  findSeededThread,
  type CommunityRepositoryPort,
  type MediaRepositoryPort,
  type ProfileRepositoryPort,
} from "../lib/dynamo.js";
import {
  assertValidRegionCode,
  handleHttp,
  HttpError,
  jsonResponse,
  logStructured,
  parseJsonBody,
} from "../lib/http.js";
import {
  AwsMediaStorageService,
  hydrateThreadPhotos,
  validateMediaIds,
  type MediaStoragePort,
} from "../services/media.js";
import {
  assertModerationApproved,
  AwsModerationService,
  type ModerationPort,
} from "../services/moderation.js";

export type CommunityHandlerRepo = CommunityRepositoryPort &
  MediaRepositoryPort &
  Partial<Pick<ProfileRepositoryPort, "getProfile">>;

export function createCommunityHandler(
  repo: CommunityHandlerRepo = defaultRepo(),
  moderation: ModerationPort = new AwsModerationService(),
  mediaStorage: MediaStoragePort = new AwsMediaStorageService()
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await resolveEffectiveRoles(extractAuth(event), repo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const regionCodeParam = event.pathParameters?.regionCode;
      const threadIdParam = event.pathParameters?.threadId;
      const authorRole: UserRole = auth.isParent && !auth.isTraveler ? "parent" : "traveler";

      // GET /v1/regions/{regionCode}/threads
      if (method === "GET" && regionCodeParam && path.endsWith("/threads")) {
        const region = assertValidRegionCode(regionCodeParam);
        const storedThreads = await repo.listRegionThreads(region.code);

        const byId = new Map<string, CommunityThread>();
        for (const starter of SEEDED_COMMUNITY_THREADS.filter((t) => t.regionCode === region.code)) {
          byId.set(starter.id, starter);
        }
        for (const stored of storedThreads) {
          byId.set(stored.id, stored);
        }

        const merged = [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const threads = await Promise.all(
          merged.map((t) => hydrateThreadPhotos(t, repo, mediaStorage))
        );
        return jsonResponse(200, { region, threads });
      }

      // POST /v1/regions/{regionCode}/threads
      if (method === "POST" && regionCodeParam && path.endsWith("/threads")) {
        const region = assertValidRegionCode(regionCodeParam);
        const body = parseJsonBody(
          event,
          CreateThreadRequestSchema.extend({
            regionCode: z.string().optional(),
          })
        );
        if (body.regionCode && body.regionCode.trim().toUpperCase() !== region.code) {
          throw new HttpError(
            400,
            "REGION_MISMATCH",
            "Region code in body does not match path parameter."
          );
        }

        const moderationText = [body.title, body.body, body.spotName ?? "", body.tags.join(" ")]
          .filter(Boolean)
          .join("\n");
        const decision = await moderation.moderateContent({
          text: moderationText,
          context: "thread",
        });
        assertModerationApproved(decision);

        const validMediaIds = await validateMediaIds(body.mediaIds, auth.sub, repo);
        const thread: CommunityThread = {
          id: `thread-${crypto.randomUUID()}`,
          regionCode: region.code,
          title: body.title,
          body: body.body,
          postType: body.postType,
          authorSub: auth.sub,
          authorName: auth.name,
          authorRole,
          authorType: authorRole,
          isCuratedStarter: false,
          spotId: body.spotId,
          spotName: body.spotName,
          mediaIds: validMediaIds,
          photoUrls: [],
          tags: body.tags,
          likeCount: 0,
          commentCount: 0,
          createdAt: new Date().toISOString(),
        };

        const saved = await repo.putThread(thread);
        const hydrated = await hydrateThreadPhotos(saved, repo, mediaStorage);
        logStructured("INFO", "community_thread_created", {
          threadId: hydrated.id,
          regionCode: region.code,
          userSub: auth.sub,
        });
        return jsonResponse(201, { thread: hydrated });
      }

      // GET /v1/threads/{threadId}/comments
      if (method === "GET" && threadIdParam && path.endsWith("/comments")) {
        const thread = (await repo.getThread(threadIdParam)) ?? findSeededThread(threadIdParam);
        if (!thread) {
          throw new HttpError(
            404,
            "THREAD_NOT_FOUND",
            `Thread not found: ${threadIdParam}`,
            undefined,
            "That discussion could not be found."
          );
        }
        const [comments, hydratedThread] = await Promise.all([
          repo.listThreadComments(thread.id),
          hydrateThreadPhotos(thread, repo, mediaStorage),
        ]);
        return jsonResponse(200, { thread: hydratedThread, comments });
      }

      // POST /v1/threads/{threadId}/comments
      if (method === "POST" && threadIdParam && path.endsWith("/comments")) {
        const body = parseJsonBody(event, CreateCommentRequestSchema);
        const decision = await moderation.moderateContent({
          text: body.body,
          context: "comment",
        });
        assertModerationApproved(decision);

        const existingThread =
          (await repo.getThread(threadIdParam)) ?? findSeededThread(threadIdParam);
        if (!existingThread) {
          throw new HttpError(
            404,
            "THREAD_NOT_FOUND",
            `Thread not found: ${threadIdParam}`,
            undefined,
            "That discussion could not be found."
          );
        }

        const comment: CommunityComment = {
          id: `cmt-${crypto.randomUUID()}`,
          threadId: existingThread.id,
          regionCode: existingThread.regionCode,
          body: body.body,
          authorSub: auth.sub,
          authorName: auth.name,
          authorRole,
          authorType: authorRole,
          isCuratedStarter: false,
          createdAt: new Date().toISOString(),
        };

        const result = await repo.addThreadComment(comment, existingThread);
        const hydratedThread = await hydrateThreadPhotos(result.thread, repo, mediaStorage);
        logStructured("INFO", "community_comment_created", {
          threadId: existingThread.id,
          commentId: result.comment.id,
          userSub: auth.sub,
        });
        return jsonResponse(201, {
          comment: result.comment,
          thread: hydratedThread,
        });
      }

      throw new HttpError(404, "NOT_FOUND", `Route not handled: ${method} ${path}`);
    });
}

export const handler = createCommunityHandler();
