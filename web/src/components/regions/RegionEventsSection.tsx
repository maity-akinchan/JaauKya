"use client";

import { useEffect, useState } from "react";
import type { IndiaRegion, UpcomingEventsResponse } from "@jaaukya/shared";
import { Calendar, Sparkles } from "lucide-react";
import { fetchUpcomingEvents } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";

export function RegionEventsSection({
  session,
  region,
}: {
  session: AuthSession;
  region: IndiaRegion;
}) {
  const [eventsData, setEventsData] = useState<UpcomingEventsResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchUpcomingEvents(session, { regionCode: region.code })
      .then((res) => {
        if (!cancelled) setEventsData(res);
      })
      .catch(() => {
        // Non-blocking events banner
      });
    return () => {
      cancelled = true;
    };
  }, [session, region.code]);

  return (
    <section className="mt-8 rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
      <div className="flex items-center gap-2">
        <Calendar className="h-5 w-5 text-[#EE7A44]" aria-hidden="true" />
        <h2 className="text-lg font-extrabold text-[#141923]">Upcoming Events in {region.name}</h2>
      </div>

      {eventsData ? (
        <div className="mt-3 space-y-3">
          <div className="rounded-2xl bg-[#EAF6F0] p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-bold text-[#1D7A56]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Seasonal Highlights
            </p>
            <p className="mt-1 text-sm font-semibold text-[#141923]">{eventsData.aiOverview}</p>
            {eventsData.notice && <p className="mt-1 text-xs text-[#6B7280]">{eventsData.notice}</p>}
          </div>
          {eventsData.events.length === 0 ? (
            <p className="text-xs text-[#6B7280]">No seasonal events listed for this region yet.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {eventsData.events.map((evt) => (
                <article key={evt.id} className="rounded-2xl bg-[#FAF8F5] p-4">
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase text-[#EE7A44]">
                      {evt.category}
                    </span>
                    <span className="text-[11px] font-semibold text-[#6B7280]">{evt.dateLabel}</span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-extrabold text-[#141923]">{evt.title}</h3>
                  <p className="text-xs font-semibold text-[#6B7280]">{evt.venue}</p>
                  <p className="mt-1 text-xs text-[#6B7280]">{evt.summary}</p>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="mt-2 text-xs text-[#6B7280]">Loading seasonal calendar…</p>
      )}
    </section>
  );
}
