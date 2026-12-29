import type {
  AllowedMediaMime,
  ChatToolPayload,
  MediaScope,
} from "@jaaukya/shared";

export interface MemberGrant {
  tripId: string;
  userSub: string;
  role: "OWNER" | "MEMBER";
  email?: string;
  name?: string;
}

export interface ParentGrant {
  tripId: string;
  parentSub: string;
  parentEmail?: string;
  recipientLabel: string;
  latestVersion: number;
  revoked: boolean;
  updatedAt: string;
}

export interface StoredQuickUpdate {
  id: string;
  tripId: string;
  authorSub: string;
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
  mediaType?: "image" | "video" | "audio";
  viewOnce?: boolean;
  viewedBy?: string[];
}

export interface StoredReminder {
  id: string;
  tripId: string;
  scheduleName: string;
  dueAtIso: string;
  createdAt: string;
  authorName: string;
  cancelled: boolean;
}

export interface StoredMediaRecord {
  mediaId: string;
  objectKey: string;
  scope: MediaScope;
  targetId: string;
  contentType: AllowedMediaMime;
  fileSizeBytes: number;
  ownerSub: string;
  createdAt: string;
}

export interface ConversationTurn {
  role: "user" | "assistant";
  text: string;
  at: string;
}

export interface TripMessage {
  id: string;
  author: string;
  topic: string;
  text: string;
  sentAt: string;
  moderationStatus?: "active" | "pending" | "hidden" | "removed";
  toolPayload?: ChatToolPayload;
  tags?: string[];
  mediaId?: string;
  mediaType?: "image" | "video" | "audio";
  viewOnce?: boolean;
  viewedBy?: string[];
  reactions?: Record<string, string[]>;
}

export interface TripDeletionState {
  tripId: string;
  status: "pending" | "running" | "retrying" | "complete";
  cleanupBatchCount: number;
  deletedAt?: string;
  lastErrorAt?: string;
}

export type CircleInvite = { ownerSub: string; expiresAt: number };
