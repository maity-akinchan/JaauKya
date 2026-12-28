"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Compass, Home, Loader2, Sparkles } from "lucide-react";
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
    if (!target || !/^[a-f0-9-]{36}$/i.test(ref)) {
      setInvalid(true);
      return;
    }
    try {
      sessionStorage.setItem("jaaukya:referral", ref);
    } catch {
      /* Private browsing */
    }
    window.location.replace(target);
  }, []);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] px-4 py-12 text-[#141923]">
      <div className="animate-menu-pop w-full max-w-md rounded-[32px] border border-[#EAE4DA] bg-white p-7 text-center shadow-sm">
        <img
          src="/trips/ic_jaaukya_logo.webp"
          alt="Jaau Kya?"
          className="mx-auto h-14 w-14 rounded-2xl object-cover shadow-xs"
        />
        <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-[#FFF4EA] px-3 py-1 text-[11px] font-extrabold text-[#B85C14]">
          <Sparkles className="h-3 w-3" aria-hidden="true" /> Jaau Kya?
        </span>

        {invalid ? (
          <>
            <h1 className="mt-3 text-xl font-extrabold tracking-tight">This invite link looks incomplete</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">
              Ask your friend or family member to resend the full Jaau Kya? invitation link, or explore regional guides below.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#EE7A44] px-5 py-2.5 text-xs font-extrabold text-white shadow-xs transition hover:brightness-105"
              >
                <Home className="h-3.5 w-3.5" aria-hidden="true" /> Open Home
              </Link>
              <Link
                href="/explore"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF4F4] px-5 py-2.5 text-xs font-extrabold text-[#141923] transition hover:bg-[#FCE0CE]"
              >
                <Compass className="h-3.5 w-3.5 text-[#123f42]" aria-hidden="true" /> Explore India
              </Link>
            </div>
          </>
        ) : (
          <div role="status" className="mt-4 space-y-2">
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#EE7A44]" aria-hidden="true" />
            <h1 className="text-lg font-extrabold">Opening your shared plan…</h1>
            <p className="text-xs text-[#6B7280]">Taking you straight to Jaau Kya?</p>
          </div>
        )}
      </div>
    </main>
  );
}
