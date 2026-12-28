import { notifyAccount } from "../services/notices.js";
import crypto from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import {
  CreateCommentRequestSchema,
  CreateReportRequestSchema,
  CreateThreadRequestSchema,
  UpdateThreadRequestSchema,
  INDIA_REGIONS,
  SEEDED_COMMUNITY_THREADS,
  type CommunityComment,
  type CommunityThread,
  type ContentReport,
  type UserRole,
} from "@jaaukya/shared";
import { z } from "zod";
import { requireActiveAuth } from "../lib/auth.js";
import {
  defaultRepo,
  findSeededThread,
  type AdminRepositoryPort,
  type CommunityRepositoryPort,
  type MediaRepositoryPort,
  type ProfileRepositoryPort,
  type TripRepositoryPort,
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
  hydrateAvatarUrl,
  hydrateThreadPhotos,
  validateMediaIds,
  type MediaStoragePort,
} from "../services/media.js";
import {
  assertModerationApproved,
  AwsModerationService,
  type ModerationPort,
} from "../services/moderation.js";
import { galleryAccess, galleryMetadata, presentThread, threadModerationText } from "../services/gallery.js";
import { enforceUserQuota } from "../lib/quota.js";

export type CommunityHandlerRepo = CommunityRepositoryPort &
  Partial<Pick<TripRepositoryPort, "consumeUserQuota" | "getMemberGrant" | "getTrip">> &
  MediaRepositoryPort &
  Partial<Pick<ProfileRepositoryPort, "circleStore" | "getProfile" | "listCircleConnections">> &
  Partial<Pick<AdminRepositoryPort, "putContentReport">>;

