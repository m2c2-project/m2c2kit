import type { ActivityResultsEvent } from "@m2c2kit/core";
import { M2Error } from "@m2c2kit/core";
import type { ActivityResultDbRecord } from "./ActivityResultDbRecord";
import {
  snapshotActivityResultContent,
  validateDocumentUuid,
} from "./validateActivityResultRecord";

// Validates identity and snapshots only the new result content synchronously.
export function makeActivityResultRecord(
  event: ActivityResultsEvent,
): ActivityResultDbRecord {
  const documentUuid = event.documentUuid;
  validateDocumentUuid(documentUuid);
  const parsedTimestamp =
    typeof event.iso8601Timestamp === "string"
      ? Date.parse(event.iso8601Timestamp)
      : NaN;
  if (!Number.isFinite(parsedTimestamp)) {
    throw new M2Error(
      `ActivityResultsEvent.iso8601Timestamp invalid: ${event.iso8601Timestamp}`,
    );
  }

  return {
    schema_version: 1,
    id: documentUuid,
    record_type: "activity_result",
    created_timestamp: parsedTimestamp,
    content: snapshotActivityResultContent(event.newData, documentUuid),
  };
}
