"use client";

import { useEffect, useRef, useState } from "react";
import { activePlan, haversineKm, type Trip } from "@jaaukya/shared";

import { apiFetch } from "@/lib/api";
import { loadSession, type AuthSession } from "@/lib/auth";

type Pin = { label: string; lat: number; lng: number };

export function NearbyPins({ session, load, pick }: { session?: AuthSession; load: () => Promise<Trip>; pick: (label: string, url: string) => void }) {
  const [pins, setPins] = useState<Pin[]>([]);
  const [status, setStatus] = useState("");
  const expires = useRef(0);
  const seq = useRef(0);
  useEffect(() => () => { seq.current++; }, []);
  useEffect(() => {
    if (pins.length) {
      const timer = setTimeout(() => { setPins([]); setStatus("Refresh nearby places."); }, Math.min(30000, expires.current - Date.now()));
      return () => clearTimeout(timer);
    }
  }, [pins]);
  function locate() {
    const id = ++seq.current;
    setPins([]);
    const fail = () => { if (id === seq.current) setStatus("A recent precise location is required."); };
    if (!navigator.geolocation) return fail();
    setStatus("Locating…");
    navigator.geolocation.getCurrentPosition(async ({ coords, timestamp }) => {
      try {
        if (id !== seq.current || document.hidden || coords.accuracy > 100 || Date.now() - timestamp > 60000) return fail();
        const auth = session ?? loadSession();
        const nearby: Promise<Pin[]> | Pin[] = auth ? apiFetch(auth, "/v1/location/nearby", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lat: coords.latitude, lng: coords.longitude }),
          signal: AbortSignal.timeout(10000),
        }).then(res => res.json() as Promise<{ places: { name:string; lat:number; lng:number }[] }>)
          .then(body => body.places.map(point => ({ label:point.name, lat:point.lat, lng:point.lng })))
          .catch(() => []) : [];
        const [trip, found] = await Promise.all([load(), nearby]);
        expires.current = timestamp + 60000;
        if (id !== seq.current) return;
        if (coords.accuracy > 100 || Date.now() - timestamp > 60000) return fail();
        const candidates: Pin[] = [...found];
        const plan = activePlan(trip);

        if (trip.originCoords) candidates.push({ label: trip.origin, ...trip.originCoords });
        if (trip.destinationCoords) candidates.push({ label: trip.destination, ...trip.destinationCoords });
        for (const item of [...plan.itinerary, ...(plan.places ?? [])]) {
          if (item.latitude != null && item.longitude != null) candidates.push({
            lat: item.latitude, lng: item.longitude, label: "title" in item ? item.title : item.name,
          });
        }
        const distance = (pin: Pin) => 1000 * haversineKm({ lat: coords.latitude, lng: coords.longitude }, pin);
        const near = candidates.filter(pin => pin.label && distance(pin) + coords.accuracy <= 500)
          .sort((a,b) => distance(a) - distance(b)).slice(0,4);
        setPins(near);
        setStatus(near.length ? "Choose a nearby pin to share" : "No landmarks found within 500 m.");
      } catch { if (id === seq.current) setStatus("Couldn’t load your trip."); }
    }, fail, { enableHighAccuracy:true, maximumAge:0, timeout:15000 });
  }
  return <div className="flex flex-wrap items-center gap-2 text-xs">
    <button type="button" className="rounded-full bg-[#141923] px-4 py-3 font-bold text-white" onClick={locate}>Nearby landmarks</button>
    <span role="status">{status}</span>
    {pins.map((pin,i) => <button type="button" className="rounded-full bg-[#FCE0CE] px-4 py-3 font-bold text-black" key={i}
      onClick={() => { setPins([]); setStatus(""); if (Date.now() >= expires.current) return setStatus("Refresh nearby places."); pick(pin.label.slice(0,120), `https://maps.google.com/?q=${pin.lat},${pin.lng}`); }}>{pin.label}</button>)}
  </div>;
}
