"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import {
  COMMUNITY_POST_TYPES,
  type CommunityComment,
  type CommunityPostType,
  type CommunityThread,
  type IndiaRegion,
} from "@jaaukya/shared";
import { Camera, MessageSquare, Plus, Send } from "lucide-react";
import { DropZone } from "@/components/ui/DropZone";
import { useToast } from "@/components/ui/ToastProvider";
import { createComment, createThread, fetchRegionThreads, fetchThreadComments, uploadPhoto } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

const POST_TYPE_LABELS: Record<CommunityPostType, string> = {
  discussion: "Discussion",
  tip: "Local Tip",
  spot_highlight: "Spot Highlight",
};

export function RegionThreadsSection({
  session,
  region,
  externalError,
}: {
  session: AuthSession;
  region: IndiaRegion;
  externalError?: string;
}) {
  const { toast } = useToast();
  const [threads, setThreads] = useState<CommunityThread[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [threadsError, setThreadsError] = useState("");
  const [showNewThread, setShowNewThread] = useState(false);
  const [threadTitle, setThreadTitle] = useState("");
  const [threadBody, setThreadBody] = useState("");
  const [threadType, setThreadType] = useState<CommunityPostType>("discussion");
  const [threadSpotName, setThreadSpotName] = useState("");
  const [threadPhotoPreview, setThreadPhotoPreview] = useState("");
  const [threadMediaId, setThreadMediaId] = useState<string | undefined>(undefined);
  const [uploadingThreadPhoto, setUploadingThreadPhoto] = useState(false);
  const [postingThread, setPostingThread] = useState(false);
  const [threadFormError, setThreadFormError] = useState("");

  const [openThreadId, setOpenThreadId] = useState<string | null>(null);
  const [commentsByThread, setCommentsByThread] = useState<Record<string, CommunityComment[]>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentErrors, setCommentErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    setLoadingThreads(true);
    setThreadsError("");
    fetchRegionThreads(session, region.code)
      .then((res) => {
        if (!cancelled) setThreads(res);
      })
      .catch((err) => {
        if (!cancelled) setThreadsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
      })
      .finally(() => {
        if (!cancelled) setLoadingThreads(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session, region.code]);

  async function uploadThreadFile(file: File | undefined) {
    if (!file) return;
    setThreadFormError("");
    setUploadingThreadPhoto(true);
    try {
      const uploaded = await uploadPhoto(session, file, "thread", region.code);
      setThreadPhotoPreview(uploaded.previewUrl);
      setThreadMediaId(uploaded.mediaId);
      toast({ message: "Thread photo ready!", tone: "success" });
    } catch (err) {
      setThreadFormError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.uploadFailed));
    } finally {
      setUploadingThreadPhoto(false);
    }
  }

  async function handleThreadPhotoPick(e: ChangeEvent<HTMLInputElement>) {
    await uploadThreadFile(e.target.files?.[0]);
  }

  async function handleCreateThread(e: FormEvent) {
    e.preventDefault();
    if (!threadTitle.trim() || !threadBody.trim()) return;
    setPostingThread(true);
    setThreadFormError("");
    try {
      const created = await createThread(session, {
        regionCode: region.code,
        title: threadTitle,
        body: threadBody,
        postType: threadType,
        spotName: threadSpotName.trim() || undefined,
        mediaIds: threadMediaId ? [threadMediaId] : [],
      });
      setThreads((prev) => [created, ...prev]);
      setShowNewThread(false);
      setThreadTitle("");
      setThreadBody("");
      setThreadSpotName("");
      setThreadPhotoPreview("");
      setThreadMediaId(undefined);
    } catch (err) {
      setThreadFormError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setPostingThread(false);
    }
  }

  async function handleToggleComments(threadId: string) {
    if (openThreadId === threadId) {
      setOpenThreadId(null);
      return;
    }
    setOpenThreadId(threadId);
    if (commentsByThread[threadId]) return;
    try {
      const { comments: list } = await fetchThreadComments(session, threadId);
      setCommentsByThread((prev) => ({ ...prev, [threadId]: list }));
    } catch (err) {
      setCommentErrors((prev) => ({
        ...prev,
        [threadId]: toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed),
      }));
    }
  }

  async function handlePostComment(e: FormEvent, threadId: string) {
    e.preventDefault();
    const draft = (commentDrafts[threadId] ?? "").trim();
    if (!draft) return;
    setCommentErrors((prev) => ({ ...prev, [threadId]: "" }));
    try {
      const res = await createComment(session, threadId, draft);
      setCommentsByThread((prev) => ({
        ...prev,
        [threadId]: [...(prev[threadId] ?? []), res.comment],
      }));
      setThreads((prev) =>
        prev.map((t) => (t.id === threadId ? { ...t, commentCount: t.commentCount + 1 } : t))
      );
      setCommentDrafts((prev) => ({ ...prev, [threadId]: "" }));
    } catch (err) {
      setCommentErrors((prev) => ({
        ...prev,
        [threadId]: toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed),
      }));
    }
  }

  const shownError = externalError || threadsError;

  return (
    <section className="mt-8 rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#141923]">
            <MessageSquare className="h-5 w-5 text-[#EE7A44]" aria-hidden="true" />
            {region.name} Community Threads
          </h2>
          <p className="text-xs text-[#6B7280]">
            Curated starter tips and real traveler & parent discussions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewThread((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#141923] px-4 py-2 text-xs font-bold text-white"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {showNewThread ? "Close" : "Start a thread"}
        </button>
      </div>

      {showNewThread && (
        <DropZone
          onFiles={(files) => void uploadThreadFile(files[0])}
          title="Drop a thread photo here"
          subtitle="JPG, PNG, or WebP"
          disabled={postingThread || uploadingThreadPhoto}
          className="mt-4 rounded-2xl"
        >
          <form onSubmit={handleCreateThread} className="space-y-3 rounded-2xl bg-[#FAF8F5] p-4">
            <h3 className="text-sm font-extrabold text-[#141923]">Post in {region.name}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="thread-title" className="block text-xs font-bold text-[#6B7280]">
                  Title
                </label>
                <input
                  id="thread-title"
                  type="text"
                  required
                  minLength={3}
                  value={threadTitle}
                  onChange={(e) => setThreadTitle(e.target.value)}
                  placeholder="e.g. Morning transit tip from Old Town"
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
              <div>
                <label htmlFor="thread-type" className="block text-xs font-bold text-[#6B7280]">
                  Post type
                </label>
                <select
                  id="thread-type"
                  value={threadType}
                  onChange={(e) => setThreadType(e.target.value as CommunityPostType)}
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none"
                >
                  {COMMUNITY_POST_TYPES.map((pt) => (
                    <option key={pt} value={pt}>
                      {POST_TYPE_LABELS[pt]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="thread-spot" className="block text-xs font-bold text-[#6B7280]">
                Related spot (optional)
              </label>
              <input
                id="thread-spot"
                type="text"
                value={threadSpotName}
                onChange={(e) => setThreadSpotName(e.target.value)}
                placeholder="e.g. Mall Road Market"
                className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
              />
            </div>

            <div>
              <label htmlFor="thread-body" className="block text-xs font-bold text-[#6B7280]">
                Details
              </label>
              <textarea
                id="thread-body"
                rows={3}
                required
                minLength={3}
                value={threadBody}
                onChange={(e) => setThreadBody(e.target.value)}
                placeholder="Share helpful local notes. Avoid personal phone numbers or emails."
                className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]">
                <Camera className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
                {uploadingThreadPhoto ? "Preparing photo…" : "Attach photo"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleThreadPhotoPick}
                  className="visually-hidden"
                />
              </label>
              {threadPhotoPreview && (
                <img
                  src={threadPhotoPreview}
                  alt="Thread photo preview"
                  className="h-14 w-14 rounded-2xl object-cover shadow-xs"
                />
              )}
            </div>

            {threadFormError && (
              <p role="alert" className="rounded-2xl bg-[#FCE0CE] px-3.5 py-2 text-xs font-bold text-[#B85C14]">
                {threadFormError}
              </p>
            )}

            <button
              type="submit"
              disabled={postingThread || uploadingThreadPhoto}
              className="rounded-full bg-[#EE7A44] px-6 py-2.5 text-xs font-bold text-white disabled:opacity-50"
            >
              {postingThread ? "Posting…" : "Post to community"}
            </button>
          </form>
        </DropZone>
      )}

      {shownError && (
        <p role="alert" className="mt-3 rounded-2xl bg-[#FCE0CE] px-4 py-2.5 text-xs font-bold text-[#B85C14]">
          {shownError}
        </p>
      )}

      {loadingThreads ? (
        <p className="mt-4 text-sm text-[#6B7280]">Loading discussions…</p>
      ) : (
        <div className="mt-4 space-y-3">
          {threads.map((thread) => {
            const isStarter = thread.isCuratedStarter || thread.authorType === "curated_starter";
            const comments = commentsByThread[thread.id] ?? [];
            const isOpen = openThreadId === thread.id;
            return (
              <article key={thread.id} className="rounded-2xl bg-[#FAF8F5] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        isStarter
                          ? "bg-[#FFF4EA] text-[#B85C14]"
                          : thread.authorType === "parent"
                            ? "bg-[#EAF4F4] text-[#141923]"
                            : "bg-[#EAF6F0] text-[#1D7A56]"
                      }`}
                    >
                      {isStarter
                        ? "Curated Starter"
                        : thread.authorType === "parent"
                          ? "Guardian"
                          : "Traveler"}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#6B7280]">
                      {POST_TYPE_LABELS[thread.postType]}
                    </span>
                    {thread.spotName && (
                      <span className="text-[11px] font-bold text-[#EE7A44]">@ {thread.spotName}</span>
                    )}
                  </div>
                  <span className="text-[11px] font-semibold text-[#6B7280]">{thread.authorName}</span>
                </div>

                <h3 className="mt-2 text-base font-extrabold text-[#141923]">{thread.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-[#6B7280]">{thread.body}</p>

                {thread.photoUrls.length > 0 && (
                  <div className="mt-3 flex gap-2 overflow-x-auto">
                    {thread.photoUrls.map((url, idx) => (
                      <img
                        key={`${thread.id}-img-${idx}`}
                        src={url}
                        alt={`${thread.title} photo ${idx + 1}`}
                        className="h-28 w-40 shrink-0 rounded-2xl object-cover"
                      />
                    ))}
                  </div>
                )}

                <div className="mt-3 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => void handleToggleComments(thread.id)}
                    aria-expanded={isOpen}
                    className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]"
                  >
                    {isOpen ? "Hide replies" : `Replies (${thread.commentCount})`}
                  </button>
                </div>

                {isOpen && (
                  <div className="mt-3 space-y-2 border-t border-[#EFECE6] pt-3">
                    {comments.length === 0 ? (
                      <p className="text-xs text-[#6B7280]">No replies yet. Add the first helpful note.</p>
                    ) : (
                      comments.map((cmt) => (
                        <div key={cmt.id} className="rounded-xl bg-white p-3 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-extrabold text-[#141923]">{cmt.authorName}</span>
                            <span className="rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-bold text-[#6B7280]">
                              {cmt.authorType === "parent" ? "Guardian" : "Traveler"}
                            </span>
                          </div>
                          <p className="mt-1 text-[#141923]">{cmt.body}</p>
                        </div>
                      ))
                    )}

                    {commentErrors[thread.id] && (
                      <p role="alert" className="rounded-xl bg-[#FCE0CE] px-3 py-2 text-xs font-bold text-[#B85C14]">
                        {commentErrors[thread.id]}
                      </p>
                    )}

                    <form onSubmit={(e) => void handlePostComment(e, thread.id)} className="flex gap-2">
                      <label htmlFor={`reply-${thread.id}`} className="visually-hidden">
                        Write a reply
                      </label>
                      <input
                        id={`reply-${thread.id}`}
                        type="text"
                        required
                        value={commentDrafts[thread.id] ?? ""}
                        onChange={(e) =>
                          setCommentDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }))
                        }
                        placeholder="Add a helpful reply…"
                        className="flex-1 rounded-full bg-white px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                      />
                      <button
                        type="submit"
                        aria-label="Send reply"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#141923] text-white"
                      >
                        <Send className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </form>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
