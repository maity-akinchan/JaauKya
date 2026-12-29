"use client";

import Link from "next/link";
import { useState } from "react";
import type { CircleConnection } from "@jaaukya/shared";
import { CircleInbox } from "@/components/CircleInbox";
import type { AuthSession } from "@/lib/auth";
import { ChatAvatar } from "./ChatAvatar";
import type { PeopleGroup, SocialRoom } from "./types";

export function CirclePeopleSection({
  session,
  isTraveler,
  activeCircle,
  rooms,
  busy,
  onConnected,
  onStartDirectChat,
  onOpenExistingRoom,
}: {
  session: AuthSession;
  isTraveler: boolean;
  activeCircle: CircleConnection[];
  rooms: SocialRoom[];
  busy: boolean;
  onConnected: (list: CircleConnection[]) => void;
  onStartDirectChat: (contactSub: string) => void;
  onOpenExistingRoom: (roomId: string) => void;
}) {
  const [peopleGroup, setPeopleGroup] = useState<PeopleGroup>("All");

  const visibleCircle = activeCircle.filter((c) =>
    peopleGroup === "All"
      ? true
      : peopleGroup === "Friends"
        ? c.relation === "friend"
        : peopleGroup === "Close friends"
          ? Boolean(c.closeFriend)
          : ["guardian", "parent", "sibling"].includes(c.relation)
  );

  return (
    <div className="space-y-4">
      <div className="rounded-[28px] bg-white p-5 shadow-xs">
        <CircleInbox session={session} onConnected={onConnected} />
      </div>
      <div className="space-y-3 rounded-[28px] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-[#141923]">Your Circle</h2>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "All" as const, count: activeCircle.length },
                { id: "Friends" as const, count: activeCircle.filter((c) => c.relation === "friend").length },
                { id: "Close friends" as const, count: activeCircle.filter((c) => Boolean(c.closeFriend)).length },
                {
                  id: "Family" as const,
                  count: activeCircle.filter((c) => ["guardian", "parent", "sibling"].includes(c.relation)).length,
                },
              ] as const
            ).map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setPeopleGroup(g.id)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                  peopleGroup === g.id ? "bg-[#123f42] text-white" : "bg-[#FAF8F5] text-[#485565] hover:bg-[#EAF4F4]"
                }`}
              >
                {g.id} ({g.count})
              </button>
            ))}
          </div>
        </div>

        {!visibleCircle.length ? (
          <p className="rounded-2xl bg-[#FAF8F5] px-4 py-5 text-center text-xs text-[#6B7280]">
            {peopleGroup === "Family"
              ? "No family reviewers connected yet. Find them by @username above or share an invitation link."
              : "No connections in this group yet."}
          </p>
        ) : (
          <div className="divide-y divide-[#F2EFEA]">
            {visibleCircle.map((c) => {
              const isFamily = ["guardian", "parent", "sibling"].includes(c.relation);
              const canDm = isTraveler && c.relation === "friend" && c.role === "traveler" && Boolean(c.contactSub);
              return (
                <div key={c.connectionId} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <ChatAvatar
                      label={c.displayName}
                      seed={c.contactSub || c.connectionId}
                      kind="direct"
                      avatarUrl={c.avatarUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#141923]">{c.displayName}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold capitalize ${
                            isFamily
                              ? "bg-[#FFF4EA] text-[#B85C14]"
                              : c.closeFriend
                                ? "bg-[#EAF6F0] text-[#1D7A56]"
                                : "bg-[#EAF4F4] text-[#123f42]"
                          }`}
                        >
                          {c.closeFriend ? "★ Close friend" : isFamily ? `Family · ${c.relation}` : c.relation}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {canDm && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const existing = rooms.find((r) => r.kind === "direct" && r.peer === c.contactSub);
                          if (existing) {
                            onOpenExistingRoom(existing.id);
                          } else if (c.contactSub) {
                            onStartDirectChat(c.contactSub);
                          }
                        }}
                        className="rounded-full bg-[#123f42] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-40"
                      >
                        Message
                      </button>
                    )}
                    <Link
                      href="/profile#circle"
                      className="rounded-full bg-[#FAF8F5] px-3 py-1.5 text-xs font-bold text-[#141923] hover:bg-[#FCE0CE]"
                    >
                      Manage
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
