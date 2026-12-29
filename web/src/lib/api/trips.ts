import {
  createTripFromRegionTemplate,
  type ChatReactionKey,
  type ChatToolPayload,
  type CircleConnection,
  type ConcernAnalysis,
  type Feedback,
  type PublishVersionRequest,
  type Trip,
  type TripDiff,
  type Version,
  type VoiceLanguageCode,
} from "@jaaukya/shared";
import type { AuthSession } from "../auth";
import { CONSUMER_MESSAGES } from "../errors";
import { apiFetch, apiJson } from "./client";
import type { ChatMediaKind } from "./media";

export interface InboxProposal {
  tripId: string;
  latestVersion: number;
  recipient: string;
  date: string;
  title: string;
  destination: string;
  origin: string;
  dates: string;
  art: number;
  openQuestions: number;
  travelerCount: number;
}

export interface ProposalDetailResponse {
  version: Version;
  previousVersionNumber: number | null;
  diffSincePrevious: TripDiff | null;
  updates: Array<{ id: string; authorName: string; kind: string; message: string; createdAt: string }>;
}

export type TripMessage = {
  id: string;
  topic: string;
  author: string;
  sentAt: string;
  text: string;
  moderationStatus?: "active" | "pending";
  toolPayload?: ChatToolPayload;
  tags?: string[];
  mediaId?: string;
  mediaType?: ChatMediaKind;
  viewOnce?: boolean;
  viewedBy?: string[];
  reactions?: Record<string, string[]>;
};

export interface TripQuickUpdate {
  id: string;
  tripId: string;
  authorSub?: string;
  authorName: string;
  kind: string;
  message: string;
  createdAt: string;
  nextUpdateAtIso?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  checkpointName?: string;
  autoDetected?: boolean;
  mediaId?: string;
  mediaType?: ChatMediaKind;
  viewOnce?: boolean;
  viewedBy?: string[];
}

export async function fetchInbox(session: AuthSession): Promise<InboxProposal[]> {
  const data = await apiJson<{ proposals?: InboxProposal[] }>(session, "/v1/family/trips");
  return data.proposals ?? [];
}

export async function fetchProposalDetail(
  session: AuthSession,
  tripId: string,
  versionNumber = 1
): Promise<ProposalDetailResponse> {
  return apiJson<ProposalDetailResponse>(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions/${versionNumber}`
  );
}

export async function fetchProposalHistory(session: AuthSession, tripId: string): Promise<Version[]> {
  const data = await apiJson<{ versions: Version[] }>(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions`
  );
  return data.versions;
}

export async function publishProposal(
  session: AuthSession,
  tripId: string,
  input: Omit<PublishVersionRequest, "recipientEmail">
): Promise<Version> {
  const data = await apiJson<{ version: Version }>(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions`,
    { method: "POST", body: input, fallbackError: CONSUMER_MESSAGES.saveFailed }
  );
  return data.version;
}

export async function revokeProposal(
  session: AuthSession,
  tripId: string,
  versionNumber: number
): Promise<void> {
  await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions/${versionNumber}`,
    { method: "DELETE" },
    CONSUMER_MESSAGES.saveFailed
  );
}

export async function fetchTripPlanForPreview(session: AuthSession, tripId: string): Promise<Trip> {
  const data = await apiJson<{ trip: Trip }>(session, `/v1/trips/${encodeURIComponent(tripId)}`);
  return data.trip;
}

export async function fetchTrips(session: AuthSession): Promise<Trip[]> {
  const data = await apiJson<{ trips?: Trip[] }>(session, "/v1/trips");
  return data.trips ?? [];
}

