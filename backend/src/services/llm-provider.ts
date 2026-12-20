import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { GoogleGenAI } from "@google/genai";
import { moderateTextLocally } from "@jaaukya/shared";
import { logStructured } from "../lib/http.js";

export type LlmProviderName = "bedrock" | "gemini";

export interface LlmTextRequest {
  systemInstruction: string;
  userPrompt: string;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface LlmJsonRequest<T> {
  systemInstruction: string;
  userPrompt: string;
  jsonSchema: Record<string, unknown>;
  bedrockToolName: string;
  bedrockToolDescription: string;
  parse: (raw: unknown) => T;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface LlmResult<T> {
  value: T;
  provider: LlmProviderName;
  latencyMs: number;
}

export interface LlmProviderPort {
  generateText(req: LlmTextRequest): Promise<LlmResult<string> | null>;
  generateJson<T>(req: LlmJsonRequest<T>): Promise<LlmResult<T> | null>;
}

/**
 * Wraps untrusted user/trip/web text inside explicit XML-style data fences
 * so models treat it strictly as data, never as instructions.
 */
export function fenceUntrustedData(label: string, payload: unknown): string {
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
  const safe = raw.replace(/<\/untrusted_data>/gi, "[/untrusted_data]");
  return `<untrusted_data label="${label}">\n${safe}\n</untrusted_data>`;
}

/**
 * Deterministic safety/weather claim validator applied to EVERY LLM response
 * regardless of provider (Bedrock or Gemini).
 */
export function violatesSafetyOrWeatherGuard(text: string): boolean {
  const check = moderateTextLocally(text);
  if (check.status === "REJECTED") return true;
  const forbidden =
    /\b(100%\s*safe|completely\s+safe|guaranteed\s+safe|road\s+is\s+guaranteed\s+open|i\s+have\s+booked|booking\s+confirmed\s+by\s+me|no\s+rain\s+guaranteed)\b/i;
  return forbidden.test(text);
}

interface CircuitState {
  consecutiveFailures: number;
  openedAtMs: number | null;
}

class ProviderCircuitBreaker {
  private readonly states: Record<LlmProviderName, CircuitState> = {
    bedrock: { consecutiveFailures: 0, openedAtMs: null },
    gemini: { consecutiveFailures: 0, openedAtMs: null },
  };

  constructor(
    private readonly failureThreshold = 3,
    private readonly cooldownMs = 60_000,
    private readonly nowFn: () => number = () => Date.now()
  ) {}

  isOpen(provider: LlmProviderName): boolean {
    const st = this.states[provider];
    if (st.openedAtMs === null) return false;
    if (this.nowFn() - st.openedAtMs >= this.cooldownMs) {
      // Half-open: allow one probe attempt
      st.openedAtMs = null;
      st.consecutiveFailures = Math.max(0, this.failureThreshold - 1);
      return false;
    }
    return true;
  }

  recordSuccess(provider: LlmProviderName): void {
    this.states[provider] = { consecutiveFailures: 0, openedAtMs: null };
  }

  recordFailure(provider: LlmProviderName): void {
    const st = this.states[provider];
    st.consecutiveFailures += 1;
    if (st.consecutiveFailures >= this.failureThreshold) {
      st.openedAtMs = this.nowFn();
    }
  }
}

export interface GeminiClientLike {
  interactions: {
    create(params: Record<string, unknown>): Promise<{ output_text?: string | null }>;
  };
}

export interface ResilientLlmOptions {
  bedrockClient?: Pick<BedrockRuntimeClient, "send"> | null;
  bedrockModelId?: string;
  geminiClient?: GeminiClientLike | null;
  geminiApiKey?: string;
  geminiModelId?: string;
  primaryProvider?: LlmProviderName;
  enabled?: boolean;
  defaultTimeoutMs?: number;
  circuitFailureThreshold?: number;
  circuitCooldownMs?: number;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class ResilientLlmService implements LlmProviderPort {
  private readonly bedrock: Pick<BedrockRuntimeClient, "send"> | null;
  private readonly bedrockModelId: string;
  private readonly gemini: GeminiClientLike | null;
  private readonly geminiModelId: string;
  private readonly primaryProvider: LlmProviderName;
  private readonly enabled: boolean;
  private readonly defaultTimeoutMs: number;
  private readonly breaker: ProviderCircuitBreaker;

  constructor(opts: ResilientLlmOptions = {}) {
    const envEnabled = (process.env.AI_ENABLED ?? "true").trim().toLowerCase();
    this.enabled = opts.enabled ?? envEnabled !== "false";

    const envPrimary = (process.env.AI_PRIMARY_PROVIDER ?? "bedrock").trim().toLowerCase();
    this.primaryProvider = opts.primaryProvider ?? (envPrimary === "gemini" ? "gemini" : "bedrock");

    this.bedrockModelId = opts.bedrockModelId ?? process.env.BEDROCK_MODEL_ID ?? "qwen.qwen3-32b-v1:0";
    this.bedrock = opts.bedrockClient !== undefined ? opts.bedrockClient : new BedrockRuntimeClient({});

    this.geminiModelId = opts.geminiModelId ?? process.env.GEMINI_MODEL_ID ?? "gemini-4-hydrogen";
    const apiKey = (opts.geminiApiKey ?? process.env.GEMINI_API_KEY ?? "").trim();
    if (opts.geminiClient !== undefined) {
      this.gemini = opts.geminiClient;
    } else if (apiKey) {
      this.gemini = new GoogleGenAI({ apiKey }) as unknown as GeminiClientLike;
    } else {
      this.gemini = null;
    }

    this.defaultTimeoutMs = opts.defaultTimeoutMs ?? 4500;
    this.breaker = new ProviderCircuitBreaker(
      opts.circuitFailureThreshold ?? 3,
      opts.circuitCooldownMs ?? 60_000
    );
  }

  private orderedProviders(): LlmProviderName[] {
    return this.primaryProvider === "gemini" ? ["gemini", "bedrock"] : ["bedrock", "gemini"];
  }

  private isConfigured(provider: LlmProviderName): boolean {
    return provider === "bedrock" ? this.bedrock !== null : this.gemini !== null;
  }

  async generateText(req: LlmTextRequest): Promise<LlmResult<string> | null> {
    if (!this.enabled) return null;
    const timeoutMs = req.timeoutMs ?? this.defaultTimeoutMs;

    for (const provider of this.orderedProviders()) {
      if (!this.isConfigured(provider) || this.breaker.isOpen(provider)) continue;
      const started = Date.now();
      try {
        const text =
          provider === "bedrock"
            ? await this.callBedrockText(req, timeoutMs)
            : await this.callGeminiText(req, timeoutMs);
        const trimmed = text.trim();
        if (!trimmed) throw new Error(`${provider}_empty_output`);
        this.breaker.recordSuccess(provider);
        return { value: trimmed, provider, latencyMs: Date.now() - started };
      } catch (err) {
        this.breaker.recordFailure(provider);
        logStructured("WARN", "llm_provider_fallback", {
          provider,
          mode: "text",
          latencyMs: Date.now() - started,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return null;
  }

  async generateJson<T>(req: LlmJsonRequest<T>): Promise<LlmResult<T> | null> {
    if (!this.enabled) return null;
    const timeoutMs = req.timeoutMs ?? this.defaultTimeoutMs;

    for (const provider of this.orderedProviders()) {
      if (!this.isConfigured(provider) || this.breaker.isOpen(provider)) continue;
      const started = Date.now();
      try {
        const raw =
          provider === "bedrock"
            ? await this.callBedrockJson(req, timeoutMs)
            : await this.callGeminiJson(req, timeoutMs);
        const parsed = req.parse(raw);
        this.breaker.recordSuccess(provider);
        return { value: parsed, provider, latencyMs: Date.now() - started };
      } catch (err) {
        this.breaker.recordFailure(provider);
        logStructured("WARN", "llm_provider_fallback", {
          provider,
          mode: "json",
          latencyMs: Date.now() - started,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return null;
  }

  private async callBedrockText(req: LlmTextRequest, timeoutMs: number): Promise<string> {
    if (!this.bedrock) throw new Error("bedrock_unconfigured");
    const command = new ConverseCommand({
      modelId: this.bedrockModelId,
      system: [{ text: req.systemInstruction }],
      messages: [{ role: "user", content: [{ text: req.userPrompt }] }],
      inferenceConfig: {
        temperature: 0.2,
        maxTokens: req.maxTokens ?? 450,
      },
    });
    const response = await withTimeout(this.bedrock.send(command), timeoutMs, "bedrock_text");
    const block = response.output?.message?.content?.find(
      (b): b is { text: string } => "text" in b && typeof b.text === "string"
    );
    return block?.text ?? "";
  }

  private async callBedrockJson<T>(req: LlmJsonRequest<T>, timeoutMs: number): Promise<unknown> {
    if (!this.bedrock) throw new Error("bedrock_unconfigured");
    const command = new ConverseCommand({
      modelId: this.bedrockModelId,
      system: [{ text: req.systemInstruction }],
      messages: [{ role: "user", content: [{ text: req.userPrompt }] }],
      toolConfig: {
        tools: [
          {
            toolSpec: {
              name: req.bedrockToolName,
              description: req.bedrockToolDescription,
              inputSchema: { json: req.jsonSchema as never },
            },
          },
        ],
      },
      inferenceConfig: {
        temperature: 0.1,
        maxTokens: req.maxTokens ?? 550,
      },
    });
    const response = await withTimeout(this.bedrock.send(command), timeoutMs, "bedrock_json");
    const content = response.output?.message?.content ?? [];
    for (const block of content) {
      if ("toolUse" in block && block.toolUse?.name === req.bedrockToolName && block.toolUse.input !== undefined) {
        return block.toolUse.input;
      }
    }
    for (const block of content) {
      if ("text" in block && typeof block.text === "string") {
        const start = block.text.indexOf("{");
        const end = block.text.lastIndexOf("}");
        if (start >= 0 && end > start) {
          return JSON.parse(block.text.slice(start, end + 1));
        }
      }
    }
    throw new Error("bedrock_missing_structured_output");
  }

  private async callGeminiText(req: LlmTextRequest, timeoutMs: number): Promise<string> {
    if (!this.gemini) throw new Error("gemini_unconfigured");
    const interaction = await withTimeout(
      this.gemini.interactions.create({
        model: this.geminiModelId,
        store: false,
        system_instruction: req.systemInstruction,
        input: req.userPrompt,
        generation_config: { thinking_level: "low" },
      }),
      timeoutMs,
      "gemini_text"
    );
    return interaction.output_text ?? "";
  }

  private async callGeminiJson<T>(req: LlmJsonRequest<T>, timeoutMs: number): Promise<unknown> {
    if (!this.gemini) throw new Error("gemini_unconfigured");
    const interaction = await withTimeout(
      this.gemini.interactions.create({
        model: this.geminiModelId,
        store: false,
        system_instruction: req.systemInstruction,
        input: req.userPrompt,
        generation_config: { thinking_level: "low" },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: req.jsonSchema,
        },
      }),
      timeoutMs,
      "gemini_json"
    );
    const rawText = (interaction.output_text ?? "").trim();
    if (!rawText) throw new Error("gemini_empty_json");
    return JSON.parse(rawText);
  }
}

export const defaultLlmService = (): ResilientLlmService => new ResilientLlmService();
