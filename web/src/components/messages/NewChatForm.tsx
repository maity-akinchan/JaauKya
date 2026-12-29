"use client";

import Link from "next/link";
import { useState } from "react";
import type { CircleConnection, Trip } from "@jaaukya/shared";
import { ChatAvatar } from "./ChatAvatar";
import {
  MESSAGE_BUTTON_CLASS,
  MESSAGE_FIELD_CLASS,
  MESSAGE_PANEL_CLASS,
  ROOM_KIND_LABELS,
  type RoomKind,
} from "./types";

export function NewChatForm({
  friends,
  trips,
  busy,
  onCreate,
}: {
  friends: CircleConnection[];
  trips: Trip[];
  busy: boolean;
  onCreate: (payload: {
    kind: RoomKind;
    memberSubs: string[];
    title: FormDataEntryValue | "";
    tripId?: FormDataEntryValue | null;
    slots?: number;
  }) => Promise<boolean>;
}) {
  const [kind, setKind] = useState<RoomKind>("direct");
  const [people, setPeople] = useState<string[]>([]);

  return (
    <form
      className={MESSAGE_PANEL_CLASS + " space-y-4"}
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        void onCreate({
          kind,
          memberSubs: people,
          title: form.get("title") || "",
          ...(kind === "invite" ? { tripId: form.get("trip"), slots: Number(form.get("slots")) } : {}),
        });
      }}
    >
      <div className="flex flex-wrap gap-2">
        {(Object.keys(ROOM_KIND_LABELS) as RoomKind[]).map((k) => (
          <button
            type="button"
            key={k}
            className={
              kind === k
                ? MESSAGE_BUTTON_CLASS
                : "rounded-full bg-[#F5F5F2] px-4 py-2 text-xs font-bold text-[#485565]"
            }
            onClick={() => {
              setKind(k);
              setPeople([]);
            }}
          >
            {ROOM_KIND_LABELS[k]}
          </button>
        ))}
      </div>
      {kind !== "direct" && (
        <input
          className={MESSAGE_FIELD_CLASS}
          required
          maxLength={80}
          name="title"
          placeholder={kind === "invite" ? "Invitation title · e.g. Goa in January" : "Group name"}
        />
      )}
      {kind === "invite" && (
        <>
          <select required className={MESSAGE_FIELD_CLASS} name="trip" aria-label="Your trip">
            <option value="">Choose a trip you organize</option>
            {trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <label className="block text-sm font-bold">
            Places available
            <input
              className={MESSAGE_FIELD_CLASS}
              name="slots"
              type="number"
              min={1}
              max={20}
              defaultValue={1}
              required
            />
          </label>
          <p className="text-xs text-[#6B7280]">
            Friends see your title and open places. Accepting a request gives them access to the trip and its chat.
          </p>
        </>
      )}
      <p className="text-sm font-bold">Choose friends</p>
      {!friends.length && (
        <Link className="text-sm text-[#123f42] underline" href="/profile">
          Add a traveler to your circle
        </Link>
      )}
      <div className="divide-y divide-[#F2EFEA]">
        {friends.map((f) => (
          <label key={f.connectionId} className="flex cursor-pointer items-center gap-3 py-2.5 text-sm">
            <input
              type={kind === "direct" ? "radio" : "checkbox"}
              checked={people.includes(f.contactSub!)}
              onChange={(e) =>
                setPeople(
                  kind === "direct"
                    ? [f.contactSub!]
                    : e.target.checked
                      ? [...people, f.contactSub!]
                      : people.filter((s) => s !== f.contactSub)
                )
              }
            />
            <ChatAvatar label={f.displayName} seed={f.contactSub!} kind="direct" size="sm" />
            <span className="font-semibold text-[#141923]">{f.displayName}</span>
          </label>
        ))}
      </div>
      <button className={MESSAGE_BUTTON_CLASS} disabled={busy || !people.length || people.length > 20}>
        {kind === "invite" ? "Send invitation" : "Start chat"}
      </button>
    </form>
  );
}
