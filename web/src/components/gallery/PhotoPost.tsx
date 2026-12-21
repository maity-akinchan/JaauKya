"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, Earth, Heart, Images, LockKeyhole, MapPin, MapPinned, MessageCircle, Send, Users, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CommunityComment, CommunityThread, IndiaRegion } from "@jaaukya/shared";
import { createComment, fetchThreadComments } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

export type GalleryAuthor = { sub: string; name: string; avatarUrl?: string };

export function PhotoGridCard({ post, regionName, onOpen }: { post: CommunityThread; regionName: string; onOpen: () => void }) {
  return <button type="button" onClick={onOpen} className="group relative isolate aspect-[4/5] overflow-hidden rounded-[22px] bg-[#153C33] text-left text-white outline-offset-4">
    {post.moderationStatus === "pending" && <span className="absolute top-3 left-3 rounded-full bg-black/80 px-3 py-1 text-xs text-white">In review</span>}
    <img src={post.photoUrls[0]} alt="" loading="lazy" className="absolute inset-0 -z-20 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none" />
    <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/90 via-black/25 to-black/10" />
    {(post.photoUrls.length > 1 || post.tripHighlight) && <div className="absolute right-2.5 top-2.5 flex gap-1.5">
      {post.tripHighlight && <span aria-label="Trip highlight" className="rounded-full bg-black/65 p-1.5"><MapPinned size={14} /></span>}
      {post.photoUrls.length > 1 && <span aria-label={`${post.photoUrls.length} photos`} className="inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-1.5 text-xs font-bold"><Images size={14} />{post.photoUrls.length}</span>}
    </div>}
    <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4">
      <span className="flex items-center gap-1 text-xs font-bold text-[#FFDFAB]"><MapPin size={13} aria-hidden="true" />{regionName}</span>
      <span className="mt-1 line-clamp-2 block text-sm font-extrabold leading-tight sm:text-lg">{post.title}</span>
      <span className="mt-1 block truncate text-xs text-white/90">{post.authorName}</span>
    </div>
  </button>;
}

const action = "inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-extrabold text-white hover:bg-white/20 disabled:opacity-50";
const visibilityLabel = { public: "Public", friends: "Friends", close_friends: "Close friends", private: "Only me" } as const;

export function PhotoPost({ post, region, likedPending, onLike, onComments, onAuthor, onAlbum }: {
  post: CommunityThread;
  region?: IndiaRegion;
  likedPending: boolean;
  onLike: () => void;
  onComments: () => void;
  onAuthor: (author: GalleryAuthor) => void;
  onAlbum: (album: { id: string; destination?: string }) => void;
}) {
  const [photo, setPhoto] = useState(0);
  const [details, setDetails] = useState<HTMLDialogElement | null>(null);
  const count = post.photoUrls.length;
  const albumId = post.albumId;
  const visibility = post.visibility ?? "public";
  const VisibilityIcon = visibility === "public" ? Earth : visibility === "private" ? LockKeyhole : Users;

  return <article id={`photo-${post.id}`} tabIndex={-1} aria-label={post.title} className="relative flex h-full snap-start snap-always flex-col overflow-hidden rounded-[26px] bg-[#132C26] text-white">
    <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-3 sm:px-5">
      <button type="button" onClick={() => onAuthor({ sub: post.authorSub, name: post.authorName, avatarUrl: post.authorAvatarUrl })} className="inline-flex min-h-11 min-w-0 items-center gap-2 rounded-full pr-3 text-sm font-extrabold hover:bg-white/10">
        {post.authorAvatarUrl ? <img src={post.authorAvatarUrl} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" /> : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#FFE2B5] font-extrabold text-[#332419]">{post.authorName.charAt(0).toUpperCase()}</span>}
        <span className="truncate">{post.authorName}</span>
      </button>
      <span className="flex shrink-0 items-center gap-1 text-xs text-white/85"><VisibilityIcon size={14} aria-hidden="true" />{visibilityLabel[visibility]}</span>
    </div>
    <div className="relative mx-3 mt-2 min-h-0 flex-1 overflow-hidden rounded-[18px] bg-[#0C1916] sm:mx-5">
      <img src={post.photoUrls[photo]} alt={count > 1 ? `${post.title}, photo ${photo + 1} of ${count}` : post.title} loading="lazy" className="h-full w-full object-contain" />
      {count > 1 && <>
        <button type="button" aria-label="Previous photo" disabled={photo === 0} onClick={() => setPhoto(photo - 1)} className="absolute left-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/75 text-white disabled:opacity-40"><ChevronLeft size={20} /></button>
        <button type="button" aria-label="Next photo" disabled={photo === count - 1} onClick={() => setPhoto(photo + 1)} className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-black/75 text-white disabled:opacity-40"><ChevronRight size={20} /></button>
        <span role="status" className="absolute right-2 top-2 rounded-full bg-black/75 px-2.5 py-1 text-xs font-bold">{photo + 1} / {count}</span>
      </>}
    </div>
    <div className="shrink-0 px-3.5 pb-3 pt-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#FFDFAB]">
        {region ? <Link href={`/regions/${region.slug}`} className="inline-flex items-center gap-1 hover:underline"><MapPin size={14} aria-hidden="true" />{region.name}</Link> : <span>{post.regionCode}</span>}
        {post.tripHighlight && <span className="inline-flex items-center gap-1"><MapPinned size={14} aria-hidden="true" />Trip highlight</span>}
      </div>
      <h2 className="mt-1 line-clamp-1 text-lg font-extrabold">{post.title}</h2>
      <p className="line-clamp-1 text-sm text-white/90">{post.body}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {post.moderationStatus === "pending" && <span className="text-xs">In review · Only you</span>}
        <button type="button" disabled={likedPending || post.moderationStatus === "pending"} onClick={onLike} aria-label={`${post.liked ? "Unlike" : "Like"} photo, ${post.likeCount} likes`} aria-pressed={Boolean(post.liked)} className={action}><Heart size={17} className={post.liked ? "fill-[#FFA980] text-[#FFA980]" : ""} aria-hidden="true" />{post.likeCount}</button>
        <button type="button" disabled={post.moderationStatus === "pending"} onClick={onComments} aria-label={`Comments, ${post.commentCount} comments`} className={action}><MessageCircle size={17} aria-hidden="true" />{post.commentCount}</button>
        <button type="button" onClick={() => details?.showModal()} className={action}>{post.tripSummary ? "Trip details" : "Read caption"}</button>
        {albumId && <button type="button" onClick={() => onAlbum({ id: albumId, destination: post.tripSummary?.destination })} className={action}>Open shared album</button>}
      </div>
    </div>
    <dialog ref={setDetails} aria-label={post.title} className="m-auto w-[min(92vw,510px)] max-h-[85dvh] rounded-[24px] bg-white p-5 text-[#141923] shadow-xl backdrop:bg-black/60">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-xl font-extrabold">{post.title}</h2>
        <button type="button" className="rounded-full bg-[#FAF8F5] p-2" onClick={() => details?.close()} aria-label="Close caption"><X size={18} /></button>
      </div>
      <p className="mt-3 whitespace-pre-wrap break-words text-sm">{post.body}</p>
      {Boolean(post.taggedNames?.length) && <p className="mt-3 text-sm font-bold text-[#39745E]">With {post.taggedNames?.join(", ")}</p>}
      {post.tripSummary && <section className="mt-4 rounded-2xl bg-[#E8F0E9] p-4">
        <h3 className="flex items-center gap-2 text-base font-extrabold"><MapPinned size={18} aria-hidden="true" />{post.tripSummary.destination}</h3>
        <p className="mt-1 text-sm">{post.tripSummary.nights} {post.tripSummary.nights === 1 ? "night" : "nights"}</p>
        {post.tripSummary.stops.length > 0 && <ul className="mt-3 space-y-2 text-sm">{post.tripSummary.stops.map((stop, index) => <li key={index}><span className="font-extrabold">Day {stop.day}</span> · {stop.title}</li>)}</ul>}
      </section>}
      {albumId && <button type="button" onClick={() => {
        details?.close();
        onAlbum({ id: albumId, destination: post.tripSummary?.destination });
      }} className="mt-4 rounded-full bg-[#153C33] px-4 py-2.5 text-sm font-extrabold text-white">Open shared album</button>}
    </dialog>
  </article>;
}

