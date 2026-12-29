"use client";

import { Copy, MessageCircle, Pin, Search } from "lucide-react";
import { ContextMenuTrigger } from "@/components/ui/ContextMenu";
import { GestureHint } from "@/components/ui/GestureHint";
import { SwipeActionRow } from "@/components/ui/SwipeActionRow";
import { useToast } from "@/components/ui/ToastProvider";
import { ChatAvatar } from "./ChatAvatar";
import type { FilterTab, UnifiedChatRow } from "./types";

export function ConnectChatsList({
  isTraveler,
  tripsCount,
  loaded,
  searchQuery,
  setSearchQuery,
  filterTab,
  setFilterTab,
  rows,
  onOpenRow,
}: {
  isTraveler: boolean;
  tripsCount: number;
  loaded: boolean;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  filterTab: FilterTab;
  setFilterTab: (tab: FilterTab) => void;
  rows: UnifiedChatRow[];
  onOpenRow: (id: string) => void;
}) {
  const { toast } = useToast();

  return (
    <>
      <div className="relative">
        <Search
          size={16}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#6B7280]"
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search chats, trips, or SafarSaathi"
          className="w-full rounded-full bg-white py-2.5 pl-11 pr-4 text-sm text-[#141923] shadow-xs outline-none placeholder:text-[#6B7280] focus:ring-2 focus:ring-[#EE7A44]/30"
        />
      </div>

      {isTraveler && (
        <div className="flex gap-2 overflow-x-auto pb-0.5">
          {(
            [
              { id: "all", label: "All" },
              { id: "direct", label: "Direct" },
              { id: "group", label: "Groups" },
              { id: "trips", label: `Trips (${tripsCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                filterTab === tab.id
                  ? "bg-[#123f42] text-white"
                  : "bg-white text-[#485565] shadow-xs hover:bg-[#EAF4F4]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {rows.length > 0 && (
        <GestureHint
          storageKey="connect_chat_hint"
          text="Swipe right on any chat to open · Right-click or hold for quick options"
        />
      )}

      <div className="divide-y divide-[#F2EFEA] overflow-hidden rounded-[28px] bg-white shadow-xs">
        {rows.map((row, idx) => (
          <SwipeActionRow
            key={row.id}
            peekHintKey={idx === 1 ? "connect_chat_peek" : undefined}
            leftAction={{
              label: "Open",
              icon: <MessageCircle size={14} />,
              tone: "coral",
              onTrigger: () => onOpenRow(row.id),
            }}
          >
            <ContextMenuTrigger
              title={row.title}
              items={[
                {
                  id: "open",
                  label: "Open conversation",
                  icon: <MessageCircle size={14} />,
                  onSelect: () => onOpenRow(row.id),
                },
                {
                  id: "copy",
                  label: "Copy chat name",
                  icon: <Copy size={14} />,
                  onSelect: () => {
                    void navigator.clipboard?.writeText(row.title).then(() => {
                      toast({ message: `Copied "${row.title}"`, tone: "success" });
                    });
                  },
                },
              ]}
            >
              <button
                type="button"
                onClick={() => onOpenRow(row.id)}
                className="flex w-full items-center gap-3.5 bg-white px-4 py-3.5 text-left transition hover:bg-[#FAF8F5] active:bg-[#F3EFE9]"
              >
                <ChatAvatar label={row.title} seed={row.avatarSeed} kind={row.kind} avatarUrl={row.avatarUrl} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[15px] font-bold text-[#141923]">{row.title}</span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#6B7280]">
                      {row.pinned && <Pin size={12} className="text-[#EE7A44]" />}
                      {row.rightLabel}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="truncate text-xs text-[#6B7280]">{row.subtitle}</span>
                    {row.badge && (
                      <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#EE7A44] px-1.5 text-[10px] font-extrabold text-white">
                        {row.badge}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            </ContextMenuTrigger>
          </SwipeActionRow>
        ))}

        {!loaded && isTraveler && (
          <p className="px-4 py-6 text-center text-sm text-[#6B7280]">Loading chats…</p>
        )}
        {loaded && rows.length === 0 && (
          <div className="px-4 py-10 text-center">
            <MessageCircle className="mx-auto mb-2 text-[#123f42]/50" size={32} />
            <p className="text-sm font-bold text-[#141923]">No matching chats</p>
            <p className="mt-1 text-xs text-[#6B7280]">
              Try another filter or start a new conversation.
            </p>
          </div>
        )}
      </div>
    </>
  );
}
