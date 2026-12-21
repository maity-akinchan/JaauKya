"use client";

import { NearbyPins } from "./NearbyPins";
import { appReferral } from "@/lib/share";

import { useEffect, useRef, useState } from "react";
import { activePlan, type Trip } from "@jaaukya/shared";

export function formatFix({ coords, timestamp }: GeolocationPosition, now: number) {
  const { latitude, longitude, accuracy } = coords;
  if (![latitude, longitude, accuracy, timestamp].every(Number.isFinite) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy <= 0 ||
      timestamp > now || now - timestamp > 60_000) return "";
  const point = latitude.toFixed(5) + "," + longitude.toFixed(5);
  return `Location at ${new Date(timestamp).toISOString()} (±${Math.ceil(accuracy)} m)\nhttps://maps.google.com/?q=${point}`;
}

export function checkInText(trip: Trip, urgent: boolean, note: string, fix: string) {
  const details = [note.trim() && "My note: " + note.trim(), fix];
  if (!urgent) return ["Trip check-in", ...details].filter(Boolean).join("\n");
  const plan = activePlan(trip);
  const route = [trip.origin, trip.destination].filter(Boolean).join(" → ");
  const ride = [plan.bus, plan.departure].filter(Boolean).join(" · ");
  return [
    "Please check on me. I may need help.",
    route && "Planned trip: " + route,
    trip.dates && "Dates: " + trip.dates,
    plan.stay && "Planned stay: " + plan.stay,
    ride && "Planned return: " + ride,
    ...details,
    "Emergency services in India: 112",
  ].filter(Boolean).join("\n");
}

const action = "rounded-full border border-[#DBB5AF] px-4 py-2 font-bold disabled:opacity-50";

export function EmergencyCard({ trip }: { trip: Trip }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="mt-5 rounded-[22px] bg-[#FFF4DF] p-4 text-sm text-[#141923]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-extrabold">Check-in & emergency card</h2>
        <a href="tel:112" className="font-bold underline">Dial 112 in India</a>
      </div>
      <button type="button" aria-expanded={open} className="mt-2 font-bold text-[#993A30]" onClick={() => setOpen(!open)}>
        {open ? "Close and clear" : "Share a location or request help"}
      </button>
      {open && <CheckInEditor trip={trip} />}
    </section>
  );
}

function CheckInEditor({ trip }: { trip: Trip }) {
  const [urgent, setUrgent] = useState(false);
  const [note, setNote] = useState("");
  const [fix, setFix] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState("");
  const request = useRef(0);

  useEffect(() => {
    function onVisibility() {
      if (document.hidden) {
        request.current++;
        setBusy(false);
      }
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      request.current++;
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  function locate() {
    const id = ++request.current;
    const finish = (text: string) => {
      if (request.current !== id || document.hidden) return;
      setBusy(false);
      setFix(text);
      setNotice(text ? "" : "Location unavailable. Check permissions.");
    };
    if (!navigator.geolocation) return finish("");
    setBusy(true);
    setNotice("");
    navigator.geolocation.getCurrentPosition(
      position => finish(formatFix(position, Date.now())),
      () => finish(""),
      { timeout: 15000, maximumAge: 0, enableHighAccuracy: true },
    );
  }

  async function share() {
    try {
      setNotice("");
      const text = preview + "\n" + appReferral();
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setNotice("Copied. Paste into a message to someone you trust.");
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setNotice("Select and copy the preview to share it manually.");
      }
    }
  }

  return (
    <div className="mt-3 space-y-3">
      {preview ? <>
        <h3 className="font-bold">Message preview</h3>
        <p className="select-text whitespace-pre-wrap break-words rounded-xl bg-white p-3">{preview}</p>
        <p>Choose a trusted recipient. Delivery depends on your messaging app and connection.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={action} onClick={() => { setPreview(""); setNotice(""); }}>Edit</button>
          <button type="button" className={action} onClick={share}>{typeof navigator.share === "function" ? "Choose recipient" : "Copy message"}</button>
        </div>
      </> : <>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={urgent} onChange={e => setUrgent(e.target.checked)} />
          Ask for help and include planned route, dates, stay and return
        </label>
        <NearbyPins load={async () => trip} pick={(label, url) => setNote(`Near ${label} · ${url}`)} />
        {note && <button type="button" onClick={() => setNote("")} className="break-all">{note} · Remove</button>}
        <p>Optional one-time location. No background tracking.</p>
        {fix && <p className="whitespace-pre-wrap break-words">{fix}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={action} onClick={busy || fix ? () => {
            request.current++;
            setBusy(false);
            setFix("");
          } : locate}>{busy ? "Cancel location" : fix ? "Remove location" : "Add my location once"}</button>
          <button type="button" className={action} disabled={busy || !(urgent || note.trim() || fix)} onClick={() => {
            setPreview(checkInText(trip, urgent, note, fix));
            setNotice("");
          }}>Preview</button>
        </div>
      </>}
      <p role="status">{notice}</p>
    </div>
  );
}
