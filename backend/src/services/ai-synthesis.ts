import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import {
  moderateTextLocally,
  type CommunityThread,
  type ExternalSearchResult,
  type IndiaRegion,
  type Spot,
  type UpcomingEvent,
} from "@jaaukya/shared";
import { logStructured } from "../lib/http.js";
import {
  fenceUntrustedData,
  ResilientLlmService,
  violatesSafetyOrWeatherGuard,
  type LlmProviderPort,
} from "./llm-provider.js";

export type SynthesisInput =
  | {
      mode: "places";
      query: string;
      region?: IndiaRegion;
      spots: Spot[];
      communityMentions: CommunityThread[];
      externalResults: ExternalSearchResult[];
    }
  | {
      mode: "events";
      query?: string;
      region: IndiaRegion;
      events: UpcomingEvent[];
      externalResults: ExternalSearchResult[];
    };

export interface SynthesisResult {
  aiOverview: string;
  usedAi: boolean;
}

export interface PlaceReviewsSynthesisInput {
  name: string;
  city: string;
  externalReviews: ExternalSearchResult[];
  locationAddress?: string;
}

export interface AiSynthesisPort {
  synthesizePlacesAndEvents(input: SynthesisInput): Promise<SynthesisResult>;
  synthesizePlaceReviews?(input: PlaceReviewsSynthesisInput): Promise<{ summary: string; usedAi: boolean }>;
}

const DEFAULT_TIMEOUT_MS = 4500;

function isSafeText(text: string): boolean {
  return moderateTextLocally(text).status === "APPROVED";
}

export function buildDeterministicOverview(input: SynthesisInput): string {
  const safeQuery =
    input.query && isSafeText(input.query) ? input.query.trim() : "";

  if (input.mode === "places") {
    const scopeLabel = input.region ? `${input.region.name} (${input.region.bestMonths})` : "India";
    const safeSpots = input.spots.filter((s) => isSafeText(`${s.name} ${s.city}`));
    const safeExternal = input.externalResults.filter((r) => isSafeText(`${r.title} ${r.snippet}`));

    if (safeSpots.length === 0 && input.communityMentions.length === 0 && safeExternal.length === 0) {
      const queryFrag = safeQuery ? ` matched "${safeQuery}"` : " matched your search";
      return `No saved places${queryFrag} in ${scopeLabel} yet. Try searching with a city name or add a community spot to help fellow travelers.`;
    }
    const topSpots = safeSpots
      .slice(0, 3)
      .map((s) => `${s.name} (${s.category} · ${s.city})`)
      .join(", ");
    const parts: string[] = [];
    if (topSpots) {
      const forQuery = safeQuery ? ` for "${safeQuery}"` : "";
      parts.push(`Top matches in ${scopeLabel}${forQuery}: ${topSpots}.`);
    }
    if (input.communityMentions.length > 0) {
      parts.push(
        `${input.communityMentions.length} community ${input.communityMentions.length === 1 ? "discussion" : "discussions"} mention related local tips.`
      );
    }
    if (safeExternal.length > 0) {
      parts.push(`Includes ${safeExternal.length} web search highlights for fresh context.`);
    }
    return parts.join(" ");
  }

  const queryNote = safeQuery ? ` matching "${safeQuery}"` : "";
  const safeEvents = input.events.filter((e) => isSafeText(`${e.title} ${e.dateLabel}`));
  const safeExternal = input.externalResults.filter((r) => isSafeText(`${r.title} ${r.snippet}`));

  if (safeEvents.length === 0 && safeExternal.length === 0) {
    return `No seasonal events${queryNote} are listed for ${input.region.name} right now. Typical seasonal window: ${input.region.bestMonths}.`;
  }
  const topEvents = safeEvents
    .slice(0, 3)
    .map((e) => `${e.title} (${e.dateLabel})`)
    .join(", ");
  const externalNote =
    safeExternal.length > 0
      ? ` Plus ${safeExternal.length} live web results.`
      : "";
  return `Cultural & seasonal highlights for ${input.region.name}${queryNote}: ${topEvents || "see regional highlights"}. Typical travel window: ${input.region.bestMonths}.${externalNote}`;
}

export class AwsAiSynthesisService implements AiSynthesisPort {
  private readonly llm: LlmProviderPort | null;

