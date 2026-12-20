import { z } from "zod";

export const CHAT_TAG_SUGGESTIONS = [
  "Stay",
  "Travel",
  "Food",
  "Budget",
  "Dates",
  "Place",
  "Booking",
  "Safety",
  "PlanB",
] as const;

export const CHAT_REACTION_KEYS = ["up", "down", "heart", "celebrate"] as const;
export const ChatReactionKeySchema = z.enum(CHAT_REACTION_KEYS);
export type ChatReactionKey = z.infer<typeof ChatReactionKeySchema>;

export const ChatReactionsSchema = z.record(z.string(), z.array(z.string()));
export type ChatReactions = Partial<Record<ChatReactionKey, string[]>>;

export const ReactMessageRequestSchema = z.object({
  reaction: ChatReactionKeySchema,
}).strict();

export const CHAT_TIPS = [
  "Tip: Type # to add tags like #Stay, #Travel, #Food, or your own custom tag.",
  "Tip: Tap + to drop a poll, stay, route, expense split, map location, or attachment.",
  "Tip: Hold or tap the mic to send a voice note straight to the chat.",
  "Tip: Paste a YouTube or Google Maps link to show a rich preview card.",
  "Tip: Mention @SafarSaathi in a trip chat to ask the guide a grounded question.",
  "Tip: Tap 👍 or 👎 on any message to quickly align with the group.",
] as const;

export function nextChatTipIndex(previousIndex: number): number {
  const next = Number.isFinite(previousIndex) ? previousIndex + 1 : 0;
  return ((next % CHAT_TIPS.length) + CHAT_TIPS.length) % CHAT_TIPS.length;
}

/**
 * Extracts unique #tag names from chat text (alphanumeric, "_" or "-", max 24 chars).
 */
export function extractChatTags(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const pattern = /(^|\s)#([A-Za-z][A-Za-z0-9_-]{0,23})/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const tag = match[2];
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      found.push(tag);
    }
    if (found.length >= 8) break;
  }
  return found;
}

/**
 * Returns the active #query token only while the user is actively typing a hashtag
 * at the end of the draft, or null when no tag autocomplete should be shown.
 */
export function activeHashQuery(draft: string): string | null {
  const match = /(?:^|\s)#([A-Za-z0-9_-]{0,24})$/.exec(draft);
  return match ? match[1] : null;
}

export interface EmbeddedLink {
  kind: "youtube" | "map" | "link";
  url: string;
  label: string;
  videoId?: string;
  thumbnailUrl?: string;
}

function extractYouTubeId(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "youtu.be") {
    const id = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
    return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "m.youtube.com") {
    if (parsed.pathname === "/watch") {
      const id = parsed.searchParams.get("v") ?? "";
      return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
    }
    const shortsMatch = /^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,20})/.exec(parsed.pathname);
    return shortsMatch ? shortsMatch[1] : null;
  }
  return null;
}

function isMapHost(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "maps.app.goo.gl" || host === "maps.google.com" || host === "openstreetmap.org") {
    return true;
  }
  if ((host === "google.com" || host === "google.co.in") && parsed.pathname.startsWith("/maps")) {
    return true;
  }
  return host === "goo.gl" && parsed.pathname.startsWith("/maps");
}

/**
 * Parses safe HTTPS URLs from chat text into structured preview cards
 * (YouTube videos, map locations, and clean external links).
 */
export function parseEmbeddedLinks(text: string): EmbeddedLink[] {
  const urlMatches = text.match(/https:\/\/[^\s<>()]+/gi) ?? [];
  const seen = new Set<string>();
  const links: EmbeddedLink[] = [];

  for (const raw of urlMatches) {
    const cleaned = raw.replace(/[.,!?;:'"]+$/, "");
    if (seen.has(cleaned)) continue;
    let parsed: URL;
    try {
      parsed = new URL(cleaned);
    } catch {
      continue;
    }
    if (parsed.protocol !== "https:") continue;
    seen.add(cleaned);

    const videoId = extractYouTubeId(parsed);
    if (videoId) {
      links.push({
        kind: "youtube",
        url: cleaned,
        label: "YouTube video",
        videoId,
        thumbnailUrl: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
      });
    } else if (isMapHost(parsed)) {
      const q = parsed.searchParams.get("q") || parsed.searchParams.get("query") || "";
      links.push({
        kind: "map",
        url: cleaned,
        label: q ? q.slice(0, 60) : "Map location",
      });
    } else {
      links.push({
        kind: "link",
        url: cleaned,
        label: parsed.hostname.replace(/^www\./, ""),
      });
    }
    if (links.length >= 3) break;
  }
  return links;
}

/**
 * Toggles a user's reaction on a message. Thumbs up and thumbs down are mutually exclusive
 * so a user cannot simultaneously upvote and downvote the same message.
 */
export function applyReactionToggle(
  existing: Record<string, string[]> | undefined,
  reaction: ChatReactionKey,
  userSub: string
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [k, users] of Object.entries(existing ?? {})) {
    next[k] = [...users];
  }
  const current = next[reaction] ?? [];
  const already = current.includes(userSub);
  if (already) {
    next[reaction] = current.filter((u) => u !== userSub);
  } else {
    if (reaction === "up" && next.down) {
      next.down = next.down.filter((u) => u !== userSub);
    } else if (reaction === "down" && next.up) {
      next.up = next.up.filter((u) => u !== userSub);
    }
    next[reaction] = [...current, userSub];
  }
  for (const k of Object.keys(next)) {
    if (next[k].length === 0) delete next[k];
  }
  return next;
}
