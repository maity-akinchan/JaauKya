"use client";

import { useEffect, useRef, useState } from "react";
import {
  activeHashQuery,
  CHAT_TAG_SUGGESTIONS,
  CHAT_TIPS,
  nextChatTipIndex,
  parseEmbeddedLinks,
  type ChatReactionKey,
} from "@jaaukya/shared";
import { ExternalLink, MapPin, Play, Plus, ThumbsDown, ThumbsUp } from "lucide-react";
import type { AuthSession } from "@/lib/auth";
import { fetchChatMediaStatus, openChatMediaOnce, type ChatMediaKind } from "@/lib/api";

/**
 * Cycles through CHAT_TIPS once per chat open using localStorage so users
 * discover #tags, + tools, voice notes, links, and reactions unobtrusively.
 */
export function useRotatingChatTip(scopeKey: string): string {
  const [tip, setTip] = useState<string>(CHAT_TIPS[0]);
  useEffect(() => {
    try {
      const storageKey = `jaaukya_chat_tip_idx_${scopeKey}`;
      const raw = window.localStorage.getItem(storageKey);
      const prev = raw === null ? -1 : Number.parseInt(raw, 10);
      const nextIdx = nextChatTipIndex(prev);
      window.localStorage.setItem(storageKey, String(nextIdx));
      setTip(CHAT_TIPS[nextIdx]);
    } catch {
      setTip(CHAT_TIPS[0]);
    }
  }, [scopeKey]);
  return tip;
}

/**
 * Floating #tag suggestion strip rendered ONLY while the user actively types `#...`.
 * Supports built-in tags, existing custom tags in the chat, and creating a new custom tag.
 */
