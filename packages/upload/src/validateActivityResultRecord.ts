import { M2Error, Uuid, type ActivityKeyValueData } from "@m2c2kit/core";
import type { ActivityResultDbRecord } from "./ActivityResultDbRecord";
import { isPlainObject, snapshotJsonValue } from "./snapshotJsonValue";

export function validateDocumentUuid(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim()) {
    throw new M2Error(
      "ActivityResultsEvent.documentUuid / source id must be a nonblank string",
    );
  }
}

export function snapshotActivityResultContent(
  value: unknown,
  documentUuid: string,
): ActivityKeyValueData {
  if (!isPlainObject(value))
    throw new M2Error("Activity result content must be a plain object");
  const content = snapshotJsonValue(value, "content") as ActivityKeyValueData;
  if (
    typeof content.document_uuid !== "string" ||
    !content.document_uuid.trim()
  ) {
    throw new M2Error(
      "ActivityResultsEvent.newData.document_uuid missing or not string/nonblank",
    );
  }
  if (content.document_uuid !== documentUuid) {
    throw new M2Error(
      "Activity result content.document_uuid must match documentUuid / source id",
    );
  }
  return content;
}

export function validateActivityResultManifest(value: unknown): void {
  if (!Array.isArray(value))
    throw new M2Error("Activity result context.files must be an array");
  const ids = new Set<string>();
  const filenames = new Set<string>();
  for (const entry of value) {
    if (
      !isPlainObject(entry) ||
      typeof entry.file_uuid !== "string" ||
      !Uuid.isValid(entry.file_uuid) ||
      ids.has(entry.file_uuid) ||
      typeof entry.filename !== "string" ||
      !entry.filename ||
      filenames.has(entry.filename) ||
      typeof entry.content_type !== "string" ||
      !entry.content_type ||
      typeof entry.size_bytes !== "number" ||
      !Number.isSafeInteger(entry.size_bytes) ||
      entry.size_bytes < 0 ||
      typeof entry.last_modified_timestamp !== "number" ||
      !Number.isFinite(entry.last_modified_timestamp)
    ) {
      throw new M2Error(
        "Invalid activity result context.files manifest entry or duplicate identity/name",
      );
    }
    ids.add(entry.file_uuid);
    filenames.add(entry.filename);
  }
}

/** Validate the activity-result source contract without loading attachment rows. */
export function validateActivityResultRecord(
  value: unknown,
  requestedId: string,
): asserts value is ActivityResultDbRecord {
  validateDocumentUuid(requestedId);
  if (
    !isPlainObject(value) ||
    value.schema_version !== 1 ||
    value.record_type !== "activity_result" ||
    value.id !== requestedId ||
    typeof value.created_timestamp !== "number" ||
    !Number.isFinite(value.created_timestamp)
  ) {
    throw new M2Error(
      "Unsupported or malformed activity result source envelope/version/identity/timestamp",
    );
  }
  snapshotActivityResultContent(value.content, requestedId);
  if (value.context !== undefined) {
    if (!isPlainObject(value.context))
      throw new M2Error("Activity result context must be a plain object");
    snapshotJsonValue(value.context, "context");
    if (value.context.files !== undefined)
      validateActivityResultManifest(value.context.files);
  }
}
