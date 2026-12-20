import type { SQSHandler } from "aws-lambda";
import { defaultRepo } from "../lib/dynamo.js";
import { logStructured } from "../lib/http.js";

export const handler: SQSHandler = async (event) => {
  const repo = defaultRepo();
  for (const record of event.Records) {
    let tripId: string;
    try {
      const payload = JSON.parse(record.body) as { tripId?: unknown };
      if (typeof payload.tripId !== "string" || !payload.tripId.trim()) throw new Error("Missing tripId");
      tripId = payload.tripId;
    } catch {
      logStructured("ERROR", "invalid_trip_deletion_job");
      throw new Error("Invalid trip deletion job.");
    }
    if (!repo.cleanupDeletedTrip) throw new Error("Trip partition cleanup is unavailable.");
    try {
      await repo.cleanupDeletedTrip(tripId);
    } catch (error) {
      await repo.markTripDeletionRetry?.(tripId);
      throw error;
    }
  }
};
