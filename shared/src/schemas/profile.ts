import { z } from "zod";

export const USER_ROLES = ["traveler", "parent", "admin"] as const;
export const UserRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof UserRoleSchema>;

/** Roles a user may select during onboarding or profile self-edit (admin can never be self-assigned). */
export const SELF_ASSIGNABLE_ROLES = ["traveler", "parent"] as const;
export const SelfAssignableRoleSchema = z.enum(SELF_ASSIGNABLE_ROLES);
export type SelfAssignableRole = z.infer<typeof SelfAssignableRoleSchema>;

export const ACCOUNT_STATUSES = ["active", "suspended"] as const;
export const AccountStatusSchema = z.enum(ACCOUNT_STATUSES);
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

export const CONTENT_STATUSES = ["active", "pending", "flagged", "hidden", "removed"] as const;
export const ContentStatusSchema = z.enum(CONTENT_STATUSES);
export type ContentStatus = z.infer<typeof ContentStatusSchema>;

export const PREFERRED_LANGUAGES = ["hi-IN", "en-IN", "bn-IN", "hinglish"] as const;
export const PreferredLanguageSchema = z.enum(PREFERRED_LANGUAGES);
export type PreferredLanguage = z.infer<typeof PreferredLanguageSchema>;

const profilePreferences = {
  bio: z.string().trim().max(160).optional(),
  theme: z.enum(["sunset", "forest", "ocean"]).optional(),
};

export const UserProfileSchema = z.object({
  userSub: z.string().min(1),
  displayName: z.string().trim().min(1).max(80),
  email: z.string().trim().max(160).default(""),
  role: UserRoleSchema.default("traveler"),
  accountStatus: AccountStatusSchema.default("active"),
  homeCity: z.string().trim().max(80).default(""),
  homeRegionCode: z.string().trim().min(4).max(10).optional(),
  ...profilePreferences,
  preferredLanguage: PreferredLanguageSchema.default("en-IN"),
  onboardingCompleted: z.boolean().default(false),
  avatarUrl: z.string().optional(),
  avatarMediaId: z.string().optional(),
  phoneHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  mobileVerified: z.boolean().optional(),
  updatedAt: z.string(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const UpdateProfileRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  email: z.string().trim().max(160).optional(),
  role: SelfAssignableRoleSchema.default("traveler"),
  homeCity: z.string().trim().max(80).default(""),
  homeRegionCode: z.string().trim().min(4).max(10).optional(),
  ...profilePreferences,
  preferredLanguage: PreferredLanguageSchema.default("en-IN"),
  onboardingCompleted: z.boolean().default(true),
  avatarUrl: z.string().optional(),
  avatarMediaId: z.string().trim().min(1).max(120).nullable().optional(),
  phoneHash: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
});
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const CIRCLE_RELATIONS = ["friend", "parent", "sibling", "guardian", "other"] as const;
export const CircleRelationSchema = z.enum(CIRCLE_RELATIONS);
export type CircleRelation = z.infer<typeof CircleRelationSchema>;

export const CircleConnectionSchema = z.object({
  connectionId: z.string().min(1),
  ownerSub: z.string().min(1),
  displayName: z.string().trim().min(1).max(80),
  email: z.string().email().optional(),
  phone: z.string().trim().max(32).optional(),
  contactSub: z.string().optional(),
  avatarUrl: z.string().optional(),
  closeFriend: z.boolean().optional(),
  relation: CircleRelationSchema.default("friend"),
  role: SelfAssignableRoleSchema.default("traveler"),
  status: z.enum(["active", "invited"]).default("active"),
  createdAt: z.string(),
});
export type CircleConnection = z.infer<typeof CircleConnectionSchema>;

export const CreateCircleConnectionRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().max(32).optional(),
  relation: CircleRelationSchema.default("friend"),
  role: SelfAssignableRoleSchema.default("traveler"),
});
export type CreateCircleConnectionRequest = z.infer<typeof CreateCircleConnectionRequestSchema>;

/**
 * Normalizes an Indian mobile number to uniform E.164 format (+91XXXXXXXXXX).
 * Returns null if the input is not a valid 10-digit Indian mobile number (starting with 6-9).
 */
export function normalizeIndianPhone(raw: string): string | null {
  const digits = raw.replace(/[\s\-()]/g, "");
  const match = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(digits);
  return match ? `+91${match[1]}` : null;
}

export const MatchContactsRequestSchema = z.object({
  hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1).max(1),
});
export type MatchContactsRequest = z.infer<typeof MatchContactsRequestSchema>;

export const MatchedContactSchema = z.object({
  userSub: z.string().min(1),
  displayName: z.string().min(1),
  avatarUrl: z.string().optional(),
  phoneHash: z.string().regex(/^[a-f0-9]{64}$/),
});
export type MatchedContact = z.infer<typeof MatchedContactSchema>;