export function TagAutocompleteStrip({
  draft,
  existingTags,
  onPickTag,
}: {
  draft: string;
  existingTags: string[];
  onPickTag: (nextDraft: string) => void;
}) {
  const query = activeHashQuery(draft);
  if (query === null) return null;

  const qLower = query.toLowerCase();
  const pool = [...new Set([...CHAT_TAG_SUGGESTIONS, ...existingTags])];
  const matches = pool.filter((tag) => !qLower || tag.toLowerCase().includes(qLower)).slice(0, 7);
  const canCreateCustom =
    query.length >= 2 && !pool.some((tag) => tag.toLowerCase() === qLower);

  function insert(tag: string) {
    const replaced = draft.replace(/(^|\s)#[A-Za-z0-9_-]{0,24}$/, `$1#${tag} `);
    onPickTag(replaced);
  }

  return (
    <div
      role="listbox"
      aria-label="Tag suggestions"
      className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#ECEFF3] bg-white px-3 py-2 shadow-xs"
    >
      {matches.map((tag) => (
        <button
          key={tag}
          type="button"
          onClick={() => insert(tag)}
          className="rounded-full bg-[#EAF4F4] px-2.5 py-1 text-xs font-bold text-[#123f42] hover:bg-[#DCEBE9]"
        >
          #{tag}
        </button>
      ))}
      {canCreateCustom && (
        <button
          type="button"
          onClick={() => insert(query)}
          className="rounded-full bg-[#FFF4EA] px-2.5 py-1 text-xs font-bold text-[#B85C14] hover:bg-[#FCE0CE]"
        >
          + Add #{query}
        </button>
      )}
    </div>
  );
}

export function MessageTagsRow({ tags }: { tags?: string[] }) {
  if (!tags || tags.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {tags.map((tag) => (
        <span
          key={tag}
          className="rounded-full bg-[#EAF4F4] px-2 py-0.5 text-[10px] font-bold text-[#123f42]"
        >
          #{tag}
        </span>
      ))}
    </div>
  );
}

export function EmbeddedLinksPreview({ text }: { text: string }) {
  const links = parseEmbeddedLinks(text);
  const [playingId, setPlayingId] = useState<string | null>(null);
  if (links.length === 0) return null;

  return (
    <div className="mt-2 space-y-2">
      {links.map((link) => {
        if (link.kind === "youtube" && link.videoId) {
          const isPlaying = playingId === link.videoId;
          return (
            <div key={link.url} className="overflow-hidden rounded-2xl border border-[#ECEFF3] bg-white">
              {isPlaying ? (
                <iframe
                  title="YouTube video preview"
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(link.videoId)}?autoplay=1`}
                  className="aspect-video w-full border-0"
                  allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setPlayingId(link.videoId!)}
                  className="group relative block w-full text-left"
                >
                  <img
                    src={link.thumbnailUrl}
                    alt="YouTube video thumbnail"
                    className="aspect-video w-full object-cover"
                    loading="lazy"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/25 transition group-hover:bg-black/35">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EE7A44] text-white shadow-md">
                      <Play className="h-5 w-5 fill-current pl-0.5" />
                    </span>
                  </span>
                </button>
              )}
              <div className="flex items-center justify-between px-3 py-2 text-xs">
                <span className="font-bold text-[#141923]">YouTube video</span>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-[#123f42] hover:underline"
                >
                  Open <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          );
        }
        if (link.kind === "map") {
          return (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-2xl border border-[#ECEFF3] bg-[#EAF4F4]/60 px-3 py-2.5 text-xs transition hover:bg-[#EAF4F4]"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#123f42] text-white">
                <MapPin className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold text-[#141923]">{link.label}</span>
                <span className="block text-[11px] text-[#6B7280]">Open map location</span>
              </span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
            </a>
          );
        }
        return (
          <a
            key={link.url}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#ECEFF3] bg-white px-3 py-1 text-xs font-bold text-[#123f42] hover:underline"
          >
            <ExternalLink className="h-3 w-3 shrink-0" />
            <span className="truncate">{link.label}</span>
          </a>
        );
      })}
    </div>
  );
}

export function ChatMediaPreview({
  session,
  mediaId,
  mediaType,
}: {
  session: AuthSession;
  mediaId?: string;
  mediaType?: ChatMediaKind;
}) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  const [opened, setOpened] = useState(false);
  const [opening, setOpening] = useState(false);
  const current = useRef("");
  const requestKey = mediaId + ":" + session.idToken;
  current.current = requestKey;

  useEffect(() => {
    current.current = requestKey;
    setUrl("");
    setFailed(false);
    setViewOnce(false);
    setOpened(false);
    setOpening(false);
    if (!mediaId) return;
    let cancelled = false;
    fetchChatMediaStatus(session, mediaId)
      .then((status) => {
        if (cancelled) return;
        setViewOnce(Boolean(status.viewOnce));
        setOpened(Boolean(status.opened));
        setUrl(status.viewOnce ? "" : status.url || status.previewUrl || "");
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      current.current = "";
    };
  }, [mediaId, session]);

  useEffect(() => {
    if (!viewOnce || !url) return;
    const timer = window.setTimeout(() => setUrl(""), 60_000);
    const onVisibility = () => { if (document.hidden) setUrl(""); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [viewOnce, url]);

  if (!mediaId || !mediaType) return null;
  if (failed) {
    return <p className="mt-1.5 text-[11px] text-[#6B7280]">Attachment unavailable.</p>;
  }
  if (viewOnce) {
    return (
      <div className="mt-2 space-y-1 rounded-xl bg-[#FAF8F5] p-3 text-xs text-[#141923]">
        {url ? (
          <>
            <img src={url} alt="View-once photo" className="max-h-64 w-full rounded-xl object-contain" onError={() => setUrl("")} />
            <button type="button" onClick={() => setUrl("")} className="font-bold text-[#B85C14]">Close photo</button>
          </>
        ) : opened ? (
          <p className="font-semibold text-[#6B7280]">View-once photo · opened</p>
        ) : (
          <>
            <button type="button" disabled={opening} className="rounded-full bg-[#141923] px-3 py-2 font-bold text-white disabled:opacity-50"
              onClick={async () => {
                setOpening(true);
                try {
                  const status = await openChatMediaOnce(session, mediaId);
                  if (current.current !== requestKey) return;
                  setOpened(true); setUrl(status.url || "");
                } catch {
                  if (current.current !== requestKey) return;
                  try {
                    const status = await fetchChatMediaStatus(session, mediaId);
                    if (current.current === requestKey) setOpened(Boolean(status.opened));
                  } catch { if (current.current === requestKey) setFailed(true); }
                } finally { if (current.current === requestKey) setOpening(false); }
              }}>
              {opening ? "Opening…" : "Open view-once photo"}
            </button>
            <p className="text-[10px] text-[#6B7280]">One open per account. Screenshots or saving are still possible.</p>
          </>
        )}
      </div>
    );
  }
  if (!url) {
    return <p className="mt-1.5 text-[11px] text-[#6B7280]">Loading attachment…</p>;
  }
  if (mediaType === "image") {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="mt-2 block overflow-hidden rounded-2xl">
        <img src={url} alt="Chat attachment" className="max-h-64 w-full object-cover" loading="lazy" />
      </a>
    );
  }
  if (mediaType === "video") {
    return (
      <video src={url} controls preload="metadata" className="mt-2 max-h-64 w-full rounded-2xl bg-black" />
    );
  }
  return <audio src={url} controls preload="metadata" className="mt-2 w-full" />;
}

const EXTRA_REACTIONS: Array<{ key: ChatReactionKey; emoji: string; label: string }> = [
  { key: "heart", emoji: "❤️", label: "Love" },
  { key: "celebrate", emoji: "🎉", label: "Celebrate" },
];

export function MessageReactionsBar({
  reactions,
  selfSub,
  onReact,
  darkBubble = false,
}: {
  reactions?: Record<string, string[]>;
  selfSub: string;
  onReact: (reaction: ChatReactionKey) => void;
  darkBubble?: boolean;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const upUsers = reactions?.up ?? [];
  const downUsers = reactions?.down ?? [];
  const upActive = upUsers.includes(selfSub);
  const downActive = downUsers.includes(selfSub);

  const chipBase = darkBubble
    ? "bg-white/15 text-white hover:bg-white/25"
    : "bg-white/90 text-[#485565] hover:bg-[#FAF8F5] border border-[#ECEFF3]";
  const activeUp = "bg-[#EAF6F0] text-[#1D7A56] border border-[#1D7A56]/30";
  const activeDown = "bg-[#FCE0CE] text-[#B85C14] border border-[#EE7A44]/40";

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      <button
        type="button"
        aria-label="Thumbs up"
        aria-pressed={upActive}
        onClick={() => onReact("up")}
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold transition ${
          upActive ? activeUp : chipBase
        }`}
      >
        <ThumbsUp className="h-3 w-3" />
        {upUsers.length > 0 && <span>{upUsers.length}</span>}
      </button>
      <button
        type="button"
        aria-label="Thumbs down"
        aria-pressed={downActive}
        onClick={() => onReact("down")}
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold transition ${
          downActive ? activeDown : chipBase
        }`}
      >
        <ThumbsDown className="h-3 w-3" />
        {downUsers.length > 0 && <span>{downUsers.length}</span>}
      </button>
      {EXTRA_REACTIONS.map(({ key, emoji, label }) => {
        const users = reactions?.[key] ?? [];
        const active = users.includes(selfSub);
        if (!moreOpen && users.length === 0) return null;
        return (
          <button
            key={key}
            type="button"
            aria-label={label}
            aria-pressed={active}
            onClick={() => {
              onReact(key);
              setMoreOpen(false);
            }}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold transition ${
              active ? activeUp : chipBase
            }`}
          >
            <span>{emoji}</span>
            {users.length > 0 && <span>{users.length}</span>}
          </button>
        );
      })}
      <button
        type="button"
        aria-label="More reactions"
        onClick={() => setMoreOpen((o) => !o)}
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold transition ${chipBase}`}
      >
        <Plus className="h-3 w-3" />
      </button>
    </div>
  );
}
