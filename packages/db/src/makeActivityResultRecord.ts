import type { ActivityKeyValueData, ActivityResultsEvent } from "@m2c2kit/core";
import { M2Error } from "@m2c2kit/core";
import type { ActivityResultRecord } from "./ActivityResultRecord";

function getOptionalString(
  value: ActivityKeyValueData[string] | undefined,
): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function makeActivityResultRecord(
  event: ActivityResultsEvent,
): ActivityResultRecord {
  const documentUuid = getOptionalString(event.newData["document_uuid"]);
  const parsedTimestamp = Date.parse(event.iso8601Timestamp);

  if (!Number.isFinite(parsedTimestamp)) {
    throw new M2Error(
      `ActivityResultsEvent.iso8601Timestamp is invalid: ${event.iso8601Timestamp}`,
    );
  }

  return {
    schema_version: 1,
    id: documentUuid ?? crypto.randomUUID(),
    document_uuid: documentUuid,
    data_type: event.dataType,
    created_timestamp: parsedTimestamp,
    iso8601_timestamp: event.iso8601Timestamp,
    study_id: event.target.studyId ?? null,
    study_uuid: event.target.studyUuid ?? null,
    session_uuid: event.target.sessionUuid,
    activity_uuid: event.target.uuid,
    activity_id: event.target.id,
    activity_publish_uuid: event.target.publishUuid,
    activity_version:
      getOptionalString(event.data["activity_version"]) ??
      getOptionalString(event.newData["activity_version"]),
    target_type: event.target.type,
    target_name: event.target.name,
    new_data: event.newData,
    new_data_schema: event.newDataSchema,
    data: event.data,
    data_schema: event.dataSchema,
    activity_configuration: event.activityConfiguration,
    activity_configuration_schema: event.activityConfigurationSchema,
    activity_metrics: event.activityMetrics,
  };
}
