import { z } from "zod";

export const PRICE_UNITS = [
  "Per person",
  "Per room/night",
  "Per room",
  "Per night",
  "Group",
] as const;

export const CHECKLIST_ITEMS = [
  "Stay",
  "Return",
  "Outing",
  "Group",
  "Budget",
  "Plan",
  "Pickup",
  "Occupancy",
  "Personal",
] as const;

export const TASK_RESULTS = [
  "Answered",
  "Couldn't confirm",
  "Doesn't fit",
] as const;

export const FEEDBACK_ACTIONS = [
  "Ask",
  "Change",
  "Looks good",
  "Let’s talk",
] as const;

export const SUPPORTED_VOICE_LANGUAGES = ["hi-IN", "en-IN", "bn-IN"] as const;
export type VoiceLanguageCode = (typeof SUPPORTED_VOICE_LANGUAGES)[number];

export const MemberSchema = z.object({
  name: z.string().min(1).max(80),
  going: z.boolean().default(true),
  consent: z.boolean().default(false),
  userSub: z.string().optional(),
});
export type Member = z.infer<typeof MemberSchema>;

export const SafeHttpsUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Links must start with https://" }
  );

export const PlaceAttachmentSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  category: z
    .enum(["stay", "backup_stay", "food", "route", "backup_route", "activity"])
    .default("stay"),
  city: z.string().trim().max(80).default(""),
  mapUrl: SafeHttpsUrlSchema.default(""),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  reviewUrl: SafeHttpsUrlSchema.default(""),
  reviewSourceLabel: z.string().trim().max(60).default(""),
  notedRating: z.string().trim().max(40).default(""),
  notes: z.string().trim().max(320).default(""),
  quotedAmountPaise: z.number().int().nonnegative().nullable().default(null),
});
export type PlaceAttachment = z.infer<typeof PlaceAttachmentSchema>;

export const StopSchema = z.object({
  day: z.number().int().min(1).max(365),
  time: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/),
  title: z.string().min(1).max(160),
  mapUrl: SafeHttpsUrlSchema.optional(),
  reviewUrl: SafeHttpsUrlSchema.optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  placeId: z.string().max(160).optional(),
  category: z.enum(["travel", "stay", "food", "sightseeing", "buffer"]).optional(),
  /** Quoted cost for this stop, integer paise (whole group). */
  cost: z.number().int().nonnegative().optional(),
  notes: z.string().max(400).optional(),
  /** ISO-8601 instant when the traveller checked in at this stop. */
  checkedInAt: z.string().datetime().optional(),
});
export type Stop = z.infer<typeof StopSchema>;

export const PriceSchema = z.object({
  label: z.string().min(1).max(120),
  amount: z.number().int().nonnegative().nullable().default(null),
  unit: z.enum(PRICE_UNITS).default("Per person"),
  date: z.string().default(""),
  link: z.string().default(""),
  item: z.string().default("Other"),
  party: z.number().int().nonnegative().default(0),
  scope: z.array(z.string()).default([]),
});
export type Price = z.infer<typeof PriceSchema>;

export const PlanSchema = z.object({
  name: z.string().min(1).max(80).default("Option A"),
  stay: z.string().default(""),
  backupStay: z.string().optional(),
  rooms: z.number().int().min(1).max(999).default(1),
  nights: z.number().int().min(1).max(999).default(1),
  bus: z.string().default(""),
  backupRoute: z.string().optional(),
  departure: z.string().default(""),
  outing: z.string().default(""),
  backup: z.string().default(""),
  itinerary: z.array(StopSchema).default([]),
  prices: z.array(PriceSchema).default([]),
  places: z.array(PlaceAttachmentSchema).optional(),
  end: z.string().default(""),
  transfer: z.number().int().min(0).max(720).default(45),
  buffer: z.number().int().min(0).max(720).default(30),
});
export type Plan = z.infer<typeof PlanSchema>;

