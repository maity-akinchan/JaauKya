"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MessageCircle, Plus, Send, Users, Ticket, RefreshCw } from "lucide-react";
import type { CircleConnection, Trip } from "@jaaukya/shared";
import { AuthGate } from "@/components/AuthGate";
import { AppShell } from "@/components/AppShell";
import { apiFetch, fetchCircle, fetchTrips } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";

type Kind = "direct" | "group" | "invite";
type Room = {
  id: string; title: string; kind: Kind; status: "joined" | "owner" | "pending" | "invited";
  tripId?: string; slots: number; ownerName: string; requests: { sub: string; name: string }[];
};
type Message = { id: string; authorSub: string; authorName: string; text: string; createdAt: string };
const labels = { direct: "Direct", group: "Group", invite: "Open slots" };
const icons = { direct: MessageCircle, group: Users, invite: Ticket };
const button = "rounded-full bg-[#123f42] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40";
const field = "block w-full rounded-2xl bg-[#F5F5F2] p-3 text-sm";
const panel = "rounded-[28px] bg-white p-5 shadow-xs";
export default function MessagesPage() {
  return <AuthGate>{({session, profile, signOut}) =>
    <AppShell session={session} profile={profile} onSignOut={signOut}>
      {profile.role === "traveler" ? <Inbox key={session.sub} session={session}/> : <p>Chats are available to travelers.</p>}
    </AppShell>}</AuthGate>;
}

