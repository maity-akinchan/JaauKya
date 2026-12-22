"use client";

import type { ConcernAnalysis } from "@jaaukya/shared";
import { AlertTriangle, CheckCircle2, Clock, HelpCircle, ShieldCheck } from "lucide-react";

const STATUS_META: Record<
  ConcernAnalysis["groundingStatus"],
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  RECORDED: {
    label: "From trip record",
    className: "bg-[#EAF6F0] text-[#1D7A56]",
    icon: CheckCircle2,
  },
  NEEDS_RECHECK: {
    label: "Needs recheck",
    className: "bg-[#FFF4EA] text-[#B85C14]",
    icon: AlertTriangle,
  },
  TIMING_CONFLICT: {
    label: "Timing overlap",
    className: "bg-[#FCE0CE] text-[#B85C14]",
    icon: Clock,
  },
  UNCONFIRMED: {
    label: "Not confirmed yet",
    className: "bg-[#F1F3F5] text-[#485565]",
    icon: HelpCircle,
  },
};

export function SaathiAnalysisCard({
  analysis,
  onFollowUp,
  onSendFeedback,
  sendingFeedback = false,
}: {
  analysis: ConcernAnalysis;
  onFollowUp?: (prompt: string) => void;
  onSendFeedback?: (analysis: ConcernAnalysis) => void;
  sendingFeedback?: boolean;
}) {
  const meta = STATUS_META[analysis.groundingStatus] ?? STATUS_META.UNCONFIRMED;
  const StatusIcon = meta.icon;

  return (
    <div className="mt-2.5 space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${meta.className}`}
        >
          <StatusIcon className="h-3 w-3" aria-hidden="true" />
          {meta.label}
        </span>
        {analysis.modelSource === "deterministic-fallback" && (
          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#6B7280]">
            Saved plan details
          </span>
        )}
      </div>

      {analysis.citations.length > 0 && (
        <details className="rounded-xl bg-white/80 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-bold text-[#123f42]">
            Verified checklist sources ({analysis.citations.length})
          </summary>
          <ul className="mt-2 space-y-1.5 text-[#374151]">
            {analysis.citations.map((c) => (
              <li key={c.taskId} className="border-t border-[#F2EFEA] pt-1.5 first:border-0 first:pt-0">
                <p className="font-semibold text-[#141923]">{c.question}</p>
                <p className="mt-0.5">
                  {c.answerText} · <span className="font-semibold">{c.owner}</span> ({c.date})
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}

      {analysis.backupOptionHighlight && (
        <div className="rounded-xl bg-[#EAF6F0] p-3 text-xs text-[#141923]">
          <p className="inline-flex items-center gap-1 font-extrabold text-[#1D7A56]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {analysis.backupOptionHighlight.label}
          </p>
          <p className="mt-0.5">{analysis.backupOptionHighlight.detail}</p>
          {analysis.backupOptionHighlight.reviewNote && (
            <p className="mt-0.5 text-[#485565]">{analysis.backupOptionHighlight.reviewNote}</p>
          )}
        </div>
      )}

      {analysis.suggestedChangePreview && (
        <div className="rounded-xl bg-[#FFF4EA] p-3 text-xs text-[#141923]">
          <p className="font-extrabold text-[#B85C14]">
            Suggested change · {analysis.suggestedChangePreview.field}
          </p>
          <p className="mt-0.5 font-bold">
            {analysis.suggestedChangePreview.currentValue} →{" "}
            {analysis.suggestedChangePreview.requestedValue}
          </p>
          <p className="mt-0.5 text-[#6B7280]">{analysis.suggestedChangePreview.impactNote}</p>
        </div>
      )}

      {onSendFeedback && (analysis.suggestedChangePreview || analysis.suggestedChecklistTask) && (
        <div className="text-xs">
          {!analysis.suggestedChangePreview && analysis.suggestedChecklistTask?.question && (
            <p className="mb-1.5 text-[#485565]">{analysis.suggestedChecklistTask.question}</p>
          )}
          <button
            type="button"
            disabled={sendingFeedback}
            onClick={() => onSendFeedback(analysis)}
            className="rounded-full bg-[#141923] px-3.5 py-1.5 font-bold text-white disabled:opacity-50"
          >
            {analysis.suggestedChangePreview ? "Request change" : "Ask the organiser"}
          </button>
        </div>
      )}

      {onFollowUp && analysis.followUpPrompts && analysis.followUpPrompts.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {analysis.followUpPrompts.slice(0, 3).map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onFollowUp(prompt)}
              className="rounded-full border border-[#E7E3DC] bg-white px-3 py-1 text-left text-[11px] font-bold text-[#123f42] transition hover:border-[#EE7A44] hover:bg-[#FFF4EA]"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
