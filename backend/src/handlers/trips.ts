import { notifyTrip } from "../services/notices.js";
import { social } from "./social.js";
import { isVerifiedContact } from "../lib/identity.js";
import { AwsBedrockClient, type BedrockClientPort } from "./assistant.js";
import crypto from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import {
  answerTask,
  calculateCost,
  ChatToolPayloadSchema,
  extractChatTags,
  matchConcernLocally,
  chooseOption,
  computeDiff,
  evaluateTimingShortfall,
  formatNow,
  getRegionByCode,
  ReactMessageRequestSchema,
  TripSchema,
  withPlan,
  activePlan,
} from "@jaaukya/shared";
import { z } from "zod";
import { extractAuth, resolveEffectiveRoles } from "../lib/auth.js";
import {
  defaultRepo,
  type ProfileRepositoryPort,
  type TripRepositoryPort,
} from "../lib/dynamo.js";
import { handleHttp, HttpError, jsonResponse, logStructured, parseJsonBody } from "../lib/http.js";
import { enforceUserQuota } from "../lib/quota.js";
import { assertModerationApproved, AwsModerationService, type ModerationPort } from "../services/moderation.js";
import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";

// A blank ID from a new web draft is valid only at this boundary. Keep the
// non-empty ID requirement for saved trips, updates and family snapshots.
const DraftSchema = TripSchema.superRefine((trip, ctx) => {
  const invalid = (field: string, message: string) =>
    ctx.addIssue({ code: "custom", path: [field], message });
  if (!trip.options[trip.selected]) invalid("selected", "Choose an existing plan.");
  const ids = new Set<string>();
  for (const task of trip.tasks) {
    if (!task.question.trim() || !task.id.trim() || ids.has(task.id)) {
      invalid("tasks", "Each check needs a question and a unique ID.");
      break;
    }
    ids.add(task.id);
  }
  for (const field of ["startDate", "endDate"] as const) {
    const day = trip[field];
    if (day && !z.iso.date().safeParse(day).success) invalid(field, "Choose a valid calendar date.");
  }
  if (trip.startDate && trip.endDate && trip.endDate < trip.startDate)
    invalid("endDate", "Return must be on or after departure.");
  for (const plan of trip.options) {
    if ([...plan.itinerary, ...(plan.places ?? [])].some(place =>
      (place.latitude == null) !== (place.longitude == null))) {
      invalid("options", "Provide both coordinates for each mapped place.");
      break;
    }
  }
});

const CreateTripBodySchema = z.preprocess(value => {
  if (value && typeof value === "object" && "id" in value && value.id === "") {
    return { ...value, id: `trip-${crypto.randomUUID()}` };
  }
  return value;
}, DraftSchema);

const UpdateTripBodySchema = z.object({
  expectedRevision: z.number().int().positive(),
  trip: DraftSchema,
});

const CompareOptionBodySchema = z.object({
  optionIndex: z.number().int().nonnegative(),
});

const RecordAnswerBodySchema = z.object({
  expectedRevision: z.number().int().positive(),
  text: z.string().max(600).default(""),
  source: z.string().max(160).default(""),
  result: z.enum(["Answered", "Couldn't confirm", "Doesn't fit"]).default("Answered"),
  expiry: z.string().max(20).default(""),
});

const AddMemberBodySchema = z.object({
  userSub: z.string().min(1),
  name: z.string().min(1).max(80),
  email: z.string().email().optional(),
  consent: z.boolean().default(false),
});

