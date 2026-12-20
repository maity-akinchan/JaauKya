import crypto from "node:crypto";
import { z } from "zod";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import {
  AdminAddUserToGroupCommand,
  AdminRemoveUserFromGroupCommand,
  CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  CreateCircleConnectionRequestSchema,
  MatchContactsRequestSchema,
  UpdateProfileRequestSchema,
  type CircleConnection,
  type SelfAssignableRole,
  type UserProfile,
  type UserRole,
} from "@jaaukya/shared";
import { isVerifiedContact, verifiedIdentityEmail, type DirectoryProfile } from "../lib/identity.js";
import { requireActiveAuth } from "../lib/auth.js";
import { enforceUserQuota } from "../lib/quota.js";
import { defaultRepo, type ProfileRepositoryPort, type TripRepositoryPort } from "../lib/dynamo.js";
import {
  assertValidRegionCode,
  handleHttp,
  HttpError,
  jsonResponse,
  logStructured,
  parseJsonBody,
} from "../lib/http.js";

export interface CognitoGroupSyncPort {
  syncUserRoleGroup(input: { username: string; role: UserRole }): Promise<void>;
}

export class AwsCognitoGroupSyncService implements CognitoGroupSyncPort {
  constructor(
    private readonly userPoolId: string = process.env.USER_POOL_ID ?? "",
    private readonly client: Pick<CognitoIdentityProviderClient, "send"> = new CognitoIdentityProviderClient(
      {}
    )
  ) {}

