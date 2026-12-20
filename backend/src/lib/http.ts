import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { getRegionByCode, type IndiaRegion } from "@jaaukya/shared";
import { z, ZodError, type ZodTypeAny } from "zod";

export class HttpError extends Error {
  public readonly consumerMessage: string;

  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    consumerMessage?: string,
    public readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.consumerMessage = consumerMessage ?? defaultConsumerMessage(statusCode, code);
  }
}

export function defaultConsumerMessage(statusCode: number, code: string): string {
  if (code === "INVALID_PHONE") return "Enter a valid Indian mobile number.";
  if (code === "INVALID_CODE") return "Check the code or request another.";
  if (code === "MOBILE_IN_USE") return "That number is already linked to an account.";
  if (code === "SMS_UNAVAILABLE") return "Mobile verification is unavailable. Try again later.";
  if (code === "INVALID_REGION") return "Selected region was not found.";
  if (code === "REVISION_CONFLICT") {
    return "This trip was updated elsewhere. Refresh to see the latest changes.";
  }
  if (code === "MODERATION_REJECTED") {
    return "This post couldn't be shared because it goes against our community guidelines.";
  }
  if (code === "INVALID_MEDIA_TYPE" || code === "FILE_TOO_LARGE") {
    return "Please choose a JPG, PNG, or WebP photo under 5 MB.";
  }
  if (code === "INVALID_MEDIA_REFERENCE") {
    return "One or more selected photos are unavailable. Please upload them again.";
  }
  switch (statusCode) {
    case 400:
      return "Please check the details you entered and try again.";
    case 401:
      return "Please sign in to continue.";
    case 403:
      return "You don't have permission to access this.";
    case 404:
      return "We couldn't find what you were looking for.";
    case 409:
      return "This item was updated elsewhere. Refresh to see the latest changes.";
    case 422:
      return "This post couldn't be shared because it goes against our community guidelines.";
    default:
      return statusCode >= 500
        ? "Unable to complete your request right now, try again later."
        : "Unable to complete your request, try again later.";
  }
}

export function assertValidRegionCode(regionCode: string | undefined): IndiaRegion {
  const normalized = (regionCode ?? "").trim().toUpperCase();
  const region = normalized ? getRegionByCode(normalized) : undefined;
  if (!region) {
    throw new HttpError(
      400,
      "INVALID_REGION",
      `Invalid regionCode: ${regionCode ?? "(empty)"}`,
      { regionCode: regionCode ?? null },
      "Selected region was not found."
    );
  }
  return region;
}

const DEFAULT_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

export function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: DEFAULT_HEADERS,
    body: JSON.stringify(body),
  };
}

export function rateLimitError(retryAfterSeconds: number): HttpError {
  return new HttpError(
    429,
    "RATE_LIMITED",
    "The request quota for this action has been reached.",
    { retryAfterSeconds },
    "You’ve reached the limit for this action. Please wait and try again.",
    retryAfterSeconds
  );
}

export function parseJsonBody<T extends ZodTypeAny>(
  event: APIGatewayProxyEventV2,
  schema: T
): z.output<T> {
  if (!event.body) {
    throw new HttpError(400, "MISSING_BODY", "Request body is required.");
  }
  let parsed: unknown;
  try {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, "base64").toString("utf8")
      : event.body;
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  try {
    return schema.parse(parsed);
  } catch (err) {
    if (err instanceof ZodError) {
      throw new HttpError(400, "VALIDATION_ERROR", "Input validation failed.", err.flatten());
    }
    throw err;
  }
}

export function logStructured(
  level: "INFO" | "WARN" | "ERROR",
  event: string,
  meta: Record<string, unknown> = {}
): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...meta,
  };
  if (level === "ERROR") {
    console.error(JSON.stringify(payload));
  } else {
    console.log(JSON.stringify(payload));
  }
}

export async function handleHttp(
  event: APIGatewayProxyEventV2,
  fn: () => Promise<APIGatewayProxyResultV2>
): Promise<APIGatewayProxyResultV2> {
  const requestId = event.requestContext?.requestId ?? "local";
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) {
      logStructured("WARN", "http_error", {
        requestId,
        statusCode: err.statusCode,
        code: err.code,
      });
      const response = jsonResponse(err.statusCode, {
        error: {
          code: err.code,
          message: err.message,
          consumerMessage: err.consumerMessage,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      }) as Exclude<APIGatewayProxyResultV2, string>;
      if (err.retryAfterSeconds !== undefined) {
        response.headers = { ...response.headers, "retry-after": String(err.retryAfterSeconds) };
      }
      return response;
    }
    logStructured("ERROR", "unhandled_error", {
      requestId,
      category: "internal",
    });
    return jsonResponse(500, {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred.",
        consumerMessage: "Unable to complete your request right now, try again later.",
      },
    });
  }
}