export function createCommunityHandler(
  repo: CommunityHandlerRepo = defaultRepo(),
  moderation: ModerationPort = new AwsModerationService(),
  mediaStorage: MediaStoragePort = new AwsMediaStorageService()
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await requireActiveAuth(event, repo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const regionCodeParam = event.pathParameters?.regionCode;
      const threadIdParam = event.pathParameters?.threadId;
      const authorRole: UserRole = auth.isAdmin
        ? "admin"
        : auth.isParent && !auth.isTraveler
          ? "parent"
          : "traveler";

      const access = galleryAccess(repo, auth.sub);
      async function visibleThread(id: string) {
        const thread = (await repo.getThread(id)) ?? findSeededThread(id);
        if (!thread || (!auth.isAdmin && (thread.moderationStatus ?? "active") !== "active")
          || !(await access.canRead(thread))) {
          throw new HttpError(404, "THREAD_NOT_FOUND", "Thread not found.");
        }
        return thread;
      }
      async function present(thread: CommunityThread, liked?: boolean) {
        const [hydrated, profile, hasLiked] = await Promise.all([
          hydrateThreadPhotos(presentThread(thread), repo, mediaStorage),
          thread.mediaIds.length ? access.profile(thread.authorSub) : undefined,
          liked ?? repo.hasThreadLike?.(thread.id, auth.sub),
        ]);
        const authorAvatarUrl = await hydrateAvatarUrl(profile, repo, mediaStorage);
        return {
          ...hydrated, liked: hasLiked ?? false,
          authorAvatarUrl,
        };
      }

      if (method === "GET" && path === "/v1/feed") {
        const { regionCode, authorSub, albumId, cursor, q = "" } = event.queryStringParameters ?? {};
        if (q.length > 100) throw new HttpError(400, "INVALID_SEARCH", "Use at most 100 characters.");
        const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[#@]/gu, "");
        const terms = normalize(q).split(/\s+/u).filter(Boolean);
        const regions = regionCode ? [assertValidRegionCode(regionCode)] : INDIA_REGIONS;
        const before = cursor ? Buffer.from(cursor, "base64url").toString("utf8") : undefined;
        if (cursor && !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z#[a-zA-Z0-9_-]{1,128}$/.test(before!)) {
          throw new HttpError(400, "INVALID_CURSOR", "Invalid feed cursor.");
        }
        const pageSize = 24;
        const key = (t: CommunityThread) => `${t.createdAt}#${t.id}`;
        const pages = await Promise.all(regions.map(async region => {
          // Match only fields visible on the story. Filter before applying the page limit.
          const matches = async (thread: CommunityThread) => {
            if (albumId && thread.albumId !== albumId) return false;
            if (terms.length) {
              const text = normalize([thread.authorName, region.name, region.code, region.slug,
                threadModerationText(thread)].join(" "));
              if (!terms.every(term => text.includes(term))) return false;
            }
            return access.canRead(thread);
          };
          if (repo.listPhotoThreads) {
            return repo.listPhotoThreads(region.code, before, authorSub, matches, pageSize + 1, auth.sub);
          }
          const rows = await repo.listRegionThreads(region.code);
          const visible = [];
          for (const t of rows) {
            if (t.mediaIds.length && ((t.moderationStatus ?? "active") === "active" ||
                (t.moderationStatus === "pending" && t.authorSub === auth.sub)) &&
                (!authorSub || authorSub === t.authorSub) && (!before || key(t) < before) &&
                await matches(t)) visible.push(t);
          }
          return visible;
        }));
        const sorted = pages.flat().sort((a,b) => key(a) < key(b) ? 1 : -1);
        const threads = await Promise.all(sorted.slice(0, pageSize).map(t => present(t)));
        const nextCursor = sorted.length > pageSize
          ? Buffer.from(key(threads[pageSize - 1])).toString("base64url") : undefined;
        return jsonResponse(200, { threads, nextCursor });
      }

      // POST /v1/threads/{threadId}/helpful — Toggle helpful upvote on a community thread
      if (method === "POST" && threadIdParam && path.endsWith("/helpful")) {
        if (typeof repo.toggleThreadHelpful !== "function") {
          throw new HttpError(503, "HELPFUL_UNAVAILABLE", "Unable to update helpful vote right now.");
        }
        await visibleThread(threadIdParam);
        const fallbackThread = SEEDED_COMMUNITY_THREADS.find((t) => t.id === threadIdParam);
        try {
          const result = await repo.toggleThreadHelpful({
            threadId: threadIdParam,
            userSub: auth.sub,
            fallbackThread,
          });
          if (result.helpful && !fallbackThread && result.thread.authorSub !== auth.sub)
            await notifyAccount(repo,result.thread.authorSub,"Someone liked your story");
          return jsonResponse(200, { thread: await present(result.thread, result.helpful), helpful: result.helpful });
        } catch (err) {
          if (err instanceof Error && err.message === "THREAD_NOT_FOUND") {
            throw new HttpError(404, "THREAD_NOT_FOUND", "Thread not found.");
          }
          throw err;
        }
      }

      // POST /v1/reports — Any active authenticated user can report content to the Admin Moderation Queue
      if (method === "POST" && path === "/v1/reports") {
        if (typeof repo.putContentReport !== "function") {
          throw new HttpError(503, "REPORTS_UNAVAILABLE", "Reporting service unavailable.");
        }
        const body = parseJsonBody(event, CreateReportRequestSchema);
        const regionCode = body.regionCode ? assertValidRegionCode(body.regionCode).code : undefined;
        const report: ContentReport = {
          reportId: `rep-${crypto.randomUUID()}`,
          targetType: body.targetType,
          targetId: body.targetId,
          regionCode,
          reason: body.reason,
          details: body.details,
          reporterSub: auth.sub,
          reporterName: auth.name,
          status: "open",
          createdAt: new Date().toISOString(),
        };
        const saved = await repo.putContentReport(report);
        logStructured("INFO", "content_report_submitted", {
          reportId: saved.reportId,
          targetType: saved.targetType,
          targetId: saved.targetId,
          reporterSub: auth.sub,
        });
        return jsonResponse(201, { report: saved });
      }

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

        const merged = [...byId.values()]
          .filter((t) => auth.isAdmin || (t.moderationStatus ?? "active") === "active")
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const threads = await Promise.all(
          merged.map(async t => await access.canRead(t) ? present(t) : null)
        );
        return jsonResponse(200, { region, threads: threads.filter(Boolean) });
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

        const metadata = await galleryMetadata(body, auth.sub, repo);
        const moderationText = threadModerationText({ ...body, ...metadata });
        let moderationStatus: "active" | "pending" = "active";
        try {
          await enforceUserQuota(repo, auth.sub, "moderation");
          const decision = await moderation.moderateContent({
            text: moderationText,
            context: "thread",
          });
          assertModerationApproved(decision);
          if (decision.status === "PENDING") moderationStatus = "pending";
        } catch (error) {
          if (error instanceof HttpError) throw error;
          if (process.env.MODERATION_FALLBACK_MODE !== "allow_deterministic") {
            moderationStatus = "pending";
            logStructured("WARN", "content_saved_pending_moderation", { contentType: "thread" });
          } else {
            logStructured("WARN", "moderation_llm_unavailable_deterministic_approved", { contentType: "thread" });
          }
        }

        const validMediaIds = await validateMediaIds(body.mediaIds, auth.sub, repo, "thread");
        const thread: CommunityThread = {
          ...metadata,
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
          moderationStatus,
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
        const hydrated = await present(saved);
        logStructured("INFO", "community_thread_created", {
          threadId: hydrated.id,
          regionCode: region.code,
          userSub: auth.sub,
        });
        return jsonResponse(201, { thread: hydrated });
      }

      // PATCH /v1/threads/{threadId} — Author edits caption, title, visibility, or tagged collaborators
      if (method === "PATCH" && threadIdParam && path === `/v1/threads/${threadIdParam}`) {
        const existing = await repo.getThread(threadIdParam);
        if (!existing) throw new HttpError(404, "THREAD_NOT_FOUND", "Post not found.");
        if (existing.authorSub !== auth.sub && !auth.isAdmin) {
          throw new HttpError(403, "ACCESS_DENIED", "Only the author can edit this post.");
        }
        const body = parseJsonBody(event, UpdateThreadRequestSchema);
        const nextVisibility = body.visibility ?? existing.visibility ?? "public";
        const metaUpdate =
          body.visibility !== undefined || body.audienceSubs !== undefined || body.taggedSubs !== undefined
            ? await galleryMetadata(
                {
                  visibility: nextVisibility,
                  audienceSubs: body.audienceSubs ?? (nextVisibility === existing.visibility ? existing.audienceSubs : undefined),
                  taggedSubs: body.taggedSubs ?? existing.taggedSubs ?? [],
                },
                existing.authorSub,
                repo
              )
            : {};
        const updated: CommunityThread = {
          ...existing,
          ...metaUpdate,
          title: body.title ?? existing.title,
          body: body.body ?? existing.body,
          spotName: body.spotName === null ? undefined : (body.spotName ?? existing.spotName),
          audienceSubs:
            nextVisibility === "public" || nextVisibility === "private"
              ? undefined
              : (metaUpdate.audienceSubs ?? existing.audienceSubs),
          taggedSubs:
            body.taggedSubs !== undefined ? metaUpdate.taggedSubs : existing.taggedSubs,
          taggedNames:
            body.taggedSubs !== undefined ? (metaUpdate.taggedNames ?? []) : existing.taggedNames,
        };
        if (body.title !== undefined || body.body !== undefined || body.spotName !== undefined) {
          try {
            await enforceUserQuota(repo, auth.sub, "moderation");
            const decision = await moderation.moderateContent({
              text: threadModerationText(updated),
              context: "thread",
            });
            assertModerationApproved(decision);
          } catch (error) {
            if (error instanceof HttpError) throw error;
            if (process.env.MODERATION_FALLBACK_MODE !== "allow_deterministic") {
              updated.moderationStatus = "pending";
            }
          }
        }
        const saved = await repo.putThread(updated);
        return jsonResponse(200, { thread: await present(saved) });
      }

      // DELETE /v1/threads/{threadId} — Author or admin deletes a post
      if (method === "DELETE" && threadIdParam && path === `/v1/threads/${threadIdParam}`) {
        const existing = await repo.getThread(threadIdParam);
        if (!existing) throw new HttpError(404, "THREAD_NOT_FOUND", "Post not found.");
        if (existing.authorSub !== auth.sub && !auth.isAdmin) {
          throw new HttpError(403, "ACCESS_DENIED", "Only the author can delete this post.");
        }
        if (typeof repo.deleteThread !== "function") {
          throw new HttpError(503, "DELETE_UNAVAILABLE", "Unable to delete this post right now.");
        }
        if (existing.mediaIds.length && mediaStorage.deleteObject) {
          await Promise.all(
            existing.mediaIds.map(async (id) => {
              const rec = await repo.getMediaRecord(id).catch(() => null);
              if (rec && rec.ownerSub === existing.authorSub) {
                await mediaStorage.deleteObject!(rec.objectKey).catch(() => {});
              }
            })
          );
        }
        await repo.deleteThread(threadIdParam);
        logStructured("INFO", "community_thread_deleted", { threadId: threadIdParam, userSub: auth.sub });
        return jsonResponse(200, { deleted: true, threadId: threadIdParam });
      }

      // GET /v1/threads/{threadId}/comments
      if (method === "GET" && threadIdParam && path.endsWith("/comments")) {
        const thread = await visibleThread(threadIdParam);
        const [comments, hydratedThread] = await Promise.all([
          repo.listThreadComments(thread.id).then(comments =>
            auth.isAdmin ? comments : comments.filter(c => (c.moderationStatus ?? "active") === "active")
          ),
          present(thread),
        ]);
        const visibleComments=await Promise.all(comments.map(async c=>await access.blocked(c.authorSub)?null:c));
        return jsonResponse(200, { thread: hydratedThread, comments:visibleComments.filter(Boolean) });
      }

      // POST /v1/threads/{threadId}/comments
      if (method === "POST" && threadIdParam && path.endsWith("/comments")) {
        const existingThread = await visibleThread(threadIdParam);
        const body = parseJsonBody(event, CreateCommentRequestSchema);
        let moderationStatus: "active" | "pending" = "active";
        try {
          await enforceUserQuota(repo, auth.sub, "moderation");
          const decision = await moderation.moderateContent({ text: body.body, context: "comment" });
          assertModerationApproved(decision);
          if (decision.status === "PENDING") moderationStatus = "pending";
        } catch (error) {
          if (error instanceof HttpError) throw error;
          if (process.env.MODERATION_FALLBACK_MODE !== "allow_deterministic") {
            moderationStatus = "pending";
            logStructured("WARN", "content_saved_pending_moderation", { contentType: "comment" });
          } else {
            logStructured("WARN", "moderation_llm_unavailable_deterministic_approved", { contentType: "comment" });
          }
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
          moderationStatus,
          createdAt: new Date().toISOString(),
        };

        const result = await repo.addThreadComment(comment, existingThread);
        if (moderationStatus === "active" && existingThread.authorSub !== auth.sub && !existingThread.isCuratedStarter)
          await notifyAccount(repo,existingThread.authorSub,"New comment on your story");
        const hydratedThread = await present(result.thread);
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
