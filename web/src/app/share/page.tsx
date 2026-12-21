"use client";

import { useEffect, useState } from "react";
import { getRegionByCode } from "@jaaukya/shared";

export default function ShareLanding() {
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const ref = params.get("ref") ?? "";
    const invite = params.get("invite");
    const region = getRegionByCode(params.get("region") ?? "");
    const trip = params.get("trip") ?? "";
    const version = params.get("v") ?? "";
    let target = "";
    if (invite && /^[A-Za-z0-9_-]{24}$/.test(invite)) target = "/profile#invite=" + invite;
    else if (region) target = "/regions/" + encodeURIComponent(region.slug);
    else if (/^[a-zA-Z0-9_-]{1,128}$/.test(trip) && /^[1-9][0-9]{0,7}$/.test(version))
      target = "/trips/" + trip + "?v=" + version;
    else if (params.get("home") === "1") target = "/";
    if (!target || !/^[a-f0-9-]{36}$/i.test(ref)) { setInvalid(true); return; }
    try { sessionStorage.setItem("jaaukya:referral", ref); } catch { /* Private browsing */ }
    window.location.replace(target);
  }, []);
  return <main className="mx-auto max-w-md p-8 text-center">
    <h1 className="text-2xl font-bold">Jaau Kya?</h1>
    {invalid ? <p>This link is incomplete. <a className="underline" href="/">Open home</a></p> : <p>Opening your link…</p>}
  </main>;
}
