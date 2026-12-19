import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { ComprehendClient, DetectPiiEntitiesCommand } from "@aws-sdk/client-comprehend";
import {
  moderateTextLocally,
  ModerationDecisionSchema,
  type ModerationDecision,
} from "@jaaukya/shared";
import { HttpError, logStructured } from "../lib/http.js";

export type ModerationContext = "thread" | "comment" | "spot" | "media";

export interface ModerationPort {
  moderateContent(input: { text: string; context: ModerationContext }): Promise<ModerationDecision>;
}

const SENSITIVE_PII_TYPES = new Set([
  "PHONE",
  "EMAIL",
  "ADDRESS",
  "BANK_ACCOUNT_NUMBER",
  "BANK_ROUTING",
  "CREDIT_DEBIT_NUMBER",
  "CREDIT_DEBIT_CVV",
  "CREDIT_DEBIT_EXPIRY",
  "SSN",
  "PASSPORT_NUMBER",
  "DRIVER_ID",
  "IN_AADHAAR",
  "IN_PERMANENT_ACCOUNT_NUMBER",
  "IN_NREGA",
  "IN_VOTER_NUMBER",
  "PIN",
  "PASSWORD",
]);

const DEFAULT_TIMEOUT_MS = 4500;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class AwsModerationService implements ModerationPort {
  constructor(
    private readonly modelId: string = process.env.BEDROCK_MODEL_ID ?? "amazon.nova-lite-v1:0",
    private readonly bedrock: Pick<BedrockRuntimeClient, "send"> = new BedrockRuntimeClient({}),
    private readonly comprehend: Pick<ComprehendClient, "send"> | null = new ComprehendClient({}),
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS
  ) {}

  async moderateContent(input: {
    text: string;
    context: ModerationContext;
  }): Promise<ModerationDecision> {
    const localResult = moderateTextLocally(input.text);
    if (localResult.status === "REJECTED") {
      return localResult;
    }

    // Optional Comprehend PII check (DetectPiiEntities is supported in ap-south-1; never call DetectToxicContent)
    if (this.comprehend) {
      try {
        const piiResponse = await withTimeout(
          this.comprehend.send(
            new DetectPiiEntitiesCommand({
              Text: input.text.slice(0, 5000),
              LanguageCode: "en",
            })
          ),
          this.timeoutMs,
          "comprehend_detect_pii"
        );
        const flagged = (piiResponse.Entities ?? []).find(
          (e) => e.Type && SENSITIVE_PII_TYPES.has(e.Type) && (e.Score ?? 0) >= 0.75
        );
        if (flagged) {
          return {
            status: "REJECTED",
            reasonCode: "PII_DETECTED",
            consumerMessage:
              "For privacy, please remove phone numbers, email addresses, home addresses, or personal ID numbers before sharing.",
            provider: "comprehend",
          };
        }
      } catch (err) {
        logStructured("WARN", "comprehend_pii_fallback", {
          context: input.context,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Bedrock Converse semantic moderation
    try {
      const command = new ConverseCommand({
        modelId: this.modelId,
        system: [
          {
            text: [
              "You are the Jaau Kya? community safety & quality moderator for Indian family/friends travel.",
              "Evaluate the submitted user text and call submit_moderation_verdict.",
              "REJECT if the text contains ANY of:",
              "1. Hate speech, slurs, harassment, threats, violence, or sexually explicit content (in English, Hindi, Bengali, or Hinglish).",
              "2. Spam, scams, promotional ads, or repeated external links.",
              "3. Personal contact/doxxing details (personal phone numbers, private emails, personal street addresses, Aadhaar/PAN/bank info).",
              "4. Weather forecasts, temperature predictions, or explicit road/travel safety guarantees or numerical safety scores.",
              "APPROVE genuine travel tips, place reviews, respectful questions, and honest personal observations.",
              "Keep consumerMessage calm, polite, and free of technical jargon.",
            ].join("\n"),
          },
        ],
        messages: [
          {
            role: "user",
            content: [
              {
                text: `Context: ${input.context}\nSubmitted text:\n${input.text.slice(0, 3000)}`,
              },
            ],
          },
        ],
        toolConfig: {
          toolChoice: { tool: { name: "submit_moderation_verdict" } },
          tools: [
            {
              toolSpec: {
                name: "submit_moderation_verdict",
                description: "Submit the moderation verdict for the user text.",
                inputSchema: {
                  json: {
                    type: "object",
                    properties: {
                      status: { type: "string", enum: ["APPROVED", "REJECTED"] },
                      reasonCode: { type: "string" },
                      consumerMessage: { type: "string" },
                    },
                    required: ["status"],
                  },
                },
              },
            },
          ],
        },
        inferenceConfig: { temperature: 0, maxTokens: 200 },
      });

      const response = await withTimeout(
        this.bedrock.send(command),
        this.timeoutMs,
        "bedrock_moderation"
      );
      const toolBlock = response.output?.message?.content?.find((b) => "toolUse" in b && b.toolUse);
      const rawInput = toolBlock && "toolUse" in toolBlock ? toolBlock.toolUse?.input : null;
      if (rawInput && typeof rawInput === "object") {
        const parsed = ModerationDecisionSchema.parse({
          ...(rawInput as Record<string, unknown>),
          provider: "bedrock",
        });
        if (parsed.status === "REJECTED" && !parsed.consumerMessage) {
          return {
            ...parsed,
            consumerMessage:
              "This post couldn't be shared because it goes against our community guidelines.",
          };
        }
        return parsed;
      }
    } catch (err) {
      logStructured("WARN", "bedrock_moderation_fallback", {
        context: input.context,
        reason: err instanceof Error ? err.message : String(err),
      });
    }

    return localResult;
  }
}

export function assertModerationApproved(decision: ModerationDecision): void {
  if (decision.status === "REJECTED") {
    throw new HttpError(
      422,
      "MODERATION_REJECTED",
      `Content rejected (${decision.reasonCode ?? "POLICY_VIOLATION"}) via ${decision.provider}`,
      { reasonCode: decision.reasonCode, provider: decision.provider },
      decision.consumerMessage ??
        "This post couldn't be shared because it goes against our community guidelines."
    );
  }
}
