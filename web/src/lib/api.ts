import {
  type ConcernAnalysis,
  type Feedback,
  type TripDiff,
  type Version,
  type VoiceLanguageCode,
  chooseOption,
  computeDiff,
  createSampleManaliTrip,
  matchConcernLocally,
  projectFamilyVersion,
} from "@jaaukya/shared";
import type { CognitoSession } from "./auth";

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

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ?? "";

function buildDemoProposal(): ProposalDetailResponse {
  const v1Base = createSampleManaliTrip();
  const { trip: withV1, version: v1 } = projectFamilyVersion(v1Base, {
    recipient: "Mum",
    note: "Our last winter break before placements — here is everything we checked so far.",
    promise: "We’ll message right after check-in and before boarding the return bus.",
    names: true,
    costs: true,
    date: "18 Dec 2026, 18:10",
  });
  const v2Trip = chooseOption(withV1, 1);
  const { version: v2 } = projectFamilyVersion(v2Trip, {
    recipient: "Mum",
    note: "We compared Stay B (₹400 less each) — room heating is marked to check again.",
    promise: "We’ll message right after check-in and before boarding the return bus.",
    names: true,
    costs: true,
    date: "19 Dec 2026, 11:30",
  });
  return {
    version: v2,
    previousVersionNumber: v1.number,
    diffSincePrevious: computeDiff(v1.trip, v2.trip),
    updates: [
      {
        id: "upd-demo-1",
        authorName: "Aanya",
        kind: "custom",
        message: "Shared proposal v2 with Stay B comparison. Calling hotel reception today.",
        createdAt: "2026-12-19T06:00:00Z",
      },
    ],
  };
}

export async function fetchInbox(session: CognitoSession): Promise<InboxProposal[]> {
  if (session.mode === "demo" || !API_BASE) {
    const demo = buildDemoProposal();
    return [
      {
        tripId: demo.version.trip.id,
        latestVersion: demo.version.number,
        recipient: demo.version.recipient,
        date: demo.version.date,
        title: demo.version.trip.title,
        destination: demo.version.trip.destination,
        origin: demo.version.trip.origin,
        dates: demo.version.trip.dates,
        art: demo.version.trip.art,
        openQuestions: demo.version.trip.tasks.filter((t) => t.frozenStatus !== "Answered").length,
        travelerCount: demo.version.trip.members.length,
      },
    ];
  }

  const res = await fetch(`${API_BASE}/v1/family/trips`, {
    headers: { Authorization: `Bearer ${session.idToken}` },
  });
  if (!res.ok) throw new Error("Failed to load shared trips.");
  const data = await res.json();
  return data.proposals ?? [];
}

export async function fetchProposalDetail(
  session: CognitoSession,
  tripId: string,
  versionNumber = 2
): Promise<ProposalDetailResponse> {
  if (session.mode === "demo" || !API_BASE) {
    return buildDemoProposal();
  }
  const res = await fetch(`${API_BASE}/v1/trips/${tripId}/versions/${versionNumber}`, {
    headers: { Authorization: `Bearer ${session.idToken}` },
  });
  if (!res.ok) throw new Error("Failed to load proposal.");
  return (await res.json()) as ProposalDetailResponse;
}

export async function askConcern(
  session: CognitoSession,
  tripId: string,
  version: Version,
  question: string,
  language: "hi-IN" | "en-IN" | "bn-IN" | "hinglish"
): Promise<ConcernAnalysis> {
  if (session.mode === "demo" || !API_BASE) {
    return matchConcernLocally(version.trip, question, language);
  }
  const res = await fetch(`${API_BASE}/v1/trips/${tripId}/ask`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ question, language, versionNumber: version.number }),
  });
  if (!res.ok) throw new Error("Could not analyze question.");
  const data = await res.json();
  return data.analysis as ConcernAnalysis;
}

export async function submitParentFeedback(
  session: CognitoSession,
  tripId: string,
  versionNumber: number,
  payload: { item: string; text: string; action: "Ask" | "Change" | "Looks good" | "Let’s talk" }
): Promise<Feedback> {
  if (session.mode === "demo" || !API_BASE) {
    return {
      ...payload,
      date: "Just now",
      authorName: session.name,
    };
  }
  const res = await fetch(`${API_BASE}/v1/trips/${tripId}/versions/${versionNumber}/feedback`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Failed to send feedback.");
  const data = await res.json();
  return data.feedback as Feedback;
}

export async function requestTranscribePresignedUrl(
  session: CognitoSession,
  languageCode: VoiceLanguageCode
): Promise<{ url: string; sampleRate: number }> {
  const res = await fetch(`${API_BASE}/v1/voice/presign`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ languageCode, sampleRate: 16000 }),
  });
  if (!res.ok) throw new Error("Unable to initialize Amazon Transcribe stream.");
  return (await res.json()) as { url: string; sampleRate: number };
}