  async syncUserRoleGroup(input: { username: string; role: UserRole }): Promise<void> {
    if (!this.userPoolId.trim() || !input.username.trim()) {
      return;
    }
    // Self-service profile sync only toggles traveler/parent; admin group is exclusively managed via AdminFn.
    if (input.role === "admin") {
      return;
    }
    const targetGroup: SelfAssignableRole = input.role;
    const otherGroup: SelfAssignableRole = input.role === "traveler" ? "parent" : "traveler";

    try {
      await this.client.send(
        new AdminAddUserToGroupCommand({
          UserPoolId: this.userPoolId,
          Username: input.username,
          GroupName: targetGroup,
        })
      );
      await this.client
        .send(
          new AdminRemoveUserFromGroupCommand({
            UserPoolId: this.userPoolId,
            Username: input.username,
            GroupName: otherGroup,
          })
        )
        .catch(() => {
          // Ignore if user was not in the opposite group
        });
    } catch (err) {
      logStructured("WARN", "cognito_group_sync_failed", {
        username: input.username,
        role: input.role,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

function extractCognitoUsername(event: APIGatewayProxyEventV2, fallbackSub: string): string {
  const authorizer = (
    event.requestContext as unknown as {
      authorizer?: { jwt?: { claims?: Record<string, unknown> } };
    }
  )?.authorizer;
  const raw = authorizer?.jwt?.claims?.["cognito:username"];
  return typeof raw === "string" && raw.trim() ? raw.trim() : fallbackSub;
}

export function createProfileHandler(
  repo: ProfileRepositoryPort & Partial<Pick<TripRepositoryPort, "consumeUserQuota">> = defaultRepo(),
  groupSync: CognitoGroupSyncPort = new AwsCognitoGroupSyncService()
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await requireActiveAuth(event, repo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const connectionId = event.pathParameters?.connectionId;

      // GET /v1/profile
      if (method === "GET" && path === "/v1/profile") {
        const existing = await repo.getProfile(auth.sub);
        if (existing) {
          const effectiveProfile: UserProfile = {
            ...existing,
            email: verifiedIdentityEmail(event),
            role: auth.isAdmin ? "admin" : existing.role === "admin" ? "traveler" : existing.role,
            accountStatus: existing.accountStatus ?? "active",
          };
          return jsonResponse(200, { profile: effectiveProfile, exists: true });
        }
        const defaultRole: UserRole = auth.isAdmin
          ? "admin"
          : auth.isParent && !auth.isTraveler
            ? "parent"
            : "traveler";
        const defaultProfile: UserProfile = {
          userSub: auth.sub,
          displayName: auth.name,
          email: verifiedIdentityEmail(event),
          role: defaultRole,
          accountStatus: "active",
          homeCity: "",
          preferredLanguage: "en-IN",
          onboardingCompleted: false,
          updatedAt: new Date().toISOString(),
        };
        return jsonResponse(200, { profile: defaultProfile, exists: false });
      }

      // PUT /v1/profile
      if (method === "PUT" && path === "/v1/profile") {
        const body = parseJsonBody(event, UpdateProfileRequestSchema);
        let normalizedRegionCode: string | undefined;
        if (body.homeRegionCode) {
          normalizedRegionCode = assertValidRegionCode(body.homeRegionCode).code;
        }
        const existing = await repo.getProfile(auth.sub);
        // Never allow self-escalation to admin or self-unsuspension.
        const effectiveRole: UserRole = auth.isAdmin ? "admin" : body.role;
        const verifiedEmail = verifiedIdentityEmail(event);
        const profile: DirectoryProfile = {
          userSub: auth.sub,
          displayName: body.displayName,
          // The directory must never be keyed by an editable address or a stale profile fallback.
          email: verifiedEmail,
          verifiedEmail: verifiedEmail || undefined,
          role: effectiveRole,
          accountStatus: existing?.accountStatus ?? "active",
          homeCity: body.homeCity,
          homeRegionCode: normalizedRegionCode,
          preferredLanguage: body.preferredLanguage,
          onboardingCompleted: body.onboardingCompleted,
          avatarUrl: body.avatarUrl,
          phoneHash: body.phoneHash === null ? undefined : (body.phoneHash ?? existing?.phoneHash),
          updatedAt: new Date().toISOString(),
        };
        const saved = await repo.putProfile(profile);
        if (!auth.isAdmin) {
          await groupSync.syncUserRoleGroup({
            username: extractCognitoUsername(event, auth.sub),
            role: saved.role,
          });
        }
        logStructured("INFO", "profile_saved", {
          userSub: auth.sub,
          role: saved.role,
          onboardingCompleted: saved.onboardingCompleted,
        });
        return jsonResponse(200, { profile: saved });
      }

      if (method === "POST" && path === "/v1/circle/contacts/match") {
        const body = parseJsonBody(event, MatchContactsRequestSchema);
        const rawMatches = await (repo as { getProfilesByPhoneHashes?: (h: string[]) => Promise<Array<{ userSub: string; displayName: string; avatarUrl?: string; phoneHash: string }>> }).getProfilesByPhoneHashes?.(body.hashes) ?? [];
        const matches = rawMatches.filter((m) => m.userSub !== auth.sub);
        return jsonResponse(200, { matches });
      }

      // Single-use invitations link verified accounts, never grant trip access.
      if (method === "POST" && path === "/v1/circle/invites") {
        const current = await repo.getProfile(auth.sub);
        if (!isVerifiedContact(current, verifiedIdentityEmail(event))) throw new HttpError(403, "ACCESS_DENIED", "Verified profile required.");
        if (!repo.createCircleInvite) throw new HttpError(503, "UNAVAILABLE", "Invites unavailable.");
        await enforceUserQuota(repo, auth.sub, "circle_invite");
        const code = crypto.randomBytes(18).toString("base64url");
        const expiresAt = Math.floor(Date.now() / 1000) + 7 * 86400;
        await repo.createCircleInvite(crypto.createHash("sha256").update(code).digest("hex"), { ownerSub: auth.sub, expiresAt });
        return jsonResponse(201, { code, expiresAt });
      }
      if (method === "POST" && path === "/v1/circle/invites/redeem") {
        const { code } = parseJsonBody(event, z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{24}$/) }));
        if (!repo.getCircleInvite || !repo.redeemCircleInvite) throw new HttpError(503, "UNAVAILABLE", "Invites unavailable.");
        await enforceUserQuota(repo, auth.sub, "circle_invite");
        const digest = crypto.createHash("sha256").update(code).digest("hex");
        const invite = await repo.getCircleInvite(digest);
        const invalid = () => new HttpError(400, "INVALID_INVITE", "Invite unavailable.", undefined, "This invite is expired, already used or invalid.");
        if (!invite || invite.expiresAt <= Date.now() / 1000 || invite.ownerSub === auth.sub) throw invalid();
        const [owner, recipient] = await Promise.all([repo.getProfile(invite.ownerSub), repo.getProfile(auth.sub)]);
        if (!isVerifiedContact(owner, owner?.email) || !isVerifiedContact(recipient, verifiedIdentityEmail(event))) throw invalid();
        const make = (from: UserProfile, to: UserProfile): CircleConnection => ({
          connectionId: "conn-" + crypto.createHash("sha256").update(to.userSub).digest("hex").slice(0, 32),
          ownerSub: from.userSub, contactSub: to.userSub, displayName: to.displayName, email: to.email,
          relation: to.role === "parent" ? "guardian" : "friend", role: to.role === "parent" ? "parent" : "traveler",
          status: "active", createdAt: new Date().toISOString(),
        });
        const connection = make(recipient, owner);
        if (!await repo.redeemCircleInvite(digest, invite, make(owner, recipient), connection)) throw invalid();
        return jsonResponse(200, { connection });
      }

      // GET /v1/circle
      if (method === "GET" && path === "/v1/circle") {
        const saved = await repo.listCircleConnections(auth.sub);
        const connections = await Promise.all(saved.map(async (contact) => {
          if (!contact.contactSub) return contact;
          const current = await repo.getProfile(contact.contactSub);
          if (isVerifiedContact(current, contact.email) && current.userSub === contact.contactSub) {
            return contact;
          }
          return { ...contact, contactSub: undefined, status: "invited" };
        }));
        return jsonResponse(200, { connections });
      }

      // POST /v1/circle
      if (method === "POST" && path === "/v1/circle") {
        const body = parseJsonBody(event, CreateCircleConnectionRequestSchema);
        const normalizedEmail = body.email?.trim().toLowerCase();
        // The email index can lag behind profile changes. Confirm the canonical record too.
        const indexed = normalizedEmail ? await repo.getProfileByEmail(normalizedEmail) : null;
        const current = indexed ? await repo.getProfile(indexed.userSub) : null;
        const matchedProfile = isVerifiedContact(current, normalizedEmail)
          && current.userSub === indexed?.userSub && current.userSub !== auth.sub ? current : null;
        const connection: CircleConnection = {
          connectionId: `conn-${crypto.randomUUID()}`,
          ownerSub: auth.sub,
          displayName: body.displayName,
          email: normalizedEmail,
          phone: body.phone?.trim() || undefined,
          contactSub: matchedProfile?.userSub,
          relation: body.relation,
          role: body.role,
          status: matchedProfile ? "active" : "invited",
          createdAt: new Date().toISOString(),
        };
        const saved = await repo.putCircleConnection(connection);
        logStructured("INFO", "circle_connection_added", {
          ownerSub: auth.sub,
          connectionId: saved.connectionId,
          resolvedContactSub: Boolean(saved.contactSub),
        });
        return jsonResponse(201, { connection: saved });
      }

      // DELETE /v1/circle/{connectionId}
      if (method === "DELETE" && connectionId) {
        const deleted = await repo.deleteCircleConnection(auth.sub, connectionId);
        if (!deleted) {
          throw new HttpError(
            404,
            "CIRCLE_CONNECTION_NOT_FOUND",
            `Circle connection not found: ${connectionId}`,
            undefined,
            "That contact was not found in your circle."
          );
        }
        return jsonResponse(200, { deleted: true, connectionId });
      }

      throw new HttpError(404, "NOT_FOUND", `Route not handled: ${method} ${path}`);
    });
}

export const handler = createProfileHandler();
