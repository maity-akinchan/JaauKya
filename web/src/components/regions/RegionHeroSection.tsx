"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  createTripFromRegionTemplate,
  PREDEFINED_TRIP_TEMPLATES,
  type IndiaRegion,
  type UserProfile,
} from "@jaaukya/shared";
import { MapPin } from "lucide-react";
import { RegionVectorArt } from "@/components/RegionVectorArt";
import { createTripFromRegion, plannerCount } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";
import { buildGoogleMapsUrl } from "@/lib/maps";

export function RegionHeroSection({
  session,
  profile,
  region,
}: {
  session: AuthSession;
  profile: UserProfile;
  region: IndiaRegion;
}) {
  const router = useRouter();
  const [count, setCount] = useState<{ code: string; value: number } | null>(null);
  const [usingPlan, setUsingPlan] = useState(false);
  const [planError, setPlanError] = useState("");

  useEffect(() => {
    let current = true;
    void plannerCount(session, region.code)
      .then((value) => {
        if (current && value) setCount({ code: region.code, value });
      })
      .catch(() => {
        /* Optional statistic. */
      });
    return () => {
      current = false;
    };
  }, [region.code, session]);

  const regionTemplates = useMemo(() => {
    const matching = PREDEFINED_TRIP_TEMPLATES.filter((t) => t.regionCode === region.code);
    if (matching.length > 0) return matching;
    const starter = createTripFromRegionTemplate(region.code);
    return [
      {
        templateId: starter.templateId ?? `tpl-${region.code.toLowerCase()}`,
        regionCode: region.code,
        tagline: region.tagline,
        trip: starter,
      },
    ];
  }, [region]);

  async function handleUsePlan() {
    setUsingPlan(true);
    setPlanError("");
    try {
      const created = await createTripFromRegion(session, region.code, {
        origin: profile.homeCity || undefined,
      });
      router.push(`/trips/${encodeURIComponent(created.id)}?mode=preview`);
    } catch (err) {
      setPlanError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setUsingPlan(false);
    }
  }

  return (
    <>
      <section className="rounded-[32px] bg-white p-6 shadow-xs sm:p-7">
        <div className="flex flex-col items-center gap-6 sm:flex-row">
          <div className="w-40 shrink-0 sm:w-44">
            <RegionVectorArt region={region} variant="arch" decorative={false} />
          </div>
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
              <span className="rounded-full bg-[#EAF4F4] px-3 py-1 text-xs font-bold text-[#141923]">
                {region.type === "ut" ? "Union Territory" : "State"} · {region.macroZone}
              </span>
              <span className="rounded-full bg-[#FFF4EA] px-3 py-1 text-xs font-bold text-[#B85C14]">
                Best months: {region.bestMonths}
              </span>
            </div>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#141923]">{region.name}</h1>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-sm font-semibold text-[#6B7280] sm:justify-start">
              <MapPin className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
              Capital: {region.capital}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-[#6B7280]">{region.tagline}</p>
            {count?.code === region.code && (
              <p className="mt-2 text-sm font-semibold text-[#1D7A56]">
                {count.value.toLocaleString("en-IN")}+ people have planned trips in this region
              </p>
            )}

            <div className="mt-3 flex flex-wrap justify-center gap-1.5 sm:justify-start">
              {region.highlights.map((hl) => (
                <a
                  key={hl}
                  target="_blank"
                  rel="noopener noreferrer"
                  href={buildGoogleMapsUrl({ query: [hl, region.name, "India"].join(", ") })}
                  className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-3 py-2 text-xs font-semibold text-[#141923] hover:underline"
                >
                  <MapPin size={14} aria-hidden />
                  {hl}
                </a>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="mt-6">
        <h2 className="mb-3 text-lg font-extrabold text-[#141923]">Predefined Trip Plans</h2>
        {planError && (
          <p role="alert" className="mb-3 rounded-2xl bg-[#FCE0CE] px-4 py-2.5 text-xs font-bold text-[#B85C14]">
            {planError}
          </p>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          {regionTemplates.map((tpl) => (
            <article key={tpl.templateId} className="rounded-[28px] bg-[#E6F3F6] p-5 shadow-xs">
              <p className="text-xs font-bold uppercase tracking-wide text-[#EE7A44]">
                Ready-to-customize itinerary
              </p>
              <h3 className="mt-1 text-lg font-extrabold text-[#141923]">{tpl.trip.title}</h3>
              <p className="mt-1 text-xs font-semibold text-[#6B7280]">
                {tpl.trip.destination} · {tpl.trip.dates}
              </p>
              <p className="mt-2 text-xs text-[#141923]">{tpl.tagline}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={usingPlan}
                  onClick={handleUsePlan}
                  className="rounded-full bg-[#EE7A44] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:opacity-95 disabled:opacity-50"
                >
                  {usingPlan ? "Opening plan…" : "Use this plan"}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
