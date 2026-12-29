import { z } from "zod";
import { AccountStatusSchema, UserRoleSchema } from "./profile.js";
import { SpotCategorySchema } from "./region-spot.js";

export const REPORT_TARGET_TYPES = ["spot", "thread", "comment", "user"] as const;
export const ReportTargetTypeSchema = z.enum(REPORT_TARGET_TYPES);
export type ReportTargetType = z.infer<typeof ReportTargetTypeSchema>;

export const REPORT_STATUSES = [
  "open",
  "resolved_approved",
  "resolved_hidden",
  "resolved_removed",
  "dismissed",
] as const;
export const ReportStatusSchema = z.enum(REPORT_STATUSES);
export type ReportStatus = z.infer<typeof ReportStatusSchema>;

export const ContentReportSchema = z.object({
  reportId: z.string().min(1),
  targetType: ReportTargetTypeSchema,
  targetId: z.string().min(1),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/).optional(),
  reason: z.string().trim().min(3).max(120),
  details: z.string().trim().max(600).default(""),
  reporterSub: z.string().min(1),
  reporterName: z.string().trim().min(1).max(80),
  status: ReportStatusSchema.default("open"),
  resolutionNote: z.string().max(400).optional(),
  resolvedBySub: z.string().optional(),
  resolvedAt: z.string().optional(),
  createdAt: z.string(),
});
export type ContentReport = z.infer<typeof ContentReportSchema>;

export const CreateReportRequestSchema = z.object({
  targetType: ReportTargetTypeSchema,
  targetId: z.string().trim().min(1).max(120),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/).optional(),
  reason: z.string().trim().min(3).max(120),
  details: z.string().trim().max(600).default(""),
});
export type CreateReportRequest = z.infer<typeof CreateReportRequestSchema>;

export const AdminAuditEntrySchema = z.object({
  auditId: z.string().min(1),
  actorSub: z.string().min(1),
  actorEmail: z.string().default(""),
  actorName: z.string().min(1),
  action: z.string().min(1).max(80),
  targetType: z.string().min(1).max(40),
  targetId: z.string().min(1).max(120),
  reason: z.string().trim().min(3).max(400),
  createdAt: z.string(),
});
export type AdminAuditEntry = z.infer<typeof AdminAuditEntrySchema>;

export const AdminUpdateUserRequestSchema = z
  .object({
    role: UserRoleSchema.optional(),
    accountStatus: AccountStatusSchema.optional(),
    reason: z.string().trim().min(3).max(300),
  })
  .refine((v) => v.role !== undefined || v.accountStatus !== undefined, {
    message: "Specify a role or account status change.",
  });
export type AdminUpdateUserRequest = z.infer<typeof AdminUpdateUserRequestSchema>;

export const ADMIN_MODERATION_ACTIONS = ["approve", "hide", "remove", "restore", "dismiss", "retry"] as const;
export const AdminModerationActionSchema = z.enum(ADMIN_MODERATION_ACTIONS);
export type AdminModerationAction = z.infer<typeof AdminModerationActionSchema>;

export const AdminModerateContentRequestSchema = z.object({
  action: AdminModerationActionSchema,
  reason: z.string().trim().min(3).max(300),
});
export type AdminModerateContentRequest = z.infer<typeof AdminModerateContentRequestSchema>;

export const AdminCurateSpotRequestSchema = z.object({
  expectedRevision: z.number().int().nonnegative().optional(),
  mediaIds: z.array(z.string().min(1).max(120)).max(6).optional(),
  published: z.boolean().optional(),
  regionCode: z.string().regex(/^IN-[A-Z]{2}$/),
  name: z.string().trim().min(2).max(120),
  category: SpotCategorySchema,
  city: z.string().trim().min(1).max(80),
  address: z.string().trim().max(240).default(""),
  summary: z.string().trim().min(5).max(600),
  tags: z.array(z.string().trim().min(1).max(32)).max(10).default([]),
  coordinates: z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    })
    .optional(),
});
export type AdminCurateSpotRequest = z.infer<typeof AdminCurateSpotRequestSchema>;

export const AdminOverviewResponseSchema = z.object({
  metrics: z.object({
    totalUsers: z.number().int().nonnegative(),
    activeUsers: z.number().int().nonnegative(),
    suspendedUsers: z.number().int().nonnegative(),
    adminUsers: z.number().int().nonnegative(),
    totalTrips: z.number().int().nonnegative(),
    totalSpots: z.number().int().nonnegative(),
    hiddenSpots: z.number().int().nonnegative(),
    totalThreads: z.number().int().nonnegative(),
    hiddenThreads: z.number().int().nonnegative(),
    openReports: z.number().int().nonnegative(),
  }),
  recentAudit: z.array(AdminAuditEntrySchema),
});
export type AdminOverviewResponse = z.infer<typeof AdminOverviewResponseSchema>;
