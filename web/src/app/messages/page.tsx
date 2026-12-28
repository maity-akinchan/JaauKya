"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Compass,
  Copy,
  Hash,
  Inbox as InboxIcon,
  MessageCircle,
  Mic,
  Paperclip,
  PhoneCall,
  PhoneOff,
  Pin,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  Ticket,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { ContextMenuTrigger } from "@/components/ui/ContextMenu";
import { DropZone } from "@/components/ui/DropZone";
import { GestureHint } from "@/components/ui/GestureHint";
import { SwipeActionRow } from "@/components/ui/SwipeActionRow";
import { useToast } from "@/components/ui/ToastProvider";
import { Tooltip } from "@/components/ui/Tooltip";
import {
  extractChatTags,
  matchTripsFromUtterance,
  type ChatReactionKey,
  type CircleConnection,
  type ConcernAnalysis,
  type Trip,
} from "@jaaukya/shared";
import { AuthGate } from "@/components/AuthGate";
import { AppShell } from "@/components/AppShell";
import { CircleInbox } from "@/components/CircleInbox";
import { SaathiAnalysisCard } from "@/components/SaathiAnalysisCard";
import { VoiceConversationBanner } from "@/components/VoiceConversationBanner";
import {
  ChatMediaPreview,
  EmbeddedLinksPreview,
  MessageReactionsBar,
  MessageTagsRow,
  TagAutocompleteStrip,
  useRotatingChatTip,
} from "@/components/ChatRichParts";
import { TripRoom } from "@/components/TripRoom";
import {
  apiFetch,
  askConcern,
  fetchCircle,
  fetchInbox,
  fetchTrips,
  uploadChatAttachment,
  type ChatMediaKind,
  type InboxProposal,
} from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { LiveVoice } from "@/components/LiveVoice";
import { useHandsFreeVoiceAgent, type VoiceLang } from "@/lib/voice-agent";

type Kind = "direct" | "group" | "invite";
type FilterTab = "all" | "direct" | "group" | "trips";
type Room = {
  peer?: string;
  avatarUrl?: string;
  unread?: boolean;
  id: string;
  title: string;
  kind: Kind;
  status: "joined" | "owner" | "pending" | "invited";
  tripId?: string;
  slots: number;
  ownerName: string;
  requests: { sub: string; name: string }[];
};
type Message = {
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
};
type TaggedTrip = { id: string; title: string; destination: string; dates?: string; versionNumber?: number };
type GuideTurn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  showTripPicker?: boolean;
  analysis?: ConcernAnalysis;
};

const GUIDE_LANGUAGES: Array<{ code: VoiceLang; label: string }> = [
  { code: "en-IN", label: "English" },
  { code: "hi-IN", label: "हिन्दी" },
  { code: "bn-IN", label: "বাংলা" },
  { code: "hinglish", label: "Hinglish" },
];

const SAFAR_SAATHI_ID = "__safarsaathi__";
const REQUESTS_VIEW_ID = "__requests__";
const TRIP_PREFIX = "__trip__:";

const AVATAR_PALETTES = [
  "bg-[#DCEBE9] text-[#123f42]",
  "bg-[#FCE0CE] text-[#A54820]",
  "bg-[#E3E7F7] text-[#2D3B7A]",
  "bg-[#F9E7BE] text-[#7A5610]",
  "bg-[#E6F2E8] text-[#1F5E3B]",
  "bg-[#F3DFEA] text-[#7B2854]",
  "bg-[#DFECF7] text-[#1E4F73]",
  "bg-[#ECE5F6] text-[#4C2F78]",
];

function avatarClassFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "•";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function ChatAvatar({
  label,
  seed,
  kind,
  avatarUrl,
  size = "md",
}: {
  label: string;
  seed: string;
  kind: "guide" | "direct" | "group" | "trip" | "invite";
  avatarUrl?: string;
  size?: "sm" | "md";
}) {
  const dims = size === "sm" ? "h-10 w-10 text-xs" : "h-12 w-12 text-sm";
  if (kind === "guide") {
    return (
      <span
        className={`relative flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#EE7A44] to-[#C84E1B] text-white shadow-xs ${dims}`}
      >
        <Sparkles className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      </span>
    );
  }
  if (kind === "direct" && avatarUrl?.startsWith("https://")) {
    return (
      <img
        src={avatarUrl}
        alt={label}
        className={`shrink-0 rounded-full object-cover shadow-xs ${dims}`}
      />
    );
  }
  const palette = avatarClassFor(seed);
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center rounded-full font-extrabold ${palette} ${dims}`}
    >
      {kind === "group" ? (
        <Users className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      ) : kind === "trip" ? (
        <Compass className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      ) : kind === "invite" ? (
        <Ticket className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      ) : (
        <span>{initialsFor(label)}</span>
      )}
    </span>
  );
}

const labels = { direct: "Direct", group: "Group", invite: "Open slots" };
const button = "rounded-full bg-[#123f42] px-4 py-2 text-xs font-bold text-white disabled:opacity-40";
const field = "block w-full rounded-2xl bg-[#F5F5F2] p-3 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]/40";
const panel = "rounded-[28px] bg-white p-5 shadow-xs";

export default function MessagesPage() {
  return (
    <AuthGate>
      {({ session, profile, signOut }) => (
        <AppShell session={session} profile={profile} onSignOut={signOut}>
          <Inbox key={session.sub} session={session} isTraveler={profile.role === "traveler"} language={profile.preferredLanguage} />
        </AppShell>
      )}
    </AuthGate>
  );
}

function Inbox({ session, isTraveler, language }: { session: AuthSession; isTraveler: boolean; language: VoiceLang }) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [circleContacts, setCircleContacts] = useState<CircleConnection[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [proposals, setProposals] = useState<InboxProposal[]>([]);
  const [selected, select] = useState("");
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [connectSection, setConnectSection] = useState<"chats" | "people">(isTraveler ? "chats" : "people");
  const [peopleGroup, setPeopleGroup] = useState<"All" | "Friends" | "Close friends" | "Family">("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [kind, setKind] = useState<Kind>("direct");
  const [people, setPeople] = useState<string[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [typing,setTyping] = useState("");
  const [seen,setSeen] = useState("");
  const [signals,setSignals] = useState(true);
  const [tone,setTone] = useState("Mint");
  const colors:Record<string,string>={Mint:"#123f42",Apricot:"#924727",Lavender:"#564485",Sky:"#155586"};
  const key = "jk-chat-"+session.sub+"-"+selected;
  const lastPulse = useRef(0);
  const [dmDraft, setDmDraft] = useState("");
  const [dmUploading, setDmUploading] = useState(false);
  const [dmViewOnce, setDmViewOnce] = useState(false);
  const [dmRecording, setDmRecording] = useState(false);
  const dmFileInputRef = useRef<HTMLInputElement>(null);
  const dmRecorderRef = useRef<MediaRecorder | null>(null);
  const dmChunksRef = useRef<Blob[]>([]);
  const chatTip = useRotatingChatTip(selected || "inbox");
  const { toast } = useToast();

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("saathi") === "1") {
      setConnectSection("chats");
      select(SAFAR_SAATHI_ID);
    }
  }, []);
  const dmExistingTags = useMemo(() => {
    const all = new Set<string>();
    for (const m of messages) {
      for (const t of m.tags ?? extractChatTags(m.text)) all.add(t);
    }
    return [...all];
  }, [messages]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!isTraveler);
  const [refresh, setRefresh] = useState(0);

  // SafarSaathi 1-on-1 full-duplex voice & chat DM state with hands-free trip querying
  const [taggedTrip, setTaggedTrip] = useState<TaggedTrip | null>(null);
  const [guideLang, setGuideLang] = useState<VoiceLang>(language);
  const pendingTripQuestion = useRef("");
  const [guideDraft, setGuideDraft] = useState("");
  const [guideBusy, setGuideBusy] = useState(false);
  const [tripSearch, setTripSearch] = useState("");
  const [guideNotice, setGuideNotice] = useState("");
  const [guideTurns, setGuideTurns] = useState<GuideTurn[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Namaste! Ask me directly in voice or text. Say a trip name like “check my Manali trip” or tap Live voice for hands-free chat.",
    },
  ]);
  const guideAbortRef = useRef<AbortController | null>(null);
  const sendGuideRef = useRef<(raw: string) => Promise<void>>(async () => {});

  const isGuide = selected === SAFAR_SAATHI_ID;
  const isRequests = selected === REQUESTS_VIEW_ID;
  const isTripChat = selected.startsWith(TRIP_PREFIX);
  const selectedTripId = isTripChat ? selected.slice(TRIP_PREFIX.length) : "";
  const activeTripChat = trips.find((t) => t.id === selectedTripId);
  const room = rooms.find((r) => r.id === selected);
  const joined = room?.status === "joined" || room?.status === "owner";
  const showingList = !selected;

  const end = useRef<HTMLDivElement>(null);
  const latest = messages.at(-1);
  useEffect(()=>{
    setSeen("");setTyping("");lastPulse.current=0;
    try {
      setTone(localStorage.getItem(key+"-tone")||"Mint");
      setSignals(localStorage.getItem(key+"-signals")!=="off");
    } catch {setTone("Mint");setSignals(false)}
  },[key]);
  useEffect(()=>{
    if(!joined || !latest || !signals || latest.authorSub===session.sub || !end.current) return;
    let sent=false;
    const marker=end.current;
    function acknowledge(){
      if(sent || document.hidden || !document.hasFocus())return;
      const rect=marker.getBoundingClientRect();
      const box=marker.parentElement?.getBoundingClientRect();
      if(!box || rect.top>Math.min(box.bottom+1,window.innerHeight) || rect.top<Math.max(0,box.top))return;
      sent=true;
      void apiFetch(session,"/v1/social/"+selected,{method:"POST",body:JSON.stringify({action:"seen",messageId:latest?.id})}).catch(()=>{sent=false});
    }
    const observer=new IntersectionObserver(acknowledge);
    observer.observe(marker);
    window.addEventListener("focus",acknowledge);
    return ()=>{observer.disconnect();window.removeEventListener("focus",acknowledge)};
  },[selected,latest?.id,joined,signals,session]);
  function typeMessage(value:string){
    setDmDraft(value.slice(0,1000));
    if(!signals || !joined || (value.trim() && Date.now()-lastPulse.current<3000)) return;
    lastPulse.current=Date.now();
    void apiFetch(session,"/v1/social/"+selected,{method:"POST",body:JSON.stringify({action:"typing",active:!!value.trim()})}).catch(()=>{});
  }
  async function blockPerson(peer:string){
    if(!window.confirm("Block this person? This removes both Circle entries and stops DMs. Shared groups and trips remain."))return;
    try {
      await apiFetch(session,"/v1/circle/activity",{method:"POST",body:JSON.stringify({action:"block",peer})});
      open("");setRooms(list=>list.filter(r=>r.peer!==peer));setRefresh(n=>n+1);
    }catch{setError("Couldn’t block this person.")}
  }
  const lastId = isGuide ? guideTurns.at(-1)?.id : messages.at(-1)?.id;

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [lastId]);

  const availableTrips: TaggedTrip[] = useMemo(
    () => [
      ...trips.map((t) => ({ id: t.id, title: t.title || t.destination, destination: t.destination, dates: t.dates })),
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

  const matchingTrips = availableTrips.filter(t =>
    `${t.title} ${t.destination}`.toLowerCase().includes(tripSearch.trim().toLowerCase()));

  // Count pending requests & incoming invites for the top-right badge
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
      .catch(() => {
        // Circle tab retries on user action
      });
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
    let current: Room | undefined;
    let typingTimeout: number | undefined;
    async function load() {
      if (running || document.hidden || isGuide || isTripChat) return;
      running = true;
      try {
        if (!current || Date.now() - lastRooms >= 15000) {
          const data: { rooms: Room[] } = await (await apiFetch(session, "/v1/social")).json();
          if (!active) return;
          setRooms(data.rooms);
          setLoaded(true);
          current = data.rooms.find((r) => r.id === selected);
          lastRooms = Date.now();
          if(selected && selected !== "new" && !isRequests && !current) {
            setMessages([]); select(""); setError("This chat is unavailable."); return;
          }
        }
        if (current && ["joined", "owner"].includes(current.status)) {
          const history = await (await apiFetch(session, "/v1/social/" + current.id)).json();
          if (active) {
            setMessages(history.messages);
            setTyping(history.typing?.join(", ")||"");
            window.clearTimeout(typingTimeout);
            typingTimeout = window.setTimeout(()=>setTyping(""),6500);
            setSeen(history.seen?.join(", ")||"");
          }
        } else if (selected === "new") {
          const contacts = await fetchCircle(session);
          if (!active) return;
          setCircleContacts(contacts);
        }
      } catch {
        if (active) setError("Couldn’t refresh chats. Try again.");
      } finally {
        running = false;
      }
    }
    void load();
    const timer = window.setInterval(load, selected === "new" ? 60000 : selected && !isRequests ? 3000 : 15000);
    return () => {
      active = false;
      window.clearTimeout(typingTimeout);
      clearInterval(timer);
    };
  }, [session, selected, refresh, isTraveler, isGuide, isTripChat]);

  const cancelGuideRequest = useCallback(() => {
    if (guideAbortRef.current) {
      guideAbortRef.current.abort();
      guideAbortRef.current = null;
    }
    setGuideBusy(false);
  }, []);

  const guideVoice = useHandsFreeVoiceAgent({
    session,
    language: guideLang,
    onFinalUtterance: (spoken) => void sendGuideRef.current(spoken),
    onInterimTranscript: (interim) => setGuideDraft(interim),
    onInterrupt: cancelGuideRequest,
    onNotice: setGuideNotice,
  });

  function open(id: string) {
    if (id !== SAFAR_SAATHI_ID) guideVoice.interruptNow(false);
    select(id);
    setMessages([]);
    setDmDraft("");
    setPeople([]);
    setError("");
    setGuideNotice("");
  }

  async function post(body: { action?: string; text?: string; [key: string]: unknown }, form?: HTMLFormElement) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch(session, "/v1/social" + (room ? "/" + room.id : ""), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await result.json();
      if (data.message) {
        setSeen("");
        setMessages(prev => [...prev.filter(m => m.id !== data.message.id), data.message]);
      }
      if (body.action === "message" && body.text) setDmDraft(current => current.trim() === body.text ? "" : current);
      if (data.room) {
        setRooms((prev) => [data.room, ...prev.filter((r) => r.id !== data.room.id)]);
        open(data.room.id);
      }
      form?.reset();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t send. Try again.");
      return false;
    } finally {
      setBusy(false);
      setRefresh((v) => v + 1);
    }
  }

  function selectGuideTrip(trip: TaggedTrip, announce = true) {
    setTaggedTrip(trip);
    if (announce && pendingTripQuestion.current) {
      setGuideDraft(pendingTripQuestion.current);
      pendingTripQuestion.current = "";
      return;
    }
    if (announce) {
      const reply = `Got it — we're talking about ${trip.title}. What would you like to check?`;
      setGuideTurns((prev) => [...prev, { id: `ctx-${Date.now()}`, role: "assistant", text: reply }]);
      guideVoice.speak(reply, guideLang);
    }
  }

  const sendGuideMessage = useCallback(async (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
    cancelGuideRequest();
    setGuideDraft("");
    setError("");
    setGuideNotice("");

    const userTurn: GuideTurn = { id: `u-${Date.now()}`, role: "user", text };
    const matched = matchTripsFromUtterance(text, availableTrips, taggedTrip?.id);

    let activeTrip = taggedTrip;
    let questionToAsk = text.replace(/#trip\b/gi, "").trim() || text;

    if (matched.intent === "list_trips") {
      const names = availableTrips.slice(0, 4).map((t) => t.title).join(", ");
      const reply = availableTrips.length
        ? `You have ${availableTrips.length} trip${availableTrips.length === 1 ? "" : "s"}: ${names}. Which one would you like to talk about?`
        : "You don't have any trips available yet. Create or open a trip first, then ask me here.";
      setGuideTurns((prev) => [
        ...prev,
        userTurn,
        { id: `pick-${Date.now()}`, role: "assistant", text: reply, showTripPicker: availableTrips.length > 0 },
      ]);
      guideVoice.speak(reply, guideLang);
      return;
    }

    if (matched.intent === "ambiguous") {
      const names = matched.matches.map((t) => t.title).join(" or ");
      const reply = `I found more than one match: ${names}. Which trip did you mean?`;
      setGuideTurns((prev) => [
        ...prev,
        userTurn,
        { id: `amb-${Date.now()}`, role: "assistant", text: reply, showTripPicker: true },
      ]);
      guideVoice.speak(reply, guideLang);
      return;
    }

    if (matched.intent === "select_trip") {
      activeTrip = matched.trip;
      setTaggedTrip(matched.trip);
      if (!matched.question) {
        const reply = `Switched to ${matched.trip.title}. What would you like to check or plan?`;
        setGuideTurns((prev) => [...prev, userTurn, { id: `ctx-${Date.now()}`, role: "assistant", text: reply }]);
        guideVoice.speak(reply, guideLang);
        return;
      }
      questionToAsk = matched.question;
    }

    if (!activeTrip) {
      pendingTripQuestion.current = questionToAsk;
      const names = availableTrips.slice(0, 3).map((t) => t.title).join(", ");
      const reply = availableTrips.length
        ? `Which trip should I check? You can say or tap ${names}.`
        : "You don't have any trips available yet. Create or open a trip first, then ask me here.";
      setGuideTurns((prev) => [
        ...prev,
        userTurn,
        { id: `pick-${Date.now()}`, role: "assistant", text: reply, showTripPicker: availableTrips.length > 0 },
      ]);
      guideVoice.speak(reply, guideLang);
      return;
    }

    setGuideTurns((prev) => [...prev, userTurn]);
    setGuideBusy(true);
    const controller = new AbortController();
    guideAbortRef.current = controller;
    try {
      const analysis = await askConcern(
        session,
        activeTrip.id,
        questionToAsk,
        guideLang,
        activeTrip.versionNumber,
        { signal: controller.signal, allowTripEdits: activeTrip.versionNumber === undefined }
      );
      if (controller.signal.aborted) return;
      const prefix = matched.intent === "select_trip" && taggedTrip?.id !== activeTrip.id
        ? `Checking ${activeTrip.title} — `
        : "";
      const reply = `${prefix}${analysis.answerSummary}`;
      setGuideTurns((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: "assistant", text: reply, analysis },
      ]);
      guideVoice.speak(reply, guideLang);
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setGuideTurns((prev) => [
          ...prev,
          { id: `err-${Date.now()}`, role: "assistant", text: "Couldn’t check that trip right now. Please try again." },
        ]);
        guideVoice.notifyAfterTurnError();
      }
    } finally {
      if (guideAbortRef.current === controller) {
        guideAbortRef.current = null;
        setGuideBusy(false);
      }
    }
  }, [availableTrips, cancelGuideRequest, guideLang, guideVoice, session, taggedTrip]);

  useEffect(() => {
    sendGuideRef.current = sendGuideMessage;
  }, [sendGuideMessage]);

  // Build unified WhatsApp-style chat list (SafarSaathi pinned first, then trips, DMs, groups)
  const unifiedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list: Array<{
      id: string;
      title: string;
      subtitle: string;
      kind: "guide" | "direct" | "group" | "trip";
      badge?: string;
      pinned?: boolean;
      rightLabel?: string;
      avatarSeed: string;
      avatarUrl?: string;
    }> = [];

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

  const showInlinePicker = isGuide && guideDraft.trim().toLowerCase() === "#trip";

  return (
    <div className="mx-auto max-w-2xl space-y-3 pb-6 [overflow-wrap:anywhere]">
      {/* WhatsApp-style Header with Requests & Invites + New on top right */}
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
            <button type="button" className={button + " inline-flex items-center gap-1"} onClick={() => open("new")}>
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

      {/* Main Connect Hub: Chats | Friends & Circle */}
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
            <div className="space-y-4">
              <div className="rounded-[28px] bg-white p-5 shadow-xs">
                <CircleInbox
                  session={session}
                  onConnected={(list) => {
                    setCircleContacts(list);
                  }}
                />
              </div>
              <div className="rounded-[28px] bg-white p-5 shadow-xs space-y-3">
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
                {(() => {
                  const visibleCircle = activeCircle.filter((c) =>
                    peopleGroup === "All"
                      ? true
                      : peopleGroup === "Friends"
                        ? c.relation === "friend"
                        : peopleGroup === "Close friends"
                          ? Boolean(c.closeFriend)
                          : ["guardian", "parent", "sibling"].includes(c.relation)
                  );
                  if (!visibleCircle.length) {
                    return (
                      <p className="rounded-2xl bg-[#FAF8F5] px-4 py-5 text-center text-xs text-[#6B7280]">
                        {peopleGroup === "Family"
                          ? "No family reviewers connected yet. Find them by @username above or share an invitation link."
                          : "No connections in this group yet."}
                      </p>
                    );
                  }
                  return (
                    <div className="divide-y divide-[#F2EFEA]">
                      {visibleCircle.map((c) => {
                        const isFamily = ["guardian", "parent", "sibling"].includes(c.relation);
                        const canDm = isTraveler && c.relation === "friend" && c.role === "traveler" && Boolean(c.contactSub);
                        return (
                          <div key={c.connectionId} className="flex items-center justify-between gap-3 py-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <ChatAvatar label={c.displayName} seed={c.contactSub || c.connectionId} kind="direct" avatarUrl={c.avatarUrl} size="sm" />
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
                                      setConnectSection("chats");
                                      open(existing.id);
                                    } else if (c.contactSub) {
                                      setConnectSection("chats");
                                      void post({ kind: "direct", memberSubs: [c.contactSub], title: "" });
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
                  );
                })()}
              </div>
            </div>
          ) : (
            <>
          {/* Search Bar */}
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

          {/* Horizontal Filter Pills (replaces clunky dropdown) */}
          {isTraveler && (
            <div className="flex gap-2 overflow-x-auto pb-0.5">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "direct", label: "Direct" },
                  { id: "group", label: "Groups" },
                  { id: "trips", label: `Trips (${trips.length})` },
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

          {/* Unified Horizontal Chat Banners */}
          {unifiedRows.length > 0 && (
            <GestureHint
              storageKey="connect_chat_hint"
              text="Swipe right on any chat to open · Right-click or hold for quick options"
            />
          )}
          <div className="overflow-hidden rounded-[28px] bg-white shadow-xs divide-y divide-[#F2EFEA]">
            {unifiedRows.map((row, idx) => (
              <SwipeActionRow
                key={row.id}
                peekHintKey={idx === 1 ? "connect_chat_peek" : undefined}
                leftAction={{
                  label: "Open",
                  icon: <MessageCircle size={14} />,
                  tone: "coral",
                  onTrigger: () => open(row.id),
                }}
              >
              <ContextMenuTrigger
                title={row.title}
                items={[
                  { id: "open", label: "Open conversation", icon: <MessageCircle size={14} />, onSelect: () => open(row.id) },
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
                onClick={() => open(row.id)}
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
            {loaded && unifiedRows.length === 0 && (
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
          )}
        </div>
      )}

      {/* Message Requests & Trip Invites Sub-View */}
      {isRequests && isTraveler && (
        <div className="overflow-hidden rounded-[28px] bg-white shadow-xs divide-y divide-[#F2EFEA]">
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
                onClick={() => open(r.id)}
                className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition hover:bg-[#FAF8F5]"
              >
                <ChatAvatar label={r.title} seed={r.id} kind="invite" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[15px] font-bold text-[#141923]">{r.title}</span>
                    <span className="shrink-0 text-[11px] font-semibold text-[#6B7280] capitalize">
                      {r.status}
                    </span>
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
      )}

      {/* Embedded Trip Group Chat */}
      {activeTripChat && (
        <div className="-mt-2">
          <TripRoom
            session={session}
            id={activeTripChat.id}
            regionCode={activeTripChat.regionCode}
          />
        </div>
      )}

      {/* SafarSaathi 1-on-1 full-duplex voice & chat DM with hands-free trip querying */}
      {isGuide && (
        <section className={panel + " space-y-3.5"}>
          {/* Minimalist Voice & Context Header */}
          <div className="relative isolate overflow-hidden rounded-[22px] bg-[#141923] p-4 text-white">
            <div
              aria-hidden
              className={`absolute -bottom-14 -z-10 h-28 w-full rounded-[50%] bg-gradient-to-r from-[#EE7A44] via-[#FFA980] to-[#57B9AC] blur-2xl ${
                guideBusy || guideVoice.isSpeaking || guideVoice.listening ? "motion-safe:animate-pulse" : "opacity-50"
              }`}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {taggedTrip ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white">
                    <Hash size={13} className="text-[#FFA980]" />
                    <span className="truncate max-w-[180px]">{taggedTrip.title}</span>
                    {taggedTrip.dates && <span className="text-white/70">· {taggedTrip.dates}</span>}
                    <button
                      type="button"
                      aria-label="Clear tagged trip"
                      onClick={() => setTaggedTrip(null)}
                      className="ml-0.5 hover:opacity-75"
                    >
                      <X size={13} />
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void sendGuideMessage("#trip")}
                    className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-[#FFA980] hover:bg-white/25"
                  >
                    <Hash size={13} />
                    Tag a trip (#trip)
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={guideVoice.toggleHandsFree}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                    guideVoice.handsFree
                      ? "bg-[#C0392B] text-white"
                      : "bg-white text-[#141923] hover:opacity-90"
                  }`}
                >
                  {guideVoice.handsFree ? <PhoneOff size={13} /> : <PhoneCall size={13} />}
                  {guideVoice.handsFree ? "End call" : "Talk live"}
                </button>
                <button
                  type="button"
                  onClick={guideVoice.toggleVoiceReplies}
                  aria-label={guideVoice.voiceEnabled ? "Mute voice replies" : "Enable voice replies"}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                    guideVoice.voiceEnabled ? "bg-[#1D7A56] text-white" : "bg-white/15 text-white/80 hover:bg-white/25"
                  }`}
                >
                  {guideVoice.voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                </button>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
              <div className="flex flex-wrap gap-1">
                {GUIDE_LANGUAGES.map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => {
                      guideVoice.interruptNow(false);
                      setGuideLang(l.code);
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                      guideLang === l.code ? "bg-white text-[#141923]" : "bg-white/10 text-white/80 hover:bg-white/20"
                    }`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-white/65">Voice &amp; text guide</span>
            </div>
          </div>

          <LiveVoice
            session={session}
            language={guideLang}
            tripId={taggedTrip?.id}
            versionNumber={taggedTrip?.versionNumber}
            compact
            onStart={() => {
              if (guideVoice.handsFree) guideVoice.toggleHandsFree();
              else guideVoice.interruptNow(false);
            }}
            onFallbackHandsFree={() => {
              if (!guideVoice.handsFree) guideVoice.toggleHandsFree();
            }}
          />

          <VoiceConversationBanner
            handsFree={guideVoice.handsFree}
            listening={guideVoice.listening}
            isSpeaking={guideVoice.isSpeaking}
            busy={guideBusy}
            interimText={guideVoice.listening ? guideDraft : undefined}
            contextLabel={taggedTrip ? taggedTrip.title : "Safar Saathi"}
            onInterrupt={() => guideVoice.interruptNow(true)}
            onEndCall={guideVoice.toggleHandsFree}
          />

          {guideNotice && (
            <p role="status" className="text-xs font-bold text-[#B85C14]">
              {guideNotice}
            </p>
          )}

          {/* Quick starter prompts for tagged trip */}
          {taggedTrip && guideTurns.length <= 3 && (
            <div className="flex flex-wrap gap-1.5">
              {[
                "Check stay & Plan B",
                "Return timing & buffer",
                "Budget per person",
                "What checks are still open?",
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendGuideMessage(prompt)}
                  className="rounded-full border border-[#E7E3DC] bg-[#FAF8F5] px-3 py-1 text-xs font-bold text-[#123f42] transition hover:border-[#EE7A44] hover:bg-[#FFF4EA]"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          <div className="max-h-[52dvh] space-y-3 overflow-y-auto" aria-live="polite">
            {guideTurns.map((t) => (
              <div
                key={t.id}
                className={
                  "w-fit max-w-[88%] rounded-2xl px-4 py-3 text-sm " +
                  (t.role === "user"
                    ? "ml-auto rounded-br-sm bg-[#123f42] text-white"
                    : "rounded-bl-sm bg-[#FAF8F5] text-[#141923]")
                }
              >
                <p className="whitespace-pre-wrap">{t.text}</p>
                {t.analysis && (
                  <SaathiAnalysisCard
                    analysis={t.analysis}
                    onFollowUp={(prompt) => void sendGuideMessage(prompt)}
                  />
                )}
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
            {guideBusy && <p className="text-xs font-semibold text-[#6B7280]">Safar Saathi is checking the plan…</p>}
            <div ref={end} />
          </div>

          {showInlinePicker && availableTrips.length > 0 && (
            <div className="flex flex-wrap gap-2 rounded-2xl bg-[#FAF8F5] p-3">
              <span className="w-full text-xs font-bold text-[#485565]">Select a trip to tag:</span>
              <input className="w-full rounded-xl bg-white px-3 py-2 text-sm" placeholder="Search trips"
                aria-label="Search trips" value={tripSearch} onChange={event => setTripSearch(event.target.value)} />
              {matchingTrips.map((trip) => (
                <button
                  key={trip.id}
                  type="button"
                  onClick={() => {
                    setTripSearch("");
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
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void sendGuideMessage(guideDraft);
            }}
          >
            <button
              type="button"
              onClick={guideVoice.toggleMic}
              aria-label={guideVoice.listening ? "Send spoken message" : "Speak to SafarSaathi"}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition ${
                guideVoice.listening
                  ? "bg-[#1D7A56] text-white"
                  : "bg-[#FCE0CE] text-[#B85C14] hover:opacity-90"
              }`}
            >
              {guideVoice.listening ? <Square size={18} /> : <Mic size={18} />}
            </button>
            <input
              className={field + " min-w-0 flex-1 rounded-full px-4"}
              value={guideDraft}
              onChange={(e) => setGuideDraft(e.target.value.slice(0, 600))}
              placeholder={
                guideVoice.listening
                  ? "Listening…"
                  : taggedTrip
                    ? `Ask about ${taggedTrip.title}…`
                    : "Say or type a trip name, or #trip…"
              }
            />
            <button
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#123f42] text-white disabled:opacity-40"
              disabled={!guideDraft.trim()}
              aria-label="Send"
            >
              <Send size={18} />
            </button>
          </form>
        </section>
      )}

      {/* New Chat / Group / Trip Invite Form */}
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
                className={
                  kind === k ? button : "rounded-full bg-[#F5F5F2] px-4 py-2 text-xs font-bold text-[#485565]"
                }
                onClick={() => {
                  setKind(k);
                  setPeople([]);
                }}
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
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <label className="block text-sm font-bold">
                Places available
                <input className={field} name="slots" type="number" min={1} max={20} defaultValue={1} required />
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
          <button className={button} disabled={busy || !people.length || people.length > 20}>
            {kind === "invite" ? "Send invitation" : "Start chat"}
          </button>
        </form>
      )}

      {/* Active DM / Group / Invite Conversation */}
      {room && (
        <DropZone
          disabled={!joined || dmUploading || busy}
          title="Drop to send in this chat"
          subtitle="Hold Shift while dropping to send as View-Once"
          className="rounded-[28px]"
          onFiles={async (files, { shiftKey }) => {
            const file = files[0];
            if (!file || dmUploading) return;
            setDmUploading(true);
            setError("");
            try {
              const uploaded = await uploadChatAttachment(session, file, file.name, file.type, "social", room.id);
              const tags = extractChatTags(dmDraft);
              const useViewOnce = shiftKey || dmViewOnce;
              const sent = await post({
                action: "message",
                text: dmDraft.trim(),
                tags: tags.length ? tags : undefined,
                mediaId: uploaded.mediaId,
                mediaType: uploaded.mediaType,
                viewOnce: useViewOnce || undefined,
              });
              if (sent) {
                setDmViewOnce(false);
                toast({ message: useViewOnce ? "View-once file sent!" : "Attachment sent!", tone: "success" });
              }
            } catch (err) {
              setError(err instanceof Error ? err.message : "Couldn’t upload attachment.");
            } finally {
              setDmUploading(false);
            }
          }}
        >
        <section className={panel + " space-y-4"}>
          {room.kind === "invite" && (
            <div className="space-y-3 rounded-2xl bg-[#FFF4E6] p-4 text-sm">
              <strong>
                {room.ownerName} · {room.slots} open
              </strong>
              {room.tripId && (
                <Link href={"/trips/" + encodeURIComponent(room.tripId) + "?mode=preview"} className="ml-3 underline">
                  Open trip
                </Link>
              )}
              {room.status === "invited" && (
                <button
                  className={button + " block"}
                  disabled={busy || !room.slots}
                  onClick={() => post({ action: "request" })}
                >
                  Ask to join
                </button>
              )}
              {room.status === "pending" && <p>Waiting for the organizer</p>}
              {room.requests.map((r) => (
                <div key={r.sub} className="flex flex-wrap items-center gap-2">
                  <ChatAvatar label={r.name} seed={r.sub} kind="direct" size="sm" />
                  <span className="flex-1 font-semibold">{r.name}</span>
                  <button
                    className={button}
                    disabled={busy || !room.slots}
                    onClick={() => post({ action: "accept", sub: r.sub })}
                  >
                    Accept
                  </button>
                  <button disabled={busy} className="text-xs font-bold text-[#6B7280]" onClick={() => post({ action: "decline", sub: r.sub })}>
                    Decline
                  </button>
                </div>
              ))}
            </div>
          )}
          {joined && (
            <>
              <details className="rounded-2xl bg-white px-4 py-2 text-sm">
                <summary className="cursor-pointer font-bold">Chat settings · {tone}</summary>
                <div className="my-3 flex flex-wrap gap-2">
                  {Object.entries(colors).map(([name,color])=><button key={name} aria-pressed={tone===name}
                    className="rounded-full px-3 py-2 text-xs text-white aria-pressed:ring-2 ring-offset-2" style={{background:color}}
                    onClick={()=>{setTone(name);try{localStorage.setItem(key+"-tone",name)}catch{}}}>{name}</button>)}
                </div>
                <label><input type="checkbox" checked={signals} onChange={e=>{
                  setSignals(e.target.checked);try{localStorage.setItem(key+"-signals",e.target.checked?"on":"off")}catch{}
                }}/> Share typing and read receipts</label>
                {room?.peer && <button className="block py-2 font-bold text-red-700" onClick={()=>void blockPerson(room.peer!)}>Block person</button>}
              </details>
              <p className="px-2 text-center text-[11px] text-[#6B7280]">{chatTip}</p>
              {messages.length > 0 && (
                <div className="flex justify-center">
                  <GestureHint
                    storageKey="dm_message_context"
                    text="Right-click or hold any message to react or quote · Drop files to attach"
                  />
                </div>
              )}
              <div className="max-h-[50dvh] space-y-2.5 overflow-y-auto" aria-live="polite">
                {messages.map((m) => {
                  const mine = m.authorSub === session.sub;
                  const tags = m.tags?.length ? m.tags : extractChatTags(m.text);
                  const reactToDm = async (reaction: ChatReactionKey) => {
                    try {
                      const res = await apiFetch(session, "/v1/social/" + room.id, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "react", messageId: m.id, reaction }),
                      });
                      const data = await res.json();
                      if (data.message) {
                        setMessages((prev) => prev.map((x) => (x.id === data.message.id ? data.message : x)));
                      }
                    } catch {
                      setError("Couldn’t update reaction right now.");
                    }
                  };
                  const dmReactions: Array<{ key: ChatReactionKey; emoji: string; label: string }> = [
                    { key: "up", emoji: "👍", label: "Thumbs up" },
                    { key: "down", emoji: "👎", label: "Thumbs down" },
                    { key: "heart", emoji: "❤️", label: "Heart" },
                    { key: "celebrate", emoji: "🎉", label: "Celebrate" },
                  ];
                  return (
                    <div key={m.id} className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"}`}>
                      {!mine && (
                        <ChatAvatar label={m.authorName} seed={m.authorSub} kind="direct" size="sm" />
                      )}
                      <ContextMenuTrigger
                        title={m.authorName}
                        reactions={dmReactions.map((r) => ({
                          ...r,
                          active: Boolean(m.reactions?.[r.key]?.includes(session.sub)),
                          onSelect: () => void reactToDm(r.key),
                        }))}
                        items={[
                          ...(m.text
                            ? [
                                {
                                  id: "copy",
                                  label: "Copy message",
                                  icon: <Copy size={14} />,
                                  onSelect: () => {
                                    void navigator.clipboard?.writeText(m.text).then(() => {
                                      toast({ message: "Message copied!", tone: "success" });
                                    });
                                  },
                                },
                                {
                                  id: "quote",
                                  label: "Quote in reply",
                                  icon: <Quote size={14} />,
                                  onSelect: () => setDmDraft((d) => `> ${m.text.slice(0, 80)}\n${d}`),
                                },
                              ]
                            : []),
                        ]}
                        className="w-fit max-w-[82%]"
                      >
                      <div
                        style={mine?{backgroundColor:colors[tone]}:undefined}
                        className={
                          "w-full rounded-2xl px-4 py-2.5 text-sm " +
                          (mine
                            ? "rounded-br-sm bg-[#123f42] text-white"
                            : "rounded-bl-sm bg-[#EAF4F4] text-[#141923]")
                        }
                      >
                        {!mine && (
                          <small className="block text-[11px] font-bold opacity-75">{m.authorName}</small>
                        )}
                        {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
                        <EmbeddedLinksPreview text={m.text} />
                        <ChatMediaPreview
                          session={session}
                          mediaId={m.mediaId}
                          mediaType={m.mediaType}
                          viewOnce={m.viewOnce}
                          alreadyViewed={!!m.viewedBy?.includes(session.sub)}
                          isMine={mine}
                          onMarkViewed={async () => {
                            try {
                              const res = await apiFetch(session, "/v1/social/" + room.id, {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ action: "view", messageId: m.id }),
                              });
                              const data = await res.json();
                              if (data.message) {
                                setMessages((prev) => prev.map((x) => (x.id === data.message.id ? data.message : x)));
                              }
                            } catch {}
                          }}
                        />
                        <MessageTagsRow tags={tags} />
                        <MessageReactionsBar
                          reactions={m.reactions}
                          selfSub={session.sub}
                          darkBubble={mine}
                          onReact={async (reaction: ChatReactionKey) => {
                            try {
                              const res = await apiFetch(session, "/v1/social/" + room.id, {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ action: "react", messageId: m.id, reaction }),
                              });
                              const data = await res.json();
                              if (data.message) {
                                setMessages((prev) => prev.map((x) => (x.id === data.message.id ? data.message : x)));
                              }
                            } catch {
                              setError("Couldn’t update reaction right now.");
                            }
                          }}
                        />
                        <small className="mt-0.5 block text-right text-[10px] opacity-60">
                          {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </small>
                      </div>
                      </ContextMenuTrigger>
                    </div>
                  );
                })}
                <div ref={end} />
              </div>

              <div className="space-y-2">
                <p className="text-xs text-[#526066]" role="status">{typing ? typing+" typing…" : seen && latest?.authorSub===session.sub ? "Seen by "+seen : ""}</p>
                <TagAutocompleteStrip draft={dmDraft} existingTags={dmExistingTags} onPickTag={setDmDraft} />
                <input
                  ref={dmFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,audio/mp4,audio/webm"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file || dmUploading) return;
                    setDmUploading(true);
                    setError("");
                    try {
                      const uploaded = await uploadChatAttachment(session, file, file.name, file.type, "social", room.id);
                      const tags = extractChatTags(dmDraft);
                      const sent = await post({
                        action: "message",
                        text: dmDraft.trim(),
                        tags: tags.length ? tags : undefined,
                        mediaId: uploaded.mediaId,
                        mediaType: uploaded.mediaType,
                        viewOnce: dmViewOnce || undefined,
                      });
                      if (sent) setDmViewOnce(false);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : "Couldn’t upload attachment.");
                    } finally {
                      setDmUploading(false);
                      if (dmFileInputRef.current) dmFileInputRef.current.value = "";
                    }
                  }}
                />
                {room.kind === "group" && <button type="button"
                  className="rounded-full bg-[#EAF4F4] px-3 py-1 text-xs font-bold text-[#123f42]"
                  onClick={() => setDmDraft(value => value.includes("@Safar Saathi") ? value : ("@Safar Saathi " + value).slice(0, 1000))}>
                  @Safar Saathi
                </button>}
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = dmDraft.trim();
                    if (!text) return;
                    const tags = extractChatTags(text);
                    void post({ action: "message", text, tags: tags.length ? tags : undefined });
                  }}
                >
                  <Tooltip label={dmViewOnce ? "View-once enabled" : "Send next file as View-Once"} side="top">
                    <button
                      type="button"
                      aria-label={dmViewOnce ? "Disable view once" : "Send next attachment view once"}
                      aria-pressed={dmViewOnce}
                      onClick={() => setDmViewOnce((v) => !v)}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold transition ${
                        dmViewOnce ? "bg-[#EE7A44] text-white" : "bg-[#FAF8F5] text-[#6B7280]"
                      }`}
                    >
                      1
                    </button>
                  </Tooltip>
                  <Tooltip label="Attach photo, video, or audio (or drag & drop)" side="top">
                    <button
                      type="button"
                      aria-label="Attach photo, video, or audio"
                      disabled={dmUploading || busy}
                      onClick={() => dmFileInputRef.current?.click()}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FAF8F5] text-[#141923] hover:bg-[#EAF4F4] disabled:opacity-40"
                    >
                      <Paperclip size={17} />
                    </button>
                  </Tooltip>
                  <button
                    type="button"
                    aria-label={dmRecording ? "Stop and send voice note" : "Record voice note"}
                    disabled={dmUploading || busy}
                    onClick={async () => {
                      if (dmRecording) {
                        dmRecorderRef.current?.stop();
                        setDmRecording(false);
                        return;
                      }
                      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
                        setError("Voice notes aren’t supported on this browser.");
                        return;
                      }
                      try {
                        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                        const mimeType = MediaRecorder.isTypeSupported("audio/webm")
                          ? "audio/webm"
                          : MediaRecorder.isTypeSupported("audio/mp4")
                            ? "audio/mp4"
                            : "";
                        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
                        dmChunksRef.current = [];
                        recorder.ondataavailable = (ev) => {
                          if (ev.data.size > 0) dmChunksRef.current.push(ev.data);
                        };
                        recorder.onstop = async () => {
                          stream.getTracks().forEach((t) => t.stop());
                          const resolvedMime = (mimeType || recorder.mimeType || "audio/webm").split(";")[0];
                          const blob = new Blob(dmChunksRef.current, { type: resolvedMime });
                          if (blob.size < 256) return;
                          setDmUploading(true);
                          setError("");
                          try {
                            const ext = resolvedMime.includes("mp4") ? "m4a" : "webm";
                            const uploaded = await uploadChatAttachment(
                              session,
                              blob,
                              `voice-${Date.now()}.${ext}`,
                              resolvedMime,
                              "social",
                              room.id
                            );
                            await post({
                              action: "message",
                              text: "Voice message",
                              mediaId: uploaded.mediaId,
                              mediaType: "audio",
                            });
                          } catch (err) {
                            setError(err instanceof Error ? err.message : "Couldn’t send voice note.");
                          } finally {
                            setDmUploading(false);
                          }
                        };
                        dmRecorderRef.current = recorder;
                        recorder.start();
                        setDmRecording(true);
                      } catch {
                        setError("Allow microphone access to record a voice note.");
                      }
                    }}
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                      dmRecording ? "bg-[#C0392B] text-white" : "bg-[#FCE0CE] text-[#B85C14]"
                    }`}
                  >
                    {dmRecording ? <Square size={15} /> : <Mic size={16} />}
                  </button>
                  <input
                    className={field + " min-w-0 flex-1 rounded-full px-4"}
                    value={dmDraft}
                    onChange={(e) => typeMessage(e.target.value)}
                    placeholder="Message… type # for tags"
                    disabled={busy || dmUploading}
                  />
                  <button
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#123f42] text-white disabled:opacity-40"
                    disabled={busy || dmUploading || !dmDraft.trim()}
                    aria-label="Send"
                  >
                    <Send size={16} />
                  </button>
                </form>

              </div>
            </>
          )}
        </section>
        </DropZone>
      )}
    </div>
  );
}
