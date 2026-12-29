import { ConcernAnalysis, ConcernCitation, Task, Trip } from "../schemas.js";
import { calculateCost } from "./cost.js";
import { activePlan, evaluateTimingShortfall, formatMoney, goingMembers } from "./format.js";
import { evaluateTaskStatus } from "./tasks.js";

type ConcernLanguage = "hi-IN" | "en-IN" | "bn-IN" | "hinglish";

interface KeywordGroup {
  item: string;
  queryTerms: string[];
  taskTerms: string[];
  fallbackQuestion: string;
}

const KEYWORD_GROUPS: KeywordGroup[] = [
  {
    item: "Stay",
    queryTerms: ["heater", "heating", "thand", "ठंड", "ঠান্ডা", "হিটার", "गरम"],
    taskTerms: ["heat", "heater", "heating"],
    fallbackQuestion: "Does the room include heating and what is the extra charge?",
  },
  {
    item: "Stay",
    queryTerms: ["cancel", "cancellation", "refund"],
    taskTerms: ["cancel"],
    fallbackQuestion: "What are the stay cancellation terms?",
  },
  {
    item: "Return",
    queryTerms: ["fare", "ticket", "kiraya", "ভাড়া", "price", "bus"],
    taskTerms: ["fare", "return", "bus"],
    fallbackQuestion: "What is the confirmed return bus timing and fare?",
  },
  {
    item: "Pickup",
    queryTerms: ["pickup", "stop", "distance", "door", "दूर", "কত দূর"],
    taskTerms: ["pickup", "stop", "far", "bus"],
    fallbackQuestion: "How far is the stay from the pickup point?",
  },
  {
    item: "Occupancy",
    queryTerms: ["fit", "occupancy", "share", "kitne log", "কজন"],
    taskTerms: ["fit", "rooms", "quoted"],
    fallbackQuestion: "Will the quoted rooms fit everyone in the group?",
  },
  {
    item: "Outing",
    queryTerms: ["solang", "snow", "barf", "बर्फ", "backup", "indoor"],
    taskTerms: ["outing", "backup", "indoor", "opening", "warm"],
    fallbackQuestion: "What is the indoor backup if the outing is skipped?",
  },
];

const STOP_WORDS = new Set([
  "there", "about", "where", "which", "their", "would", "could", "should", "hotel", "rooms",
]);

function pickLang(language: ConcernLanguage, bn: string, hi: string, en: string): string {
  if (language === "bn-IN") return bn;
  if (language === "hi-IN" || language === "hinglish") return hi;
  return en;
}

function buildFallbackResult(
  language: ConcernLanguage,
  groundingStatus: ConcernAnalysis["groundingStatus"],
  answerSummary: string,
  opts: {
    citations?: ConcernCitation[];
    suggestedChecklistTask?: ConcernAnalysis["suggestedChecklistTask"];
    suggestedChangePreview?: ConcernAnalysis["suggestedChangePreview"];
  } = {}
): ConcernAnalysis {
  return {
    language,
    groundingStatus,
    answerSummary,
    citations: opts.citations ?? [],
    suggestedChecklistTask: opts.suggestedChecklistTask ?? null,
    suggestedChangePreview: opts.suggestedChangePreview ?? null,
    modelSource: "deterministic-fallback",
  };
}

function toCitation(task: Task): ConcernCitation | null {
  const answer = task.answers[task.answers.length - 1];
  if (!answer) return null;
  return {
    taskId: task.id,
    question: task.question,
    answerText: answer.text,
    owner: answer.owner || task.owner || "Group member",
    source: answer.source || "Recorded check",
    date: answer.date,
  };
}

/**
 * Deterministic multilingual fallback concern matcher (Hindi, Bengali, English, Hinglish).
 * Used when the AI provider is unavailable or offline — never fabricates answers.
 */