export async function createTripFromRegion(
  session: AuthSession,
  regionCode: string,
  overrides?: { title?: string; origin?: string; dates?: string }
): Promise<Trip> {
  const base = createTripFromRegionTemplate(regionCode);
  const candidate: Trip = {
    ...base,
    id: "",
    title: overrides?.title?.trim() || base.title,
    origin: overrides?.origin?.trim() || base.origin,
    dates: overrides?.dates?.trim() || base.dates,
    members: [{ name: session.name || "You", going: true, consent: true }],
  };
  const data = await apiJson<{ trip: Trip }>(session, "/v1/trips", {
    method: "POST",
    body: candidate,
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
  return data.trip;
}

export async function createCustomTrip(
  session: AuthSession,
  input: {
    title: string;
    origin: string;
    destination: string;
    dates: string;
    regionCode?: string;
    category?: string;
    reason?: string;
    budget?: number;
    destinationCoords?: Trip["destinationCoords"];
  }
): Promise<Trip> {
  const candidate: Trip = {
    id: "",
    title: input.title.trim(),
    origin: input.origin.trim(),
    destination: input.destination.trim(),
    dates: input.dates.trim(),
    budget: input.budget ?? 0,
    destinationCoords: input.destinationCoords,
    reason: input.reason?.trim() ?? "",
    art: 0,
    category: input.category ?? "Winter",
    regionCode: input.regionCode,
    isPredefined: false,
    members: [{ name: session.name || "You", going: true, consent: true }],
    options: [
      {
        name: "Primary Plan",
        stay: "",
        rooms: 1,
        nights: 2,
        bus: "",
        departure: "",
        outing: "",
        backup: "",
        itinerary: [],
        prices: [],
        end: "",
        transfer: 45,
        buffer: 30,
      },
    ],
    selected: 0,
    tasks: [
      ["Stay", "Where will we stay and what are the check-in rules?"],
      ["Return", "How will we get home and when do we leave?"],
      ["Budget", "Which costs still need a quote?"],
      ["Personal", "When will we check in with family?"],
    ].map(([item, question]) => ({
      id: "starter-" + item.toLowerCase(),
      item,
      question,
      owner: "",
      due: "",
      required: true,
      visible: true,
      answers: [],
    })),
    versions: [],
    checkIns: [],
    revision: 1,
  };
  const data = await apiJson<{ trip: Trip }>(session, "/v1/trips", {
    method: "POST",
    body: candidate,
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
  return data.trip;
}

export async function askConcern(
  session: AuthSession,
  tripId: string,
  question: string,
  language: VoiceLanguageCode | "hinglish",
  versionNumber?: number,
  options?: { resetConversation?: boolean; signal?: AbortSignal; allowTripEdits?: boolean }
): Promise<ConcernAnalysis> {
  const payload: {
    question: string;
    language: VoiceLanguageCode | "hinglish";
    versionNumber?: number;
    resetConversation?: boolean;
    allowTripEdits?: boolean;
  } = { question, language, allowTripEdits: options?.allowTripEdits };
  if (versionNumber !== undefined) payload.versionNumber = versionNumber;
  if (options?.resetConversation) payload.resetConversation = true;
  const data = await apiJson<{ analysis: ConcernAnalysis }>(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/ask`,
    {
      method: "POST",
      body: payload,
      init: { signal: options?.signal },
      fallbackError: CONSUMER_MESSAGES.checkPlanFailed,
    }
  );
  return data.analysis;
}

export async function acceptFamilyRequest(
  session: AuthSession,
  trip: Trip,
  version: number,
  feedbackId: string,
  question: string,
  item: string,
  applyToPlan = false
): Promise<void> {
  await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(trip.id)}/versions/${version}/feedback`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "Accept",
        expectedRevision: trip.revision,
        feedbackId,
        question,
        item,
        applyToPlan,
      }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
}

export async function submitParentFeedback(
  session: AuthSession,
  tripId: string,
  versionNumber: number,
  input: { item: string; text: string; action: Feedback["action"] }
): Promise<Feedback> {
  const data = await apiJson<{ feedback: Feedback }>(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions/${versionNumber}/feedback`,
    { method: "POST", body: input, fallbackError: CONSUMER_MESSAGES.feedbackFailed }
  );
  return data.feedback;
}

export async function requestVoicePresignedUrl(
  session: AuthSession,
  languageCode: VoiceLanguageCode
): Promise<{ url: string; expiresAt: string; languageCode: string; sampleRate: number }> {
  return apiJson(session, "/v1/voice/presign", {
    method: "POST",
    body: { languageCode, sampleRate: 16000 },
    fallbackError: CONSUMER_MESSAGES.voiceUnavailable,
  });
}

export async function tripRoom(
  session: AuthSession,
  id: string,
  body?: {
    topic?: string;
    text: string;
    tags?: string[];
    toolPayload?: ChatToolPayload;
    mediaId?: string;
    mediaType?: ChatMediaKind;
    viewOnce?: boolean;
  },
  cursor?: string
) {
  const query = !body && cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return apiJson<{
    messages?: TripMessage[];
    message?: TripMessage;
    answer?: TripMessage;
    nextCursor?: string;
    pendingReview?: boolean;
    owner?: boolean;
    members?: { userSub: string; name: string }[];
  }>(session, "/v1/trips/" + encodeURIComponent(id) + "/messages" + query, {
    ...(body ? { method: "POST", body } : { init: { cache: "no-store" } }),
  });
}

export async function voteTripPoll(
  session: AuthSession,
  tripId: string,
  messageId: string,
  optionId: string
): Promise<TripMessage> {
  const data = await apiJson<{ message: TripMessage }>(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/messages/${encodeURIComponent(messageId)}/vote`,
    { method: "POST", body: { optionId }, fallbackError: CONSUMER_MESSAGES.saveFailed }
  );
  return data.message;
}

export async function reactTripMessage(
  session: AuthSession,
  tripId: string,
  messageId: string,
  reaction: ChatReactionKey
): Promise<TripMessage> {
  const data = await apiJson<{ message: TripMessage }>(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/messages/${encodeURIComponent(messageId)}/react`,
    { method: "POST", body: { reaction }, fallbackError: CONSUMER_MESSAGES.saveFailed }
  );
  return data.message;
}

export async function markTripMessageViewed(
  session: AuthSession,
  tripId: string,
  messageId: string
): Promise<TripMessage> {
  const data = await apiJson<{ message: TripMessage }>(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/messages/${encodeURIComponent(messageId)}/view`,
    { method: "POST", fallbackError: CONSUMER_MESSAGES.saveFailed }
  );
  return data.message;
}

export async function fetchTripUpdates(session: AuthSession, tripId: string): Promise<TripQuickUpdate[]> {
  const data = await apiJson<{ updates?: TripQuickUpdate[] }>(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/updates`,
    { init: { cache: "no-store" } }
  );
  return data.updates ?? [];
}

export async function postTripUpdate(
  session: AuthSession,
  tripId: string,
  payload: {
    message: string;
    kind: "departed" | "arrived" | "hotel_checkin" | "meal" | "plans_changed" | "away" | "live_location" | "custom";
    nextUpdateAtIso?: string;
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
    checkpointName?: string;
    autoDetected?: boolean;
    mediaId?: string;
    mediaType?: ChatMediaKind;
    viewOnce?: boolean;
  }
): Promise<TripQuickUpdate> {
  const data = await apiJson<{ update: TripQuickUpdate }>(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/updates`,
    { method: "POST", body: payload, fallbackError: CONSUMER_MESSAGES.saveFailed }
  );
  return data.update;
}

export async function addTripFriend(session: AuthSession, id: string, friend: CircleConnection) {
  await apiFetch(session, "/v1/trips/" + encodeURIComponent(id) + "/members", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userSub: friend.contactSub, name: friend.displayName }),
  });
}

export async function removeTripFriend(session: AuthSession, id: string, userSub: string) {
  await apiFetch(
    session,
    "/v1/trips/" + encodeURIComponent(id) + "/members?userSub=" + encodeURIComponent(userSub),
    { method: "DELETE" }
  );
}

export async function plannerCount(session: AuthSession, regionCode: string) {
  const data = await apiJson<{ regionCode: string; plannersAtLeast: number | null }>(
    session,
    "/v1/planner-counts?regionCode=" + encodeURIComponent(regionCode)
  );
  const n = data.plannersAtLeast;
  return data.regionCode === regionCode && n && Number.isSafeInteger(n) && n >= 100
    ? Math.floor(n / 100) * 100
    : null;
}
