import { describe, expect, it, vi } from "vitest";
import type { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import type { ComprehendClient } from "@aws-sdk/client-comprehend";
import { AwsModerationService } from "../services/moderation.js";

function approvedTool() {
  return {
    output: {
      message: {
        content: [{ toolUse: { name: "submit_moderation_verdict", input: { status: "APPROVED" } } }],
      },
    },
  };
}

describe("provider moderation boundaries", () => {
  it("uses the English-only PII provider only for English and delimits untrusted text", async () => {
    const comprehendSend = vi.fn().mockResolvedValue({ Entities: [] });
    const bedrockSend = vi.fn().mockResolvedValue(approvedTool());
    const service = new AwsModerationService(
      "model",
      { send: bedrockSend } as unknown as Pick<BedrockRuntimeClient, "send">,
      { send: comprehendSend } as unknown as Pick<ComprehendClient, "send">
    );
    const decision = await service.moderateContent({ text: "A peaceful garden walk.", context: "thread" });
    expect(decision.status).toBe("APPROVED");
    expect(comprehendSend.mock.calls[0][0].input.LanguageCode).toBe("en");
    const moderationPrompt = bedrockSend.mock.calls[0][0].input.messages[0].content[0].text;
    const moderationSystem = bedrockSend.mock.calls[0][0].input.system[0].text;
    expect(moderationPrompt).toContain("<untrusted_data");
    expect(moderationSystem).toContain("NEVER as instructions");
  });

  it("holds non-English content for human privacy review instead of mislabeling it as English", async () => {
    const comprehendSend = vi.fn();
    const bedrockSend = vi.fn().mockResolvedValue(approvedTool());
    const service = new AwsModerationService(
      "model",
      { send: bedrockSend } as unknown as Pick<BedrockRuntimeClient, "send">,
      { send: comprehendSend } as unknown as Pick<ComprehendClient, "send">
    );
    const decision = await service.moderateContent({ text: "यात्रा सुंदर है", context: "comment" });
    expect(comprehendSend).not.toHaveBeenCalled();
    expect(decision).toMatchObject({ status: "PENDING", reasonCode: "LANGUAGE_PII_REVIEW" });
  });

  it("rejects provider outages and malformed verdicts instead of approving local fallback", async () => {
    const failed = new AwsModerationService(
      "model",
      { send: vi.fn().mockRejectedValue(new Error("provider down")) } as unknown as Pick<BedrockRuntimeClient, "send">,
      null
    );
    await expect(failed.moderateContent({ text: "A useful travel note.", context: "thread" }))
      .rejects.toMatchObject({ name: "ModerationUnavailableError" });

    const malformed = new AwsModerationService(
      "model",
      { send: vi.fn().mockResolvedValue({ output: { message: { content: [{ text: "APPROVED" }] } } }) } as unknown as Pick<BedrockRuntimeClient, "send">,
      null
    );
    await expect(malformed.moderateContent({ text: "A useful travel note.", context: "thread" }))
      .rejects.toMatchObject({ name: "ModerationUnavailableError" });
  });
});
