import type { ActivityResultsEvent } from "@m2c2kit/core";
import { M2Error, Uuid } from "@m2c2kit/core";
import type { ActivityResultDbRecord } from "./ActivityResultDbRecord";
import type { StoredActivityResultFile } from "./StoredActivityResultFile";

/**
 * Converts the files created by one activity-results event into source-owned
 * durable rows.
 *
 * This boundary intentionally reads `newFiles`, rather than the cumulative
 * `files` collection, because each activity result record owns only the files
 * created for that result.
 */
export function makeStoredActivityResultFiles(
  event: ActivityResultsEvent,
  record: ActivityResultDbRecord,
): StoredActivityResultFile[] {
  if (!Array.isArray(event.newFiles)) {
    throw new M2Error(
      "ActivityResultsEvent.newFiles must be an array of activity result files",
    );
  }

  const filenames = new Set<string>();
  const rowIds = new Set<string>();
  const storedFiles: StoredActivityResultFile[] = [];

  for (const activityResultFile of event.newFiles) {
    if (activityResultFile === null || typeof activityResultFile !== "object") {
      throw new M2Error(
        "ActivityResultsEvent.newFiles contains an invalid file",
      );
    }

    if (activityResultFile.documentUuid !== record.id) {
      throw new M2Error(
        "ActivityResultsEvent.newFiles documentUuid must match the source record id",
      );
    }

    const file = activityResultFile.file;
    if (typeof File === "undefined" || !(file instanceof File)) {
      throw new M2Error(
        "ActivityResultsEvent.newFiles contains a value that is not a File",
      );
    }
    if (file.name.length === 0) {
      throw new M2Error("Activity result file name cannot be empty");
    }
    if (file.type.length === 0) {
      throw new M2Error("Activity result file type cannot be empty");
    }
    if (filenames.has(file.name)) {
      throw new M2Error(
        `Activity result file with name "${file.name}" already exists for record ${record.id}`,
      );
    }

    const id = activityResultFile.fileUuid;
    if (typeof id !== "string" || !Uuid.isValid(id) || rowIds.has(id)) {
      throw new M2Error(
        "Activity result file row id must be valid UUIDs and unique",
      );
    }

    filenames.add(file.name);
    rowIds.add(id);
    storedFiles.push({
      schema_version: 1,
      id,
      record_id: record.id,
      created_timestamp: record.created_timestamp,
      filename: file.name,
      content_type: file.type,
      size_bytes: file.size,
      last_modified_timestamp: file.lastModified,
      data: file,
    });
  }

  return storedFiles;
}