export const AnswerSchema = z.object({
  text: z.string(),
  source: z.string().default(""),
  date: z.string(),
  result: z.string().default("Answered"),
  expiry: z.string().default(""),
  owner: z.string().default(""),
  scope: z.array(z.string()).default([]),
});
export type Answer = z.infer<typeof AnswerSchema>;

export const TaskSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1).max(240),
  item: z.string().default("Stay"),
  owner: z.string().default(""),
  due: z.string().default(""),
  required: z.boolean().default(true),
  visible: z.boolean().default(true),
  answers: z.array(AnswerSchema).default([]),
  frozenStatus: z.string().nullable().optional(),
});
export type Task = z.infer<typeof TaskSchema>;

export const FeedbackSchema = z.object({
  id: z.string().optional(),
  item: z.string().default("Plan"),
  text: z.string().min(1).max(500),
  date: z.string(),
  action: z.string().default("Ask"),
  authorSub: z.string().optional(),
  authorName: z.string().optional(),
});
export type Feedback = z.infer<typeof FeedbackSchema>;

export interface Version {
  number: number;
  recipient: string;
  recipientEmail?: string;
  recipientSub?: string;
  note: string;
  promise: string;
  date: string;
  trip: Trip;
  feedback: Feedback[];
  revoked: boolean;
  costs: boolean;
}

export const TRIP_LIFECYCLES = ["draft", "shared", "confirmed", "travelling", "done"] as const;
export const TripLifecycleSchema = z.enum(TRIP_LIFECYCLES);
export type TripLifecycle = z.infer<typeof TripLifecycleSchema>;

export interface Trip {
  id: string;
  title: string;
  origin: string;
  destination: string;
  dates: string;
  /** ISO yyyy-mm-dd; `dates` stays as the human-readable label derived from these. */
  startDate?: string;
  endDate?: string;
  budget: number; // integer paise
  reason: string;
  art: number;
  category?: string;
  regionCode?: string;
  isPredefined?: boolean;
  templateId?: string;
  heroPhotoUrl?: string;
  originCoords?: { lat: number; lng: number };
  destinationCoords?: { lat: number; lng: number };
  lifecycle?: TripLifecycle;
  members: Member[];
  options: Plan[];
  selected: number;
  tasks: Task[];
  versions: Version[];
  checkIns: string[];
  revision: number;
}

export const VersionSchema: z.ZodType<Version, unknown> = z.lazy(() =>
  z.object({
    number: z.number().int().positive(),
    recipient: z.string().min(1).max(80),
    recipientEmail: z.string().email().optional(),
    recipientSub: z.string().optional(),
    note: z.string().default(""),
    promise: z.string().default(""),
    date: z.string(),
    trip: TripSchema,
    feedback: z.array(FeedbackSchema).default([]),
    revoked: z.boolean().default(false),
    costs: z.boolean().default(true),
  })
);

export const TripSchema: z.ZodType<Trip, unknown> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    title: z.string().default(""),
    origin: z.string().default(""),
    destination: z.string().default(""),
    dates: z.string().default(""),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    budget: z.number().int().nonnegative().default(0),
    reason: z.string().default(""),
    art: z.number().int().min(0).max(10).default(0),
    category: z.string().optional(),
    regionCode: z.string().optional(),
    isPredefined: z.boolean().default(false),
    templateId: z.string().optional(),
    heroPhotoUrl: z.string().optional(),
    originCoords: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
    destinationCoords: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
    lifecycle: TripLifecycleSchema.optional(),
    members: z.array(MemberSchema).default([{ name: "You", going: true, consent: true }]),
    options: z.array(PlanSchema).min(1),
    selected: z.number().int().nonnegative().default(0),
    tasks: z.array(TaskSchema).default([]),
    versions: z.array(VersionSchema).default([]),
    checkIns: z.array(z.string()).default([]),
    revision: z.number().int().nonnegative().default(0),
  })
);