  constructor(
    modelId: string = process.env.BEDROCK_MODEL_ID ?? "qwen.qwen3-32b-v1:0",
    bedrock: Pick<BedrockRuntimeClient, "send"> | null = new BedrockRuntimeClient({}),
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
    llmOverride?: LlmProviderPort | null
  ) {
    if (llmOverride !== undefined) {
      this.llm = llmOverride;
    } else if (bedrock === null && !process.env.GEMINI_API_KEY?.trim()) {
      this.llm = null;
    } else {
      this.llm = new ResilientLlmService({
        bedrockModelId: modelId,
        bedrockClient: bedrock,
        defaultTimeoutMs: timeoutMs,
      });
    }
  }

  async synthesizePlacesAndEvents(input: SynthesisInput): Promise<SynthesisResult> {
    const fallback = buildDeterministicOverview(input);
    if (!this.llm) {
      return { aiOverview: fallback, usedAi: false };
    }

    const contextPayload =
      input.mode === "places"
        ? {
            mode: "places",
            query: input.query,
            region: input.region
              ? { name: input.region.name, capital: input.region.capital, bestMonths: input.region.bestMonths }
              : null,
            spots: input.spots.slice(0, 6).map((s) => ({
              name: s.name,
              category: s.category,
              city: s.city,
              summary: s.summary,
              averageRating: s.averageRating,
              source: s.source,
            })),
            communityTips: input.communityMentions.slice(0, 4).map((t) => ({
              title: t.title,
              postType: t.postType,
              summary: t.body.slice(0, 180),
            })),
            externalResults: input.externalResults.slice(0, 4),
          }
        : {
            mode: "events",
            query: input.query ?? "",
            region: {
              name: input.region.name,
              capital: input.region.capital,
              bestMonths: input.region.bestMonths,
            },
            events: input.events.slice(0, 6).map((e) => ({
              title: e.title,
              dateLabel: e.dateLabel,
              venue: e.venue,
              category: e.category,
              summary: e.summary,
            })),
            externalResults: input.externalResults.slice(0, 4),
          };

    const res = await this.llm.generateText({
      systemInstruction: [
        "You are the Jaau Kya? travel discovery assistant for India.",
        "Explore showcases Featured Pre-Planned Trips and regional highlights, while travelers can also build custom plans with their own map-pinned stays, restaurants, and review links.",
        "Summarize the provided places, community notes, and seasonal events concisely in 2-3 calm sentences.",
        "STRICT RULES:",
        "1. Use ONLY the fenced untrusted_data context. NEVER invent bookings, prices, ticket availability, or unverified timings.",
        "2. NEVER state weather forecasts, temperature predictions, rain/snow predictions, or road/travel safety guarantees or numerical safety scores.",
        "3. Mention seasonal month ranges only if present in context.",
        "4. Never mention cloud services or AI model names.",
      ].join("\n"),
      userPrompt: fenceUntrustedData("discovery_context", contextPayload),
      maxTokens: 450,
      timeoutMs: this.timeoutMs,
    });

    if (!res) {
      return { aiOverview: fallback, usedAi: false };
    }
    if (violatesSafetyOrWeatherGuard(res.value)) {
      logStructured("WARN", "ai_synthesis_guard_rejected", { provider: res.provider });
      return { aiOverview: fallback, usedAi: false };
    }
    return { aiOverview: res.value, usedAi: true };
  }

  async synthesizePlaceReviews(input: {
    name: string;
    city: string;
    externalReviews: ExternalSearchResult[];
    locationAddress?: string;
  }): Promise<{ summary: string; usedAi: boolean }> {
    const fallback =
      input.externalReviews.length > 0
        ? `Found ${input.externalReviews.length} public review references for ${input.name}${input.city ? ` in ${input.city}` : ""}. Tap any link to verify current details.`
        : input.locationAddress
        ? `Located at ${input.locationAddress}. Add your own booking quote or review link so your group and family can check details.`
        : `Shortlisted ${input.name}${input.city ? ` (${input.city})` : ""}. Attach a map pin or review link so everyone can inspect it.`;

    if (!this.llm || input.externalReviews.length === 0) {
      return { summary: fallback, usedAi: false };
    }

    const res = await this.llm.generateText({
      systemInstruction: [
        "Summarize the public review snippets for this Indian travel place in 2 short, balanced sentences.",
        "Use ONLY the provided fenced snippets. Mention what travelers commonly highlight or note to check. Never invent ratings, prices, or safety guarantees.",
      ].join("\n"),
      userPrompt: fenceUntrustedData("place_reviews", input),
      maxTokens: 220,
      timeoutMs: this.timeoutMs,
    });

    if (!res || violatesSafetyOrWeatherGuard(res.value)) {
      return { summary: fallback, usedAi: false };
    }
    return { summary: res.value, usedAi: true };
  }
}
