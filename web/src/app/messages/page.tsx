"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Hash, MessageCircle, Plus, RefreshCw, Send, Sparkles, Ticket, Users, X } from "lucide-react";
import type { CircleConnection, Trip } from "@jaaukya/shared";
import { AuthGate } from "@/components/AuthGate";
import { AppShell } from "@/components/AppShell";
import { apiFetch, askConcern, fetchCircle, fetchInbox, fetchTrips, type InboxProposal } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";

type Kind = "direct" | "group" | "invite";
type Room = {
  id: string; title: string; kind: Kind; status: "joined" | "owner" | "pending" | "invited";
  tripId?: string; slots: number; ownerName: string; requests: { sub: string; name: string }[];
};
type Message = { id: string; authorSub: string; authorName: string; text: string; createdAt: string };
type TaggedTrip = { id: string; title: string; destination: string; versionNumber?: number };
type GuideTurn = { id: string; role: "user" | "assistant"; text: string; showTripPicker?: boolean };

const SAFAR_SAATHI_ID = "__safarsaathi__";
const labels = { direct: "Direct", group: "Group", invite: "Open slots" };
const icons = { direct: MessageCircle, group: Users, invite: Ticket };
const button = "rounded-full bg-[#123f42] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40";
const field = "block w-full rounded-2xl bg-[#F5F5F2] p-3 text-sm";
const panel = "rounded-[28px] bg-white p-5 shadow-xs";

export default function MessagesPage() {
  return (
    <AuthGate>
      {({ session, profile, signOut }) => (
        <AppShell session={session} profile={profile} onSignOut={signOut}>
          <Inbox key={session.sub} session={session} isTraveler={profile.role === "traveler"} />
        </AppShell>
      )}
    </AuthGate>
  );
}

