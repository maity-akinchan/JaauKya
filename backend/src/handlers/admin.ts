import crypto from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { presentThread, threadModerationText } from "../services/gallery.js";
import {
  AdminAddUserToGroupCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminRemoveUserFromGroupCommand,
  CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  AdminCurateSpotRequestSchema,
  AdminModerateContentRequestSchema,
  AdminUpdateRegionPosterRequestSchema,
  AdminUpdateUserRequestSchema,
  SEEDED_COMMUNITY_THREADS,
  SEEDED_SPOTS,
  type AdminAuditEntry,
  type AdminModerationAction,
  type AdminOverviewResponse,
  type ContentReport,
  type ContentStatus,
  type RegionPosterOverride,
  type ReportStatus,
  type Spot,
  type UserProfile,
  type UserRole,
} from "@jaaukya/shared";
import { requireActiveAuth, requireAdmin, type AuthContext } from "../lib/auth.js";
import { defaultRepo, type FullRepositoryPort } from "../lib/dynamo.js";
import {
  assertValidRegionCode,
  handleHttp,
  HttpError,
  jsonResponse,
  logStructured,
  parseJsonBody,
} from "../lib/http.js";
import {
  assertModerationApproved,
  AwsModerationService,
  type ModerationPort,
} from "../services/moderation.js";
import { enforceUserQuota } from "../lib/quota.js";

export interface AdminCognitoPort {
  setUserRoleGroup(input: { username: string; role: UserRole }): Promise<void>;
  setAccountEnabled(input: { username: string; enabled: boolean }): Promise<void>;
}

const ALL_COGNITO_ROLE_GROUPS: readonly UserRole[] = ["traveler", "parent", "admin"];

export class AwsAdminCognitoService implements AdminCognitoPort {
  constructor(
    private readonly userPoolId: string = process.env.USER_POOL_ID ?? "",
    private readonly client: Pick<CognitoIdentityProviderClient, "send"> = new CognitoIdentityProviderClient(
      {}
    )
  ) {}

  async setUserRoleGroup(input: { username: string; role: UserRole }): Promise<void> {
    if (!this.userPoolId.trim() || !input.username.trim()) return;
    await this.client.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: this.userPoolId,
        Username: input.username,
        GroupName: input.role,
      })
    );
    for (const other of ALL_COGNITO_ROLE_GROUPS) {
      if (other === input.role) continue;
      await this.client
        .send(
          new AdminRemoveUserFromGroupCommand({
            UserPoolId: this.userPoolId,
            Username: input.username,
            GroupName: other,
          })
        )
        .catch(() => {
          // Ignore if user was not a member of the group
        });
    }
  }

  async setAccountEnabled(input: { username: string; enabled: boolean }): Promise<void> {
    if (!this.userPoolId.trim() || !input.username.trim()) return;
    if (input.enabled) {
      await this.client.send(
        new AdminEnableUserCommand({
          UserPoolId: this.userPoolId,
          Username: input.username,
        })
      );
    } else {
      await this.client.send(
        new AdminDisableUserCommand({
          UserPoolId: this.userPoolId,
          Username: input.username,
        })
      );
    }
  }
}

function actionToContentStatus(action: AdminModerationAction): Exclude<ContentStatus, "pending" | "flagged"> | null {
  switch (action) {
    case "approve":
    case "restore":
      return "active";
    case "hide":
      return "hidden";
    case "remove":
      return "removed";
    case "dismiss":
    case "retry":
      return null;
  }
}

function actionToReportStatus(action: AdminModerationAction): ReportStatus {
  switch (action) {
    case "approve":
    case "restore":
      return "resolved_approved";
    case "hide":
      return "resolved_hidden";
    case "remove":
      return "resolved_removed";
    case "dismiss":
    case "retry":
      return "dismissed";
  }
}

