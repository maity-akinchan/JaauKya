"use client";

import { Inbox as InboxIcon } from "lucide-react";
import { ChatAvatar } from "./ChatAvatar";
import type { SocialRoom } from "./types";

export function InviteRequestsList({
  inviteRooms,
  onOpenRoom,
}: {
  inviteRooms: SocialRoom[];
  onOpenRoom: (id: string) => void;
}) {
  return (
    <div className="divide-y divide-[#F2EFEA] overflow-hidden rounded-[28px] bg-white shadow-xs">
      {inviteRooms.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <InboxIcon className="mx-auto mb-2 text-[#123f42]/50" size={32} />
          <p className="text-sm font-bold text-[#141923]">No requests or invites yet</p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Trip slot invitations and friend join requests will show up here.
          </p>
        </div>
      ) : (
        inviteRooms.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => onOpenRoom(r.id)}
            className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition hover:bg-[#FAF8F5]"
          >
            <ChatAvatar label={r.title} seed={r.id} kind="invite" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[15px] font-bold text-[#141923]">{r.title}</span>
                <span className="shrink-0 text-[11px] font-semibold capitalize text-[#6B7280]">{r.status}</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <span className="truncate text-xs text-[#6B7280]">
                  {r.ownerName} · {r.slots} open
                </span>
                {(r.unread || r.requests.length > 0 || r.status === "invited") && (
                  <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#EE7A44] px-1.5 text-[10px] font-extrabold text-white">
                    {r.requests.length > 0 ? r.requests.length : "New"}
                  </span>
                )}
              </div>
            </div>
          </button>
        ))
      )}
    </div>
  );
}