export function createTripsHandler(
  repo: TripRepositoryPort & Partial<Pick<ProfileRepositoryPort, "circleStore" | "getProfile" | "listCircleConnections">> = defaultRepo(),
  guide: BedrockClientPort = new AwsBedrockClient(),
  moderation: ModerationPort = new AwsModerationService(),
  enqueueDeletion: (tripId: string) => Promise<void> = async tripId => {
    const queueUrl = process.env.TRIP_DELETION_QUEUE_URL?.trim();
    if (!queueUrl) throw new Error("Trip deletion queue is not configured.");
    await new SQSClient({}).send(new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify({ tripId }),
    }));
  }
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await resolveEffectiveRoles(extractAuth(event), repo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      if (path === "/v1/social" || path.startsWith("/v1/social/")) {
        return social(event, auth, repo, undefined, undefined, async (question) => {
          const language = /[\u0980-\u09ff]/.test(question) ? "bn-IN"
            : /[\u0900-\u097f]/.test(question) ? "hi-IN" : "en-IN";
          const emptyTrip = TripSchema.parse({ id: "group", title: "General travel planning", options: [{}], members: [] });
          try {
            const answer = await guide.askGrounded({ trip: emptyTrip, question, language });
            return answer.answerSummary;
          } catch {
            return {
              "en-IN": "I can help compare stays, routes, budgets, and Plan B checklists! Open a trip chat or DM me and type #trip to check a specific saved plan.",
              "hi-IN": "मैं ठहरने, रूट, बजट और प्लान B चेकलिस्ट में मदद कर सकता हूँ! किसी सेव किए गए प्लान पर बात करने के लिए मुझे DM करें और #trip लिखें।",
              "bn-IN": "আমি থাকা, রুট, বাজেট এবং প্ল্যান B চেকলিস্টে সাহায্য করতে পারি! নির্দিষ্ট ট্রিপ নিয়ে কথা বলতে আমাকে DM করে #trip লিখুন।",
              hinglish: "Main stays, routes, budget aur Plan B checklist compare karne mein help kar sakta hoon! Saved trip ke liye mujhe DM mein #trip likhein.",
            }[language];
          }
        });
      }
      const tripId = event.pathParameters?.tripId;
      const taskId = event.pathParameters?.taskId;

      if (path.endsWith("/planner-counts") && !tripId && method === "GET") {
        const query = event.queryStringParameters ?? {};
        const region = getRegionByCode((query.regionCode ?? "").trim().toUpperCase());
        if (!region || Object.keys(query).length !== 1) {
          throw new HttpError(400, "INVALID_REGION", "Supply a single region code.");
        }
        if (!repo.regionPlannerFloor) throw new HttpError(503, "UNAVAILABLE", "Counts unavailable.");
        const plannersAtLeast = await repo.regionPlannerFloor(region.code);
        return jsonResponse(200, { regionCode: region.code, plannersAtLeast });
      }

      // GET /v1/trips
      if (method === "GET" && !tripId) {
        if (repo.listTravelerTrips) {
          return jsonResponse(200, {
            trips: (await repo.listTravelerTrips(auth.sub)).map(trip => ({ ...trip, versions: [] })),
          });
        }
        const ids = await repo.listTravelerTripIds(auth.sub);
        const trips = (await Promise.all(ids.map(async (id) => {
          if (!await repo.getMemberGrant(id, auth.sub)) return null;
          const trip = await repo.getTrip(id);
          return trip ? { ...trip, versions: [] } : null;
        }))).filter(
          (t): t is NonNullable<typeof t> => t !== null
        );
        return jsonResponse(200, { trips });
      }

      // POST /v1/trips
      if (method === "POST" && !tripId) {
        const input = parseJsonBody(event, CreateTripBodySchema);
        const id = input.id || `trip-${crypto.randomUUID()}`;
        const normalized = withPlan({ ...input, id, tasks: input.tasks.map(({ frozenStatus, ...task }) => task), versions: [] }, activePlan(input));
        const created = await repo.createTrip(normalized, {
          tripId: id,
          userSub: auth.sub,
          role: "OWNER",
          email: auth.email,
          name: auth.name,
        });
        logStructured("INFO", "trip_created");
        return jsonResponse(201, {
          trip: created,
          cost: calculateCost(created),
          timing: evaluateTimingShortfall(activePlan(created)),
        });
      }

      if (!tripId) {
        throw new HttpError(404, "NOT_FOUND", "Unknown trip route.");
      }

      const member = await repo.getMemberGrant(tripId, auth.sub);
      if (!member) {
        throw new HttpError(403, "NOT_A_MEMBER", "You do not have traveler access to this trip.");
      }

      if (path.endsWith("/vote") && method === "POST") {
        const messageId = event.pathParameters?.messageId;
        if (!messageId || !repo.voteOnMessagePoll) {
          throw new HttpError(400, "INVALID_VOTE", "Poll vote is unavailable.");
        }
        const voteBody = parseJsonBody(event, z.object({ optionId: z.string().min(1).max(40) }).strict());
        const updated = await repo.voteOnMessagePoll(tripId, messageId, voteBody.optionId, auth.sub);
        if (!updated) {
          throw new HttpError(404, "POLL_NOT_FOUND", "Poll message not found.");
        }
        return jsonResponse(200, { message: updated });
      }

      if (path.endsWith("/react") && method === "POST") {
        const messageId = event.pathParameters?.messageId;
        if (!messageId || !repo.toggleMessageReaction) {
          throw new HttpError(400, "INVALID_REACTION", "Reactions are unavailable.");
        }
        const reactBody = parseJsonBody(event, ReactMessageRequestSchema);
        const updated = await repo.toggleMessageReaction(tripId, messageId, reactBody.reaction, auth.sub);
        if (!updated) {
          throw new HttpError(404, "MESSAGE_NOT_FOUND", "Message not found.");
        }
        return jsonResponse(200, { message: updated });
      }

      if (path.endsWith("/view") && method === "POST") {
        const messageId = event.pathParameters?.messageId;
        if (!messageId || !repo.markMessageViewed) {
          throw new HttpError(400, "INVALID_VIEW", "Unable to mark attachment as viewed.");
        }
        const updated = await repo.markMessageViewed(tripId, messageId, auth.sub);
        if (!updated) throw new HttpError(404, "MESSAGE_NOT_FOUND", "Message not found.");
        return jsonResponse(200, { message: updated });
      }

      if (path.endsWith("/messages")) {
        if (!repo.recentMessages || !repo.postMessage) throw new HttpError(503, "UNAVAILABLE", "Chat unavailable.");
        if (method === "GET") {
          const owner = member.role === "OWNER";
          const members = owner ? (await repo.listMembers?.(tripId) ?? [])
            .filter(m => m.role === "MEMBER").map(m => ({ userSub: m.userSub, name: m.name || "Traveller" })) : [];
          const page = repo.messagePage
            ? await repo.messagePage(tripId, event.queryStringParameters?.cursor)
            : { messages: await repo.recentMessages(tripId) };
          return jsonResponse(200, { ...page, owner, members });
        }
        if (method !== "POST") throw new HttpError(405, "METHOD", "Unsupported action.");
        const body = parseJsonBody(event, z.object({
          topic: z.string().trim().min(1).max(32).default("Chat"),
          text: z.string().trim().max(600).default(""),
          tags: z.array(z.string().trim().min(1).max(24)).max(8).optional(),
          toolPayload: ChatToolPayloadSchema.optional(),
          mediaId: z.string().min(1).max(120).optional(),
          mediaType: z.enum(["image", "video", "audio"]).optional(),
          viewOnce: z.boolean().optional(),
        }).strict().superRefine((msg, ctx) => {
          if (!msg.text && !msg.mediaId && !msg.toolPayload) {
            ctx.addIssue({ code: "custom", path: ["text"], message: "A message needs text, a card, or an attachment." });
          }
          if (msg.mediaId && !msg.mediaType) {
            ctx.addIssue({ code: "custom", path: ["mediaType"], message: "Attachment type is required." });
          }
        }));
        if (body.mediaId) {
          const attachment = await (repo as { getMediaRecord?: (id: string) => Promise<{ scope: string; targetId: string; ownerSub: string; contentType: string } | null> }).getMediaRecord?.(body.mediaId);
          const mediaTypeMatches = attachment?.contentType.startsWith(`${body.mediaType}/`);
          if (!attachment || attachment.scope !== "trip" || attachment.targetId !== tripId ||
            attachment.ownerSub !== auth.sub || !mediaTypeMatches) {
            throw new HttpError(403, "MEDIA_ACCESS_DENIED", "Attachment isn't available for this trip.");
          }
        }
        const extractedTags = [...new Set([...(body.tags ?? []), ...extractChatTags(body.text)])].slice(0, 8);
        let moderationStatus: "active" | "pending" = "active";
        if (body.text) {
          try {
            await enforceUserQuota(repo, auth.sub, "moderation");
            const decision = await moderation.moderateContent({ text: body.text, context: "comment" });
            assertModerationApproved(decision);
            if (decision.status === "PENDING") moderationStatus = "pending";
          } catch (error) {
            if (error instanceof HttpError) throw error;
            if (process.env.MODERATION_FALLBACK_MODE !== "allow_deterministic") {
              moderationStatus = "pending";
              logStructured("WARN", "chat_saved_pending_moderation");
            } else {
              logStructured("WARN", "chat_moderation_llm_unavailable_deterministic_approved");
            }
          }
        }
        const message = {
          ...body,
          text: body.text,
          tags: extractedTags.length ? extractedTags : undefined,
          id: crypto.randomUUID(),
          sentAt: new Date().toISOString(),
          author: /@|^safarsaathi$/i.test(auth.name.trim()) ? "Trip member" : auth.name || "Trip member",
          moderationStatus,
        };
        const mentionsGuide = /@safar\s*saathi\b/i.test(body.text);
        if (body.topic === "SafarSaathi" || mentionsGuide) {
          if (moderationStatus === "pending") {
            await repo.postMessage(tripId, message, auth.sub);
            return jsonResponse(202, { message, pendingReview: true });
          }
          const trip = await repo.getTrip(tripId);
          if (!trip) throw new HttpError(404, "TRIP_NOT_FOUND", "Trip not found.");
          const cleanQuestion = body.text.replace(/@safar\s*saathi\b/gi, "").trim() || body.text;
          // A group answer sees only this question and shared facts, never private exchanges.
          const shared = { ...trip, versions: [], checkIns: [], tasks: trip.tasks.filter(t => t.visible) };
          const language = /[\u0980-\u09ff]/.test(cleanQuestion) ? "bn-IN" : /[\u0900-\u097f]/.test(cleanQuestion) ? "hi-IN" : "en-IN";
          let summary: string;
          try {
            await enforceUserQuota(repo, auth.sub, "trip_assistant");
            summary = (await guide.askGrounded({trip:shared, language, question:cleanQuestion})).answerSummary;
          } catch {
            summary = matchConcernLocally(shared, cleanQuestion, language).answerSummary;
          }
          const answer = { id: crypto.randomUUID(), sentAt: new Date().toISOString(),
            topic: "Assistant", author: "SafarSaathi", text: summary.slice(0, 1600) };
          await repo.postMessage(tripId, message, auth.sub, answer);
          await notifyTrip(repo,tripId,auth.sub,"chat");
          return jsonResponse(201, { message, answer });
        }
        await repo.postMessage(tripId, message, auth.sub);
        if (moderationStatus !== "pending") await notifyTrip(repo,tripId,auth.sub,"chat");
        return jsonResponse(201, { message });
      }

      if (method === "DELETE" && path.endsWith("/members")) {
        const sub = event.queryStringParameters?.userSub;
        if (member.role !== "OWNER" || !sub || sub === auth.sub || !repo.removeMember) {
          throw new HttpError(403, "OWNER_ONLY", "Only an organiser can remove another member.");
        }
        if ((await repo.getMemberGrant(tripId, sub))?.role !== "MEMBER") {
          throw new HttpError(404, "NOT_FOUND", "No such member.");
        }
        await repo.removeMember(tripId, sub);
        return jsonResponse(200, { removed: true });
      }

      // GET /v1/trips/{tripId}
      if (method === "GET" && !path.endsWith("/compare")) {
        const trip = await repo.getTrip(tripId);
        if (!trip) throw new HttpError(404, "TRIP_NOT_FOUND", "Trip not found.");
        return jsonResponse(200, {
          trip: { ...trip, versions: [] },
          cost: calculateCost(trip),
          timing: evaluateTimingShortfall(activePlan(trip)),
        });
      }

      // PUT /v1/trips/{tripId}
      if (method === "PUT" && !taskId) {
        const { expectedRevision, trip } = parseJsonBody(event, UpdateTripBodySchema);
        if (member.role !== "OWNER") {
          throw new HttpError(403, "OWNER_ONLY", "Only the trip organiser can edit shared trip details.");
        }
        if (trip.id !== tripId) {
          throw new HttpError(400, "ID_MISMATCH", "Trip ID in body does not match path.");
        }
        const current = await repo.getTrip(tripId);
        if (!current) throw new HttpError(404, "TRIP_NOT_FOUND", "Trip not found.");
        const normalized = withPlan({
          ...current,
          title: trip.title,
          origin: trip.origin,
          destination: trip.destination,
          dates: trip.dates,
          startDate: trip.startDate ?? (trip.dates === current.dates ? current.startDate : undefined),
          endDate: trip.endDate ?? (trip.dates === current.dates ? current.endDate : undefined),
          budget: trip.budget,
          reason: trip.reason,
          art: trip.art,
          category: trip.category,
          regionCode: trip.regionCode,
          isPredefined: trip.isPredefined,
          templateId: trip.templateId,
          heroPhotoUrl: trip.heroPhotoUrl,
          originCoords: trip.originCoords,
          destinationCoords: trip.destinationCoords,
          members: trip.members,
          options: trip.options,
          selected: trip.selected,
          versions: current.versions,
          // Checklist edits are part of the organizer's trip draft. Keeping
          // the server's old list here made add/edit actions appear to work
          // until refresh, when the old checklist was loaded again.
          tasks: trip.tasks.map(({ frozenStatus, ...task }) => task),
          checkIns: current.checkIns,
        }, activePlan(trip));
        const saved = await repo.saveTripOptimistic(normalized, expectedRevision);
        logStructured("INFO", "trip_updated");
        return jsonResponse(200, {
          trip: saved,
          cost: calculateCost(saved),
          timing: evaluateTimingShortfall(activePlan(saved)),
        });
      }

      // DELETE /v1/trips/{tripId}
      if (method === "DELETE") {
        if (member.role !== "OWNER") {
          throw new HttpError(403, "OWNER_ONLY", "Only the trip creator can delete this trip.");
        }
        await repo.deleteTrip(tripId);
        try {
          await enqueueDeletion(tripId);
        } catch (error) {
          if (repo.cleanupDeletedTrip) await repo.cleanupDeletedTrip(tripId);
          else throw error;
        }
        return jsonResponse(202, { deleted: true, cleanupQueued: true });
      }

      // POST /v1/trips/{tripId}/options/compare
      if (method === "POST" && path.endsWith("/options/compare")) {
        const { optionIndex } = parseJsonBody(event, CompareOptionBodySchema);
        const current = await repo.getTrip(tripId);
        if (!current) throw new HttpError(404, "TRIP_NOT_FOUND", "Trip not found.");
        if (optionIndex >= current.options.length) {
          throw new HttpError(400, "INVALID_OPTION", "Option index out of bounds.");
        }
        const candidate = chooseOption(current, optionIndex);
        return jsonResponse(200, {
          currentCost: calculateCost(current),
          candidateCost: calculateCost(candidate),
          diff: computeDiff(current, candidate),
          timing: evaluateTimingShortfall(activePlan(candidate)),
        });
      }

      // POST /v1/trips/{tripId}/tasks/{taskId}/answers
      if (method === "POST" && taskId && path.endsWith("/answers")) {
        const body = parseJsonBody(event, RecordAnswerBodySchema);
        const current = await repo.getTrip(tripId);
        if (!current) throw new HttpError(404, "TRIP_NOT_FOUND", "Trip not found.");
        if (!current.tasks.some((t) => t.id === taskId)) {
          throw new HttpError(404, "TASK_NOT_FOUND", "Checklist question not found.");
        }
        const updated = answerTask({ ...current, versions: [] }, taskId, {
          text: body.text,
          source: body.source,
          result: body.result,
          expiry: body.expiry,
          owner: auth.name,
          date: formatNow(),
        });
        const saved = await repo.saveTripOptimistic(updated, body.expectedRevision);
        return jsonResponse(200, { trip: saved });
      }

      // POST /v1/trips/{tripId}/members
      if (method === "POST" && path.endsWith("/members")) {
        if (member.role !== "OWNER") {
          throw new HttpError(403, "OWNER_ONLY", "Only the trip creator can invite members.");
        }
        const body = parseJsonBody(event, AddMemberBodySchema);
        if (body.userSub === auth.sub) throw new HttpError(400, "SELF", "You are already on this trip.");
        const linked = (await repo.listCircleConnections?.(auth.sub))?.find(c =>
          c.status === "active" && c.relation === "friend" && c.contactSub === body.userSub);
        const friend = await repo.getProfile?.(body.userSub);
        if (!linked || !isVerifiedContact(friend, linked.email) || friend.role !== "traveler") {
          throw new HttpError(403, "CONTACT_REQUIRED", "Choose a verified friend from your circle.");
        }
        await repo.putMemberGrant({
          tripId,
          userSub: body.userSub,
          role: "MEMBER",
          name: friend.displayName,
        });
        return jsonResponse(201, { added: true, userSub: body.userSub });
      }

      throw new HttpError(404, "NOT_FOUND", `Route not handled: ${method} ${path}`);
    });
}

export const handler = createTripsHandler();
