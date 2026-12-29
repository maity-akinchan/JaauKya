import type {
  CircleConnection,
  CircleRelation,
  PreferredLanguage,
  SelfAssignableRole,
  Trip,
  UserProfile,
} from "@jaaukya/shared";
import type { AuthSession } from "../auth";
import { CONSUMER_MESSAGES } from "../errors";
import { apiFetch, apiJson } from "./client";
import { fetchInbox, fetchTrips, type InboxProposal } from "./trips";

export async function fetchRemoteProfileStatus(
  session: AuthSession
): Promise<{ profile: UserProfile; exists: boolean }> {
  const data = await apiJson<{ profile: UserProfile; exists?: boolean }>(session, "/v1/profile");
  return {
    profile: data.profile,
    exists: data.exists ?? Boolean(data.profile?.onboardingCompleted),
  };
}

export async function fetchProfile(session: AuthSession): Promise<UserProfile> {
  const { profile } = await fetchRemoteProfileStatus(session);
  return profile;
}

export async function saveProfile(
  session: AuthSession,
  input: {
    displayName: string;
    email?: string;
    role: SelfAssignableRole;
    homeCity: string;
    homeRegionCode?: string;
    preferredLanguage: PreferredLanguage;
    bio?: string;
    theme?: UserProfile["theme"];
    onboardingCompleted: boolean;
    avatarUrl?: string;
    avatarMediaId?: string | null;
  }
): Promise<UserProfile> {
  const data = await apiJson<{ profile: UserProfile }>(session, "/v1/profile", {
    method: "PUT",
    body: input,
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
  return data.profile;
}

export async function fetchCircle(session: AuthSession): Promise<CircleConnection[]> {
  const data = await apiJson<{ connections?: CircleConnection[] }>(session, "/v1/circle");
  return data.connections ?? [];
}

export async function addCircleContact(
  session: AuthSession,
  input: {
    displayName: string;
    email?: string;
    phone?: string;
    relation: CircleRelation;
    role: SelfAssignableRole;
  }
): Promise<CircleConnection> {
  const data = await apiJson<{ connection: CircleConnection }>(session, "/v1/circle", {
    method: "POST",
    body: input,
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
  return data.connection;
}

export async function removeCircleContact(
  session: AuthSession,
  connectionId: string
): Promise<void> {
  await apiFetch(
    session,
    `/v1/circle/${encodeURIComponent(connectionId)}`,
    { method: "DELETE" },
    CONSUMER_MESSAGES.saveFailed
  );
}

export async function loadDashboardData(session: AuthSession): Promise<{
  profile: UserProfile;
  proposals: InboxProposal[];
  trips: Trip[];
  circle: CircleConnection[];
}> {
  const [profile, proposals, circle] = await Promise.all([
    fetchProfile(session),
    fetchInbox(session),
    fetchCircle(session),
  ]);
  const canManageTrips = profile.role !== "parent" || session.groups.includes("admin");
  const trips = canManageTrips ? await fetchTrips(session) : [];
  return { profile, proposals, trips, circle };
}