async function recordAudit(
  repo: FullRepositoryPort,
  auth: AuthContext,
  action: string,
  targetType: string,
  targetId: string,
  reason: string
): Promise<AdminAuditEntry> {
  const entry: AdminAuditEntry = {
    auditId: `aud-${crypto.randomUUID()}`,
    actorSub: auth.sub,
    actorEmail: auth.email,
    actorName: auth.name,
    action,
    targetType,
    targetId,
    reason,
    createdAt: new Date().toISOString(),
  };
  await repo.putAdminAudit(entry);
  logStructured("INFO", "admin_action", {
    auditId: entry.auditId,
    actorSub: auth.sub,
    action,
    targetType,
    targetId,
  });
  return entry;
}

export function createAdminHandler(
  repo: FullRepositoryPort = defaultRepo(),
  cognito: AdminCognitoPort = new AwsAdminCognitoService(),
  moderation: ModerationPort = new AwsModerationService()
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = requireAdmin(await requireActiveAuth(event, repo));
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const userSubParam = event.pathParameters?.userSub;
      const reportIdParam = event.pathParameters?.reportId;
      const targetTypeParam = event.pathParameters?.targetType;
      const targetIdParam = event.pathParameters?.targetId;

      // GET /v1/admin/overview
      if (method === "GET" && path === "/v1/admin/overview") {
        const [profiles, trips, storedSpots, storedThreads, reports, recentAudit] = await Promise.all([
          repo.listAllProfiles(),
          repo.listAllTrips(),
          repo.listAllSpots(),
          repo.listAllThreads(),
          repo.listContentReports(),
          repo.listAdminAudits(25),
        ]);

        const spotMap = new Map<string, Spot>();
        for (const s of SEEDED_SPOTS) spotMap.set(s.id, s);
        for (const s of storedSpots) spotMap.set(s.id, s);

        const threadMap = new Map<string, { moderationStatus?: ContentStatus }>();
        for (const t of SEEDED_COMMUNITY_THREADS) threadMap.set(t.id, t);
        for (const t of storedThreads) threadMap.set(t.id, t);

        const allSpots = [...spotMap.values()];
        const allThreads = [...threadMap.values()];

        const overview: AdminOverviewResponse = {
          metrics: {
            totalUsers: profiles.length,
            activeUsers: profiles.filter((p) => (p.accountStatus ?? "active") === "active").length,
            suspendedUsers: profiles.filter((p) => p.accountStatus === "suspended").length,
            adminUsers: profiles.filter((p) => p.role === "admin").length,
            totalTrips: trips.length,
            totalSpots: allSpots.length,
            hiddenSpots: allSpots.filter((s) => (s.moderationStatus ?? "active") !== "active").length,
            totalThreads: allThreads.length,
            hiddenThreads: allThreads.filter((t) => (t.moderationStatus ?? "active") !== "active").length,
            openReports: reports.filter((r) => r.status === "open").length,
          },
          recentAudit,
        };
        return jsonResponse(200, overview);
      }

      // GET /v1/admin/users
      if (method === "GET" && path === "/v1/admin/users") {
        const roleFilter = event.queryStringParameters?.role?.trim();
        const statusFilter = event.queryStringParameters?.status?.trim();
        const q = event.queryStringParameters?.q?.trim().toLowerCase() ?? "";

        const requestedLimit = Number(event.queryStringParameters?.limit ?? 100);
        const limit = Number.isSafeInteger(requestedLimit) ? Math.min(Math.max(1, requestedLimit), 200) : 100;
        const page = repo.listProfilesPage
          ? await repo.listProfilesPage(event.queryStringParameters?.cursor, limit)
          : { profiles: await repo.listAllProfiles() };
        let users = page.profiles;
        if (roleFilter && roleFilter !== "all") {
          users = users.filter((u) => u.role === roleFilter);
        }
        if (statusFilter && statusFilter !== "all") {
          users = users.filter((u) => (u.accountStatus ?? "active") === statusFilter);
        }
        if (q) {
          users = users.filter(
            (u) =>
              u.displayName.toLowerCase().includes(q) ||
              u.email.toLowerCase().includes(q) ||
              u.userSub.toLowerCase().includes(q) ||
              u.homeCity.toLowerCase().includes(q)
          );
        }
        users.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return jsonResponse(200, {
          users,
          hasMore: Boolean(page.nextCursor),
          ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
        });
      }

      // PUT /v1/admin/users/{userSub}
      if (method === "PUT" && userSubParam && path.startsWith("/v1/admin/users/")) {
        const body = parseJsonBody(event, AdminUpdateUserRequestSchema);
        const existing = await repo.getProfile(userSubParam);
        if (!existing) {
          throw new HttpError(
            404,
            "USER_NOT_FOUND",
            `User profile not found: ${userSubParam}`,
            undefined,
            "That user account could not be found."
          );
        }
        if (body.role === "admin" && existing.role !== "admin") {
          throw new HttpError(
            409,
            "ADMIN_ENROLLMENT_REQUIRED",
            "Privileged accounts must be provisioned in the dedicated MFA-enforced administrator pool."
          );
        }

        // Strict self-lockout protection
        if (userSubParam === auth.sub) {
          if (body.accountStatus === "suspended" || (body.role && body.role !== "admin")) {
            throw new HttpError(
              400,
              "ADMIN_SELF_LOCKOUT",
              "Admin cannot suspend or demote their own account.",
              undefined,
              "You cannot suspend or remove admin privileges from your own account."
            );
          }
        }

        const nextRole = body.role ?? existing.role;
        const nextStatus = body.accountStatus ?? existing.accountStatus ?? "active";
        const updated: UserProfile = {
          ...existing,
          role: nextRole,
          accountStatus: nextStatus,
          updatedAt: new Date().toISOString(),
        };
        const saved = await repo.putProfile(updated);

        const cognitoUsername = existing.email || existing.userSub;
        if (body.role && body.role !== existing.role) {
          await cognito.setUserRoleGroup({ username: cognitoUsername, role: nextRole });
        }
        if (body.accountStatus && body.accountStatus !== (existing.accountStatus ?? "active")) {
          await cognito.setAccountEnabled({
            username: cognitoUsername,
            enabled: nextStatus === "active",
          });
        }

        const audit = await recordAudit(
          repo,
          auth,
          `USER_UPDATED(role=${nextRole},status=${nextStatus})`,
          "user",
          userSubParam,
          body.reason
        );
        return jsonResponse(200, { user: saved, audit });
      }

      // GET /v1/admin/moderation
      if (method === "GET" && path === "/v1/admin/moderation") {
        const reportLimitRaw = Number(event.queryStringParameters?.limit ?? 100);
        const reportLimit = Number.isSafeInteger(reportLimitRaw) ? Math.min(Math.max(1, reportLimitRaw), 200) : 100;
        const [reportPage, storedSpots, storedThreads, pendingMessages, pendingComments] = await Promise.all([
          repo.listContentReportsPage
            ? repo.listContentReportsPage(event.queryStringParameters?.cursor, reportLimit)
            : repo.listContentReports().then(reports => ({ reports, nextCursor: undefined as string | undefined })),
          repo.listAllSpots(),
          repo.listAllThreads(),
          repo.listPendingChatMessages?.() ?? Promise.resolve([]),
          repo.listPendingComments?.() ?? Promise.resolve([]),
        ]);
        const spots = storedSpots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const threads = storedThreads.map(presentThread).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return jsonResponse(200, {
          reports: reportPage.reports,
          reportsHasMore: Boolean(reportPage.nextCursor),
          ...(reportPage.nextCursor ? { reportsNextCursor: reportPage.nextCursor } : {}),
          spots,
          threads,
          pendingMessages,
          pendingComments,
        });
      }

      // POST /v1/admin/moderation/reports/{reportId}/resolve
      if (method === "POST" && reportIdParam && path.endsWith("/resolve")) {
        const body = parseJsonBody(event, AdminModerateContentRequestSchema);
        const report = await repo.getContentReport(reportIdParam);
        if (!report) {
          throw new HttpError(
            404,
            "REPORT_NOT_FOUND",
            `Report not found: ${reportIdParam}`,
            undefined,
            "That moderation report could not be found."
          );
        }

        const nextContentStatus = actionToContentStatus(body.action);
        if (nextContentStatus) {
          if (report.targetType === "spot") {
            await repo.updateSpotModerationStatus(report.targetId, nextContentStatus);
          } else if (report.targetType === "thread") {
            await repo.updateThreadModerationStatus(report.targetId, nextContentStatus);
          } else if (
            report.targetType === "user" &&
            (body.action === "hide" || body.action === "remove") &&
            report.targetId !== auth.sub
          ) {
            const targetUser = await repo.getProfile(report.targetId);
            if (targetUser) {
              await repo.putProfile({
                ...targetUser,
                accountStatus: "suspended",
                updatedAt: new Date().toISOString(),
              });
              await cognito.setAccountEnabled({
                username: targetUser.email || targetUser.userSub,
                enabled: false,
              });
            }
          }
        }

        const resolvedReport: ContentReport = {
          ...report,
          status: actionToReportStatus(body.action),
          resolutionNote: body.reason,
          resolvedBySub: auth.sub,
          resolvedAt: new Date().toISOString(),
        };
        await repo.updateContentReport(resolvedReport);
        const audit = await recordAudit(
          repo,
          auth,
          `REPORT_${body.action.toUpperCase()}`,
          report.targetType,
          report.targetId,
          body.reason
        );
        return jsonResponse(200, { report: resolvedReport, audit });
      }

      // POST /v1/admin/content/{targetType}/{targetId}/moderate
      if (method === "POST" && targetTypeParam && targetIdParam && path.endsWith("/moderate")) {
        const body = parseJsonBody(event, AdminModerateContentRequestSchema);
        if (body.action === "retry") {
          let text: string;
          if (targetTypeParam === "spot") {
            const spot = await repo.getSpot(targetIdParam);
            if (!spot || spot.moderationStatus !== "pending") {
              throw new HttpError(404, "PENDING_CONTENT_NOT_FOUND", "No pending spot requires moderation.");
            }
            text = [spot.name, spot.city, spot.address, spot.summary, spot.tags.join(" ")].join("\n");
          } else if (targetTypeParam === "thread") {
            const thread = await repo.getThread(targetIdParam);
            if (!thread || thread.moderationStatus !== "pending") {
              throw new HttpError(404, "PENDING_CONTENT_NOT_FOUND", "No pending thread requires moderation.");
            }
            text = threadModerationText(thread);
          } else if (targetTypeParam === "chat") {
            const separator = targetIdParam.indexOf("~");
            const tripId = targetIdParam.slice(0, separator);
            const messageId = targetIdParam.slice(separator + 1);
            if (separator <= 0 || !messageId || !repo.listPendingChatMessages || !repo.updateChatMessageModerationStatus) {
              throw new HttpError(400, "INVALID_TARGET_TYPE", "Invalid pending chat reference.");
            }
            const pending = (await repo.listPendingChatMessages()).find(row =>
              row.tripId === tripId && row.message.id === messageId
            );
            if (!pending) throw new HttpError(404, "PENDING_CONTENT_NOT_FOUND", "No pending chat requires moderation.");
            text = pending.message.text;
          } else if (targetTypeParam === "comment") {
            const separator = targetIdParam.indexOf("~");
            const threadId = targetIdParam.slice(0, separator);
            const commentId = targetIdParam.slice(separator + 1);
            if (separator <= 0 || !commentId || !repo.listPendingComments || !repo.updateCommentModerationStatus) {
              throw new HttpError(400, "INVALID_TARGET_TYPE", "Invalid pending comment reference.");
            }
            const pending = (await repo.listPendingComments()).find(comment =>
              comment.threadId === threadId && comment.id === commentId
            );
            if (!pending) throw new HttpError(404, "PENDING_CONTENT_NOT_FOUND", "No pending comment requires moderation.");
            text = pending.body;
          } else {
            throw new HttpError(400, "INVALID_TARGET_TYPE", "Retry is available for pending content.");
          }
          try {
            await enforceUserQuota(repo, auth.sub, "moderation");
            const decision = await moderation.moderateContent({
              text,
              context: targetTypeParam === "spot" ? "spot" : targetTypeParam === "thread" ? "thread" : "comment",
            });
            const status: Exclude<ContentStatus, "flagged"> = decision.status === "PENDING"
              ? "pending"
              : decision.status === "APPROVED" ? "active" : "hidden";
            if (targetTypeParam === "spot") await repo.updateSpotModerationStatus(targetIdParam, status);
            else if (targetTypeParam === "thread") await repo.updateThreadModerationStatus(targetIdParam, status);
            else if (targetTypeParam === "comment") {
              const separator = targetIdParam.indexOf("~");
              await repo.updateCommentModerationStatus?.(targetIdParam.slice(0, separator), targetIdParam.slice(separator + 1), status);
            }
            else {
              if (!repo.updateChatMessageModerationStatus) {
                throw new HttpError(501, "CHAT_MODERATION_UNAVAILABLE", "Chat moderation updates are unavailable.");
              }
              const separator = targetIdParam.indexOf("~");
              await repo.updateChatMessageModerationStatus(
                targetIdParam.slice(0, separator),
                targetIdParam.slice(separator + 1),
                status
              );
            }
            const audit = await recordAudit(repo, auth, "CONTENT_RETRIED", targetTypeParam, targetIdParam, body.reason);
            return jsonResponse(200, { status, audit });
          } catch (error) {
            if (error instanceof HttpError) throw error;
            if (targetTypeParam === "spot") await repo.updateSpotModerationStatus(targetIdParam, "pending");
            else if (targetTypeParam === "thread") await repo.updateThreadModerationStatus(targetIdParam, "pending");
            else if (targetTypeParam === "comment") {
              const separator = targetIdParam.indexOf("~");
              await repo.updateCommentModerationStatus?.(targetIdParam.slice(0, separator), targetIdParam.slice(separator + 1), "pending");
            }
            else {
              if (!repo.updateChatMessageModerationStatus) {
                throw new HttpError(501, "CHAT_MODERATION_UNAVAILABLE", "Chat moderation updates are unavailable.");
              }
              const separator = targetIdParam.indexOf("~");
              await repo.updateChatMessageModerationStatus(
                targetIdParam.slice(0, separator),
                targetIdParam.slice(separator + 1),
                "pending"
              );
            }
            return jsonResponse(202, { status: "pending", retryRequired: true });
          }
        }
        const nextStatus = actionToContentStatus(body.action);
        if (!nextStatus) {
          throw new HttpError(
            400,
            "INVALID_ACTION",
            "Use approve, hide, remove, or restore for direct content moderation."
          );
        }

        if (targetTypeParam === "spot") {
          const updated = await repo.updateSpotModerationStatus(targetIdParam, nextStatus);
          if (!updated) {
            throw new HttpError(404, "SPOT_NOT_FOUND", `Spot not found: ${targetIdParam}`);
          }
          const audit = await recordAudit(
            repo,
            auth,
            `SPOT_${body.action.toUpperCase()}`,
            "spot",
            targetIdParam,
            body.reason
          );
          return jsonResponse(200, { spot: updated, audit });
        }

        if (targetTypeParam === "thread") {
          const updated = await repo.updateThreadModerationStatus(targetIdParam, nextStatus);
          if (!updated) {
            throw new HttpError(404, "THREAD_NOT_FOUND", `Thread not found: ${targetIdParam}`);
          }
          const audit = await recordAudit(
            repo,
            auth,
            `THREAD_${body.action.toUpperCase()}`,
            "thread",
            targetIdParam,
            body.reason
          );
          return jsonResponse(200, { thread: presentThread(updated), audit });
        }

        if (targetTypeParam === "comment" && repo.updateCommentModerationStatus) {
          const separator = targetIdParam.indexOf("~");
          if (separator <= 0 || separator === targetIdParam.length - 1) {
            throw new HttpError(400, "INVALID_TARGET_ID", "Specify threadId~commentId for comment moderation.");
          }
          const updated = await repo.updateCommentModerationStatus(
            targetIdParam.slice(0, separator),
            targetIdParam.slice(separator + 1),
            nextStatus
          );
          if (!updated) throw new HttpError(404, "COMMENT_NOT_FOUND", "Comment not found.");
          const audit = await recordAudit(repo, auth, `COMMENT_${body.action.toUpperCase()}`, "comment", targetIdParam, body.reason);
          return jsonResponse(200, { comment: updated, audit });
        }

        if (targetTypeParam === "chat" && repo.updateChatMessageModerationStatus) {
          const separator = targetIdParam.indexOf("~");
          if (separator <= 0 || separator === targetIdParam.length - 1) {
            throw new HttpError(400, "INVALID_TARGET_ID", "Specify tripId~messageId for chat moderation.");
          }
          const chatStatus = nextStatus === "active" ? "active" : nextStatus;
          const updated = await repo.updateChatMessageModerationStatus(
            targetIdParam.slice(0, separator),
            targetIdParam.slice(separator + 1),
            chatStatus
          );
          if (!updated) throw new HttpError(404, "CHAT_MESSAGE_NOT_FOUND", "Chat message not found.");
          const audit = await recordAudit(repo, auth, `CHAT_${body.action.toUpperCase()}`, "chat", targetIdParam, body.reason);
          return jsonResponse(200, { message: updated, audit });
        }

        throw new HttpError(400, "INVALID_TARGET_TYPE", `Unsupported target type: ${targetTypeParam}`);
      }

      const editing = method === "PUT" && path.startsWith("/v1/admin/spots/");
      if (editing || (method === "POST" && path === "/v1/admin/spots")) {
        const body = parseJsonBody(event, AdminCurateSpotRequestSchema);
        const region = assertValidRegionCode(body.regionCode);
        const id = event.pathParameters?.spotId;
        const stored = editing && id
          ? (await repo.listRegionSpots(region.code)).find(s => s.id === id) ?? null : null;
        const current = stored ?? (editing ? SEEDED_SPOTS.find(s => s.id === id) : undefined);
        if (editing && (!current || current.source !== "curated" || current.regionCode !== region.code)) {
          throw new HttpError(404, "SPOT_NOT_FOUND", "Choose a catalogue place in this region.");
        }
        if (editing && body.expectedRevision !== (current?.catalogRevision ?? 0)) {
          throw new HttpError(409, "REVISION_CONFLICT", "Place changed. Reload before editing.");
        }
        const mediaIds = [...new Set(body.mediaIds ?? current?.mediaIds ?? [])];
        for (const mediaId of mediaIds) {
          const record = await repo.getMediaRecord(mediaId);
          if (!record || record.scope !== "spot" || (!current?.mediaIds.includes(mediaId) &&
              (record.ownerSub !== auth.sub || record.targetId !== "catalog-" + region.code))) {
            throw new HttpError(403, "ARTWORK_REQUIRED", "Only catalogue artwork for this region can be attached.");
          }
        }
        let moderationStatus: "active" | "pending" = "active";
        try {
          await enforceUserQuota(repo, auth.sub, "moderation");
          const decision = await moderation.moderateContent({
            text: [body.name, body.city, body.address, body.summary, body.tags.join(" ")].join("\n"),
            context: "spot",
          });
          assertModerationApproved(decision);
          if (decision.status === "PENDING") moderationStatus = "pending";
        } catch (error) {
          if (error instanceof HttpError) throw error;
          moderationStatus = "pending";
          logStructured("WARN", "curated_spot_saved_pending_moderation");
        }

        const spot: Spot = {
          id: current?.id ?? "spot-curated-" + crypto.randomUUID(),
          catalogRevision: (current?.catalogRevision ?? 0) + 1,
          regionCode: region.code,
          name: body.name,
          category: body.category,
          city: body.city,
          address: body.address,
          summary: body.summary,
          source: "curated",
          coordinates: body.coordinates,
          averageRating: current?.averageRating ?? 0,
          ratingCount: current?.ratingCount ?? 0,
          ratingSum: current?.ratingSum ?? 0,
          highlightCount: current?.highlightCount ?? 0,
          highlightedByUser: false,
          tags: body.tags,
          mediaIds,
          photoUrls: [],
          authorSub: current?.authorSub ?? auth.sub,
          authorName: current?.authorName ?? auth.name,
          isCuratedStarter: true,
          moderationStatus: body.published === false ? "hidden" : moderationStatus === "pending" ? "pending" : body.published === true ? "active" : current?.moderationStatus ?? "active",
          createdAt: current?.createdAt ?? new Date().toISOString(),
        };
        const saved = await repo.saveCatalogSpot(spot, stored);
        const audit = await recordAudit(
          repo,
          auth,
          editing ? "CURATED_SPOT_UPDATED" : "CURATED_SPOT_CREATED",
          "spot",
          saved.id,
          `${saved.moderationStatus === "active" ? "Published" : "Unpublished"} ${saved.name} in ${region.name}`
        );
        return jsonResponse(editing ? 200 : 201, { spot: saved, audit });
      }

      // PUT /v1/admin/regions/{regionCode}/poster — Configure custom poster artwork for any Indian State or UT
      if (method === "PUT" && event.pathParameters?.regionCode && path.endsWith("/poster")) {
        const region = assertValidRegionCode(event.pathParameters.regionCode);
        const body = parseJsonBody(event, AdminUpdateRegionPosterRequestSchema);
        if (!repo.putRegionPoster) {
          throw new HttpError(503, "REGION_POSTER_UNAVAILABLE", "Region poster storage unavailable.");
        }
        if (body.posterMediaId) {
          const media = await repo.getMediaRecord(body.posterMediaId);
          if (!media || media.scope !== "region" || media.targetId !== region.code) {
            throw new HttpError(
              403,
              "POSTER_MEDIA_INVALID",
              "Upload a poster image for this specific state or UT before saving."
            );
          }
        }
        const override: RegionPosterOverride = {
          regionCode: region.code,
          posterMediaId: body.posterMediaId,
          updatedBySub: auth.sub,
          updatedAt: new Date().toISOString(),
        };
        const saved = await repo.putRegionPoster(override);
        const audit = await recordAudit(
          repo,
          auth,
          body.posterMediaId ? "REGION_POSTER_UPDATED" : "REGION_POSTER_CLEARED",
          "region",
          region.code,
          body.reason
        );
        return jsonResponse(200, { poster: saved, audit });
      }

      // GET /v1/admin/audit
      if (method === "GET" && path === "/v1/admin/audit") {
        const rawLimit = Number(event.queryStringParameters?.limit ?? 100);
        const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), 200) : 100;
        const page = repo.listAdminAuditsPage
          ? await repo.listAdminAuditsPage(event.queryStringParameters?.cursor, limit)
          : { audits: await repo.listAdminAudits(limit) };
        return jsonResponse(200, {
          audits: page.audits,
          hasMore: Boolean(page.nextCursor),
          ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
        });
      }

      if (method === "GET" && path === "/v1/admin/trip-deletions") {
        return jsonResponse(200, {
          deletions: await repo.listTripDeletionStates?.() ?? [],
        });
      }

      throw new HttpError(404, "NOT_FOUND", `Admin route not handled: ${method} ${path}`);
    });
}

export const handler = createAdminHandler();
