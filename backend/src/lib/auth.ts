import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { HttpError } from "./http.js";

export interface AuthContext {
  sub: string;
  email: string;
  name: string;
  groups: string[];
  isTraveler: boolean;
  isParent: boolean;
}

type JwtAuthorizerPayload = {
  jwt?: {
    claims?: Record<string, string | number | boolean | string[]>;
  };
};

/**
 * Extracts verified Cognito JWT claims injected by API Gateway HTTP API JWT Authorizer.
 * Never trusts unsigned headers in production.
 */
export function extractAuth(event: APIGatewayProxyEventV2): AuthContext {
  const authorizer = (event.requestContext as unknown as { authorizer?: JwtAuthorizerPayload })
    ?.authorizer;
  const claims = authorizer?.jwt?.claims;
  if (!claims || typeof claims.sub !== "string" || !claims.sub) {
    throw new HttpError(401, "UNAUTHORIZED", "Missing verified Cognito JWT claims.");
  }

  const rawGroups = claims["cognito:groups"];
  let groups: string[] = [];
  if (Array.isArray(rawGroups)) {
    groups = rawGroups.map(String);
  } else if (typeof rawGroups === "string") {
    // HTTP API flattens single/bracketed claim strings like "[traveler]" or "traveler,parent"
    groups = rawGroups
      .replace(/^\[|\]$/g, "")
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  return {
    sub: claims.sub,
    email: typeof claims.email === "string" ? claims.email.toLowerCase() : "",
    name:
      (typeof claims.name === "string" && claims.name) ||
      (typeof claims["cognito:username"] === "string" && claims["cognito:username"]) ||
      "User",
    groups,
    isTraveler: groups.includes("traveler"),
    isParent: groups.includes("parent"),
  };
}
