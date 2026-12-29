import type { APIGatewayProxyEventV2 } from "aws-lambda";
import type { AccountStatus } from "@jaaukya/shared";
import type { ProfileRepositoryPort } from "./dynamo.js";
import { HttpError } from "./http.js";

export interface AuthContext {
  sub: string;
  email: string;
  name: string;
  groups: string[];
  isTraveler: boolean;
  isParent: boolean;
  isAdmin: boolean;
  accountStatus: AccountStatus;
}

type JwtAuthorizerPayload = {
  jwt?: {
    claims?: Record<string, string | number | boolean | string[]>;
  };
};

export function getJwtClaims(
  event: APIGatewayProxyEventV2
): Record<string, string | number | boolean | string[]> | undefined {
  const authorizer = (event.requestContext as unknown as { authorizer?: JwtAuthorizerPayload })
    ?.authorizer;
  return authorizer?.jwt?.claims;
}

/**
 * Extracts verified Cognito JWT claims injected by API Gateway HTTP API JWT Authorizer.
 * Never trusts unsigned headers in production. Admin privilege is derived strictly from
 * verified Cognito JWT `cognito:groups` containing `"admin"`.
 */
export function extractAuth(event: APIGatewayProxyEventV2): AuthContext {
  const claims = getJwtClaims(event);
  if (!claims || typeof claims.sub !== "string" || !claims.sub) {
    throw new HttpError(
      401,
      "UNAUTHORIZED",
      "Missing verified Cognito JWT claims."
    );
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

  const isAdmin = groups.includes("admin");

  return {
    sub: claims.sub,
    email: typeof claims.email === "string" ? claims.email.toLowerCase() : "",
    name:
      (typeof claims.name === "string" && claims.name) ||
      (typeof claims["cognito:username"] === "string" && claims["cognito:username"]) ||
      "User",
    groups,
    isTraveler: groups.includes("traveler") || isAdmin,
    isParent: groups.includes("parent"),
    isAdmin,
    accountStatus: "active",
  };
}

/**
 * Resolves effective roles and account status from DynamoDB USER#<sub>/PROFILE.
 * Admin privilege is NEVER escalated from DynamoDB alone — it requires verified Cognito group `"admin"`.
 * Suspended accounts are blocked across all protected API routes.
 */
export async function resolveEffectiveRoles(
  auth: AuthContext,
  repo?: Partial<Pick<ProfileRepositoryPort, "getProfile">>
): Promise<AuthContext> {
  if (!repo || typeof repo.getProfile !== "function") {
    return auth;
  }

  const profile = await repo.getProfile(auth.sub);
  if (!profile) {
    return auth;
  }

  const accountStatus: AccountStatus = profile.accountStatus === "suspended" ? "suspended" : "active";
  if (accountStatus === "suspended") {
    throw new HttpError(
      403,
      "ACCOUNT_SUSPENDED",
      `Account ${auth.sub} is suspended.`,
      undefined,
      "Your account has been suspended. Please contact support."
    );
  }

  // Admin strictly requires Cognito JWT group; profile role governs traveler vs parent workspace.
  const isAdmin = auth.isAdmin;
  const isTraveler = isAdmin || profile.role === "traveler";
  const isParent = profile.role === "parent";
  const mergedGroups = Array.from(
    new Set([
      ...auth.groups,
      ...(profile.role === "admin" ? [] : [profile.role]),
      ...(isAdmin ? ["admin"] : []),
    ])
  );

  return {
    ...auth,
    name: auth.name === "User" && profile.displayName ? profile.displayName : auth.name,
    email: auth.email || profile.email,
    groups: mergedGroups,
    isTraveler,
    isParent,
    isAdmin,
    accountStatus,
  };
}

export async function requireActiveAuth(
  event: APIGatewayProxyEventV2,
  repo?: Partial<Pick<ProfileRepositoryPort, "getProfile">>
): Promise<AuthContext> {
  return resolveEffectiveRoles(extractAuth(event), repo);
}

export function requireAdmin(auth: AuthContext): AuthContext {
  if (!auth.isAdmin) {
    throw new HttpError(
      403,
      "ADMIN_ROLE_REQUIRED",
      `User ${auth.sub} does not have admin role.`,
      undefined,
      "Admin access is required for this action."
    );
  }
  return auth;
}
