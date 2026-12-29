import type { ConcernAnalysis } from "@jaaukya/shared";
import type { ChatMediaKind } from "@/lib/api";

export type RoomKind = "direct" | "group" | "invite";
export type FilterTab = "all" | "direct" | "group" | "trips";
export type PeopleGroup = "All" | "Friends" | "Close friends" | "Family";

export interface SocialRoom {
  peer?: string;
  avatarUrl?: string;
  unread?: boolean;
  id: string;
  title: string;
  kind: RoomKind;
  status: "joined" | "owner" | "pending" | "invited";
  tripId?: string;
  slots: number;
  ownerName: string;
  requests: { sub: string; name: string }[];
}

export interface SocialMessage {
  id: string;
  authorSub: string;
  authorName: string;
  text: string;
  createdAt: string;
  tags?: string[];
  mediaId?: string;
  mediaType?: ChatMediaKind;
  viewOnce?: boolean;
  viewedBy?: string[];
  reactions?: Record<string, string[]>;
}

export interface TaggedTrip {
  id: string;
  title: string;
  destination: string;
  dates?: string;
  versionNumber?: number;
}

export interface GuideTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  showTripPicker?: boolean;
  analysis?: ConcernAnalysis;
}

export interface UnifiedChatRow {
  id: string;
  title: string;
  subtitle: string;
  kind: "guide" | "direct" | "group" | "trip";
  badge?: string;
  pinned?: boolean;
  rightLabel?: string;
  avatarSeed: string;
  avatarUrl?: string;
}

export const SAFAR_SAATHI_ID = "__safarsaathi__";
export const REQUESTS_VIEW_ID = "__requests__";
export const TRIP_PREFIX = "__trip__:";

export const ROOM_KIND_LABELS: Record<RoomKind, string> = {
  direct: "Direct",
  group: "Group",
  invite: "Open slots",
};

export const CHAT_THEME_COLORS: Record<string, string> = {
  Mint: "#123f42",
  Apricot: "#924727",
  Lavender: "#564485",
  Sky: "#155586",
};

export const MESSAGE_BUTTON_CLASS =
  "rounded-full bg-[#123f42] px-4 py-2 text-xs font-bold text-white disabled:opacity-40";
export const MESSAGE_FIELD_CLASS =
  "block w-full rounded-2xl bg-[#F5F5F2] p-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]/40";
export const MESSAGE_PANEL_CLASS = "rounded-[28px] bg-white p-5 shadow-xs";
