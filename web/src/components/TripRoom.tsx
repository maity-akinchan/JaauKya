"use client";

import { useEffect, useState } from "react";
import type { CircleConnection } from "@jaaukya/shared";
import type { AuthSession } from "@/lib/auth";
import { addTripFriend, removeTripFriend, fetchRegionSpots, askConcern, fetchCircle, tripRoom, type TripMessage } from "@/lib/api";

const prompts = {
  Chat: "Write to the group", Place: "Which destination and why?",
  Dates: "When are you free?", Budget: "Suggest a shared spending limit",
  Stay: "Suggest a stay and price", Travel: "Route, date and departure",
  Food: "Food preferences or a place to try", Booking: "What still needs booking?",
  Private: "Ask SafarSaathi privately", SafarSaathi: "Ask SafarSaathi with the group",
};

export function TripRoom({session,id,regionCode}:{session:AuthSession;id:string;regionCode?:string|null}) {
  const [messages,setMessages] = useState<TripMessage[]>([]);
  const [nextCursor,setNextCursor] = useState<string>();
  const [loadingEarlier,setLoadingEarlier] = useState(false);
  const [owner,setOwner] = useState(false);
  const [members,setMembers] = useState<{name:string;userSub:string}[]>([]);
  const [places,setPlaces] = useState<string[]>([]);
  const [friends,setFriends] = useState<CircleConnection[]>([]);
  const [topic,setTopic] = useState<keyof typeof prompts>("Chat");
  const [draft,setDraft] = useState("");
  const [answer,setAnswer] = useState("");
  const [notice,setNotice] = useState("");
  const [total,setTotal] = useState("");
  const [people,setPeople] = useState("");
  const [start,setStart] = useState("");
  const [end,setEnd] = useState("");
  const [busy,setBusy] = useState(false);
  const [offline,setOffline] = useState(false);
  const [open,setOpen] = useState(false);
  useEffect(()=>{
    if (!open) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        if (!document.hidden) {
          const data = await tripRoom(session,id);
          if (!stopped) {
            const incoming = data.messages ?? [];
            setMessages(old => {
              const byId = new Map([...old, ...incoming].map(message => [message.id, message]));
              return [...byId.values()].sort((a,b) => a.sentAt.localeCompare(b.sentAt)).slice(-300);
            });
            setNextCursor(data.nextCursor);
            setOwner(!!data.owner);
            setMembers(data.members ?? []);
            setOffline(false);
          }
        }
      } catch { if (!stopped) { setOffline(true); setMessages([]); setOwner(false); setMembers([]); setAnswer(""); } }
      finally { if (!stopped) timer = setTimeout(refresh,15000); }
    }
    void refresh();
    void fetchCircle(session).then(list=>{
      if (!stopped) setFriends(list.filter(f=>f.contactSub && f.contactSub !== session.sub &&
        f.status==="active" && f.role==="traveler" && f.relation==="friend"));
    }).catch(()=>{if (!stopped) setNotice("Couldn’t load friends right now.");});
    return ()=>{ stopped=true; clearTimeout(timer); };
  },[open,id,session]);

  async function send() {
    const text = draft.trim();
    if (busy || !text) return;
    setBusy(true);
    setNotice("");
    try {
      if (topic==="Private") {
        const result = await askConcern(session,id,text,"en-IN");
        setAnswer(result.answerSummary);
      } else {
        const {message,answer:reply} = await tripRoom(session,id,{topic,text});
        if (message?.moderationStatus === "pending") {
          setNotice("Your message is saved and awaiting moderation before it can be shared.");
        } else if (message) setMessages(old=>[...old.filter(m=>m.id!==message.id && m.id!==reply?.id),message,...(reply?[reply]:[])].slice(-300));
      }
      setDraft("");
    } catch { setNotice("Couldn’t send. Your draft is still here."); }
    finally { setBusy(false); }
  }
  return <details className="mt-5 rounded-3xl bg-white p-5" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-bold">Trip chat and planning</summary>
    <p className="my-3 text-sm">Plan solo with SafarSaathi or share ideas with trip members. Members can read the group history.</p>
    {owner && <details className="mb-3 text-sm">
      <summary className="cursor-pointer font-semibold">Manage trip access</summary>
      {members.map(m=><button key={m.userSub} className="mr-3 py-2 font-bold" disabled={busy} onClick={async()=>{
        if (!window.confirm("Remove "+m.name+" from the trip and chat?")) return;
        setBusy(true);
        try {
          await removeTripFriend(session,id,m.userSub);
          setMembers(old=>old.filter(row=>row.userSub!==m.userSub));
          setNotice("Trip access removed.");
        } catch { setNotice("Couldn’t remove access. Please retry."); }
        finally { setBusy(false); }
      }}>Remove {m.name}</button>)}
      <p>Only the organiser can give access to the full trip and past group messages.</p>
      {!friends.length && <p>Add a linked traveller to your circle first.</p>}
      {friends.filter(f=>!members.some(m=>m.userSub===f.contactSub)).map(friend=><button key={friend.connectionId} disabled={busy} className="mr-3 py-2 font-bold"
        onClick={async()=>{
          if (!window.confirm("Share this trip and group history with "+friend.displayName+"?")) return;
          setBusy(true);
          try { await addTripFriend(session,id,friend); setMembers(old=>[...old,{name:friend.displayName,userSub:friend.contactSub!}]); setNotice(friend.displayName+" has access to this trip."); }
          catch { setNotice("Couldn’t add this friend. Check that you own this trip."); }
          finally { setBusy(false); }
        }}>Add {friend.displayName}</button>)}
    </details>}
    {offline && <p role="status">Chat couldn’t refresh. Retrying shortly.</p>}
    {nextCursor && <button type="button" disabled={loadingEarlier} className="mb-2 rounded-full bg-[#FAF8F5] px-3 py-1 text-xs font-bold"
      onClick={async()=>{
        setLoadingEarlier(true);
        try {
          const page=await tripRoom(session,id,undefined,nextCursor);
          setMessages(old=>{
            const byId=new Map([...(page.messages??[]),...old].map(message=>[message.id,message]));
            return [...byId.values()].sort((a,b)=>a.sentAt.localeCompare(b.sentAt)).slice(-300);
          });
          setNextCursor(page.nextCursor);
        } catch { setNotice("Couldn’t load earlier messages."); }
        finally { setLoadingEarlier(false); }
      }}>{loadingEarlier?"Loading…":"Load earlier messages"}</button>}
    <ol className="max-h-72 space-y-2 overflow-y-auto">
      {messages.slice().reverse().map(m=><li key={m.id} className="rounded-2xl bg-[#FAF8F5] p-3 text-sm">
        <strong>{m.topic==="Assistant" ? "SafarSaathi · AI reply" : m.author+" · "+(m.topic==="SafarSaathi"?"Asked the guide":m.topic)}</strong>
        <p className="break-words whitespace-pre-wrap">{m.text}</p>
      </li>)}
    </ol>
    <div className="my-3 flex flex-wrap gap-2">
      {(Object.keys(prompts) as (keyof typeof prompts)[]).map(key=>
        <button key={key} aria-pressed={topic===key} disabled={busy}
          onClick={()=>{if ((key==="Private") !== (topic==="Private") && draft) { setNotice("Send or clear your draft before switching between private and group chat."); return; } setNotice("");setTopic(key);setPlaces([]);setAnswer("");}}
          className="rounded-full border px-3 py-2 text-xs aria-pressed:bg-[#141923] aria-pressed:text-white">{key==="Private"?"SafarSaathi · Private":key==="SafarSaathi"?"SafarSaathi · Group":key}</button>)}
    </div>
    {topic==="Budget" && <fieldset className="my-3 grid grid-cols-2 gap-2 text-sm">
      <legend>Split an estimate</legend>
      <label>Total in rupees<input className="w-full rounded-lg border p-2" inputMode="numeric" value={total} onChange={e=>setTotal(e.target.value.replace(/[^0-9]/g,"").slice(0,8))}/></label>
      <label>Travellers<input className="w-full rounded-lg border p-2" inputMode="numeric" value={people} onChange={e=>setPeople(e.target.value.replace(/[^0-9]/g,"").slice(0,3))}/></label>
      {+total>0 && +people>0 && <button type="button" disabled={busy || !!draft} className="col-span-2 rounded-xl bg-[#FFF4EA] p-3" onClick={()=>setDraft("Estimated ₹"+total+" for "+people+" travellers, about ₹"+(+total / +people).toFixed(2)+" each.")}>Add split to empty draft · ₹{(+total / +people).toFixed(2)} each</button>}
    </fieldset>}
    {topic==="Dates" && <fieldset className="my-3 grid grid-cols-2 gap-2 text-sm">
      <legend>Share availability</legend>
      <label>From<input className="w-full rounded-lg border p-2" type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>
      <label>Until<input className="w-full rounded-lg border p-2" type="date" min={start} value={end} onChange={e=>setEnd(e.target.value)}/></label>
      <button type="button" className="col-span-2 rounded-xl bg-[#FFF4EA] p-3 disabled:opacity-50" disabled={busy || !!draft || !start || !end || end<start} onClick={()=>setDraft("I’m available from "+start+" through "+end+".")}>Add dates to empty draft</button>
    </fieldset>}
    {regionCode && ["Food","Stay","Place"].includes(topic) && <div>
      <button className="py-2 text-sm underline" disabled={busy} onClick={async()=>{
        setBusy(true);
        setNotice("");
        try {
          const list = await fetchRegionSpots(session,regionCode,{discover:true,
            category:topic==="Food"?"restaurant":topic==="Stay"?"hotel":"all",
            query:topic==="Food"?"restaurants":topic==="Stay"?"hotels":"tourist attractions"});
          setPlaces(list.slice(0,6).map(s=>[s.name,s.city].filter(Boolean).join(", ")));
          if (!list.length) setNotice("No suggestions found here yet.");
        } catch { setNotice("Couldn’t load places right now."); }
        finally { setBusy(false); }
      }}>Find options in this region</button>
      {places.map((p,i)=><button key={i} disabled={!!draft} onClick={()=>setDraft(p.slice(0,600))}
        className="block py-2 text-left text-sm font-semibold">Suggest {p}</button>)}
    </div>}
    <p className="my-2 text-xs">{topic==="Private"?"Only you see this reply. Uses the trip plan, without group messages.":topic==="SafarSaathi"?"Everyone on the trip sees your question and the reply. Private conversations stay separate.":"Visible to trip members. Leave out private booking details."}</p>
    <textarea aria-label={prompts[topic]} className="w-full rounded-xl border p-3" maxLength={600}
      value={draft} disabled={busy} placeholder={prompts[topic]} onChange={e=>setDraft(e.target.value)}/>
    <button className="rounded-full bg-[#141923] px-4 py-2 text-sm text-white disabled:opacity-50"
      disabled={busy || !draft.trim()} onClick={send}>{topic==="Private"?"Ask privately":topic==="SafarSaathi"?"Ask in group":"Send to group"}</button>
    {answer && <p className="mt-3 rounded-xl bg-[#FFF4EA] p-3" role="status">{answer}</p>}
    {notice && <p role="status">{notice}</p>}
  </details>;
}
