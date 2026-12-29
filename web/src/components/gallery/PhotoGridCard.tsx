"use client";

import { Clock, Film, Heart, Images, MapPin, MapPinned, Share2 } from "lucide-react";
import type { CommunityThread } from "@jaaukya/shared";
import { ContextMenuTrigger, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { useToast } from "@/components/ui/ToastProvider";

export function PhotoGridCard({
  post,
  regionName,
  onOpen,
  onLike,
}: {
  post: CommunityThread;
  regionName: string;
  onOpen: () => void;
  onLike?: () => void;
}) {
  const { toast } = useToast();
  const isVideo = post.mediaTypes?.[0] === "video";
  const menuItems: ContextMenuItem[] = [
    { id: "open", label: "Open in Reels", icon: <Images size={14} />, onSelect: onOpen },
    ...(onLike
      ? [
          {
            id: "like",
            label: post.liked ? "Unlike story" : "Like story",
            icon: <Heart size={14} className={post.liked ? "fill-[#EE7A44] text-[#EE7A44]" : ""} />,
            onSelect: onLike,
          },
        ]
      : []),
    {
      id: "copy",
      label: "Copy share link",
      icon: <Share2 size={14} />,
      onSelect: () => {
        const text = `${post.title} — ${regionName}\n${window.location.href}`;
        void navigator.clipboard?.writeText(text).then(() => {
          toast({ message: "Story link copied!", tone: "success" });
        });
      },
    },
  ];

  return (
    <ContextMenuTrigger items={menuItems} title={post.title}>
      <button
        type="button"
        onClick={onOpen}
        className="group relative isolate aspect-[4/5] w-full overflow-hidden rounded-[22px] bg-[#FAF8F5] text-left text-white shadow-xs outline-offset-4 transition-transform duration-200 hover:-translate-y-0.5"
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
    </ContextMenuTrigger>
  );
}
