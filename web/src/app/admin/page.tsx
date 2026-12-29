"use client";

import { useCallback, useEffect, useState } from "react";
import {
  USER_ROLES,
  type AdminAuditEntry,
  type AdminModerationAction,
  type AdminOverviewResponse,
  type CommunityThread,
  type ContentReport,
  type Spot,
  type UserProfile,
  type UserRole,
} from "@jaaukya/shared";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Flag,
  Image as ImageIcon,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { DestinationEditor } from "@/components/DestinationEditor";
import { RegionPosterManager } from "@/components/RegionPosterManager";
import { AppShell } from "@/components/AppShell";
import { AuthGate } from "@/components/AuthGate";
import type { AuthSession } from "@/lib/auth";
import {
  fetchAdminAudit,
  fetchAdminModeration,
  fetchAdminOverview,
  fetchAdminUsers,
  moderateAdminContent,
  resolveAdminReport,
  updateAdminUser,
  type TripMessage,
} from "@/lib/api";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

type AdminTab = "overview" | "moderation" | "users" | "catalog" | "posters" | "audit";

function AdminPortalInner({
  session,
  profile,
  signOut,
}: {
  session: AuthSession;
  profile: UserProfile;
  signOut: () => void;
}) {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [usersNextCursor, setUsersNextCursor] = useState<string>();
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [reports, setReports] = useState<ContentReport[]>([]);
  const [reportsNextCursor, setReportsNextCursor] = useState<string>();
  const [spots, setSpots] = useState<Spot[]>([]);
  const [threads, setThreads] = useState<CommunityThread[]>([]);
  const [pendingMessages, setPendingMessages] = useState<Array<{ tripId: string; message: TripMessage }>>([]);
  const [pendingComments, setPendingComments] = useState<Array<{ threadId: string; id: string; body: string; authorName: string }>>([]);
  const [audits, setAudits] = useState<AdminAuditEntry[]>([]);
  const [auditsNextCursor, setAuditsNextCursor] = useState<string>();
  const [actionReason, setActionReason] = useState("");
  const [busyId, setBusyId] = useState("");

  const loadUsers = useCallback(async () => {
    try {
      const usr = await fetchAdminUsers(session, { role: roleFilter, q: userSearch });
      setUsers(usr.users);
      setUsersNextCursor(usr.nextCursor);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    }
  }, [session, roleFilter, userSearch]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [ov, usr, mod, aud] = await Promise.all([
        fetchAdminOverview(session),
        fetchAdminUsers(session, { role: roleFilter, q: userSearch }),
        fetchAdminModeration(session),
        fetchAdminAudit(session, 100),
      ]);
      setOverview(ov);
      setUsers(usr.users);
      setUsersNextCursor(usr.nextCursor);
      setReports(mod.reports);
      setReportsNextCursor(mod.reportsNextCursor);
      setSpots(mod.spots);
      setThreads(mod.threads);
      setPendingMessages(mod.pendingMessages ?? []);
      setPendingComments(mod.pendingComments ?? []);
      setAudits(aud.audits);
      setAuditsNextCursor(aud.nextCursor);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    } finally {
      setLoading(false);
    }
    // Initial full load should not re-run all 4 endpoints on every search keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const loadMoreUsers = useCallback(async () => {
    if (!usersNextCursor) return;
    try {
      const page = await fetchAdminUsers(session, {
        role: roleFilter,
        q: userSearch,
        cursor: usersNextCursor,
      });
      setUsers(current => [...current, ...page.users]);
      setUsersNextCursor(page.nextCursor);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    }
  }, [session, roleFilter, userSearch, usersNextCursor]);

  const loadMoreReports = useCallback(async () => {
    if (!reportsNextCursor) return;
    try {
      const page = await fetchAdminModeration(session, reportsNextCursor);
      setReports(current => [...current, ...page.reports]);
      setReportsNextCursor(page.reportsNextCursor);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    }
  }, [session, reportsNextCursor]);

  const loadMoreAudits = useCallback(async () => {
    if (!auditsNextCursor) return;
    try {
      const page = await fetchAdminAudit(session, 100, auditsNextCursor);
      setAudits(current => [...current, ...page.audits]);
      setAuditsNextCursor(page.nextCursor);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    }
  }, [session, auditsNextCursor]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  function requireReason(defaultFallback: string): string {
    const trimmed = actionReason.trim();
    return trimmed.length >= 3 ? trimmed : defaultFallback;
  }

  async function handleResolveReport(reportId: string, action: AdminModerationAction) {
    setBusyId(reportId);
    setError("");
    setNotice("");
    try {
      await resolveAdminReport(session, reportId, {
        action,
        reason: requireReason(`Admin ${action} action via moderation portal`),
      });
      setNotice(`Report updated (${action}).`);
      setActionReason("");
      await loadAll();
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setBusyId("");
    }
  }

  async function handleModerateContent(
    targetType: "spot" | "thread" | "chat" | "comment",
    targetId: string,
    action: AdminModerationAction
  ) {
    setBusyId(targetId);
    setError("");
    setNotice("");
    try {
      await moderateAdminContent(session, targetType, targetId, {
        action,
        reason: requireReason(`Admin ${action} on ${targetType}`),
      });
      setNotice(`Updated ${targetType} status (${action}).`);
      setActionReason("");
      await loadAll();
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setBusyId("");
    }
  }

  async function handleUpdateUser(
    target: UserProfile,
    updates: { role?: UserRole; accountStatus?: "active" | "suspended" }
  ) {
    setBusyId(target.userSub);
    setError("");
    setNotice("");
    try {
      await updateAdminUser(session, target.userSub, {
        ...updates,
        reason: requireReason(
          updates.accountStatus
            ? `Admin set status to ${updates.accountStatus}`
            : `Admin updated role to ${updates.role}`
        ),
      });
      setNotice(`Updated account for ${target.displayName}.`);
      setActionReason("");
      await loadAll();
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setBusyId("");
    }
  }

  const metrics = overview?.metrics;

  return (
    <AppShell session={session} profile={profile} onSignOut={signOut}>
      <section className="rounded-[32px] bg-[#141923] p-6 text-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EE7A44] text-white">
              <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight">Admin Control Portal</h1>
              <p className="text-xs text-white/75">
                Role governance, moderation queue, curated India catalog & immutable audit log
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-xs font-bold text-white hover:bg-white/25"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          {(
            [
              { id: "overview", label: "Overview", icon: ShieldCheck },
              {
                id: "moderation",
                label: `Moderation (${metrics?.openReports ?? 0})`,
                icon: Flag,
              },
              { id: "users", label: `Users (${metrics?.totalUsers ?? 0})`, icon: Users },
              { id: "catalog", label: "Destinations", icon: MapPin },
              { id: "posters", label: "State Posters", icon: ImageIcon },
              { id: "audit", label: "Audit Log", icon: ClipboardList },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition ${
                  tab === item.id
                    ? "bg-[#EE7A44] text-white"
                    : "bg-white/10 text-white/80 hover:bg-white/20"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-2xl bg-[#FCE0CE] px-4 py-3 text-sm font-bold text-[#B85C14]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-4 flex items-center gap-2 rounded-2xl bg-[#EAF6F0] px-4 py-3 text-sm font-bold text-[#1D7A56]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}

      {/* Shared Reason Note Input for auditable moderation/role actions */}
      {(tab === "moderation" || tab === "users") && (
        <div className="mt-4 rounded-2xl bg-white p-4 shadow-xs">
          <label className="text-xs font-bold text-[#141923]">
            Audit reason (recorded on every admin action)
          </label>
          <input
            type="text"
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            placeholder="e.g. Verified spam report / Approved role elevation"
            className="mt-1.5 w-full rounded-xl border border-[#E7E3DC] bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#EE7A44]"
          />
        </div>
      )}

      {/* OVERVIEW TAB */}
      {tab === "overview" && metrics && (
        <section className="mt-5 space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              { label: "Active users", value: metrics.activeUsers, bg: "bg-[#EAF4F4]" },
              { label: "Suspended", value: metrics.suspendedUsers, bg: "bg-[#FCE0CE]" },
              { label: "Trips created", value: metrics.totalTrips, bg: "bg-[#EAF6F0]" },
              {
                label: "Spots (hidden)",
                value: `${metrics.totalSpots} (${metrics.hiddenSpots})`,
                bg: "bg-[#FEF3E6]",
              },
              { label: "Open reports", value: metrics.openReports, bg: "bg-white" },
            ].map((card) => (
              <div key={card.label} className={`rounded-3xl ${card.bg} p-4 shadow-xs`}>
                <p className="text-xs font-bold text-[#6B7280]">{card.label}</p>
                <p className="mt-1 text-2xl font-extrabold text-[#141923]">{card.value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-3xl bg-white p-5 shadow-xs">
            <h2 className="text-base font-extrabold text-[#141923]">Recent Audit Activity</h2>
            {overview.recentAudit.length === 0 ? (
              <p className="mt-2 text-sm text-[#6B7280]">No admin actions recorded yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[#EFECE6]">
                {overview.recentAudit.slice(0, 8).map((entry) => (
                  <li key={entry.auditId} className="py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#141923]">{entry.action}</span>
                      <span className="text-xs text-[#6B7280]">
                        {new Date(entry.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#6B7280]">
                      {entry.actorName} ({entry.actorEmail || entry.actorSub}) · {entry.targetType}:{" "}
                      {entry.targetId} — {entry.reason}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* MODERATION QUEUE TAB */}
      {tab === "moderation" && (
        <section className="mt-5 space-y-5">
          <div className="rounded-3xl bg-white p-5 shadow-xs">
            <h2 className="text-base font-extrabold text-[#141923]">
              User Reports ({reports.length})
            </h2>
            {reports.length === 0 ? (
              <p className="mt-2 text-sm text-[#6B7280]">No reports in the queue.</p>
            ) : (
              <div className="mt-3 space-y-3">
                {reports.map((rep) => (
                  <div key={rep.reportId} className="rounded-2xl bg-[#FAF8F5] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-[#FCE0CE] px-3 py-0.5 text-xs font-bold text-[#B85C14]">
                        {rep.targetType.toUpperCase()} · {rep.status}
                      </span>
                      <span className="text-xs text-[#6B7280]">
                        Reported by {rep.reporterName}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-bold text-[#141923]">
                      {rep.reason} ({rep.targetId})
                    </p>
                    {rep.details && <p className="mt-1 text-xs text-[#6B7280]">{rep.details}</p>}
                    {rep.status === "open" && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {(["approve", "hide", "remove", "dismiss"] as const).map((act) => (
                          <button
                            key={act}
                            type="button"
                            disabled={busyId === rep.reportId}
                            onClick={() => void handleResolveReport(rep.reportId, act)}
                            className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                              act === "remove" || act === "hide"
                                ? "bg-[#141923] text-white"
                                : "bg-white text-[#141923] shadow-xs"
                            }`}
                          >
                            {act}
                          </button>
                        ))}
                      </div>
                    )}
                    {reportsNextCursor && (
                      <button type="button" onClick={() => void loadMoreReports()} className="mt-4 rounded-full bg-[#141923] px-4 py-2 text-xs font-bold text-white">
                        Load more reports
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-3xl bg-white p-5 shadow-xs">
              <h2 className="text-base font-extrabold text-[#141923]">
                Stored Spots ({spots.length})
              </h2>
              {spots.length === 0 ? (
                <p className="mt-2 text-sm text-[#6B7280]">No community/materialized spots yet.</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {spots.slice(0, 20).map((spot) => (
                    <div key={spot.id} className="rounded-2xl bg-[#FAF8F5] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-[#141923]">{spot.name}</p>
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#6B7280]">
                          {spot.moderationStatus ?? "active"}
                        </span>
                      </div>
                      <p className="text-xs text-[#6B7280]">
                        {spot.regionCode} · {spot.city} · {spot.category}
                      </p>
                      <div className="mt-2 flex gap-2">
                        {(spot.moderationStatus ?? "active") === "active" ? (
                          <button
                            type="button"
                            disabled={busyId === spot.id}
                            onClick={() => void handleModerateContent("spot", spot.id, "hide")}
                            className="rounded-full bg-[#141923] px-3 py-1 text-xs font-bold text-white"
                          >
                            Hide
                          </button>
                        ) : (
                          <>
                            {spot.moderationStatus === "pending" && <button
                              type="button"
                              disabled={busyId === spot.id}
                              onClick={() => void handleModerateContent("spot", spot.id, "retry")}
                              className="rounded-full bg-[#FFF4EA] px-3 py-1 text-xs font-bold text-[#A54820]"
                            >Retry moderation</button>}
                            <button
                              type="button"
                              disabled={busyId === spot.id}
                              onClick={() => void handleModerateContent("spot", spot.id, "restore")}
                              className="rounded-full bg-[#EAF6F0] px-3 py-1 text-xs font-bold text-[#1D7A56]"
                            >Approve</button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl bg-white p-5 shadow-xs">
              <h2 className="text-base font-extrabold text-[#141923]">
                Stored Threads ({threads.length})
              </h2>
              {threads.length === 0 ? (
                <p className="mt-2 text-sm text-[#6B7280]">No user community threads yet.</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {threads.slice(0, 20).map((th) => (
                    <div key={th.id} className="rounded-2xl bg-[#FAF8F5] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-[#141923]">{th.title}</p>
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#6B7280]">
                          {th.moderationStatus ?? "active"}
                        </span>
                      </div>
                      <p className="text-xs text-[#6B7280]">
                        {th.regionCode} · By {th.authorName}
                      </p>
                      <div className="mt-2 flex gap-2">
                        {(th.moderationStatus ?? "active") === "active" ? (
                          <button
                            type="button"
                            disabled={busyId === th.id}
                            onClick={() => void handleModerateContent("thread", th.id, "hide")}
                            className="rounded-full bg-[#141923] px-3 py-1 text-xs font-bold text-white"
                          >
                            Hide
                          </button>
                        ) : (
                          <>
                            {th.moderationStatus === "pending" && <button
                              type="button"
                              disabled={busyId === th.id}
                              onClick={() => void handleModerateContent("thread", th.id, "retry")}
                              className="rounded-full bg-[#FFF4EA] px-3 py-1 text-xs font-bold text-[#A54820]"
                            >Retry moderation</button>}
                            <button
                              type="button"
                              disabled={busyId === th.id}
                              onClick={() => void handleModerateContent("thread", th.id, "restore")}
                              className="rounded-full bg-[#EAF6F0] px-3 py-1 text-xs font-bold text-[#1D7A56]"
                            >Approve</button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          {pendingMessages.length > 0 && (
            <div className="rounded-3xl bg-white p-5 shadow-xs">
              <h2 className="text-base font-extrabold text-[#141923]">Pending trip chat ({pendingMessages.length})</h2>
              <div className="mt-3 space-y-3">
                {pendingMessages.map(({ tripId, message }) => {
                  const targetId = `${tripId}~${message.id}`;
                  return (
                    <div key={targetId} className="rounded-2xl bg-[#FAF8F5] p-4">
                      <p className="text-xs font-bold text-[#6B7280]">{message.author} · {tripId}</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm">{message.text}</p>
                      <div className="mt-2 flex gap-2">
                        {(["retry", "approve", "hide", "remove"] as const).map(action => (
                          <button
                            key={action}
                            type="button"
                            disabled={busyId === targetId}
                            onClick={() => void handleModerateContent("chat", targetId, action)}
                            className="rounded-full bg-[#141923] px-3 py-1 text-xs font-bold text-white"
                          >
                            {action}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {pendingComments.length > 0 && (
            <div className="rounded-3xl bg-white p-5 shadow-xs">
              <h2 className="text-base font-extrabold text-[#141923]">Pending comments ({pendingComments.length})</h2>
              <div className="mt-3 space-y-3">
                {pendingComments.map(comment => {
                  const targetId = `${comment.threadId}~${comment.id}`;
                  return (
                    <div key={targetId} className="rounded-2xl bg-[#FAF8F5] p-4">
                      <p className="text-xs font-bold text-[#6B7280]">{comment.authorName} · thread {comment.threadId}</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm">{comment.body}</p>
                      <div className="mt-2 flex gap-2">
                        {(["retry", "approve", "hide", "remove"] as const).map(action => (
                          <button key={action} type="button" disabled={busyId === targetId}
                            onClick={() => void handleModerateContent("comment", targetId, action)}
                            className="rounded-full bg-[#141923] px-3 py-1 text-xs font-bold text-white">{action}</button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* USERS & ROLES TAB */}
      {tab === "users" && (
        <section className="mt-5 rounded-3xl bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search name, email, city…"
              className="flex-1 rounded-full border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-2 text-sm outline-none focus:border-[#EE7A44]"
            />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-full border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-2 text-xs font-bold"
            >
              <option value="all">All roles</option>
              {USER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-4 space-y-3">
            {users.map((u) => {
              const isSelf = u.userSub === session.sub;
              const isSuspended = u.accountStatus === "suspended";
              return (
                <div
                  key={u.userSub}
                  className="flex flex-col justify-between gap-3 rounded-2xl bg-[#FAF8F5] p-4 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-extrabold text-[#141923]">{u.displayName}</p>
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#141923]">
                        {u.role}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isSuspended
                            ? "bg-[#FCE0CE] text-[#B85C14]"
                            : "bg-[#EAF6F0] text-[#1D7A56]"
                        }`}
                      >
                        {u.accountStatus ?? "active"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#6B7280]">
                      {u.email || u.userSub} {u.homeCity ? `· ${u.homeCity}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Change role for ${u.displayName}`}
                      value={u.role}
                      disabled={isSelf || busyId === u.userSub}
                      onChange={(e) =>
                        void handleUpdateUser(u, { role: e.target.value as UserRole })
                      }
                      className="rounded-full border border-[#E7E3DC] bg-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                    >
                      {USER_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={isSelf || busyId === u.userSub}
                      onClick={() =>
                        void handleUpdateUser(u, {
                          accountStatus: isSuspended ? "active" : "suspended",
                        })
                      }
                      className={`rounded-full px-3.5 py-1.5 text-xs font-bold disabled:opacity-50 ${
                        isSuspended
                          ? "bg-[#EAF6F0] text-[#1D7A56]"
                          : "bg-[#141923] text-white"
                      }`}
                    >
                      {isSuspended ? "Reactivate" : "Suspend"}
                    </button>
                  </div>
                </div>
              );
            })}
            {users.length === 0 && (
              <p className="text-sm text-[#6B7280]">No user accounts found.</p>
            )}
            {usersNextCursor && (
              <button
                type="button"
                onClick={() => void loadMoreUsers()}
                className="rounded-full bg-[#141923] px-4 py-2 text-xs font-bold text-white"
              >
                Load more users
              </button>
            )}
          </div>
        </section>
      )}

      {tab === "catalog" && <DestinationEditor session={session} onSaved={loadAll} />}
      {tab === "posters" && <RegionPosterManager session={session} onSaved={loadAll} />}

      {/* AUDIT LOG TAB */}
      {tab === "audit" && (
        <section className="mt-5 rounded-3xl bg-white p-5 shadow-xs">
          <h2 className="text-base font-extrabold text-[#141923]">
            Immutable Admin Audit Trail ({audits.length})
          </h2>
          {audits.length === 0 ? (
            <p className="mt-2 text-sm text-[#6B7280]">No audit entries yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[#EFECE6]">
              {audits.map((entry) => (
                <li key={entry.auditId} className="py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#141923]">{entry.action}</span>
                    <span className="text-xs text-[#6B7280]">
                      {new Date(entry.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    Actor: {entry.actorName} ({entry.actorEmail || entry.actorSub}) · Target:{" "}
                    {entry.targetType}/{entry.targetId}
                  </p>
                  <p className="mt-0.5 text-xs text-[#141923]">Reason: {entry.reason}</p>
                </li>
              ))}
            </ul>
          )}
          {auditsNextCursor && (
            <button type="button" onClick={() => void loadMoreAudits()} className="mt-4 rounded-full bg-[#141923] px-4 py-2 text-xs font-bold text-white">
              Load more audit entries
            </button>
          )}
        </section>
      )}
    </AppShell>
  );
}

export default function AdminPortalPage() {
  return (
    <AuthGate requireAdmin>
      {({ session, profile, signOut }) => (
        <AdminPortalInner session={session} profile={profile} signOut={signOut} />
      )}
    </AuthGate>
  );
}
