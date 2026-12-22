"use client";

import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Earth,
  Film,
  Heart,
  Images,
  LockKeyhole,
  MapPin,
  MapPinned,
  MessageCircle,
  MoreHorizontal,
  Send,
  Share2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CommunityComment, CommunityThread, IndiaRegion } from "@jaaukya/shared";
import { createComment, deleteThread, fetchThreadComments, updateThread } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

export type GalleryAuthor = { sub: string; name: string; avatarUrl?: string };

export function PhotoGridCard({
  post,
  regionName,
  onOpen,
}: {
  post: CommunityThread;
  regionName: string;
  onOpen: () => void;
}) {
  const isVideo = post.mediaTypes?.[0] === "video";
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative isolate aspect-[4/5] overflow-hidden rounded-[22px] bg-[#FAF8F5] text-left text-white shadow-xs outline-offset-4"
    >
      {post.moderationStatus === "pending" && (
        <span className="absolute left-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-[#FEF3C7]/95 px-2.5 py-1 text-[11px] font-bold text-[#92400E] shadow-xs backdrop-blur-xs">
          <Clock size={12} aria-hidden="true" /> In review
        </span>
      )}
      {isVideo ? (
        <video
          src={post.photoUrls[0]}
          muted
          playsInline
          preload="metadata"
          className="absolute inset-0 -z-20 h-full w-full object-cover"
        />
      ) : (
        <img
          src={post.photoUrls[0]}
          alt=""
          loading="lazy"
          className="absolute inset-0 -z-20 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none"
        />
      )}
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
      {(post.photoUrls.length > 1 || post.tripHighlight || isVideo) && (
        <div className="absolute right-2.5 top-2.5 flex gap-1.5">
          {isVideo && (
            <span aria-label="Video story" className="rounded-full bg-white/90 p-1.5 text-[#EE7A44] shadow-xs">
              <Film size={13} />
            </span>
          )}
          {post.tripHighlight && (
            <span aria-label="Trip highlight" className="rounded-full bg-white/90 p-1.5 text-[#141923] shadow-xs">
              <MapPinned size={13} />
            </span>
          )}
          {post.photoUrls.length > 1 && (
            <span
              aria-label={`${post.photoUrls.length} items`}
              className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-1 text-xs font-bold text-[#141923] shadow-xs"
            >
              <Images size={13} />
              {post.photoUrls.length}
            </span>
          )}
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4">
        <span className="flex items-center gap-1 text-xs font-bold text-[#FFE2B5]">
          <MapPin size={13} aria-hidden="true" />
          {regionName}
        </span>
        <span className="mt-0.5 line-clamp-2 block text-sm font-extrabold leading-tight sm:text-base">{post.title}</span>
        <span className="mt-1 flex items-center justify-between gap-2 text-xs text-white/90">
          <span className="truncate">
            {post.taggedNames?.length ? `${post.authorName} + ${post.taggedNames.length}` : post.authorName}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 font-bold">
            <Heart size={12} className={post.liked ? "fill-[#EE7A44] text-[#EE7A44]" : ""} />
            {post.likeCount}
          </span>
        </span>
      </div>
    </button>
  );
}

const action =
  "inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#FAF8F5] px-3.5 text-xs font-extrabold text-[#141923] hover:bg-[#FCE0CE] disabled:opacity-50";
const visibilityLabel = {
  public: "Public",
  friends: "Friends",
  close_friends: "Close friends",
  private: "Only me",
} as const;

export function PhotoPost({
  post,
  session,
  isOwn,
  region,
  likedPending,
  onLike,
  onComments,
  onAuthor,
  onAlbum,
  onUpdated,
  onDeleted,
  onShareNotice,
}: {
  post: CommunityThread;
  session?: AuthSession;
  isOwn?: boolean;
  region?: IndiaRegion;
  likedPending: boolean;
  onLike: () => void;
  onComments: () => void;
  onAuthor: (author: GalleryAuthor) => void;
  onAlbum: (album: { id: string; destination?: string }) => void;
  onUpdated?: (updated: CommunityThread) => void;
  onDeleted?: (id: string) => void;
  onShareNotice?: (msg: string) => void;
}) {
  const [photo, setPhoto] = useState(0);
  const [details, setDetails] = useState<HTMLDialogElement | null>(null);
  const [manageDialog, setManageDialog] = useState<HTMLDialogElement | null>(null);
  const [editTitle, setEditTitle] = useState(post.title);
  const [editBody, setEditBody] = useState(post.body);
  const [editVis, setEditVis] = useState<NonNullable<CommunityThread["visibility"]>>(post.visibility ?? "public");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");
  const count = post.photoUrls.length;
  const albumId = post.albumId;
  const visibility = post.visibility ?? "public";
  const VisibilityIcon = visibility === "public" ? Earth : visibility === "private" ? LockKeyhole : Users;
  const isVideo = post.mediaTypes?.[photo] === "video";
  const collabHeadline = post.taggedNames?.length
    ? `${post.authorName} + ${post.taggedNames.join(", ")}`
    : post.authorName;

  async function handleShare() {
    const shareText = `${post.title}${post.taggedNames?.length ? ` with ${post.taggedNames.join(", ")}` : ""} — ${region?.name ?? post.regionCode}\n${post.body}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title, text: shareText, url: window.location.href });
      } else {
        await navigator.clipboard.writeText(`${shareText}\n${window.location.href}`);
        onShareNotice?.("Story link copied to clipboard.");
      }
    } catch {
      // User dismissed share sheet
    }
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!session || savingEdit) return;
    setSavingEdit(true);
    setEditError("");
    try {
      const updated = await updateThread(session, post.id, {
        title: editTitle.trim(),
        body: editBody.trim(),
        visibility: editVis,
      });
      onUpdated?.(updated);
      manageDialog?.close();
    } catch (err) {
      setEditError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete() {
    if (!session || savingEdit) return;
    if (!window.confirm("Permanently delete this story?")) return;
    setSavingEdit(true);
    try {
      await deleteThread(session, post.id);
      manageDialog?.close();
      onDeleted?.(post.id);
    } catch (err) {
      setEditError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <article
      id={`photo-${post.id}`}
      tabIndex={-1}
      aria-label={post.title}
      className="relative flex h-full snap-start snap-always flex-col overflow-hidden rounded-[26px] border border-[#EAE4DA] bg-white text-[#141923] shadow-xs"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 sm:px-5">
        <button
          type="button"
          onClick={() => onAuthor({ sub: post.authorSub, name: post.authorName, avatarUrl: post.authorAvatarUrl })}
          className="inline-flex min-h-11 min-w-0 items-center gap-2.5 rounded-full pr-3 text-sm font-extrabold hover:bg-[#FAF8F5]"
        >
          {post.authorAvatarUrl ? (
            <img src={post.authorAvatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
          ) : (
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#FCE0CE] font-extrabold text-[#141923]">
              {post.authorName.charAt(0).toUpperCase()}
            </span>
          )}
          <span className="truncate">{collabHeadline}</span>
        </button>
        <div className="flex shrink-0 items-center gap-2">
          {post.moderationStatus === "pending" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[11px] font-bold text-[#92400E]">
              <Clock size={12} /> In review
            </span>
          )}
          <span className="flex items-center gap-1 rounded-full bg-[#FAF8F5] px-2.5 py-1 text-xs font-bold text-[#505965]">
            <VisibilityIcon size={13} aria-hidden="true" />
            {visibilityLabel[visibility]}
          </span>
          {isOwn && session && (
            <button
              type="button"
              aria-label="Manage post"
              onClick={() => {
                setEditTitle(post.title);
                setEditBody(post.body);
                setEditVis(post.visibility ?? "public");
                setEditError("");
                manageDialog?.showModal();
              }}
              className="rounded-full bg-[#FAF8F5] p-2 text-[#141923] hover:bg-[#FCE0CE]"
            >
              <MoreHorizontal size={17} />
            </button>
          )}
        </div>
      </div>

      <div className="relative mx-3 mt-2 min-h-0 flex-1 overflow-hidden rounded-[20px] bg-[#FAF8F5] sm:mx-5">
        {isVideo ? (
          <video
            src={post.photoUrls[photo]}
            controls
            playsInline
            loop
            className="h-full w-full object-contain"
          />
        ) : (
          <img
            src={post.photoUrls[photo]}
            alt={count > 1 ? `${post.title}, item ${photo + 1} of ${count}` : post.title}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        )}
        {count > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous item"
              disabled={photo === 0}
              onClick={() => setPhoto(photo - 1)}
              className="absolute left-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-[#141923] shadow-sm disabled:opacity-40"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              aria-label="Next item"
              disabled={photo === count - 1}
              onClick={() => setPhoto(photo + 1)}
              className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-[#141923] shadow-sm disabled:opacity-40"
            >
              <ChevronRight size={20} />
            </button>
            <span role="status" className="absolute right-2.5 top-2.5 rounded-full bg-white/90 px-2.5 py-1 text-xs font-bold text-[#141923] shadow-xs">
              {photo + 1} / {count}
            </span>
          </>
        )}
      </div>

      <div className="shrink-0 px-4 pb-3.5 pt-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#EE7A44]">
          {region ? (
            <Link href={`/regions/${region.slug}`} className="inline-flex items-center gap-1 hover:underline">
              <MapPin size={14} aria-hidden="true" />
              {region.name}
            </Link>
          ) : (
            <span>{post.regionCode}</span>
          )}
          {post.tripHighlight && (
            <span className="inline-flex items-center gap-1 text-[#153C33]">
              <MapPinned size={14} aria-hidden="true" />
              Trip highlight
            </span>
          )}
        </div>
        <h2 className="mt-1 line-clamp-1 text-lg font-extrabold text-[#141923]">{post.title}</h2>
        <p className="line-clamp-2 text-sm text-[#505965]">{post.body}</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={likedPending || post.moderationStatus === "pending"}
            onClick={onLike}
            aria-label={`${post.liked ? "Unlike" : "Like"} story, ${post.likeCount} likes`}
            aria-pressed={Boolean(post.liked)}
            className={action}
          >
            <Heart size={16} className={post.liked ? "fill-[#EE7A44] text-[#EE7A44]" : ""} aria-hidden="true" />
            {post.likeCount}
          </button>
          <button
            type="button"
            disabled={post.moderationStatus === "pending"}
            onClick={onComments}
            aria-label={`Comments, ${post.commentCount} comments`}
            className={action}
          >
            <MessageCircle size={16} aria-hidden="true" />
            {post.commentCount}
          </button>
          <button type="button" onClick={() => void handleShare()} aria-label="Share story" className={action}>
            <Share2 size={16} aria-hidden="true" /> Share
          </button>
          <button type="button" onClick={() => details?.showModal()} className={action}>
            {post.tripSummary ? "Trip details" : "More"}
          </button>
          {albumId && (
            <button
              type="button"
              onClick={() => onAlbum({ id: albumId, destination: post.tripSummary?.destination })}
              className={action}
            >
              Shared album
            </button>
          )}
        </div>
      </div>

      <dialog
        ref={setDetails}
        aria-label={post.title}
        className="m-auto w-[min(92vw,510px)] max-h-[85dvh] rounded-[24px] bg-white p-5 text-[#141923] shadow-xl backdrop:bg-black/50"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl font-extrabold">{post.title}</h2>
          <button type="button" className="rounded-full bg-[#FAF8F5] p-2" onClick={() => details?.close()} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm">{post.body}</p>
        {Boolean(post.taggedNames?.length) && (
          <p className="mt-3 text-sm font-bold text-[#39745E]">Collaborators: {post.taggedNames?.join(", ")}</p>
        )}
        {post.tripSummary && (
          <section className="mt-4 rounded-2xl bg-[#E8F0E9] p-4">
            <h3 className="flex items-center gap-2 text-base font-extrabold">
              <MapPinned size={18} aria-hidden="true" />
              {post.tripSummary.destination}
            </h3>
            <p className="mt-1 text-sm">
              {post.tripSummary.nights} {post.tripSummary.nights === 1 ? "night" : "nights"}
            </p>
            {post.tripSummary.stops.length > 0 && (
              <ul className="mt-3 space-y-2 text-sm">
                {post.tripSummary.stops.map((stop, index) => (
                  <li key={index}>
                    <span className="font-extrabold">Day {stop.day}</span> · {stop.title}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </dialog>

      <dialog
        ref={setManageDialog}
        aria-label="Manage story"
        className="m-auto w-[min(92vw,480px)] rounded-[24px] bg-white p-5 text-[#141923] shadow-xl backdrop:bg-black/50"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold">Manage story</h2>
          <button type="button" onClick={() => manageDialog?.close()} className="rounded-full bg-[#FAF8F5] p-2">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSaveEdit} className="mt-4 space-y-3">
          <label className="block text-xs font-bold text-[#505965]">
            Title / Place
            <input
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              minLength={3}
              maxLength={140}
              required
              className="mt-1 w-full rounded-xl border border-[#EAE4DA] bg-[#FAF8F5] px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs font-bold text-[#505965]">
            Caption
            <textarea
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              minLength={3}
              maxLength={1500}
              rows={3}
              required
              className="mt-1 w-full rounded-xl border border-[#EAE4DA] bg-[#FAF8F5] px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs font-bold text-[#505965]">
            Visibility
            <select
              value={editVis}
              onChange={(e) => setEditVis(e.target.value as NonNullable<CommunityThread["visibility"]>)}
              className="mt-1 w-full rounded-xl border border-[#EAE4DA] bg-[#FAF8F5] px-3 py-2 text-sm"
            >
              {Object.entries(visibilityLabel).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {editError && <p className="text-xs font-bold text-red-700">{editError}</p>}
          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              disabled={savingEdit}
              onClick={() => void handleDelete()}
              className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-4 py-2 text-xs font-extrabold text-red-700 hover:bg-red-100"
            >
              <Trash2 size={14} /> Delete
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="rounded-full bg-[#153C33] px-5 py-2 text-xs font-extrabold text-white disabled:opacity-50"
            >
              {savingEdit ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </dialog>
    </article>
  );
}

export function PhotoComments({
  session,
  post,
  onClose,
  onCount,
}: {
  session: AuthSession;
  post: CommunityThread;
  onClose: () => void;
  onCount: (count: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    void fetchThreadComments(session, post.id)
      .then((result) => {
        if (active) setComments(result.comments);
      })
      .catch((err) => {
        if (active) setLoadError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session, post.id, retry]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setSaveError("");
    try {
      const { comment, thread } = await createComment(session, post.id, body.trim());
      setComments((current) => [...current, comment]);
      if (thread) onCount(thread.commentCount);
      setBody("");
    } catch (err) {
      setSaveError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="photo-comments-title"
      className="m-auto max-h-[85dvh] w-[min(92vw,510px)] rounded-[24px] bg-white p-5 text-[#141923] shadow-xl backdrop:bg-black/50"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="photo-comments-title" className="text-lg font-extrabold">
            Comments
          </h2>
          <p className="text-sm text-[#505965]">{post.title}</p>
        </div>
        <button type="button" className="rounded-full bg-[#FAF8F5] p-2" onClick={() => dialog.current?.close()} aria-label="Close comments">
          <X size={18} />
        </button>
      </div>
      <div aria-busy={loading} className="mt-4 max-h-[44dvh] space-y-2 overflow-y-auto">
        {loading ? (
          <p role="status" className="text-sm text-[#505965]">
            Loading comments…
          </p>
        ) : loadError ? (
          <p role="alert" className="text-sm text-[#8B3D14]">
            {loadError}{" "}
            <button type="button" onClick={() => setRetry((current) => current + 1)} className="font-bold underline">
              Retry
            </button>
          </p>
        ) : comments.length ? (
          comments.map((comment) => (
            <article key={comment.id} className="rounded-xl bg-[#FAF8F5] px-3 py-2.5">
              <p className="text-xs font-extrabold text-[#153C33]">{comment.authorName}</p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{comment.body}</p>
            </article>
          ))
        ) : (
          <p className="text-sm text-[#505965]">Be the first to comment.</p>
        )}
      </div>
      {saveError && (
        <p role="alert" className="mt-3 text-sm font-bold text-[#8B3D14]">
          {saveError}
        </p>
      )}
      <form onSubmit={send} className="mt-4 flex gap-2">
        <input
          aria-label="Write a comment"
          placeholder="Write a comment…"
          maxLength={600}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          className="min-w-0 grow rounded-full border border-[#EAE4DA] bg-[#FAF8F5] px-4 py-2.5 text-base outline-none focus:border-[#39745E]"
        />
        <button
          type="submit"
          disabled={!body.trim() || busy || loading || Boolean(loadError)}
          aria-label="Post comment"
          className="grid w-11 shrink-0 place-items-center rounded-full bg-[#153C33] text-white disabled:opacity-50"
        >
          <Send size={17} />
        </button>
      </form>
    </dialog>
  );
}
