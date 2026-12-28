"use client";

import type {
  HighlightCategory,
  Trip,
  TripDiff,
  TripReviewBrief,
  Version,
} from "@jaaukya/shared";
import { activePlan } from "@jaaukya/shared";
import {
  AlertCircle,
  Bus,
  CheckCircle2,
  Copy,
  ExternalLink,
  Hotel,
  IndianRupee,
  MapPin,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { ContextMenuTrigger } from "@/components/ui/ContextMenu";
import { useToast } from "@/components/ui/ToastProvider";
import { Tooltip } from "@/components/ui/Tooltip";

const CATEGORY_ICON: Record<HighlightCategory, typeof Hotel> = {
  stay: Hotel,
  return: Bus,
  backup: ShieldCheck,
  budget: IndianRupee,
  checks: CheckCircle2,
  group: Users,
};

export function ParentReviewCards({
  trip,
  version,
  brief,
  previousVersionNumber,
  diffSincePrevious,
  onAskSaathi,
}: {
  trip: Trip;
  version: Version;
  brief: TripReviewBrief;
  previousVersionNumber: number | null;
  diffSincePrevious: TripDiff | null;
  onAskSaathi: (prompt: string) => void;
}) {
  const plan = activePlan(trip);
  const places = plan.places ?? [];
  const { toast } = useToast();

  return (
    <div className="space-y-4">
      {/* AI / Smart Brief Header Card */}
      <div className="rounded-[26px] bg-white p-5 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF4EA] px-2.5 py-0.5 text-[11px] font-extrabold text-[#B85C14]">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Trip Highlights
            </span>
            <p className="mt-2 text-sm font-bold text-[#141923]">{brief.headline}</p>
          </div>
          <div className="shrink-0 text-right">
            <Tooltip label="Based on answered checklist items — not a safety guarantee" side="left">
              <span
                className={`inline-block cursor-help rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                  brief.readinessScore >= 80
                    ? "bg-[#EAF6F0] text-[#1D7A56]"
                    : brief.readinessScore >= 50
                      ? "bg-[#FFF4EA] text-[#B85C14]"
                      : "bg-[#FCE0CE] text-[#B85C14]"
                }`}
              >
                {brief.readinessLabel}
              </span>
            </Tooltip>
            <p className="mt-1 text-[11px] font-semibold text-[#6B7280]">
              {brief.readinessScore}% complete
            </p>
          </div>
        </div>

        {/* Readiness Progress Bar */}
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#F1F3F5]">
          <div
            className={`h-full rounded-full transition-all ${
              brief.readinessScore >= 80 ? "bg-[#1D7A56]" : "bg-[#EE7A44]"
            }`}
            style={{ width: `${brief.readinessScore}%` }}
          />
        </div>

        {/* What to Notice / Attention Flags */}
        {brief.attentionItems.length > 0 && (
          <div className="mt-4 space-y-1.5 border-t border-[#F3F4F6] pt-3">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#B85C14]">
              Worth checking
            </p>
            {brief.attentionItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onAskSaathi(item.prompt)}
                className="flex w-full items-center justify-between gap-2 rounded-xl bg-[#FFF4EA] px-3 py-2 text-left text-xs transition hover:bg-[#FCE0CE]"
              >
                <span className="flex min-w-0 items-center gap-2 font-semibold text-[#141923]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#B85C14]" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="shrink-0 font-extrabold text-[#B85C14]">Ask →</span>
              </button>
            ))}
          </div>
        )}

        {/* What changed since previous version */}
        {previousVersionNumber &&
          diffSincePrevious &&
          (diffSincePrevious.changed.length > 0 || diffSincePrevious.again.length > 0) && (
            <div className="mt-3 rounded-2xl bg-[#FAF8F5] p-3 text-xs">
              <p className="font-extrabold uppercase tracking-wide text-[#EE7A44]">
                Changed since v{previousVersionNumber}
              </p>
              <div className="mt-1.5 space-y-1">
                {diffSincePrevious.changed.slice(0, 3).map((line) => (
                  <p key={line} className="text-[#141923]">
                    • {line}
                  </p>
                ))}
                {diffSincePrevious.again.map((q) => (
                  <p key={q} className="flex items-center gap-1.5 font-semibold text-[#B85C14]">
                    <RefreshCw className="h-3 w-3 shrink-0" aria-hidden="true" /> Check again: {q}
                  </p>
                ))}
              </div>
            </div>
          )}
      </div>

      {/* Bento Highlight Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {brief.highlights.map((card) => {
          const Icon = CATEGORY_ICON[card.category];
          const surface =
            card.tone === "good"
              ? "bg-white border border-[#E7F3EC]"
              : card.tone === "attention"
                ? "bg-white border border-[#FCE0CE]"
                : "bg-white border border-[#ECEFF3]";
          const badgeClass =
            card.tone === "good"
              ? "bg-[#EAF6F0] text-[#1D7A56]"
              : card.tone === "attention"
                ? "bg-[#FFF4EA] text-[#B85C14]"
                : "bg-[#F1F3F5] text-[#485565]";

          return (
            <ContextMenuTrigger
              key={card.id}
              title={card.label}
              items={[
                {
                  id: "ask",
                  label: "Ask Safar Saathi about this",
                  icon: <MessageSquareText size={14} />,
                  onSelect: () => onAskSaathi(card.prompt),
                },
                {
                  id: "copy",
                  label: "Copy highlight",
                  icon: <Copy size={14} />,
                  onSelect: () => {
                    void navigator.clipboard?.writeText(`${card.label}: ${card.value} — ${card.detail}`).then(() => {
                      toast({ message: "Highlight copied!", tone: "success" });
                    });
                  },
                },
              ]}
            >
            <div className={`flex h-full flex-col justify-between rounded-[22px] p-4 shadow-xs transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-sm ${surface}`}>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6B7280]">
                    <Icon className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" />
                    {card.label}
                  </span>
                  {card.badge && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${badgeClass}`}>
                      {card.badge}
                    </span>
                  )}
                </div>
                <p className="mt-2 text-base font-extrabold leading-snug text-[#141923]">
                  {card.value}
                </p>
                <p className="mt-1 text-xs text-[#6B7280]">{card.detail}</p>
              </div>

              <button
                type="button"
                onClick={() => onAskSaathi(card.prompt)}
                className="mt-3 inline-flex w-fit items-center gap-1 text-[11px] font-extrabold text-[#123f42] hover:text-[#EE7A44]"
              >
                <MessageSquareText className="h-3 w-3" aria-hidden="true" />
                Ask Safar Saathi →
              </button>
            </div>
            </ContextMenuTrigger>
          );
        })}
      </div>

      {/* Why We Want to Go & Check-In Promise */}
      {(version.note || version.promise) && (
        <div className="rounded-[24px] bg-white p-4 shadow-xs space-y-3">
          {version.note && (
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#EE7A44]">
                Note from the group
              </p>
              <p className="mt-1 text-sm font-semibold text-[#141923]">{version.note}</p>
            </div>
          )}
          {version.promise && (
            <p className="rounded-2xl bg-[#EAF6F0] px-3.5 py-2.5 text-xs font-semibold text-[#141923]">
              <strong className="font-extrabold text-[#1D7A56]">Check-in promise:</strong>{" "}
              {version.promise}
            </p>
          )}
        </div>
      )}

      {/* Travelers Strip */}
      {trip.members.length > 0 && (
        <div className="rounded-[24px] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#6B7280]">
              Who’s going ({trip.members.length})
            </p>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {trip.members.map((m, i) => (
              <span
                key={`${m.name}-${i}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF4F4] px-3 py-1.5 text-xs font-bold text-[#141923]"
              >
                <Users className="h-3 w-3 text-[#123f42]" aria-hidden="true" />
                {m.name}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Shortlisted Places & Review Links (when attached to plan) */}
      {places.length > 0 && (
        <div className="rounded-[24px] bg-white p-4 shadow-xs">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#6B7280]">
            Shortlisted places &amp; reviews ({places.length})
          </p>
          <div className="mt-2.5 space-y-2">
            {places.slice(0, 6).map((place, idx) => (
              <div
                key={`${place.name}-${idx}`}
                className="flex items-start justify-between gap-3 rounded-2xl bg-[#FAF8F5] p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-[#141923]">
                    {place.name}
                    {place.notedRating ? (
                      <span className="ml-1.5 rounded-full bg-[#FFF4EA] px-2 py-0.5 text-[10px] font-extrabold text-[#B85C14]">
                        ★ {place.notedRating}
                      </span>
                    ) : null}
                  </p>
                  {place.notes && <p className="mt-0.5 text-[#6B7280]">{place.notes}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {place.mapUrl && (
                    <a
                      href={place.mapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-bold text-[#123f42] shadow-xs hover:bg-[#EAF4F4]"
                    >
                      <MapPin className="h-3 w-3" /> Map
                    </a>
                  )}
                  {place.reviewUrl && (
                    <a
                      href={place.reviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-bold text-[#EE7A44] shadow-xs hover:bg-[#FFF4EA]"
                    >
                      {place.reviewSourceLabel || "Reviews"} <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
