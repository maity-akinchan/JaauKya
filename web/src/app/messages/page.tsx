"use client";

import { useEffect, useMemo, useState } from "react";
import type { CircleConnection, Trip } from "@jaaukya/shared";
import { ArrowLeft, Inbox as InboxIcon, Plus, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AuthGate } from "@/components/AuthGate";
import { ChatAvatar } from "@/components/messages/ChatAvatar";
import { CirclePeopleSection } from "@/components/messages/CirclePeopleSection";
import { ConnectChatsList } from "@/components/messages/ConnectChatsList";
import { InviteRequestsList } from "@/components/messages/InviteRequestsList";
import { NewChatForm } from "@/components/messages/NewChatForm";
import { SafarSaathiDmView } from "@/components/messages/SafarSaathiDmView";
import { SocialRoomView } from "@/components/messages/SocialRoomView";
import {
  MESSAGE_BUTTON_CLASS,
  REQUESTS_VIEW_ID,
  SAFAR_SAATHI_ID,
  TRIP_PREFIX,
  type FilterTab,
  type SocialMessage,
  type SocialRoom,
  type TaggedTrip,
  type UnifiedChatRow,
} from "@/components/messages/types";
import { TripRoom } from "@/components/TripRoom";
import { apiFetch, fetchCircle, fetchInbox, fetchTrips, type InboxProposal } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import type { VoiceLang } from "@/lib/voice-agent";

export default function MessagesPage() {
  return (
    <AuthGate>
      {({ session, profile, signOut }) => (
        <AppShell session={session} profile={profile} onSignOut={signOut}>
          <Inbox
            key={session.sub}
            session={session}
            isTraveler={profile.role === "traveler"}
            language={profile.preferredLanguage}
          />
        </AppShell>
      )}
    </AuthGate>
  );
}