export const CostBreakdownSchema = z.object({
  total: z.number().int().nonnegative(),
  shares: z.array(z.number().int().nonnegative()),
  missing: z.array(z.string()),
});
export type CostBreakdown = z.infer<typeof CostBreakdownSchema>;

export const TripDiffSchema = z.object({
  changed: z.array(z.string()),
  again: z.array(z.string()),
  still: z.array(z.string()),
});
export type TripDiff = z.infer<typeof TripDiffSchema>;

export const ConcernCitationSchema = z.object({
  taskId: z.string(),
  question: z.string(),
  answerText: z.string(),
  owner: z.string(),
  source: z.string(),
  date: z.string(),
});
export type ConcernCitation = z.infer<typeof ConcernCitationSchema>;

export const ConcernAnalysisSchema = z.object({
  language: z.enum(["hi-IN", "en-IN", "bn-IN", "hinglish"]).default("en-IN"),
  groundingStatus: z.enum([
    "RECORDED",
    "UNCONFIRMED",
    "NEEDS_RECHECK",
    "TIMING_CONFLICT",
  ]),
  answerSummary: z.string(),
  citations: z.array(ConcernCitationSchema).default([]),
  suggestedChecklistTask: z
    .object({
      question: z.string(),
      item: z.string(),
    })
    .nullable()
    .default(null),
  suggestedChangePreview: z
    .object({
      field: z.string(),
      currentValue: z.string(),
      requestedValue: z.string(),
      impactNote: z.string(),
    })
    .nullable()
    .default(null),
  backupOptionHighlight: z
    .object({
      label: z.string(),
      detail: z.string(),
      reviewNote: z.string().optional(),
    })
    .nullable()
    .optional(),
  followUpPrompts: z.array(z.string().max(100)).max(3).optional(),
  modelSource: z.enum(["bedrock", "gemini", "deterministic-fallback"]).default("bedrock"),
});
export type ConcernAnalysis = z.infer<typeof ConcernAnalysisSchema>;

export const QuickUpdateRequestSchema = z.object({
  message: z.string().trim().min(1).max(300),
  kind: z
    .enum([
      "departed",
      "arrived",
      "hotel_checkin",
      "meal",
      "plans_changed",
      "away",
      "live_location",
      "custom",
    ])
    .default("custom"),
  nextUpdateAtIso: z.string().datetime().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracyMeters: z.number().nonnegative().max(10000).optional(),
  checkpointName: z.string().trim().max(120).optional(),
  autoDetected: z.boolean().optional(),
  mediaId: z.string().min(1).max(120).optional(),
  mediaType: z.enum(["image", "video", "audio"]).optional(),
  viewOnce: z.boolean().optional(),
});
export type QuickUpdateRequest = z.infer<typeof QuickUpdateRequestSchema>;

export const PublishVersionRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  recipient: z.string().min(1).max(80).default("Mum"),
  recipientEmail: z.string().email().optional(),
  recipientSub: z.string().min(1),
  note: z.string().max(400).default(""),
  promise: z.string().max(200).default(""),
  names: z.boolean().default(false),
  costs: z.boolean().default(false),
});
export type PublishVersionRequest = z.infer<typeof PublishVersionRequestSchema>;

export const AskConcernRequestSchema = z.object({
  question: z.string().min(1).max(600),
  language: z.enum(["hi-IN", "en-IN", "bn-IN", "hinglish"]).default("en-IN"),
  versionNumber: z.number().int().positive().optional(),
  resetConversation: z.boolean().optional(),
  allowTripEdits: z.boolean().optional(),
});
export type AskConcernRequest = z.infer<typeof AskConcernRequestSchema>;

export const PresignVoiceRequestSchema = z.object({
  languageCode: z.enum(SUPPORTED_VOICE_LANGUAGES).default("hi-IN"),
  sampleRate: z.union([z.literal(8000), z.literal(16000)]).default(16000),
});
export type PresignVoiceRequest = z.infer<typeof PresignVoiceRequestSchema>;