function Inbox({session}: {session: AuthSession}) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [friends, setFriends] = useState<CircleConnection[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [selected, select] = useState("");
  const [kind, setKind] = useState<Kind>("direct");
  const [people, setPeople] = useState<string[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const room = rooms.find(r => r.id === selected);
  const joined = room?.status === "joined" || room?.status === "owner";
  const end = useRef<HTMLDivElement>(null);
  const lastId = messages.at(-1)?.id;
  useEffect(() => { end.current?.scrollIntoView({block:"nearest"}); }, [lastId]);
  useEffect(() => {
    let active = true;
    let running = false;
    async function load() {
      if (running || document.hidden) return;
      running = true;
      try {
        const data: { rooms: Room[] } = await (await apiFetch(session, "/v1/social")).json();
        if (!active) return;
        setRooms(data.rooms);
        setLoaded(true);
        const current = data.rooms.find(r => r.id === selected);
        if (current && ["joined","owner"].includes(current.status)) {
          const history = await (await apiFetch(session, "/v1/social/" + current.id)).json();
          if (active) setMessages(history.messages);
        } else if (selected === "new") {
          const [contacts, plans] = await Promise.all([fetchCircle(session), fetchTrips(session)]);
          if (!active) return;
          setFriends(contacts.filter(c => c.relation === "friend" && c.contactSub && c.status === "active" && c.role === "traveler"));
          setTrips(plans);
        }
      } catch { if (active) setError("Couldn’t refresh chats. Try again."); }
      finally { running = false; }
    }
    void load();
    const timer = window.setInterval(load, selected === "new" ? 60000 : 15000);
    return () => { active = false; clearInterval(timer); };
  }, [session, selected, refresh]);
  function open(id: string) {
    select(id); setMessages([]); setPeople([]); setError("");
  }
  async function post(body: object, form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const result = await apiFetch(session, "/v1/social" + (room ? "/" + room.id : ""), {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
      });
      const data = await result.json();
      if (data.room) {
        setRooms(prev => [data.room, ...prev.filter(r => r.id !== data.room.id)]);
        open(data.room.id);
      }
      form?.reset();
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t send. Try again."); }
    finally { setBusy(false); setRefresh(v => v + 1); }
  }
  return <div className="mx-auto max-w-2xl space-y-4 pb-6 [overflow-wrap:anywhere]">
    <div className="flex items-center gap-3">
      {selected && <button aria-label="Back to chats" disabled={busy} onClick={() => open("")}><ArrowLeft/></button>}
      <h1 className="min-w-0 flex-1 text-2xl font-extrabold tracking-tight">{room?.title || (selected === "new" ? "Start a conversation" : "Chats")}</h1>
      <button aria-label="Refresh" onClick={() => {setError(""); setRefresh(v => v+1);}}><RefreshCw size={18}/></button>
      {!selected && <button className={button} onClick={() => open("new")}><Plus className="inline" size={16}/> New</button>}
    </div>
    {error && <p role="alert" className="rounded-xl bg-orange-50 p-3 text-sm">{error}</p>}
    {!selected && <div className={panel}>
      {!loaded ? "Loading…" : !rooms.length && <div className="py-10 text-center">
        <MessageCircle className="mx-auto mb-3 text-teal-700" size={36}/>
        <p className="font-bold">Who’s up for a trip?</p>
        <p className="mt-2 text-sm text-gray-500">Message a friend, start a group or offer a spot.</p>
      </div>}
      {rooms.map(r => { const Icon = icons[r.kind]; return <button key={r.id} className="flex w-full items-center gap-3 border-b border-gray-100 py-4 text-left last:border-0" onClick={() => open(r.id)}>
        <span className="rounded-2xl bg-[#EAF4F4] p-3 text-teal-800"><Icon size={21}/></span>
        <span className="min-w-0 flex-1"><strong>{r.title}</strong><small className="block text-gray-500">{r.kind === "invite" ? r.ownerName + " · " + r.slots + " open · " + r.status : labels[r.kind]}</small></span>
        {!!r.requests.length && <span className="rounded-full bg-orange-100 px-3 py-1 text-xs">{r.requests.length} waiting</span>}
      </button>; })}
    </div>}
    {selected === "new" && <form className={panel + " space-y-4"} onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      void post({kind, memberSubs:people, title:form.get("title") || "", ...(kind === "invite" ? {tripId:form.get("trip"), slots:Number(form.get("slots"))} : {})});
    }}>
      <div className="flex flex-wrap gap-2">{(Object.keys(labels) as Kind[]).map(k => <button type="button" key={k} className={kind === k ? button : "rounded-full bg-gray-100 px-3 py-2 text-sm"} onClick={() => {setKind(k); setPeople([]);}}>{labels[k]}</button>)}</div>
      {kind !== "direct" && <input className={field} required maxLength={80} name="title" placeholder={kind === "invite" ? "Invitation title · e.g. Goa in January" : "Group name"}/>}
      {kind === "invite" && <>
        <select required className={field} name="trip" aria-label="Your trip"><option value="">Choose a trip you organize</option>{trips.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
        <label className="block text-sm font-bold">Places available<input className={field} name="slots" type="number" min={1} max={20} defaultValue={1} required/></label>
        <p className="text-xs text-gray-600">Friends see your title and open places. Accepting a request gives them access to the trip and its chat.</p>
      </>}
      <p className="text-sm font-bold">Choose friends</p>
      {!friends.length && <Link className="text-sm text-teal-800 underline" href="/profile">Add a traveler to your circle</Link>}
      {friends.map(f => <label key={f.connectionId} className="flex gap-3 text-sm"><input type={kind === "direct" ? "radio" : "checkbox"} checked={people.includes(f.contactSub!)} onChange={e => setPeople(kind === "direct" ? [f.contactSub!] : e.target.checked ? [...people,f.contactSub!] : people.filter(s => s !== f.contactSub))}/>{f.displayName}</label>)}
      <button className={button} disabled={busy || !people.length || people.length > 20}>{kind === "invite" ? "Send invitation" : "Start chat"}</button>
    </form>}
    {room && <section className={panel + " space-y-4"}>
      {room.kind === "invite" && <div className="space-y-3 rounded-2xl bg-[#FFF4E6] p-4 text-sm">
        <strong>{room.ownerName} · {room.slots} open</strong>
        {room.tripId && <Link href={"/trips/" + encodeURIComponent(room.tripId) + "?mode=preview"} className="ml-3 underline">Open trip</Link>}
        {room.status === "invited" && <button className={button + " block"} disabled={busy || !room.slots} onClick={() => post({action:"request"})}>Ask to join</button>}
        {room.status === "pending" && <p>Waiting for the organizer</p>}
        {room.requests.map(r => <div key={r.sub} className="flex flex-wrap items-center gap-2"><span className="flex-1">{r.name}</span>
          <button className={button} disabled={busy || !room.slots} onClick={() => post({action:"accept",sub:r.sub})}>Accept</button>
          <button disabled={busy} onClick={() => post({action:"decline",sub:r.sub})}>Decline</button></div>)}
      </div>}
      {joined && <>
        <div className="max-h-[48dvh] space-y-3 overflow-y-auto" aria-live="polite">
          {messages.map(m => <div key={m.id} className={"w-fit max-w-[86%] rounded-2xl px-4 py-3 text-sm " + (m.authorSub === session.sub ? "ml-auto bg-[#123f42] text-white" : "bg-[#EAF4F4]")}>
            <small className="block font-bold opacity-80">{m.authorName} · {new Date(m.createdAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</small>
            <p className="whitespace-pre-wrap">{m.text}</p>
          </div>)}<div ref={end}/>
        </div>
        <form className="flex gap-2" onSubmit={e => {e.preventDefault();const text = String(new FormData(e.currentTarget).get("text")).trim();if (text) void post({action:"message",text},e.currentTarget);}}>
          <input className={field + " min-w-0"} name="text" placeholder="Message…" required maxLength={1000} disabled={busy}/>
          <button className={button} disabled={busy} aria-label="Send"><Send size={18}/></button>
        </form>
      </>}
    </section>}
  </div>;
}
