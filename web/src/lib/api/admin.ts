import type {
  AccountStatus,
  AdminAuditEntry,
  AdminCurateSpotRequest,
  AdminModerationAction,
  AdminOverviewResponse,
  CommunityThread,
  ContentReport,
  Spot,
  UserProfile,
  UserRole,
} from "@jaaukya/shared";
import type { AuthSession } from "../auth";
import { CONSUMER_MESSAGES } from "../errors";
import { apiJson } from "./client";
import type { TripMessage } from "./trips";

export async function fetchAdminOverview(session: AuthSession): Promise<AdminOverviewResponse> {
  return apiJson(session, "/v1/admin/overview");
}

export async function fetchAdminUsers(
  session: AuthSession,
  filters: { role?: string; status?: string; q?: string; cursor?: string; limit?: number } = {}
): Promise<{ users: UserProfile[]; nextCursor?: string }> {
  const params = new URLSearchParams();
  if (filters.role && filters.role !== "all") params.set("role", filters.role);
  if (filters.status && filters.status !== "all") params.set("status", filters.status);
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.cursor) params.set("cursor", filters.cursor);
  if (filters.limit) params.set("limit", String(filters.limit));
  const qs = params.toString() ? `?${params.toString()}` : "";
  const data = await apiJson<{ users?: UserProfile[]; nextCursor?: string }>(
    session,
    `/v1/admin/users${qs}`
  );
  return { users: data.users ?? [], nextCursor: data.nextCursor };
}

export async function updateAdminUser(
  session: AuthSession,
  userSub: string,
  input: { role?: UserRole; accountStatus?: AccountStatus; reason: string }
): Promise<{ user: UserProfile; audit: AdminAuditEntry }> {
  return apiJson(session, `/v1/admin/users/${encodeURIComponent(userSub)}`, {
    method: "PUT",
    body: input,
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
}

export async function fetchAdminModeration(
  session: AuthSession,
  cursor?: string
): Promise<{
  reports: ContentReport[];
  reportsHasMore?: boolean;
  reportsNextCursor?: string;
  spots: Spot[];
  threads: CommunityThread[];
  pendingMessages?: Array<{ tripId: string; message: TripMessage }>;
  pendingComments?: Array<{ threadId: string; id: string; body: string; authorName: string }>;
}> {
  const query = new URLSearchParams({ limit: "100" });
  if (cursor) query.set("cursor", cursor);
  return apiJson(session, `/v1/admin/moderation?${query}`);
}

export async function resolveAdminReport(
  session: AuthSession,
  reportId: string,
  input: { action: AdminModerationAction; reason: string }
): Promise<{ report: ContentReport; audit: AdminAuditEntry }> {
  return apiJson(session, `/v1/admin/moderation/reports/${encodeURIComponent(reportId)}/resolve`, {
    method: "POST",
    body: input,
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
}

export async function moderateAdminContent(
  session: AuthSession,
  targetType: "spot" | "thread" | "chat" | "comment",
  targetId: string,
  input: { action: AdminModerationAction; reason: string }
): Promise<{ audit: AdminAuditEntry }> {
  return apiJson(
    session,
    `/v1/admin/content/${encodeURIComponent(targetType)}/${encodeURIComponent(targetId)}/moderate`,
    { method: "POST", body: input, fallbackError: CONSUMER_MESSAGES.saveFailed }
  );
}

export async function createAdminCuratedSpot(
  session: AuthSession,
  input: AdminCurateSpotRequest,
  spotId?: string
): Promise<{ spot: Spot; audit: AdminAuditEntry }> {
  return apiJson(
    session,
    spotId ? "/v1/admin/spots/" + encodeURIComponent(spotId) : "/v1/admin/spots",
    {
      method: spotId ? "PUT" : "POST",
      body: input,
      fallbackError: CONSUMER_MESSAGES.saveFailed,
    }
  );
}

export async function fetchAdminAudit(
  session: AuthSession,
  limit = 100,
  cursor?: string
): Promise<{ audits: AdminAuditEntry[]; hasMore?: boolean; nextCursor?: string }> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) query.set("cursor", cursor);
  return apiJson(session, `/v1/admin/audit?${query}`);
}

export async function updateAdminRegionPoster(
  session: AuthSession,
  regionCode: string,
  input: { posterMediaId?: string | null; reason: string }
): Promise<{ regionCode: string; posterMediaId: string | null; posterUrl: string | null }> {
  return apiJson(session, `/v1/admin/regions/${encodeURIComponent(regionCode)}/poster`, {
    method: "PUT",
    body: input,
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
}
