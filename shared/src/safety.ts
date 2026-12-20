import { z } from "zod";

const Latitude = z.number().min(-90).max(90);
const Longitude = z.number().min(-180).max(180);

export const CoordinateSchema = z.object({ latitude: Latitude, longitude: Longitude });
export type Coordinate = z.infer<typeof CoordinateSchema>;

export const SafetySharingRequestSchema = z.object({
  enabled: z.boolean(),
  shareWithMembers: z.boolean().default(false),
  guardianSubs: z.array(z.string().min(1).max(128)).max(10).default([]),
  durationMinutes: z.number().int().min(15).max(8 * 60).default(60),
}).refine(v => !v.enabled || v.shareWithMembers || v.guardianSubs.length > 0, {
  message: "Choose who can see your location.",
});
export type SafetySharingRequest = z.infer<typeof SafetySharingRequestSchema>;

export const SafetyLocationRequestSchema = CoordinateSchema.extend({
  accuracyMeters: z.number().min(0).max(100_000).optional(),
});
export type SafetyLocationRequest = z.infer<typeof SafetyLocationRequestSchema>;

export const SafetyCheckInRequestSchema = z.object({
  kind: z.enum(["departed", "arrived", "hotel_checkin", "custom"]).default("custom"),
  message: z.string().trim().min(1).max(300),
  waypointTitle: z.string().trim().min(1).max(160).optional(),
  guardianSubs: z.array(z.string().min(1).max(128)).max(10).optional(),
});
export type SafetyCheckInRequest = z.infer<typeof SafetyCheckInRequestSchema>;

export const SafetyRouteRequestSchema = z.object({
  origin: CoordinateSchema,
  destination: CoordinateSchema,
  travelMode: z.enum(["Car", "Pedestrian", "Scooter"]).default("Car"),
});
export type SafetyRouteRequest = z.infer<typeof SafetyRouteRequestSchema>;
export const SafetyMapRequestSchema = z.object({ points: z.array(CoordinateSchema).min(1).max(20) });

export interface SafetySharing {
  enabled: boolean;
  shareWithMembers: boolean;
  guardianSubs: string[];
  expiresAt?: string;
}
export interface SafetyLocation extends Coordinate {
  userSub: string;
  displayName: string;
  accuracyMeters?: number;
  observedAt: string;
  expiresAt: string;
}
export interface SafetyCheckIn extends Omit<SafetyCheckInRequest, "guardianSubs"> {
  id: string;
  userSub: string;
  displayName: string;
  createdAt: string;
}
export interface SafetyRouteEstimate {
  distanceMeters: number;
  durationSeconds?: number;
  source: "aws-location" | "straight-line";
}
export interface SafetyOverview {
  isMember: boolean;
  isOwner: boolean;
  availableGuardians: { userSub: string; displayName: string }[];
  locations: SafetyLocation[];
  sharing: SafetySharing;
  checkIns: SafetyCheckIn[];
}