export function PhotoComments({ session, post, onClose, onCount }: { session: AuthSession; post: CommunityThread; onClose: () => void; onCount: (count: number) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    void fetchThreadComments(session, post.id).then((result) => {
      if (active) setComments(result.comments);
    }).catch((err) => {
      if (active) setLoadError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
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

  return <dialog ref={dialog} onClose={onClose} aria-labelledby="photo-comments-title" className="m-auto max-h-[85dvh] w-[min(92vw,510px)] rounded-[24px] bg-white p-5 text-[#141923] shadow-xl backdrop:bg-black/60">
    <div className="flex items-start justify-between gap-3">
      <div><h2 id="photo-comments-title" className="text-lg font-extrabold">Comments</h2><p className="text-sm text-[#505965]">{post.title}</p></div>
      <button type="button" className="rounded-full bg-[#FAF8F5] p-2" onClick={() => dialog.current?.close()} aria-label="Close comments"><X size={18} /></button>
    </div>
    <div aria-busy={loading} className="mt-4 max-h-[44dvh] space-y-2 overflow-y-auto">
      {loading ? <p role="status" className="text-sm text-[#505965]">Loading comments…</p> : loadError ? <p role="alert" className="text-sm text-[#8B3D14]">{loadError} <button type="button" onClick={() => setRetry((current) => current + 1)} className="font-bold underline">Retry</button></p> : comments.length ? comments.map((comment) => <article key={comment.id} className="rounded-xl bg-[#FAF8F5] px-3 py-2.5">
        <p className="text-xs font-extrabold text-[#153C33]">{comment.authorName}</p><p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{comment.body}</p>
      </article>) : <p className="text-sm text-[#505965]">Be the first to comment.</p>}
    </div>
    {saveError && <p role="alert" className="mt-3 text-sm font-bold text-[#8B3D14]">{saveError}</p>}
    <form onSubmit={send} className="mt-4 flex gap-2">
      <input aria-label="Write a comment" placeholder="Write a comment" maxLength={600} value={body} onChange={(event) => setBody(event.target.value)} className="min-w-0 grow rounded-full border border-[#EAE4DA] bg-[#FAF8F5] px-4 py-2.5 text-base outline-none focus:border-[#39745E]" />
      <button type="submit" disabled={!body.trim() || busy || loading || Boolean(loadError)} aria-label="Post comment" className="grid w-11 shrink-0 place-items-center rounded-full bg-[#153C33] text-white disabled:opacity-50"><Send size={17} /></button>
    </form>
  </dialog>;
}
