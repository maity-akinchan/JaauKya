import { ApiErrorEnvelopeSchema } from "@jaaukya/shared";

export const CONSUMER_MESSAGES = {
  fetchFailed: "Unable to fetch, try again later.",
  saveFailed: "Couldn't save your changes, try again later.",
  feedbackFailed: "Couldn't send your note, try again later.",
  uploadFailed: "Unable to upload photo right now, try again later.",
  checkPlanFailed: "Unable to check right now, try again later.",
  signInFailed: "Unable to sign in. Please check your email and password.",
  signUpFailed: "Unable to create your account right now. Please try again.",
  confirmFailed: "Unable to verify that code. Please check the code and try again.",
  authUnavailable: "Sign-in is currently unavailable. Please try again later.",
  serviceUnavailable: "Jaau Kya? is currently unavailable. Please try again later.",
  signInRequired: "Please sign in to continue.",
  accountSuspended: "Your account has been suspended. Please contact support.",
  adminRequired: "Admin access is required for this portal.",
  voiceUnavailable: "Voice input is unavailable right now. Please type your question.",
  voiceUnsupported: "Voice input isn't supported in this browser. Please type your question below.",
  voiceInterrupted: "Voice connection interrupted. Please try again later.",
  moderationDefault:
    "This post couldn't be shared because it goes against our community guidelines.",
  revisionConflict: "This trip was updated elsewhere. Refresh to see the latest changes.",
  invalidImageType: "Please choose a JPG, PNG, or WebP photo.",
  imageTooLarge: "Please choose a photo smaller than 5 MB.",
} as const;

const TECHNICAL_PATTERN =
  /\b(aws|amazon|cognito|bedrock|transcribe|comprehend|dynamodb|eventbridge|lambda|s3|location service|http\s*\d{3}|status\s*\d{3}|typeerror|syntaxerror|networkerror|aborterror|failed to fetch|fetch failed|load failed|network request failed|unexpected token|is not valid json|etimedout|enotfound|econnreset|econnrefused|stack)\b/i;

export function sanitizeConsumerMessage(candidate: unknown, fallback: string): string {
  if (typeof candidate !== "string") return fallback;
  const trimmed = candidate.trim();
  if (!trimmed || TECHNICAL_PATTERN.test(trimmed)) return fallback;
  return trimmed;
}

export class ApiClientError extends Error {
  public readonly consumerMessage: string;

  constructor(
    public readonly statusCode: number,
    consumerMessage: string,
    public readonly code?: string
  ) {
    super(consumerMessage);
    this.name = "ApiClientError";
    this.consumerMessage = consumerMessage;
  }
}

export async function parseApiError(
  res: Response,
  fallbackMessage: string = CONSUMER_MESSAGES.fetchFailed
): Promise<ApiClientError> {
  let rawText = "";
  try {
    rawText = await res.text();
  } catch {
    return new ApiClientError(res.status, fallbackMessage);
  }

  let parsedJson: unknown = null;
  if (rawText.trim()) {
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return new ApiClientError(res.status, fallbackMessage);
    }
  }

  const envelope = ApiErrorEnvelopeSchema.safeParse(parsedJson);
  if (envelope.success) {
    const { code, consumerMessage } = envelope.data.error;
    if (res.status === 422 || code === "MODERATION_REJECTED") {
      return new ApiClientError(
        res.status,
        sanitizeConsumerMessage(consumerMessage, CONSUMER_MESSAGES.moderationDefault),
        code
      );
    }
    if (res.status === 409 || code === "REVISION_CONFLICT") {
      return new ApiClientError(
        res.status,
        sanitizeConsumerMessage(consumerMessage, CONSUMER_MESSAGES.revisionConflict),
        code
      );
    }
    return new ApiClientError(
      res.status,
      sanitizeConsumerMessage(consumerMessage, fallbackMessage),
      code
    );
  }

  if (res.status === 422) {
    return new ApiClientError(res.status, CONSUMER_MESSAGES.moderationDefault, "MODERATION_REJECTED");
  }
  if (res.status === 409) {
    return new ApiClientError(res.status, CONSUMER_MESSAGES.revisionConflict, "REVISION_CONFLICT");
  }
  if (res.status === 401) {
    return new ApiClientError(res.status, "Please sign in to continue.", "UNAUTHORIZED");
  }
  if (res.status === 403) {
    return new ApiClientError(res.status, "You don't have permission to access this.", "FORBIDDEN");
  }
  if (res.status === 404) {
    return new ApiClientError(res.status, "We couldn't find what you were looking for.", "NOT_FOUND");
  }

  return new ApiClientError(res.status, fallbackMessage);
}

export function toConsumerErrorMessage(
  err: unknown,
  fallback: string = CONSUMER_MESSAGES.fetchFailed
): string {
  if (err instanceof ApiClientError) {
    return err.consumerMessage;
  }
  if (err instanceof SyntaxError || err instanceof TypeError) {
    return fallback;
  }
  if (err instanceof Error) {
    if (err.name === "AbortError") {
      return fallback;
    }
    return sanitizeConsumerMessage(err.message, fallback);
  }
  return fallback;
}
