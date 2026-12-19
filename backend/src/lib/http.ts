import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { z, ZodError, type ZodTypeAny } from "zod";

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
  }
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
        message: err.message,
      });
      return jsonResponse(err.statusCode, {
        error: { code: err.code, message: err.message, details: err.details },
      });
    }
    logStructured("ERROR", "unhandled_error", {
      requestId,
      message: err instanceof Error ? err.message : String(err),
    });
    return jsonResponse(500, {
      error: { code: "INTERNAL_ERROR", message: "An unexpected server error occurred." },
    });
  }
}
