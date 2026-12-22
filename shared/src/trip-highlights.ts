import {
  activePlan,
  calculateCost,
  evaluateTaskStatus,
  evaluateTimingShortfall,
  formatMoney,
  goingMembers,
} from "./engine.js";
import type { Trip, TripDiff } from "./schemas.js";

export type HighlightCategory =
  | "stay"
  | "return"
  | "backup"
  | "budget"
  | "checks"
  | "group";

export type HighlightTone = "good" | "attention" | "neutral";

export interface TripHighlightCard {
  id: string;
  category: HighlightCategory;
  tone: HighlightTone;
  label: string;
  value: string;
  detail: string;
  badge?: string;
  prompt: string;
}

export interface TripAttentionItem {
  id: string;
  label: string;
  prompt: string;
}

export interface TripReviewBrief {
  readinessScore: number;
  readinessLabel: "Ready to review" | "Mostly set" | "Needs details";
  headline: string;
  answeredCount: number;
  totalChecks: number;
  recheckCount: number;
  travelerCount: number;
  highlights: TripHighlightCard[];
  attentionItems: TripAttentionItem[];
  quickPrompts: string[];
}

export interface BuildTripReviewBriefOptions {
  includeCosts?: boolean;
  diffSincePrevious?: TripDiff | null;
}

/**
 * Deterministic, privacy-respecting trip brief & highlight generator.
 * Summarizes the exact data recorded in a trip or family proposal into
 * scannable highlight cards, attention flags, and contextual Safar Saathi prompts.
 */
