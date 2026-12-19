import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import {
  moderateTextLocally,
  type CommunityThread,
  type ExternalSearchResult,
  type IndiaRegion,
  type Spot,
  type UpcomingEvent,
} from "@jaaukya/shared";
import { logStructured } from "../lib/http.js";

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

export interface AiSynthesisPort {
  synthesizePlacesAndEvents(input: SynthesisInput): Promise<SynthesisResult>;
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
  constructor(
    private readonly modelId: string = process.env.BEDROCK_MODEL_ID ?? "amazon.nova-lite-v1:0",
    private readonly bedrock: Pick<BedrockRuntimeClient, "send"> | null = new BedrockRuntimeClient({}),
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS
  ) {}

  async synthesizePlacesAndEvents(input: SynthesisInput): Promise<SynthesisResult> {
    const fallback = buildDeterministicOverview(input);
    if (!this.bedrock) {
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

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const command = new ConverseCommand({
        modelId: this.modelId,
        system: [
          {
            text: [
              "You are the Jaau Kya? travel discovery assistant for India.",
              "Summarize the provided places, community notes, and seasonal events concisely in 2-3 calm sentences.",
              "STRICT RULES:",
              "1. Use ONLY the provided JSON context. NEVER invent bookings, prices, ticket availability, or unverified timings.",
              "2. NEVER state weather forecasts, temperature predictions, rain/snow predictions, or road/travel safety guarantees or numerical safety scores.",
              "3. Mention seasonal month ranges only if present in context.",
              "4. Never mention cloud services or technical infrastructure names.",
            ].join("\n"),
          },
        ],
        messages: [
          {
            role: "user",
            content: [{ text: JSON.stringify(contextPayload) }],
          },
        ],
        inferenceConfig: {
          temperature: 0.2,
          maxTokens: 450,
        },
      });

      const response = await Promise.race([
        this.bedrock.send(command),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`bedrock_synthesis timed out after ${this.timeoutMs}ms`)),
            this.timeoutMs
          );
        }),
      ]);

      const textBlock = response.output?.message?.content?.find(
        (b): b is { text: string } => "text" in b && typeof b.text === "string"
      );
      const candidate = textBlock?.text?.trim();
      if (!candidate) {
        return { aiOverview: fallback, usedAi: false };
      }

      // Guard against accidental unreliable weather/safety claims in model output
      const guard = moderateTextLocally(candidate);
      if (guard.status === "REJECTED") {
        logStructured("WARN", "ai_synthesis_guard_rejected", { reasonCode: guard.reasonCode });
        return { aiOverview: fallback, usedAi: false };
      }

      return { aiOverview: candidate, usedAi: true };
    } catch (err) {
      logStructured("WARN", "ai_synthesis_fallback", {
        mode: input.mode,
        reason: err instanceof Error ? err.message : String(err),
      });
      return { aiOverview: fallback, usedAi: false };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
