import { registerPush, pushRequest } from "./push.js";
import { circleAction, connection } from "../services/circle.js";
import crypto from "node:crypto";
import { z } from "zod";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import {
  AdminAddUserToGroupCommand,
  AdminRemoveUserFromGroupCommand,
  CognitoIdentityProviderClient,
  GetUserCommand,
  UpdateUserAttributesCommand,
  VerifyUserAttributeCommand,
  GetUserAttributeVerificationCodeCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  CircleRelationSchema,
  CreateCircleConnectionRequestSchema,
  normalizeIndianPhone,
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
import { defaultRepo, type MediaRepositoryPort, type ProfileRepositoryPort, type TripRepositoryPort } from "../lib/dynamo.js";
import { AwsMediaStorageService, hydrateAvatarUrl, validateMediaIds, type MediaStoragePort } from "../services/media.js";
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

const mobileClient = new CognitoIdentityProviderClient({});

export function createProfileHandler(
  repo: ProfileRepositoryPort & Partial<Pick<TripRepositoryPort, "consumeUserQuota">> & Partial<MediaRepositoryPort> = defaultRepo(),
  groupSync: CognitoGroupSyncPort = new AwsCognitoGroupSyncService(),
  cognito: Pick<CognitoIdentityProviderClient, "send"> = mobileClient,
  mediaStorage: MediaStoragePort = new AwsMediaStorageService()
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await requireActiveAuth(event, repo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const connectionId = event.pathParameters?.connectionId;

      if (method === "POST" && path === "/v1/profile/push") {
        const {token}=parseJsonBody(event,pushRequest);
        await enforceUserQuota(repo,auth.sub,"circle_invite");
        await registerPush(auth.sub,token);
        return jsonResponse(200,{ok:true});
      }
      if (method === "POST" && path === "/v1/circle/activity") {
        if (!repo.circleStore) throw new HttpError(503,"UNAVAILABLE","Circle unavailable.");
        const input = parseJsonBody(event, circleAction);
        if (input.action === "find" || input.action === "send" || input.action === "claim" || input.action === "block")
          await enforceUserQuota(repo,auth.sub,input.action === "find" ? "phone_lookup" : "circle_invite");
        return jsonResponse(200,await repo.circleStore.run(auth.sub,input,repo));
      }

      // GET /v1/profile
      if (method === "GET" && path === "/v1/profile") {
        const existing = await repo.getProfile(auth.sub);
        if (existing) {
          const hydratedAvatar = await hydrateAvatarUrl(existing, repo, mediaStorage);
          const effectiveProfile: UserProfile = {
            ...existing,
            avatarUrl: hydratedAvatar ?? existing.avatarUrl,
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
        let nextAvatarMediaId = existing?.avatarMediaId;
        if (body.avatarMediaId === null) {
          nextAvatarMediaId = undefined;
        } else if (body.avatarMediaId) {
          if (repo.getMediaRecord) {
            await validateMediaIds([body.avatarMediaId], auth.sub, repo as MediaRepositoryPort, "profile");
          }
          nextAvatarMediaId = body.avatarMediaId;
        }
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
          avatarUrl: body.avatarMediaId === null ? undefined : (body.avatarUrl ?? existing?.avatarUrl),
          avatarMediaId: nextAvatarMediaId,
          bio: body.bio ?? existing?.bio,
          theme: body.theme ?? existing?.theme,
          mobileVerified: existing?.mobileVerified === true,
          phoneHash: existing?.mobileVerified ? existing.phoneHash : undefined,
          updatedAt: new Date().toISOString(),
        };
        const saved = await repo.putProfile(profile);
        const hydratedAvatar = await hydrateAvatarUrl(saved, repo, mediaStorage);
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
        return jsonResponse(200, { profile: { ...saved, avatarUrl: hydratedAvatar ?? saved.avatarUrl } });
      }

      if (method === "POST" && path === "/v1/profile/mobile") {
        if (process.env.ENABLE_MOBILE_OTP !== "true") {
          throw new HttpError(503, "SMS_UNAVAILABLE", "Mobile verification is currently disabled.");
        }
        if (auth.isAdmin) throw new HttpError(403, "ACCESS_DENIED", "This option is for traveler and family accounts.");
        const body = parseJsonBody(event, z.object({
          accessToken: z.string().min(1).max(20000),
          phone: z.string().min(1).max(30),
          code: z.string().regex(/^\d{6}$/).optional(),
        }));
        const phone = normalizeIndianPhone(body.phone);
        if (!phone) throw new HttpError(400, "INVALID_PHONE", "Enter a valid Indian mobile number.");
        const profile = await repo.getProfile(auth.sub);
        if (!profile?.onboardingCompleted) throw new HttpError(409, "PROFILE_REQUIRED", "Complete your profile first.");
        if (profile.mobileVerified) return jsonResponse(200, { verified: true });
        await enforceUserQuota(repo, auth.sub, body.code ? "mobile_verify" : "mobile_sms");
        const AccessToken = body.accessToken;
        async function readIdentity() {
          const user = await cognito.send(new GetUserCommand({ AccessToken }));
          const attrs = Object.fromEntries((user.UserAttributes ?? []).map(a => [a.Name, a.Value]));
          if (attrs.sub !== auth.sub) throw new HttpError(403, "ACCESS_DENIED", "Sign in again to verify your mobile.");
          return attrs;
        }
        try {
          let attrs = await readIdentity();
          if (body.code) {
            if (attrs.phone_number !== phone) throw new HttpError(400, "INVALID_PHONE", "Request a code for this number first.");
            if (attrs.phone_number_verified !== "true") {
              await cognito.send(new VerifyUserAttributeCommand({ AccessToken, AttributeName: "phone_number", Code: body.code }));
              attrs = await readIdentity();
            }
          } else if (attrs.phone_number !== phone) {
            await cognito.send(new UpdateUserAttributesCommand({ AccessToken,
              UserAttributes: [{ Name: "phone_number", Value: phone }] }));
            return jsonResponse(200, { verified: false });
          } else if (attrs.phone_number_verified !== "true") {
            await cognito.send(new GetUserAttributeVerificationCodeCommand({ AccessToken, AttributeName: "phone_number" }));
            return jsonResponse(200, { verified: false });
          }
          if (attrs.phone_number !== phone || attrs.phone_number_verified !== "true") {
            throw new HttpError(400, "INVALID_CODE", "This number is still unverified.");
          }
          const phoneHash = crypto.createHash("sha256").update(`jaaukya-in-v1:${phone}`).digest("hex");
          await repo.putProfile({ ...profile, phoneHash, mobileVerified: true, updatedAt: new Date().toISOString() });
          return jsonResponse(200, { verified: true });
        } catch (error) {
          if (error instanceof HttpError) throw error;
          const name = (error as Error).name;
          if (["CodeMismatchException", "ExpiredCodeException"].includes(name)) {
            throw new HttpError(400, "INVALID_CODE", "That code is incorrect or expired. Try again or request another.");
          }
          if (["NotAuthorizedException", "UserNotFoundException"].includes(name)) {
            throw new HttpError(403, "ACCESS_DENIED", "Sign in again to verify your mobile.");
          }
          if (["LimitExceededException", "TooManyRequestsException"].includes(name)) {
            throw new HttpError(429, "RATE_LIMITED", "Too many attempts. Wait a minute and try again.");
          }
          if (name === "TransactionCanceledException" || name === "AliasExistsException") {
            throw new HttpError(409, "MOBILE_IN_USE", "That number is already linked to an account.");
          }
          logStructured("WARN", "mobile_verification_failed", {
            userSub: auth.sub,
            errorName: name,
            reason: error instanceof Error ? error.message : String(error),
          });
          throw new HttpError(503, "SMS_UNAVAILABLE", "Mobile verification is unavailable. Try again later.");
        }
      }

      if (method === "POST" && path === "/v1/circle/contacts/match") {
        const body = parseJsonBody(event, MatchContactsRequestSchema);
        if (!(await repo.getProfile(auth.sub))?.mobileVerified)
          throw new HttpError(403, "ACCESS_DENIED", "Verify your mobile to find people.");
        await enforceUserQuota(repo, auth.sub, "phone_lookup");
        const rawMatches = await (repo as { getProfilesByPhoneHashes?: (h: string[]) => Promise<Array<{ userSub: string; displayName: string; avatarUrl?: string; phoneHash: string }>> }).getProfilesByPhoneHashes?.(body.hashes) ?? [];
        const matches = [];
        for(const m of rawMatches) if(m.userSub!==auth.sub && !await repo.circleStore?.blocked(auth.sub,m.userSub)) matches.push(m);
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
        if(await repo.circleStore?.blocked(auth.sub,invite.ownerSub)) throw invalid();
        const [owner, recipient] = await Promise.all([repo.getProfile(invite.ownerSub), repo.getProfile(auth.sub)]);
        if (!isVerifiedContact(owner, owner?.email) || !isVerifiedContact(recipient, verifiedIdentityEmail(event))) throw invalid();
        const contact = connection(recipient, owner);
        if (!await repo.redeemCircleInvite(digest, invite, connection(owner, recipient), contact)) throw invalid();
        return jsonResponse(200, { connection: contact });
      }

      // GET /v1/circle
      if (method === "GET" && path === "/v1/circle") {
        const saved = await repo.listCircleConnections(auth.sub);
        const connections = await Promise.all(saved.map(async (contact) => {
          if (!contact.contactSub) return contact;
          const current = await repo.getProfile(contact.contactSub);
          if (isVerifiedContact(current, contact.email) && current.userSub === contact.contactSub) {
            const avatarUrl = await hydrateAvatarUrl(current, repo, mediaStorage);
            return avatarUrl ? { ...contact, avatarUrl } : contact;
          }
          return { ...contact, contactSub: undefined, status: "invited" };
        }));
        return jsonResponse(200, { connections });
      }

      // POST /v1/circle
      if (method === "POST" && path === "/v1/circle") {
        const body = parseJsonBody(event, CreateCircleConnectionRequestSchema);
        const normalizedEmail = body.email?.trim().toLowerCase();
        // Saving a contact cannot grant access. Only a redeemed link or accepted request connects accounts.
        const connection: CircleConnection = {
          connectionId: `conn-${crypto.randomUUID()}`,
          ownerSub: auth.sub,
          displayName: body.displayName,
          email: normalizedEmail,
          phone: body.phone?.trim() || undefined,
          relation: body.relation,
          role: body.role,
          status: "invited",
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

      if (method === "POST" && connectionId) {
        const labels = parseJsonBody(event, z.object({
          relation: CircleRelationSchema, closeFriend: z.boolean(),
        }).strict());
        const connection = await repo.updateCircleLabels(auth.sub, connectionId, {
          relation: labels.relation, closeFriend: labels.relation === "friend" && labels.closeFriend,
        });
        if (!connection) throw new HttpError(404, "CIRCLE_CONNECTION_NOT_FOUND", "Contact not found.");
        return jsonResponse(200, { connection });
      }

      // DELETE /v1/circle/{connectionId}
      if (method === "DELETE" && connectionId) {
        const existing=(await repo.listCircleConnections(auth.sub)).find(c=>c.connectionId===connectionId);
        if(existing?.contactSub && repo.circleStore){
          await repo.circleStore.disconnect(repo,auth.sub,existing.contactSub);
          return jsonResponse(200,{deleted:true,connectionId});
        }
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