function Inbox({ session, isTraveler }: { session: AuthSession; isTraveler: boolean }) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [friends, setFriends] = useState<CircleConnection[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [proposals, setProposals] = useState<InboxProposal[]>([]);
  const [selected, select] = useState("");
  const [kind, setKind] = useState<Kind>("direct");
  const [people, setPeople] = useState<string[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!isTraveler);
  const [refresh, setRefresh] = useState(0);

  // SafarSaathi 1-on-1 DM state with #trip tagging
  const [taggedTrip, setTaggedTrip] = useState<TaggedTrip | null>(null);
  const [guideDraft, setGuideDraft] = useState("");
  const [guideBusy, setGuideBusy] = useState(false);
  const [guideTurns, setGuideTurns] = useState<GuideTurn[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Namaste! Message me directly anytime. Type #trip to pick a trip you want to talk about.",
    },
  ]);

  const room = rooms.find((r) => r.id === selected);
  const joined = room?.status === "joined" || room?.status === "owner";
  const isGuide = selected === SAFAR_SAATHI_ID;
  const end = useRef<HTMLDivElement>(null);
  const lastId = isGuide ? guideTurns.at(-1)?.id : messages.at(-1)?.id;

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [lastId]);

  const availableTrips: TaggedTrip[] = [
    ...trips.map((t) => ({ id: t.id, title: t.title || t.destination, destination: t.destination })),
    ...proposals
      .filter((p) => !trips.some((t) => t.id === p.tripId))
      .map((p) => ({ id: p.tripId, title: p.title || p.destination, destination: p.destination, versionNumber: p.latestVersion })),
  ];

  useEffect(() => {
    let active = true;
    async function loadTrips() {
      try {
        if (isTraveler) {
          const plans = await fetchTrips(session);
          if (active) setTrips(plans);
        } else {
          const inbox = await fetchInbox(session);
          if (active) setProposals(inbox);
        }
      } catch {
        // Keep selector empty until refresh
      }
    }
    if (isGuide || selected === "new") void loadTrips();
    return () => {
      active = false;
    };
  }, [session, isGuide, selected, isTraveler, refresh]);

  useEffect(() => {
    if (!isTraveler) {
      setLoaded(true);
      return;
    }
    let active = true;
    let running = false;
    async function load() {
      if (running || document.hidden || isGuide) return;
      running = true;
      try {
        const data: { rooms: Room[] } = await (await apiFetch(session, "/v1/social")).json();
        if (!active) return;
        setRooms(data.rooms);
        setLoaded(true);
        const current = data.rooms.find((r) => r.id === selected);
        if (current && ["joined", "owner"].includes(current.status)) {
          const history = await (await apiFetch(session, "/v1/social/" + current.id)).json();
          if (active) setMessages(history.messages);
        } else if (selected === "new") {
          const contacts = await fetchCircle(session);
          if (!active) return;
          setFriends(contacts.filter((c) => c.relation === "friend" && c.contactSub && c.status === "active" && c.role === "traveler"));
        }
      } catch {
        if (active) setError("Couldn’t refresh chats. Try again.");
      } finally {
        running = false;
      }
    }
    void load();
    const timer = window.setInterval(load, selected === "new" ? 60000 : 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [session, selected, refresh, isTraveler, isGuide]);

  function open(id: string) {
    select(id);
    setMessages([]);
    setPeople([]);
    setError("");
  }

  async function post(body: object, form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch(session, "/v1/social" + (room ? "/" + room.id : ""), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await result.json();
      if (data.room) {
        setRooms((prev) => [data.room, ...prev.filter((r) => r.id !== data.room.id)]);
        open(data.room.id);
      }
      form?.reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t send. Try again.");
    } finally {
      setBusy(false);
      setRefresh((v) => v + 1);
    }
  }

  function selectGuideTrip(trip: TaggedTrip) {
    setTaggedTrip(trip);
    setGuideTurns((prev) => [
      ...prev,
      {
        id: `ctx-${Date.now()}`,
        role: "assistant",
        text: `Got it — we're talking about ${trip.title}. What would you like to check or plan?`,
      },
    ]);
  }

  async function sendGuideMessage(rawText: string) {
    const text = rawText.trim();
    if (!text || guideBusy) return;
    setGuideDraft("");
    setError("");

    const userTurn: GuideTurn = { id: `u-${Date.now()}`, role: "user", text };
    const wantsTripPicker = /^#trip\b/i.test(text) || (!taggedTrip && /#trip\b/i.test(text));
    if (wantsTripPicker || !taggedTrip) {
      setGuideTurns((prev) => [
        ...prev,
        userTurn,
        {
          id: `pick-${Date.now()}`,
          role: "assistant",
          text: availableTrips.length
            ? "Which trip would you like to talk about? Pick one below:"
            : "You don't have any trips available yet. Create or open a trip first, then tag #trip here.",
          showTripPicker: availableTrips.length > 0,
        },
      ]);
      return;
    }

    setGuideTurns((prev) => [...prev, userTurn]);
    setGuideBusy(true);
    try {
      const cleaned = text.replace(/#trip\b/gi, "").trim() || text;
      const analysis = await askConcern(session, taggedTrip.id, cleaned, "en-IN", taggedTrip.versionNumber);
      setGuideTurns((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: "assistant", text: analysis.answerSummary },
      ]);
    } catch {
      setGuideTurns((prev) => [
        ...prev,
        { id: `err-${Date.now()}`, role: "assistant", text: "Couldn’t check that trip right now. Please try again." },
      ]);
    } finally {
      setGuideBusy(false);
    }
  }

  const showInlinePicker = isGuide && guideDraft.trim().toLowerCase() === "#trip";

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-6 [overflow-wrap:anywhere]">
      <div className="flex items-center gap-3">
        {selected && (
          <button aria-label="Back to chats" disabled={busy} onClick={() => open("")}>
            <ArrowLeft />
          </button>
        )}
        <h1 className="min-w-0 flex-1 text-2xl font-extrabold tracking-tight">
          {isGuide ? "SafarSaathi" : room?.title || (selected === "new" ? "Start a conversation" : "Chats")}
        </h1>
        <button aria-label="Refresh" onClick={() => { setError(""); setRefresh((v) => v + 1); }}>
          <RefreshCw size={18} />
        </button>
        {!selected && isTraveler && (
          <button className={button} onClick={() => open("new")}>
            <Plus className="inline" size={16} /> New
          </button>
        )}
      </div>

      {error && <p role="alert" className="rounded-xl bg-orange-50 p-3 text-sm">{error}</p>}

      {!selected && (
        <div className={panel}>
          {/* Pinned SafarSaathi DM at the very top of DMs */}
          <button
            type="button"
            onClick={() => open(SAFAR_SAATHI_ID)}
            className="flex w-full items-center gap-3 border-b border-gray-100 pb-4 text-left"
          >
            <span className="rounded-2xl bg-[#FFF4EA] p-3 text-[#EE7A44]">
              <Sparkles size={21} />
            </span>
            <span className="min-w-0 flex-1">
              <strong className="flex items-center gap-2">
                SafarSaathi
                <span className="rounded-full bg-[#EAF4F4] px-2 py-0.5 text-[10px] font-bold text-[#123f42]">
                  Pinned
                </span>
              </strong>
              <small className="block text-gray-500">
                Direct chat · type #trip to tag a trip
              </small>
            </span>
          </button>

          {isTraveler && (
            <>
              {!loaded ? (
                <p className="pt-4 text-sm text-gray-500">Loading…</p>
              ) : !rooms.length ? (
                <div className="py-8 text-center">
                  <MessageCircle className="mx-auto mb-2 text-teal-700" size={32} />
                  <p className="font-bold">Who’s up for a trip?</p>
                  <p className="mt-1 text-sm text-gray-500">Message a friend, start a group or offer a spot.</p>
                </div>
              ) : null}
              {rooms.map((r) => {
                const Icon = icons[r.kind];
                return (
                  <button
                    key={r.id}
                    className="flex w-full items-center gap-3 border-b border-gray-100 py-4 text-left last:border-0"
                    onClick={() => open(r.id)}
                  >
                    <span className="rounded-2xl bg-[#EAF4F4] p-3 text-teal-800">
                      <Icon size={21} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong>{r.title}</strong>
                      <small className="block text-gray-500">
                        {r.kind === "invite" ? r.ownerName + " · " + r.slots + " open · " + r.status : labels[r.kind]}
                      </small>
                    </span>
                    {!!r.requests.length && (
                      <span className="rounded-full bg-orange-100 px-3 py-1 text-xs">{r.requests.length} waiting</span>
                    )}
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* SafarSaathi 1-on-1 DM View with #trip tagging */}
      {isGuide && (
        <section className={panel + " space-y-4"}>
          <div className="flex flex-wrap items-center gap-2">
            {taggedTrip ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF4F4] px-3 py-1 text-xs font-bold text-[#123f42]">
                <Hash size={13} />
                {taggedTrip.title}
                <button
                  type="button"
                  aria-label="Clear tagged trip"
                  onClick={() => setTaggedTrip(null)}
                  className="ml-1 hover:opacity-70"
                >
                  <X size={13} />
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void sendGuideMessage("#trip")}
                className="inline-flex items-center gap-1 rounded-full bg-[#FFF4EA] px-3 py-1 text-xs font-bold text-[#B85C14]"
              >
                <Hash size={13} />
                Tag a trip (#trip)
              </button>
            )}
          </div>

          <div className="max-h-[50dvh] space-y-3 overflow-y-auto" aria-live="polite">
            {guideTurns.map((t) => (
              <div
                key={t.id}
                className={
                  "w-fit max-w-[88%] rounded-2xl px-4 py-3 text-sm " +
                  (t.role === "user" ? "ml-auto bg-[#123f42] text-white" : "bg-[#FAF8F5] text-[#141923]")
                }
              >
                <small className="block font-bold opacity-75">
                  {t.role === "user" ? "You" : "SafarSaathi"}
                </small>
                <p className="whitespace-pre-wrap">{t.text}</p>
                {t.showTripPicker && availableTrips.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {availableTrips.map((trip) => (
                      <button
                        key={trip.id}
                        type="button"
                        onClick={() => selectGuideTrip(trip)}
                        className="rounded-full bg-[#EE7A44] px-3 py-1.5 text-xs font-bold text-white"
                      >
                        #{trip.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {guideBusy && <p className="text-xs font-semibold text-gray-500">Checking plan…</p>}
            <div ref={end} />
          </div>

          {showInlinePicker && availableTrips.length > 0 && (
            <div className="flex flex-wrap gap-2 rounded-2xl bg-[#FAF8F5] p-3">
              <span className="w-full text-xs font-bold text-gray-600">Select a trip to tag:</span>
              {availableTrips.map((trip) => (
                <button
                  key={trip.id}
                  type="button"
                  onClick={() => {
                    setGuideDraft("");
                    selectGuideTrip(trip);
                  }}
                  className="rounded-full bg-[#123f42] px-3 py-1 text-xs font-bold text-white"
                >
                  #{trip.title}
                </button>
              ))}
            </div>
          )}

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void sendGuideMessage(guideDraft);
            }}
          >
            <input
              className={field + " min-w-0"}
              value={guideDraft}
              onChange={(e) => setGuideDraft(e.target.value.slice(0, 600))}
              placeholder={taggedTrip ? `Ask about ${taggedTrip.title}…` : "Type #trip to choose a trip…"}
              disabled={guideBusy}
            />
            <button className={button} disabled={guideBusy || !guideDraft.trim()} aria-label="Send">
              <Send size={18} />
            </button>
          </form>
        </section>
      )}

      {selected === "new" && isTraveler && (
        <form
          className={panel + " space-y-4"}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void post({
              kind,
              memberSubs: people,
              title: form.get("title") || "",
              ...(kind === "invite" ? { tripId: form.get("trip"), slots: Number(form.get("slots")) } : {}),
            });
          }}
        >
          <div className="flex flex-wrap gap-2">
            {(Object.keys(labels) as Kind[]).map((k) => (
              <button
                type="button"
                key={k}
                className={kind === k ? button : "rounded-full bg-gray-100 px-3 py-2 text-sm"}
                onClick={() => { setKind(k); setPeople([]); }}
              >
                {labels[k]}
              </button>
            ))}
          </div>
          {kind !== "direct" && (
            <input
              className={field}
              required
              maxLength={80}
              name="title"
              placeholder={kind === "invite" ? "Invitation title · e.g. Goa in January" : "Group name"}
            />
          )}
          {kind === "invite" && (
            <>
              <select required className={field} name="trip" aria-label="Your trip">
                <option value="">Choose a trip you organize</option>
                {trips.map((t) => (
                  <option key={t.id} value={t.id}>{t.title}</option>
                ))}
              </select>
              <label className="block text-sm font-bold">
                Places available
                <input className={field} name="slots" type="number" min={1} max={20} defaultValue={1} required />
              </label>
              <p className="text-xs text-gray-600">
                Friends see your title and open places. Accepting a request gives them access to the trip and its chat.
              </p>
            </>
          )}
          <p className="text-sm font-bold">Choose friends</p>
          {!friends.length && (
            <Link className="text-sm text-teal-800 underline" href="/profile">
              Add a traveler to your circle
            </Link>
          )}
          {friends.map((f) => (
            <label key={f.connectionId} className="flex gap-3 text-sm">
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
              {f.displayName}
            </label>
          ))}
          <button className={button} disabled={busy || !people.length || people.length > 20}>
            {kind === "invite" ? "Send invitation" : "Start chat"}
          </button>
        </form>
      )}

      {room && (
        <section className={panel + " space-y-4"}>
          {room.kind === "invite" && (
            <div className="space-y-3 rounded-2xl bg-[#FFF4E6] p-4 text-sm">
              <strong>{room.ownerName} · {room.slots} open</strong>
              {room.tripId && (
                <Link href={"/trips/" + encodeURIComponent(room.tripId) + "?mode=preview"} className="ml-3 underline">
                  Open trip
                </Link>
              )}
              {room.status === "invited" && (
                <button className={button + " block"} disabled={busy || !room.slots} onClick={() => post({ action: "request" })}>
                  Ask to join
                </button>
              )}
              {room.status === "pending" && <p>Waiting for the organizer</p>}
              {room.requests.map((r) => (
                <div key={r.sub} className="flex flex-wrap items-center gap-2">
                  <span className="flex-1">{r.name}</span>
                  <button className={button} disabled={busy || !room.slots} onClick={() => post({ action: "accept", sub: r.sub })}>
                    Accept
                  </button>
                  <button disabled={busy} onClick={() => post({ action: "decline", sub: r.sub })}>
                    Decline
                  </button>
                </div>
              ))}
            </div>
          )}
          {joined && (
            <>
              <div className="max-h-[48dvh] space-y-3 overflow-y-auto" aria-live="polite">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={
                      "w-fit max-w-[86%] rounded-2xl px-4 py-3 text-sm " +
                      (m.authorSub === session.sub ? "ml-auto bg-[#123f42] text-white" : "bg-[#EAF4F4]")
                    }
                  >
                    <small className="block font-bold opacity-80">
                      {m.authorName} · {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </small>
                    <p className="whitespace-pre-wrap">{m.text}</p>
                  </div>
                ))}
                <div ref={end} />
              </div>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = String(new FormData(e.currentTarget).get("text")).trim();
                  if (text) void post({ action: "message", text }, e.currentTarget);
                }}
              >
                <input className={field + " min-w-0"} name="text" placeholder="Message…" required maxLength={1000} disabled={busy} />
                <button className={button} disabled={busy} aria-label="Send">
                  <Send size={18} />
                </button>
              </form>
            </>
          )}
        </section>
      )}
    </div>
  );
}