export function buildTripReviewBrief(
  trip: Trip,
  options: BuildTripReviewBriefOptions = {}
): TripReviewBrief {
  const includeCosts = options.includeCosts ?? true;
  const plan = activePlan(trip);
  const members = goingMembers(trip);
  const travelerCount = members.length || trip.members.length;
  const timing = evaluateTimingShortfall(plan);
  const cost = includeCosts ? calculateCost(trip) : null;

  const stayName =
    plan.stay.trim() ||
    plan.itinerary.find((stop) => stop.category === "stay")?.title?.trim() ||
    "";
  const hasStay = stayName.length > 0;
  const hasReturn = Boolean(plan.bus.trim() || plan.departure.trim());
  const hasBackup = Boolean(
    plan.backupStay?.trim() || plan.backupRoute?.trim() || plan.backup.trim()
  );

  const visibleTasks = trip.tasks.filter((task) => task.visible !== false);
  let answeredCount = 0;
  let recheckCount = 0;
  const openQuestions: string[] = [];
  for (const task of visibleTasks) {
    const status = evaluateTaskStatus(trip, task);
    if (status === "Answered") {
      answeredCount++;
    } else {
      if (status === "Check again") recheckCount++;
      if (task.question.trim()) {
        openQuestions.push(task.question.trim());
      }
    }
  }
  const totalChecks = visibleTasks.length;
  const openCount = totalChecks - answeredCount;

  // Readiness score (0-100): purely plan completeness, never a safety guarantee
  let score = 0;
  const maxPoints = includeCosts ? 100 : 85;
  if (hasStay) score += 20;
  if (hasReturn) score += 20;
  if (hasBackup) score += 15;
  if (timing.shortBy === 0) score += 10;
  else if (timing.shortBy === null && hasReturn) score += 5;
  if (totalChecks > 0) {
    score += Math.round((answeredCount / totalChecks) * 20);
  } else {
    score += 10;
  }
  if (includeCosts && cost) {
    if (cost.shares[0] && cost.missing.length === 0) score += 15;
    else if (cost.shares[0]) score += 8;
  }
  const readinessScore = Math.max(0, Math.min(100, Math.round((score / maxPoints) * 100)));
  const readinessLabel: TripReviewBrief["readinessLabel"] =
    readinessScore >= 80
      ? "Ready to review"
      : readinessScore >= 50
        ? "Mostly set"
        : "Needs details";

  const highlights: TripHighlightCard[] = [];
  const attentionItems: TripAttentionItem[] = [];

  // 1. Stay & Rooms
  const stayMeta = [
    plan.nights > 0 ? `${plan.nights} ${plan.nights === 1 ? "night" : "nights"}` : "",
    plan.rooms > 0 ? `${plan.rooms} ${plan.rooms === 1 ? "room" : "rooms"}` : "",
    plan.backupStay?.trim() ? `Backup: ${plan.backupStay.trim()}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  highlights.push({
    id: "stay",
    category: "stay",
    tone: hasStay ? "good" : "attention",
    label: "Stay & rooms",
    value: hasStay ? stayName : "Stay undecided",
    detail: stayMeta || "No room count recorded yet",
    badge: hasStay ? (plan.backupStay?.trim() ? "Plan B set" : "Recorded") : "Pending",
    prompt: hasStay
      ? `Tell me about the stay at ${stayName} and any backup stay.`
      : "Has the group shortlisted a stay yet?",
  });
  if (!hasStay) {
    attentionItems.push({
      id: "missing-stay",
      label: "Stay is not finalized yet",
      prompt: "Has the group shortlisted a stay yet?",
    });
  }

  // 2. Return & Timing Buffer
  const returnSummary = [plan.bus.trim(), plan.departure.trim()].filter(Boolean).join(" · ");
  const hasTimingShortfall = timing.shortBy !== null && timing.shortBy > 0;
  const returnDetail = hasTimingShortfall
    ? `Runs ${timing.shortBy} min tight · finish outing by ${timing.latestEnd}`
    : timing.shortBy === 0 && timing.latestEnd
      ? `Buffer fits · latest outing end ${timing.latestEnd}`
      : plan.backupRoute?.trim()
        ? `Backup route: ${plan.backupRoute.trim()}`
        : `${plan.itinerary.length} planned ${plan.itinerary.length === 1 ? "stop" : "stops"}`;

  highlights.push({
    id: "return",
    category: "return",
    tone: !hasReturn || hasTimingShortfall ? "attention" : "good",
    label: "Return & timing",
    value: returnSummary || "Return undecided",
    detail: returnDetail,
    badge: hasTimingShortfall ? "Tight buffer" : hasReturn ? "Scheduled" : "Pending",
    prompt: hasTimingShortfall
      ? "Is there enough buffer time before the return departure?"
      : "What is the return transport and departure timing?",
  });
  if (!hasReturn) {
    attentionItems.push({
      id: "missing-return",
      label: "Return transport or departure time not set",
      prompt: "What is the return transport and departure timing?",
    });
  } else if (hasTimingShortfall) {
    attentionItems.push({
      id: "timing-shortfall",
      label: `Outing runs ${timing.shortBy} min past the return buffer (finish by ${timing.latestEnd})`,
      prompt: "Can we adjust the return time or finish the outing earlier?",
    });
  }

  // 3. Plan B / Backup (keep value and secondary detail aligned without duplication)
  const backupEntries = [
    plan.backup.trim() ? { value: plan.backup.trim(), labeled: `Indoor: ${plan.backup.trim()}` } : null,
    plan.backupStay?.trim() ? { value: plan.backupStay.trim(), labeled: `Stay: ${plan.backupStay.trim()}` } : null,
    plan.backupRoute?.trim() ? { value: plan.backupRoute.trim(), labeled: `Route: ${plan.backupRoute.trim()}` } : null,
  ].filter((entry): entry is { value: string; labeled: string } => entry !== null);

  highlights.push({
    id: "backup",
    category: "backup",
    tone: hasBackup ? "good" : "neutral",
    label: "Prepared Plan B",
    value: backupEntries[0]?.value ?? "No backup recorded",
    detail:
      backupEntries.length > 1
        ? backupEntries
            .slice(1)
            .map((e) => e.labeled)
            .join(" · ")
        : hasBackup
          ? "Ready if plans shift"
          : "Ask the group what they’ll do if plans change",
    badge: hasBackup ? `${backupEntries.length} ready` : "Optional",
    prompt: "What is the backup plan if the schedule or weather changes?",
  });

  // 4. Budget & Quotes (only when costs are visible)
  if (includeCosts && cost) {
    const share = cost.shares[0];
    const missingCount = cost.missing.length;
    const overBudget = Boolean(share && trip.budget > 0 && share > trip.budget);
    const budgetDetail =
      missingCount > 0
        ? `${missingCount} ${missingCount === 1 ? "quote" : "quotes"} pending (${cost.missing.slice(0, 2).join(", ")})`
        : trip.budget > 0 && share
          ? overBudget
            ? `Above ${formatMoney(trip.budget)} target`
            : `Within ${formatMoney(trip.budget)} target`
          : `${plan.prices.length} quoted ${plan.prices.length === 1 ? "item" : "items"}`;

    highlights.push({
      id: "budget",
      category: "budget",
      tone: overBudget || missingCount > 0 || !share ? "attention" : "good",
      label: "Budget per person",
      value: share ? formatMoney(share) : "Quotes pending",
      detail: budgetDetail,
      badge: overBudget
        ? "Over target"
        : missingCount > 0
          ? `${missingCount} pending`
          : share
            ? "Quoted"
            : "Pending",
      prompt: "Break down the per-person budget and any missing quotes.",
    });

    if (missingCount > 0) {
      attentionItems.push({
        id: "missing-quotes",
        label: `${missingCount} expense ${missingCount === 1 ? "quote is" : "quotes are"} pending: ${cost.missing.slice(0, 2).join(", ")}`,
        prompt: "Which trip costs are still waiting for a quote?",
      });
    } else if (overBudget) {
      attentionItems.push({
        id: "over-budget",
        label: `Estimate (${formatMoney(share!)}) is above the ${formatMoney(trip.budget)} per-person target`,
        prompt: "Why is the trip estimate above the target budget?",
      });
    }
  } else {
    // Group card takes the 4th slot when costs are hidden
    highlights.push({
      id: "group",
      category: "group",
      tone: travelerCount > 0 ? "neutral" : "attention",
      label: "Travel group",
      value: `${travelerCount} ${travelerCount === 1 ? "traveler" : "travelers"}`,
      detail:
        members.length > 0
          ? members
              .slice(0, 3)
              .map((m) => m.name)
              .join(", ") + (members.length > 3 ? ` +${members.length - 3}` : "")
          : "Traveler names hidden in this share",
      badge: "Costs hidden",
      prompt: "Who is going on this trip?",
    });
  }

  // 5. Checklist Readiness
  if (totalChecks > 0) {
    highlights.push({
      id: "checks",
      category: "checks",
      tone: openCount === 0 ? "good" : "attention",
      label: "Group checks",
      value: `${answeredCount} / ${totalChecks} answered`,
      detail:
        recheckCount > 0
          ? `${recheckCount} marked “Check again” after edits`
          : openCount > 0
            ? `Open: ${openQuestions[0] ?? `${openCount} still unanswered`}`
            : "All shared checks have recorded answers",
      badge: openCount === 0 ? "Complete" : `${openCount} open`,
      prompt: openQuestions[0] ?? "Summarize the answered checks for this trip.",
    });
    if (recheckCount > 0) {
      attentionItems.push({
        id: "recheck-tasks",
        label: `${recheckCount} ${recheckCount === 1 ? "check needs" : "checks need"} to be reconfirmed after plan changes`,
        prompt: "Which checklist items need to be checked again?",
      });
    } else if (openCount > 0 && openQuestions[0]) {
      attentionItems.push({
        id: "open-checks",
        label: `${openCount} open ${openCount === 1 ? "check" : "checks"}: ${openQuestions[0]}`,
        prompt: openQuestions[0],
      });
    }
  }

  if (options.diffSincePrevious?.again.length) {
    attentionItems.unshift({
      id: "diff-again",
      label: `Reconfirm after update: ${options.diffSincePrevious.again[0]}`,
      prompt: options.diffSincePrevious.again[0],
    });
  }

  // Headline synthesis
  const nightsPart = plan.nights > 0 ? `${plan.nights}-night ` : "";
  const destPart = trip.destination.trim() || trip.title.trim() || "trip";
  const summaryBits = [
    `${nightsPart}${destPart} plan for ${travelerCount} ${travelerCount === 1 ? "traveler" : "travelers"}`,
    hasStay && hasBackup ? "stay & Plan B set" : hasStay ? "stay recorded" : "stay pending",
    totalChecks > 0
      ? openCount === 0
        ? "all checks answered"
        : `${openCount} ${openCount === 1 ? "check" : "checks"} open`
      : "",
  ].filter(Boolean);
  const headline = summaryBits.join(" · ");

  // Contextual quick prompts (deduplicated, max 4)
  const promptCandidates = [
    ...attentionItems.map((a) => a.prompt),
    hasStay ? `Check details about ${stayName}` : "Has a stay been shortlisted?",
    "What is the backup plan if things change?",
    includeCosts ? "Break down the per-person budget." : "What is the return timing?",
  ];
  const quickPrompts: string[] = [];
  for (const p of promptCandidates) {
    const trimmed = p.trim();
    if (trimmed && !quickPrompts.includes(trimmed)) {
      quickPrompts.push(trimmed);
    }
    if (quickPrompts.length >= 4) break;
  }

  return {
    readinessScore,
    readinessLabel,
    headline,
    answeredCount,
    totalChecks,
    recheckCount,
    travelerCount,
    highlights,
    attentionItems: attentionItems.slice(0, 4),
    quickPrompts,
  };
}
