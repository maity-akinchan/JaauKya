import type { APIGatewayProxyEventV2 } from "aws-lambda";
import type { UserProfile } from "@jaaukya/shared";

// Stored only by the server. Legacy, editable profile.email values do not prove ownership.
export type DirectoryProfile = UserProfile & { verifiedEmail?: string };

export function verifiedIdentityEmail(event: APIGatewayProxyEventV2): string {
  const request = event.requestContext as unknown as {
    authorizer?: { jwt?: { claims?: Record<string, unknown> } };
  };
  const claims = request.authorizer?.jwt?.claims;
  if (claims?.email_verified !== true && claims?.email_verified !== "true") return "";
  return typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
}

export function isVerifiedContact(
  profile: DirectoryProfile | null | undefined,
  email?: string
): profile is DirectoryProfile {
  const expected = email?.trim().toLowerCase();
  return !!profile && !!expected && profile.accountStatus === "active"
    && profile.verifiedEmail === expected && profile.email === expected;
}
