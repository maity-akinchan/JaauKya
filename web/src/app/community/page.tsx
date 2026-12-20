"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  INDIA_REGIONS,
  SEEDED_COMMUNITY_THREADS,
  type CommunityComment,
  type CommunityPostType,
  type CommunityThread,
  type IndiaRegion,
} from "@jaaukya/shared";
import { Heart, MessageCircle, PenLine, Send, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AuthGate } from "@/components/AuthGate";
import {
  createComment,
  createThread,
  fetchRegions,
  fetchRegionThreads,
  fetchThreadComments,
  toggleThreadHelpful,
} from "@/lib/api";

export default function CommunityPage() {
  return (
    <AuthGate>
      {({ session, profile, signOut }) => (
        <AppShell session={session} profile={profile} onSignOut={signOut}>
          <CommunityHubContent session={session} homeRegionCode={profile.homeRegionCode} />
        </AppShell>
      )}
    </AuthGate>
  );
}

function CommunityHubContent({
  session,
  homeRegionCode,
}: {
  session: Parameters<typeof fetchRegions>[0];
  homeRegionCode?: string | null;
}) {
  const [regions, setRegions] = useState<IndiaRegion[]>(() => [...INDIA_REGIONS]);
  const [selectedRegion, setSelectedRegion] = useState<string>("ALL");
  const [filterType, setFilterType] = useState<string>("all");
  const [remoteThreads, setRemoteThreads] = useState<CommunityThread[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [activeThread, setActiveThread] = useState<CommunityThread | null>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [replyDraft, setReplyDraft] = useState("");
  const [showComposer, setShowComposer] = useState(false);
  const [newRegion, setNewRegion] = useState(homeRegionCode || "IN-HP");
  const [newType, setNewType] = useState<CommunityPostType>("tip");
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void fetchRegions(session)
      .then((res) => {
        if (res.regions.length > 0) setRegions(res.regions);
      })
      .catch(() => {});
  }, [session]);

  useEffect(() => {
    const code = selectedRegion === "ALL" ? homeRegionCode || "IN-HP" : selectedRegion;
    void fetchRegionThreads(session, code)
      .then((fetched) => {
        setRemoteThreads((prev) => {
          const map = new Map<string, CommunityThread>();
          for (const t of [...fetched, ...prev]) map.set(t.id, t);
          return Array.from(map.values());
        });
      })
      .catch(() => {});
  }, [session, selectedRegion, homeRegionCode]);

  useEffect(() => {
    if (!activeThread) {
      setComments([]);
      return;
    }
    void fetchThreadComments(session, activeThread.id)
      .then((res) => setComments(res.comments))
      .catch(() => setComments([]));
  }, [session, activeThread]);

  const allThreads = useMemo(() => {
    const map = new Map<string, CommunityThread>();
    for (const t of [...remoteThreads, ...SEEDED_COMMUNITY_THREADS]) map.set(t.id, t);
    return Array.from(map.values());
  }, [remoteThreads]);

  const filtered = useMemo(
    () =>
      allThreads.filter((t) => {
        const matchesRegion = selectedRegion === "ALL" || t.regionCode === selectedRegion;
        const matchesType = filterType === "all" || t.postType === filterType;
        return matchesRegion && matchesType;
      }),
    [allThreads, selectedRegion, filterType]
  );

  async function handleHelpful(threadId: string) {
    try {
      const res = await toggleThreadHelpful(session, threadId);
      setLikeCounts((prev) => ({ ...prev, [threadId]: res.likeCount }));
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (res.likedByUser) next.add(threadId);
        else next.delete(threadId);
        return next;
      });
    } catch {
      setNotice("Couldn’t update right now.");
    }
  }

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newBody.trim() || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const created = await createThread(session, {
        regionCode: newRegion,
        title: newTitle.trim(),
        body: newBody.trim(),
        postType: newType,
      });
      setRemoteThreads((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
      setNewTitle("");
      setNewBody("");
      setShowComposer(false);
    } catch (err) {
      setNotice((err as Error)?.message || "Couldn’t publish post right now.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread || !replyDraft.trim() || busy) return;
    setBusy(true);
    try {
      const added = await createComment(session, activeThread.id, replyDraft.trim());
      setComments((prev) => [...prev, added.comment]);
      setReplyDraft("");
    } catch {
      setNotice("Couldn’t post reply right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#141923]">Community</h1>
          <p className="text-sm text-[#6B7280]">
            Real traveler tips, highlights, and discussions across all 36 Indian states & UTs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowComposer((v) => !v)}
          className="inline-flex items-center gap-2 rounded-full bg-[#EE7A44] px-5 py-2.5 text-xs font-extrabold text-white shadow-xs hover:opacity-95"
        >
          {showComposer ? <X className="h-4 w-4" /> : <PenLine className="h-4 w-4" />}
          {showComposer ? "Close composer" : "New post"}
        </button>
      </div>

      {/* Visual 36-Region Story Strip */}
      <div className="flex gap-3 overflow-x-auto pb-2">
        <button
          type="button"
          onClick={() => setSelectedRegion("ALL")}
          className={`flex shrink-0 flex-col items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-bold transition ${
            selectedRegion === "ALL" ? "bg-[#141923] text-white" : "bg-white text-[#141923]"
          }`}
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#EAF4F4] text-sm font-extrabold text-[#141923]">
            36
          </span>
          All India
        </button>
        {regions.map((reg) => {
          const active = selectedRegion === reg.code;
          return (
            <button
              key={reg.code}
              type="button"
              onClick={() => setSelectedRegion(reg.code)}
              className={`flex shrink-0 flex-col items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-bold transition ${
                active ? "bg-[#141923] text-white" : "bg-white text-[#141923]"
              }`}
            >
              <img
                src={reg.customPosterUrl || `/regions/${reg.slug}.webp`}
                alt={reg.name}
                className={`h-11 w-11 rounded-full object-cover ring-2 ${
                  active ? "ring-[#EE7A44]" : "ring-white"
                }`}
              />
              <span className="max-w-[76px] truncate">{reg.name}</span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div role="status" className="rounded-2xl bg-[#FCE0CE] px-4 py-3 text-xs font-bold text-[#B85C14]">
          {notice}
        </div>
      )}

      {/* Inline Post Composer (Zero Modal Popups) */}
      {showComposer && (
        <form onSubmit={handleCreatePost} className="space-y-3 rounded-[28px] bg-white p-5 shadow-xs">
          <h2 className="text-base font-extrabold text-[#141923]">Share a tip or question</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              value={newRegion}
              onChange={(e) => setNewRegion(e.target.value)}
              className="rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-2.5 text-sm"
            >
              {regions.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              {(["tip", "discussion", "spot_highlight"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNewType(t)}
                  className={`flex-1 rounded-full px-3 py-2 text-xs font-bold ${
                    newType === t ? "bg-[#141923] text-white" : "bg-[#FAF8F5] text-[#6B7280]"
                  }`}
                >
                  {t === "tip" ? "Tip" : t === "spot_highlight" ? "Highlight" : "Discussion"}
                </button>
              ))}
            </div>
          </div>
          <input
            type="text"
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Headline"
            className="w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-2.5 text-sm outline-none focus:border-[#EE7A44]"
          />
          <textarea
            required
            rows={3}
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            placeholder="Share practical notes travelers and families should know…"
            className="w-full rounded-2xl border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-2.5 text-sm outline-none focus:border-[#EE7A44]"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-full bg-[#EE7A44] px-6 py-2.5 text-xs font-extrabold text-white disabled:opacity-50"
          >
            {busy ? "Publishing…" : "Publish post"}
          </button>
        </form>
      )}

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "all", label: `All (${filtered.length})` },
          { id: "tip", label: "Local Tips" },
          { id: "spot_highlight", label: "Highlights" },
          { id: "discussion", label: "Discussions" },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilterType(f.id)}
            className={`rounded-full px-4 py-2 text-xs font-bold ${
              filterType === f.id ? "bg-[#141923] text-white" : "bg-white text-[#6B7280]"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Editorial Feed + Inline Split Thread Reader */}
      <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <div className="space-y-4">
          {filtered.slice(0, 40).map((thread) => {
            const reg = regions.find((r) => r.code === thread.regionCode);
            const liked = likedIds.has(thread.id);
            const count = likeCounts[thread.id] ?? thread.likeCount ?? 0;
            const selected = activeThread?.id === thread.id;
            return (
              <article
                key={thread.id}
                className={`rounded-[26px] bg-white p-5 shadow-xs transition ${
                  selected ? "ring-2 ring-[#EE7A44]" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#141923]">{thread.authorName}</p>
                    <p className="text-[11px] text-[#6B7280]">{reg?.name ?? thread.regionCode}</p>
                  </div>
                  {reg && (
                    <Link
                      href={`/regions/${reg.slug}`}
                      className="rounded-full bg-[#EAF4F4] px-3 py-1 text-[11px] font-bold text-[#141923] hover:bg-[#DCEBE9]"
                    >
                      Explore {reg.name}
                    </Link>
                  )}
                </div>
                <h3 className="mt-2.5 text-base font-extrabold text-[#141923]">{thread.title}</h3>
                <p className="mt-1 line-clamp-3 text-sm text-[#485565]">{thread.body}</p>
                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleHelpful(thread.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold ${
                      liked ? "bg-[#FCE0CE] text-[#B85C14]" : "bg-[#FAF8F5] text-[#141923]"
                    }`}
                  >
                    <Heart className="h-3.5 w-3.5" />
                    Helpful {count > 0 ? `· ${count}` : ""}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveThread(thread)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF8F5] px-3.5 py-1.5 text-xs font-bold text-[#141923] hover:bg-[#EAF4F4]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    {thread.commentCount} replies
                  </button>
                </div>
              </article>
            );
          })}
        </div>

        {/* Inline Thread Reader Panel */}
        <aside className="h-fit rounded-[28px] bg-white p-5 shadow-xs lg:sticky lg:top-20">
          {!activeThread ? (
            <div className="py-10 text-center text-sm text-[#6B7280]">
              Select any post to read full details and join the discussion.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-[#141923]">{activeThread.title}</h2>
                  <p className="text-xs text-[#6B7280]">By {activeThread.authorName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveThread(null)}
                  className="rounded-full p-1.5 text-[#6B7280] hover:bg-[#FAF8F5]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-sm text-[#141923]">{activeThread.body}</p>
              <hr className="border-[#EFECE6]" />
              <div className="max-h-64 space-y-2.5 overflow-y-auto">
                {comments.length === 0 ? (
                  <p className="text-xs text-[#6B7280]">No replies yet — start the conversation below.</p>
                ) : (
                  comments.map((c) => (
                    <div key={c.id} className="rounded-2xl bg-[#FAF8F5] p-3 text-sm">
                      <p className="text-xs font-bold text-[#B85C14]">{c.authorName}</p>
                      <p className="mt-0.5 text-[#141923]">{c.body}</p>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handleSendReply} className="flex gap-2">
                <input
                  type="text"
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  placeholder="Write a helpful reply…"
                  className="flex-1 rounded-full border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-2 text-sm outline-none focus:border-[#EE7A44]"
                />
                <button
                  type="submit"
                  disabled={busy || !replyDraft.trim()}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EE7A44] text-white disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