function Inbox({
  session,
  isTraveler,
  language,
}: {
  session: AuthSession;
  isTraveler: boolean;
  language: VoiceLang;
}) {
  const [rooms, setRooms] = useState<SocialRoom[]>([]);
  const [circleContacts, setCircleContacts] = useState<CircleConnection[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [proposals, setProposals] = useState<InboxProposal[]>([]);
  const [selected, select] = useState("");
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [connectSection, setConnectSection] = useState<"chats" | "people">(isTraveler ? "chats" : "people");
  const [searchQuery, setSearchQuery] = useState("");
  const [messages, setMessages] = useState<SocialMessage[]>([]);
  const [typing, setTyping] = useState("");
  const [seen, setSeen] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!isTraveler);
  const [refresh, setRefresh] = useState(0);
  const [taggedTrip, setTaggedTrip] = useState<TaggedTrip | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("saathi") === "1") {
      setConnectSection("chats");
      select(SAFAR_SAATHI_ID);
    }
  }, []);

  const isGuide = selected === SAFAR_SAATHI_ID;
  const isRequests = selected === REQUESTS_VIEW_ID;
  const isTripChat = selected.startsWith(TRIP_PREFIX);
  const selectedTripId = isTripChat ? selected.slice(TRIP_PREFIX.length) : "";
  const activeTripChat = trips.find((t) => t.id === selectedTripId);
  const room = rooms.find((r) => r.id === selected);
  const joined = room?.status === "joined" || room?.status === "owner";
  const showingList = !selected;

  const availableTrips: TaggedTrip[] = useMemo(
    () => [
      ...trips.map((t) => ({
        id: t.id,
        title: t.title || t.destination,
        destination: t.destination,
        dates: t.dates,
      })),
      ...proposals
        .filter((p) => !trips.some((t) => t.id === p.tripId))
        .map((p) => ({
          id: p.tripId,
          title: p.title || p.destination,
          destination: p.destination,
          dates: p.dates,
          versionNumber: p.latestVersion,
        })),
    ],
    [trips, proposals]
  );

  const activeCircle = useMemo(
    () => circleContacts.filter((c) => c.status === "active" && c.contactSub && c.contactSub !== session.sub),
    [circleContacts, session.sub]
  );

  const friends = useMemo(
    () => activeCircle.filter((c) => c.relation === "friend" && c.role === "traveler"),
    [activeCircle]
  );

  const inviteRooms = useMemo(() => rooms.filter((r) => r.kind === "invite"), [rooms]);
  const pendingCount = useMemo(
    () =>
      inviteRooms.reduce((sum, r) => {
        const reqs = r.requests.length;
        const incoming = r.status === "invited" ? 1 : 0;
        return sum + reqs + incoming;
      }, 0),
    [inviteRooms]
  );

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
    void loadTrips();
    void fetchCircle(session)
      .then((contacts) => {
        if (active) setCircleContacts(contacts);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [session, isTraveler, refresh]);

  useEffect(() => {
    if (!isTraveler) {
      setLoaded(true);
      return;
    }
    let active = true;
    let running = false;
    let lastRooms = 0;
    let current: SocialRoom | undefined;
    let typingTimeout: number | undefined;
    async function load() {
      if (running || document.hidden || isGuide || isTripChat) return;
      running = true;
      try {
        if (!current || Date.now() - lastRooms >= 15000) {
          const data: { rooms: SocialRoom[] } = await (await apiFetch(session, "/v1/social")).json();
          if (!active) return;
          setRooms(data.rooms);
          setLoaded(true);
          current = data.rooms.find((r) => r.id === selected);
          lastRooms = Date.now();
          if (selected && selected !== "new" && !isRequests && !current) {
            setMessages([]);
            select("");
            setError("This chat is unavailable.");
            return;
          }
        }
        if (current && ["joined", "owner"].includes(current.status)) {
          const history = await (await apiFetch(session, `/v1/social/${current.id}`)).json();
          if (active) {
            setMessages(history.messages);
            setTyping(history.typing?.join(", ") || "");
            window.clearTimeout(typingTimeout);
            typingTimeout = window.setTimeout(() => setTyping(""), 6500);
            setSeen(history.seen?.join(", ") || "");
          }
        } else if (selected === "new") {
          const contacts = await fetchCircle(session);
          if (active) setCircleContacts(contacts);
        }
      } catch {
        if (active) setError("Couldn’t refresh chats. Try again.");
      } finally {
        running = false;
      }
    }
    void load();
    const timer = window.setInterval(
      load,
      selected === "new" ? 60000 : selected && !isRequests ? 3000 : 15000
    );
    return () => {
      active = false;
      window.clearTimeout(typingTimeout);
      clearInterval(timer);
    };
  }, [session, selected, refresh, isTraveler, isGuide, isTripChat, isRequests]);

  function open(id: string) {
    select(id);
    setMessages([]);
    setSeen("");
    setTyping("");
    setError("");
  }

  async function post(body: { action?: string; text?: string; [key: string]: unknown }) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch(session, "/v1/social" + (room ? `/${room.id}` : ""), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await result.json();
      if (data.message) {
        setSeen("");
        setMessages((prev) => [...prev.filter((m) => m.id !== data.message.id), data.message]);
      }
      if (data.room) {
        setRooms((prev) => [data.room, ...prev.filter((r) => r.id !== data.room.id)]);
        open(data.room.id);
      }
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t send. Try again.");
      return false;
    } finally {
      setBusy(false);
      setRefresh((v) => v + 1);
    }
  }

  async function blockPerson(peer: string) {
    if (
      !window.confirm(
        "Block this person? This removes both Circle entries and stops DMs. Shared groups and trips remain."
      )
    )
      return;
    try {
      await apiFetch(session, "/v1/circle/activity", {
        method: "POST",
        body: JSON.stringify({ action: "block", peer }),
      });
      open("");
      setRooms((list) => list.filter((r) => r.peer !== peer));
      setRefresh((n) => n + 1);
    } catch {
      setError("Couldn’t block this person.");
    }
  }

  const unifiedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list: UnifiedChatRow[] = [];

    if (filterTab === "all" && (!q || "safarsaathi".includes(q) || "trip".includes(q) || "guide".includes(q))) {
      list.push({
        id: SAFAR_SAATHI_ID,
        title: "SafarSaathi",
        subtitle: taggedTrip ? `Active: #${taggedTrip.title}` : "Ask anything · type #trip to tag",
        kind: "guide",
        pinned: true,
        rightLabel: "Pinned",
        avatarSeed: "safarsaathi",
      });
    }

    if (isTraveler) {
      if (filterTab === "all" || filterTab === "trips") {
        trips.forEach((t) => {
          const title = t.title || t.destination;
          const subtitle = `Trip chat · ${t.destination || "Group plan"}`;
          if (q && !`${title} ${subtitle}`.toLowerCase().includes(q)) return;
          list.push({
            id: `${TRIP_PREFIX}${t.id}`,
            title,
            subtitle,
            kind: "trip",
            rightLabel: t.dates || "Trip",
            avatarSeed: t.id,
          });
        });
      }

      rooms.forEach((r) => {
        if (r.kind !== "direct" && r.kind !== "group") return;
        if (filterTab === "direct" && r.kind !== "direct") return;
        if (filterTab === "group" && r.kind !== "group") return;
        if (filterTab === "trips") return;
        const subtitle = r.kind === "group" ? `Group · Started by ${r.ownerName}` : "Direct message";
        if (q && !`${r.title} ${subtitle}`.toLowerCase().includes(q)) return;
        list.push({
          id: r.id,
          title: r.title,
          subtitle,
          kind: r.kind,
          badge: r.requests.length ? String(r.requests.length) : r.unread ? "New" : undefined,
          rightLabel: r.kind === "group" ? "Group" : "DM",
          avatarSeed: r.id,
          avatarUrl: r.avatarUrl,
        });
      });
    }

    return list;
  }, [filterTab, searchQuery, taggedTrip, isTraveler, trips, rooms]);

  return (
    <div className="mx-auto max-w-2xl space-y-3 pb-6 [overflow-wrap:anywhere]">
      <div className="flex items-center gap-2.5">
        {selected && (
          <button
            type="button"
            aria-label="Back to chats"
            disabled={busy}
            onClick={() => open("")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#141923] shadow-xs hover:bg-[#FAF8F5]"
          >
            <ArrowLeft size={18} />
          </button>
        )}
        {isGuide && <ChatAvatar label="SafarSaathi" seed="safarsaathi" kind="guide" size="sm" />}
        {room && (
          <ChatAvatar
            label={room.title}
            seed={room.id}
            kind={room.kind === "invite" ? "invite" : room.kind}
            size="sm"
          />
        )}
        {activeTripChat && (
          <ChatAvatar
            label={activeTripChat.title || activeTripChat.destination}
            seed={activeTripChat.id}
            kind="trip"
            size="sm"
          />
        )}
        <h1 className="min-w-0 flex-1 truncate text-2xl font-extrabold tracking-tight text-[#141923]">
          {isGuide
            ? "SafarSaathi"
            : isRequests
              ? "Requests & Invites"
              : activeTripChat
                ? activeTripChat.title || activeTripChat.destination
                : room?.title || (selected === "new" ? "New chat" : "Connect")}
        </h1>

        {showingList && isTraveler && (
          <>
            <button
              type="button"
              onClick={() => open(REQUESTS_VIEW_ID)}
              className="relative inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]"
            >
              <InboxIcon size={15} className="text-[#EE7A44]" />
              <span>Invites</span>
              {pendingCount > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#EE7A44] px-1.5 text-[10px] font-extrabold text-white">
                  {pendingCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className={MESSAGE_BUTTON_CLASS + " inline-flex items-center gap-1"}
              onClick={() => open("new")}
            >
              <Plus size={15} /> New
            </button>
          </>
        )}
        <span hidden data-conversation={Boolean(joined || isGuide || isTripChat)} />
        {!showingList && (
          <button
            type="button"
            aria-label="Refresh"
            onClick={() => {
              setError("");
              setRefresh((v) => v + 1);
            }}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#6B7280] shadow-xs hover:text-[#141923]"
          >
            <RefreshCw size={16} />
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-2xl bg-[#FCE0CE] px-4 py-3 text-xs font-bold text-[#B85C14]">
          {error}
        </p>
      )}

      {showingList && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1 rounded-full bg-white p-1 shadow-xs">
            <button
              type="button"
              onClick={() => setConnectSection("chats")}
              className={`rounded-full py-2 text-xs font-extrabold transition ${
                connectSection === "chats" ? "bg-[#141923] text-white" : "text-[#6B7280] hover:text-[#141923]"
              }`}
            >
              Chats
            </button>
            <button
              type="button"
              onClick={() => setConnectSection("people")}
              className={`rounded-full py-2 text-xs font-extrabold transition ${
                connectSection === "people" ? "bg-[#141923] text-white" : "text-[#6B7280] hover:text-[#141923]"
              }`}
            >
              Friends &amp; Circle ({activeCircle.length})
            </button>
          </div>

          {connectSection === "people" ? (
            <CirclePeopleSection
              session={session}
              isTraveler={isTraveler}
              activeCircle={activeCircle}
              rooms={rooms}
              busy={busy}
              onConnected={setCircleContacts}
              onOpenExistingRoom={(roomId) => {
                setConnectSection("chats");
                open(roomId);
              }}
              onStartDirectChat={(contactSub) => {
                setConnectSection("chats");
                void post({ kind: "direct", memberSubs: [contactSub], title: "" });
              }}
            />
          ) : (
            <ConnectChatsList
              isTraveler={isTraveler}
              tripsCount={trips.length}
              loaded={loaded}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              filterTab={filterTab}
              setFilterTab={setFilterTab}
              rows={unifiedRows}
              onOpenRow={open}
            />
          )}
        </div>
      )}

      {isRequests && isTraveler && <InviteRequestsList inviteRooms={inviteRooms} onOpenRoom={open} />}

      {activeTripChat && (
        <div className="-mt-2">
          <TripRoom session={session} id={activeTripChat.id} regionCode={activeTripChat.regionCode} />
        </div>
      )}

      {isGuide && (
        <SafarSaathiDmView
          session={session}
          initialLanguage={language}
          availableTrips={availableTrips}
          taggedTrip={taggedTrip}
          setTaggedTrip={setTaggedTrip}
        />
      )}

      {selected === "new" && isTraveler && (
        <NewChatForm
          friends={friends}
          trips={trips}
          busy={busy}
          onCreate={(payload) => post(payload)}
        />
      )}

      {room && (
        <SocialRoomView
          session={session}
          room={room}
          messages={messages}
          setMessages={setMessages}
          typing={typing}
          seen={seen}
          busy={busy}
          onPost={post}
          onBlockPerson={blockPerson}
          onError={setError}
        />
      )}
    </div>
  );
}
