import type { ActivityResultsEvent } from "@m2c2kit/core";
import { M2Error } from "@m2c2kit/core";
import type {
  ActivityResultDbRecord,
  PersistedActivityDataType,
} from "./ActivityResultDbRecord";

// Convert ActivityResultsEvent.dataType, which is in PascalCase,
// to PersistedActivityDataType, which is in lowercase, for consistency with
// other data type identifiers for storage in the database.
function toPersistedActivityDataType(
  dataType: ActivityResultsEvent["dataType"],
): PersistedActivityDataType {
  switch (dataType) {
    case "Trial":
      return "trial";
    case "Scoring":
      return "scoring";
    case "Survey":
      return "survey";
  }
}

// Take the relevant information from an ActivityResultsEvent and convert it
// into an ActivityResultDbRecord that can be stored in the database. This is
// because we don't want to store the entire ActivityResultsEvent.
export function makeActivityResultRecord(
  event: ActivityResultsEvent,
): ActivityResultDbRecord {
  const documentUuid = event.newData["document_uuid"];
  const parsedTimestamp = Date.parse(event.iso8601Timestamp);

  if (typeof documentUuid !== "string") {
    throw new M2Error(
      "ActivityResultsEvent.newData.document_uuid missing or not a string",
    );
  }

  if (!Number.isFinite(parsedTimestamp)) {
    throw new M2Error(
      `ActivityResultsEvent.iso8601Timestamp is invalid: ${event.iso8601Timestamp}`,
    );
  }

  return {
    schema_version: 1,
    id: documentUuid,
    record_type: "activity_result",
    created_timestamp: parsedTimestamp,
    context: {
      data_type: toPersistedActivityDataType(event.dataType),
      document_uuid: documentUuid,
      study_uuid: event.target.studyUuid ?? null,
      session_uuid: event.target.sessionUuid,
      activity_publish_uuid: event.target.publishUuid,
    },
    content: {
      new_data: event.newData,
    },
  };
}