export function matchConcernLocally(
  trip: Trip,
  question: string,
  language: ConcernLanguage = "en-IN"
): ConcernAnalysis {
  const q = question.toLowerCase();
  const plan = activePlan(trip);
  const timing = evaluateTimingShortfall(plan);

  // Preserve the actual request, including its language and time. A time
  // mentioned in a question is not necessarily a new deadline.
  const mentionsEarlierTime =
    /(?:return|come back|be back|reach home|finish|leave|वापस|लौट|wapas|ফিরে|ফেরো|ফিরতে)/i.test(q) &&
    /(?:earlier|before|by |\d|dark|andhera|shaam|paanch|chaar|पहले|बजे|মধ্যে|সন্ধ্যা|আগে)/i.test(q);

  if (mentionsEarlierTime && plan.departure) {
    return buildFallbackResult(
      language,
      timing.shortBy ? "TIMING_CONFLICT" : "UNCONFIRMED",
      pickLang(
        language,
        `বর্তমান রিটার্ন বাস ${plan.departure}-এ। সময় বদলালে ভাড়ার কোটেশন ও আউটিং সময় আবার যাচাই করতে হবে।`,
        `Abhi return bus ${plan.departure} ki hai. Agar time badalta hai toh naya bus quote aur outing finish time dobara check karna hoga.`,
        `The planned return service departs at ${plan.departure}. A different time would need a fresh quote and a check of the last outing.`
      ),
      {
        suggestedChecklistTask: {
          question: "Recheck return bus quote and finish time for earlier arrival",
          item: "Return",
        },
        suggestedChangePreview: {
          field: "Return / Finish time",
          currentValue: plan.end ? `Finish ${plan.end} · Bus ${plan.departure}` : `Bus ${plan.departure}`,
          requestedValue: question.trim(),
          impactNote:
            timing.shortBy && timing.shortBy > 0
              ? `Current plan is already short by ${timing.shortBy} min (finish by ${timing.latestEnd}). Existing return fare quote must be rechecked if bus timing changes.`
              : "Changing the return bus timing will reopen the return fare quote and pickup timing check.",
        },
      }
    );
  }

  const matchedGroup = KEYWORD_GROUPS.find((g) => g.queryTerms.some((term) => q.includes(term)));
  const candidates = matchedGroup
    ? trip.tasks.filter(
        (t) =>
          t.item === matchedGroup.item &&
          matchedGroup.taskTerms.some((term) => t.question.toLowerCase().includes(term))
      )
    : trip.tasks.filter((t) =>
        t.question
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, "")
          .split(/\s+/)
          .filter((w) => w.length > 4 && !STOP_WORDS.has(w))
          .some((word) => q.includes(word))
      );

  const answered = candidates.filter((t) => evaluateTaskStatus(trip, t) === "Answered" && t.answers.at(-1)?.text.trim());
  if (answered.length > 0) {
    const citations = answered.map(toCitation).filter((c): c is ConcernCitation => c !== null);
    const first = citations[0];
    return buildFallbackResult(
      language,
      "RECORDED",
      pickLang(
        language,
        `${first.owner} (${first.date}) জানিয়েছেন: ${first.answerText}`,
        `${first.owner} ne ${first.date} ko check kiya: ${first.answerText}`,
        `${first.owner} checked on ${first.date}: ${first.answerText}`
      ),
      { citations }
    );
  }

  const needsRecheck = candidates.find((t) => evaluateTaskStatus(trip, t) === "Check again");
  if (needsRecheck) {
    return buildFallbackResult(
      language,
      "NEEDS_RECHECK",
      pickLang(
        language,
        `প্ল্যান বদলে যাওয়ায় "${needsRecheck.question}" আবার যাচাই করতে হবে।`,
        `Plan badalne ke baad "${needsRecheck.question}" dobara confirm karna baaki hai.`,
        `Plan details changed, so "${needsRecheck.question}" needs to be checked again.`
      ),
      {
        suggestedChecklistTask: {
          question: needsRecheck.question,
          item: needsRecheck.item,
        },
      }
    );
  }

  // Grounded plan-level synthesis when no checklist task directly answered.
  // 1. General Stay overview (excludes specific unconfirmed amenity questions)
  if (
    /^(?:tell me about the stay\b|check details about\b|where are (?:you|they|we) staying|which (?:hotel|stay|homestay)|what is the stay|has (?:the group|a) (?:shortlisted )?a? ?stay|kahan ruk|kaunse hotel|কোথায় থাক|কোন হোটেলে)/i.test(
      q.trim()
    ) &&
    plan.stay.trim()
  ) {
    const stayName = plan.stay.trim();
    const citations = trip.tasks
      .filter((t) => t.visible !== false && t.item === "Stay" && evaluateTaskStatus(trip, t) === "Answered" && t.answers.at(-1)?.text.trim())
      .slice(0, 2)
      .map(toCitation)
      .filter((c): c is ConcernCitation => c !== null);
    const meta = [
      plan.nights > 0 ? `${plan.nights} ${plan.nights === 1 ? "night" : "nights"}` : "",
      plan.rooms > 0 ? `${plan.rooms} ${plan.rooms === 1 ? "room" : "rooms"}` : "",
      plan.backupStay?.trim() ? `Backup stay: ${plan.backupStay.trim()}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return buildFallbackResult(
      language,
      "RECORDED",
      pickLang(
        language,
        `থাকার জায়গা: ${stayName}${meta ? ` (${meta})` : ""}।`,
        `Planned stay: ${stayName}${meta ? ` (${meta})` : ""}.`,
        `Planned stay is ${stayName}${meta ? ` (${meta})` : ""}.`
      ),
      { citations }
    );
  }

  // 2. Budget & per-person cost breakdown
  if (/\b(budget|per-person|per person|costs?|expenses?|quotes?|missing quotes?|over target|kharcha|kharch)\b|खर्च|बजट|খরচ|বাজেট/i.test(q)) {
    const cost = calculateCost(trip);
    const share = cost.shares[0];
    if (share || plan.prices.length > 0) {
      const shareLabel = share ? formatMoney(share) : "unquoted";
      const targetNote =
        trip.budget > 0
          ? share && share > trip.budget
            ? ` (above ${formatMoney(trip.budget)} target)`
            : ` (target ${formatMoney(trip.budget)})`
          : "";
      const missingNote =
        cost.missing.length > 0 ? ` Pending quotes: ${cost.missing.join(", ")}.` : " All listed items have quotes.";
      return buildFallbackResult(
        language,
        cost.missing.length === 0 && Boolean(share) ? "RECORDED" : "UNCONFIRMED",
        pickLang(
          language,
          `বর্তমান মাথাপিছু হিসাব ${shareLabel}${targetNote}।${cost.missing.length > 0 ? ` বাকি কোটেশন: ${cost.missing.join(", ")}।` : ""}`,
          `Abhi per-person estimate ${shareLabel} hai${targetNote}.${cost.missing.length > 0 ? ` Pending quotes: ${cost.missing.join(", ")}.` : " Sabhi quotes recorded hain."}`,
          `Current per-person estimate is ${shareLabel}${targetNote}.${missingNote}`
        ),
        {
          suggestedChecklistTask:
            cost.missing.length > 0
              ? { question: `Confirm pending quotes: ${cost.missing.slice(0, 2).join(", ")}`, item: "Budget" }
              : null,
        }
      );
    }
  }

  // 3. Who is going / group members
  if (/\b(who is going|who's going|who’s going|who all|who is traveling|travelers|group members|companions|friends going|kaun kaun)\b|कौन कौन|कितने लोग|কারা যাচ্ছে/i.test(q)) {
    const members = goingMembers(trip);
    const list = members.length > 0 ? members : trip.members;
    if (list.length > 0) {
      const names = list.map((m) => m.name).join(", ");
      return buildFallbackResult(
        language,
        "RECORDED",
        pickLang(
          language,
          `এই ট্রিপে ${list.length} জন যাচ্ছেন: ${names}।`,
          `Is trip par ${list.length} log jaa rahe hain: ${names}.`,
          `${list.length} ${list.length === 1 ? "traveler is" : "travelers are"} listed on this plan: ${names}.`
        )
      );
    }
  }

  // 4. Prepared Plan B / backup options
  if (/\b(backup plan|plan b|backup stay|backup route|if plans? change|if things change|weather changes|schedule changes|road closes?)\b|प्लान बी|रास्ता बंद|বিকল্প/i.test(q)) {
    const parts = [
      plan.backup.trim() ? `Indoor/activity backup: ${plan.backup.trim()}` : "",
      plan.backupStay?.trim() ? `Backup stay: ${plan.backupStay.trim()}` : "",
      plan.backupRoute?.trim() ? `Alternate route: ${plan.backupRoute.trim()}` : "",
    ].filter(Boolean);
    if (parts.length > 0) {
      const joined = parts.join(" · ");
      return buildFallbackResult(
        language,
        "RECORDED",
        pickLang(
          language,
          `পরিকল্পনায় নথিভুক্ত প্ল্যান B: ${joined}। যাত্রার আগে স্থানীয় নির্দেশিকা দেখে নিন।`,
          `Plan mein yeh Plan B options recorded hain: ${joined}. Nikalne se pehle local advisory zaroor check karein.`,
          `Recorded Plan B options: ${joined}. Please check local advisories before travel.`
        )
      );
    }
  }

  // 5. Return transport & timing buffer
  if (/\b(return transport|departure timing|return timing|return service|buffer time|return departure)\b|वापसी कब|कब लौटेंगे|ফেরার সময়|ফেরার বাস/i.test(q)) {
    const ret = [plan.bus.trim(), plan.departure.trim()].filter(Boolean).join(" at ");
    if (ret) {
      if (timing.shortBy && timing.shortBy > 0) {
        return buildFallbackResult(
          language,
          "TIMING_CONFLICT",
          pickLang(
            language,
            `ফেরার পরিষেবা (${ret})-এর আগে বাফার ${timing.shortBy} মিনিট কম পড়ছে (${timing.latestEnd}-এর মধ্যে আউটিং শেষ করা প্রয়োজন)।`,
            `Return (${ret}) se pehle buffer ${timing.shortBy} min tight hai (outing ${timing.latestEnd} tak khatam karni hogi).`,
            `Return is scheduled via ${ret}, but the last outing runs ${timing.shortBy} min past the buffer (finish by ${timing.latestEnd}).`
          ),
          {
            suggestedChecklistTask: {
              question: `Adjust outing end time to ${timing.latestEnd} or pick a later return`,
              item: "Return",
            },
          }
        );
      }
      return buildFallbackResult(
        language,
        "RECORDED",
        pickLang(
          language,
          `নথিভুক্ত ফেরার ব্যবস্থা: ${ret}${plan.backupRoute?.trim() ? ` (বিকল্প রুট: ${plan.backupRoute.trim()})` : ""}।`,
          `Recorded return plan: ${ret}${plan.backupRoute?.trim() ? ` (Backup route: ${plan.backupRoute.trim()})` : ""}.`,
          `Recorded return transport: ${ret}${timing.latestEnd ? ` (buffer fits if outing ends by ${timing.latestEnd})` : ""}${plan.backupRoute?.trim() ? ` · Backup route: ${plan.backupRoute.trim()}` : ""}.`
        )
      );
    }
  }

  // 6. Checklist summary / open / recheck items
  if (/\b(summarize the answered checks|checklist items|open checks|unanswered|checked again|pending checks)\b|चेकलिस्ट|চেকলিস্ট/i.test(q)) {
    const visibleTasks = trip.tasks.filter((t) => t.visible !== false);
    const ansTasks = visibleTasks.filter((t) => evaluateTaskStatus(trip, t) === "Answered" && t.answers.at(-1)?.text.trim());
    const recheckTasks = visibleTasks.filter((t) => evaluateTaskStatus(trip, t) === "Check again");
    const pendingTasks = visibleTasks.filter((t) => evaluateTaskStatus(trip, t) !== "Answered");
    if (visibleTasks.length > 0) {
      if (recheckTasks.length > 0) {
        return buildFallbackResult(
          language,
          "NEEDS_RECHECK",
          `${ansTasks.length} of ${visibleTasks.length} checks answered. Needs reconfirmation after edits: ${recheckTasks.map((t) => t.question).join("; ")}.`,
          { suggestedChecklistTask: { question: recheckTasks[0].question, item: recheckTasks[0].item } }
        );
      }
      const citations = ansTasks.slice(0, 3).map(toCitation).filter((c): c is ConcernCitation => c !== null);
      return buildFallbackResult(
        language,
        pendingTasks.length === 0 ? "RECORDED" : "UNCONFIRMED",
        pendingTasks.length === 0
          ? `All ${visibleTasks.length} shared checklist questions have recorded answers.`
          : `${ansTasks.length} of ${visibleTasks.length} checks answered. Still open: ${pendingTasks.slice(0, 2).map((t) => t.question).join("; ")}.`,
        {
          citations,
          suggestedChecklistTask: pendingTasks[0] ? { question: pendingTasks[0].question, item: pendingTasks[0].item } : null,
        }
      );
    }
  }

  // 7. Itinerary & dates overview
  if (/\b(itinerary|day-by-day|day by day|daily plan|travel dates|which dates|when is the trip)\b|कब जा रहे|शेड्यूल|কবে যাচ্ছ|সূচি/i.test(q)) {
    const stops = plan.itinerary.slice(0, 4).map((s) => `Day ${s.day}: ${s.title}`).join(" · ");
    const route = [trip.origin, trip.destination].filter(Boolean).join(" → ");
    if (route || trip.dates || stops) {
      return buildFallbackResult(
        language,
        "RECORDED",
        [route || trip.title, trip.dates ? `(${trip.dates})` : "", stops ? `— ${stops}` : ""].filter(Boolean).join(" ")
      );
    }
  }

  return buildFallbackResult(
    language,
    "UNCONFIRMED",
    pickLang(
      language,
      "দল এখনো এটি নিশ্চিত করেনি। আপনি চাইলে এটি চেকলিস্টে যোগ করে তাদের জিজ্ঞেস করতে পারেন।",
      "Group ne abhi yeh confirm nahi kiya hai. Kya aap isse checklist mein add karke poochna chahengi?",
      "The group has not confirmed this yet. Would you like to add it as a checklist question for them?"
    ),
    {
      suggestedChecklistTask: {
        question: question.trim().length >= 8 ? question.trim() : matchedGroup?.fallbackQuestion ?? question.trim(),
        item: matchedGroup?.item ?? "Plan",
      },
    }
  );
}
