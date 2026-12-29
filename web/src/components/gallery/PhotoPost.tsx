"use client";

import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Earth,
  Heart,
  LockKeyhole,
  MapPin,
  MapPinned,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import type { CommunityThread, IndiaRegion } from "@jaaukya/shared";
import { deleteThread, updateThread } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";
import { ContextMenuTrigger, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { GestureHint, markHintSeen } from "@/components/ui/GestureHint";
import { useToast } from "@/components/ui/ToastProvider";
import { Tooltip } from "@/components/ui/Tooltip";
import { PhotoDetailsDialog, PhotoManageDialog, VISIBILITY_LABEL } from "./PhotoPostDialogs";

export { PhotoGridCard } from "./PhotoGridCard";
export { PhotoComments } from "./PhotoComments";

export type GalleryAuthor = { sub: string; name: string; avatarUrl?: string };

const action =
  "inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#FAF8F5] px-3.5 text-xs font-extrabold text-[#141923] hover:bg-[#FCE0CE] disabled:opacity-50";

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
  const { toast } = useToast();
  const [photo, setPhoto] = useState(0);
  const [details, setDetails] = useState<HTMLDialogElement | null>(null);
  const [manageDialog, setManageDialog] = useState<HTMLDialogElement | null>(null);
  const [editTitle, setEditTitle] = useState(post.title);
  const [editBody, setEditBody] = useState(post.body);
  const [editVis, setEditVis] = useState<NonNullable<CommunityThread["visibility"]>>(post.visibility ?? "public");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");
  const [heartBurst, setHeartBurst] = useState<{ id: number; x: number; y: number } | null>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const lastTap = useRef<number>(0);
  const count = post.photoUrls.length;
  const albumId = post.albumId;
  const visibility = post.visibility ?? "public";
  const VisibilityIcon = visibility === "public" ? Earth : visibility === "private" ? LockKeyhole : Users;
  const isVideo = post.mediaTypes?.[photo] === "video";
  const collabHeadline = post.taggedNames?.length
    ? `${post.authorName} + ${post.taggedNames.join(", ")}`
    : post.authorName;

  function triggerHeartBurst(clientX: number, clientY: number, container: HTMLElement) {
    const rect = container.getBoundingClientRect();
    setHeartBurst({ id: Date.now(), x: clientX - rect.left, y: clientY - rect.top });
    markHintSeen("reels_carousel_swipe");
    if (!post.liked && !likedPending) onLike();
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(15);
    }
    window.setTimeout(() => setHeartBurst(null), 780);
  }

  function openManageModal() {
    setEditTitle(post.title);
    setEditBody(post.body);
    setEditVis(post.visibility ?? "public");
    setEditError("");
    manageDialog?.showModal();
  }

  async function handleShare() {
    const shareText = `${post.title}${post.taggedNames?.length ? ` with ${post.taggedNames.join(", ")}` : ""} — ${region?.name ?? post.regionCode}\n${post.body}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title, text: shareText, url: window.location.href });
      } else {
        await navigator.clipboard.writeText(`${shareText}\n${window.location.href}`);
        toast({ message: "Story link copied to clipboard!", tone: "success" });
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

  const postMenuItems: ContextMenuItem[] = [
    {
      id: "like",
      label: post.liked ? "Unlike story" : "Like story",
      icon: <Heart size={14} className={post.liked ? "fill-[#EE7A44] text-[#EE7A44]" : ""} />,
      onSelect: onLike,
    },
    { id: "comments", label: "Open comments", icon: <MessageCircle size={14} />, onSelect: onComments },
    { id: "share", label: "Share story link", icon: <Share2 size={14} />, onSelect: () => void handleShare() },
    ...(isOwn && session
      ? [
          { id: "edit", label: "Edit caption & privacy", icon: <Pencil size={14} />, onSelect: openManageModal },
          { id: "delete", label: "Delete story", icon: <Trash2 size={14} />, danger: true, onSelect: () => void handleDelete() },
        ]
      : []),
  ];

  return (
    <ContextMenuTrigger items={postMenuItems} title={post.title} className="h-full snap-start snap-always">
      <article
        id={`photo-${post.id}`}
        tabIndex={-1}
        aria-label={post.title}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" && photo > 0) setPhoto((p) => p - 1);
          else if (e.key === "ArrowRight" && photo < count - 1) setPhoto((p) => p + 1);
        }}
        className="relative flex h-full flex-col overflow-hidden rounded-[26px] border border-[#EAE4DA] bg-white text-[#141923] shadow-xs"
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
              {VISIBILITY_LABEL[visibility]}
            </span>
            {isOwn && session && (
              <Tooltip label="Edit or delete story">
                <button
                  type="button"
                  aria-label="Manage post"
                  onClick={openManageModal}
                  className="rounded-full bg-[#FAF8F5] p-2 text-[#141923] hover:bg-[#FCE0CE]"
                >
                  <MoreHorizontal size={17} />
                </button>
              </Tooltip>
            )}
          </div>
        </div>

        <div
          className="relative mx-3 mt-2 min-h-0 flex-1 select-none overflow-hidden rounded-[20px] bg-[#FAF8F5] sm:mx-5"
          onDoubleClick={(e) => {
            if (!isVideo) triggerHeartBurst(e.clientX, e.clientY, e.currentTarget);
          }}
          onPointerDown={(e) => {
            swipeStart.current = { x: e.clientX, y: e.clientY };
            if (e.pointerType !== "mouse" && !isVideo) {
              const now = Date.now();
              if (now - lastTap.current < 280) {
                triggerHeartBurst(e.clientX, e.clientY, e.currentTarget);
                lastTap.current = 0;
              } else {
                lastTap.current = now;
              }
            }
          }}
          onPointerUp={(e) => {
            if (!swipeStart.current || count <= 1) return;
            const dx = e.clientX - swipeStart.current.x;
            const dy = e.clientY - swipeStart.current.y;
            swipeStart.current = null;
            if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
              markHintSeen("reels_carousel_swipe");
              if (dx < 0 && photo < count - 1) setPhoto((p) => p + 1);
              else if (dx > 0 && photo > 0) setPhoto((p) => p - 1);
            }
          }}
        >
          {isVideo ? (
            <video src={post.photoUrls[photo]} controls playsInline loop className="h-full w-full object-contain" />
          ) : (
            <img
              src={post.photoUrls[photo]}
              alt={count > 1 ? `${post.title}, item ${photo + 1} of ${count}` : post.title}
              loading="lazy"
              draggable={false}
              className="h-full w-full object-cover"
            />
          )}
          {heartBurst && (
            <span
              key={heartBurst.id}
              aria-hidden="true"
              style={{ left: heartBurst.x, top: heartBurst.y }}
              className="animate-heart-pop pointer-events-none absolute z-20 drop-shadow-lg"
            >
              <Heart size={68} className="fill-[#EE7A44] text-white" />
            </span>
          )}
          {count > 1 && (
            <>
              <Tooltip label="Previous slide" shortcut="←" side="right" className="absolute left-2 top-1/2 -translate-y-1/2">
                <button
                  type="button"
                  aria-label="Previous item"
                  disabled={photo === 0}
                  onClick={() => {
                    markHintSeen("reels_carousel_swipe");
                    setPhoto(photo - 1);
                  }}
                  className="grid h-10 w-10 place-items-center rounded-full bg-white/90 text-[#141923] shadow-sm transition hover:scale-105 disabled:opacity-40"
                >
                  <ChevronLeft size={20} />
                </button>
              </Tooltip>
              <Tooltip label="Next slide" shortcut="→" side="left" className="absolute right-2 top-1/2 -translate-y-1/2">
                <button
                  type="button"
                  aria-label="Next item"
                  disabled={photo === count - 1}
                  onClick={() => {
                    markHintSeen("reels_carousel_swipe");
                    setPhoto(photo + 1);
                  }}
                  className="grid h-10 w-10 place-items-center rounded-full bg-white/90 text-[#141923] shadow-sm transition hover:scale-105 disabled:opacity-40"
                >
                  <ChevronRight size={20} />
                </button>
              </Tooltip>
              <span role="status" className="absolute right-2.5 top-2.5 rounded-full bg-white/90 px-2.5 py-1 text-xs font-bold text-[#141923] shadow-xs">
                {photo + 1} / {count}
              </span>
              <div className="pointer-events-auto absolute bottom-2.5 left-1/2 -translate-x-1/2">
                <GestureHint storageKey="reels_carousel_swipe" text="Swipe ← → for slides · Double-tap ♥" />
              </div>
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

        <PhotoDetailsDialog post={post} setDialogRef={setDetails} onClose={() => details?.close()} />
        <PhotoManageDialog
          setDialogRef={setManageDialog}
          onClose={() => manageDialog?.close()}
          editTitle={editTitle}
          setEditTitle={setEditTitle}
          editBody={editBody}
          setEditBody={setEditBody}
          editVis={editVis}
          setEditVis={setEditVis}
          editError={editError}
          savingEdit={savingEdit}
          onSave={handleSaveEdit}
          onDelete={() => void handleDelete()}
        />
      </article>
    </ContextMenuTrigger>
  );
}
