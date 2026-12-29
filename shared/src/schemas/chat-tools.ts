import { z } from "zod";
import { SafeHttpsUrlSchema } from "../schemas.js";

export const ChatPollOptionSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().trim().min(1).max(100),
  votes: z.array(z.string().min(1)).default([]),
});
export type ChatPollOption = z.infer<typeof ChatPollOptionSchema>;

export const ChatToolPayloadSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("stay_proposal"),
    role: z.enum(["primary", "backup"]).default("primary"),
    name: z.string().trim().min(1).max(120),
    city: z.string().trim().max(80).default(""),
    amountPaise: z.number().int().nonnegative().nullable().default(null),
    mapUrl: SafeHttpsUrlSchema.default(""),
    reviewUrl: SafeHttpsUrlSchema.default(""),
    notes: z.string().trim().max(260).default(""),
  }),
  z.object({
    type: z.literal("route_proposal"),
    role: z.enum(["primary", "backup"]).default("primary"),
    mode: z.string().trim().min(1).max(40).default("Bus"),
    summary: z.string().trim().min(1).max(160),
    departure: z.string().trim().max(20).default(""),
    amountPaise: z.number().int().nonnegative().nullable().default(null),
    notes: z.string().trim().max(260).default(""),
  }),
  z.object({
    type: z.literal("spot_drop"),
    spotId: z.string().max(120).optional(),
    name: z.string().trim().min(1).max(120),
    category: z.string().trim().max(40).default("sightseeing"),
    day: z.number().int().min(1).max(365).default(1),
    time: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/).default("10:00"),
    mapUrl: SafeHttpsUrlSchema.default(""),
    reviewUrl: SafeHttpsUrlSchema.default(""),
  }),
  z.object({
    type: z.literal("poll"),
    question: z.string().trim().min(3).max(180),
    kind: z.enum(["dates", "stay", "budget", "general"]).default("general"),
    options: z.array(ChatPollOptionSchema).min(2).max(4),
  }),
  z.object({
    type: z.literal("check_assign"),
    question: z.string().trim().min(3).max(200),
    item: z.string().trim().max(40).default("Stay"),
    assignee: z.string().trim().max(80).default(""),
  }),
  z.object({
    type: z.literal("expense_split"),
    title: z.string().trim().min(1).max(120),
    totalPaise: z.number().int().positive(),
    travelers: z.number().int().min(1).max(50),
    notes: z.string().trim().max(240).default(""),
  }),
  z.object({
    type: z.literal("map_location"),
    label: z.string().trim().min(1).max(120),
    mapUrl: SafeHttpsUrlSchema,
    notes: z.string().trim().max(240).default(""),
  }),
]);
export type ChatToolPayload = z.infer<typeof ChatToolPayloadSchema>;
