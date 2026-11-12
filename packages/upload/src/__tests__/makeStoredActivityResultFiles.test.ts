import { describe, expect, test } from "@jest/globals";
import type { ActivityResultsEvent } from "@m2c2kit/core";
import { ActivityType } from "@m2c2kit/core";
import { makeActivityResultRecord } from "../makeActivityResultRecord";
import { makeStoredActivityResultFiles } from "../makeStoredActivityResultFiles";

const jsonSchema: ActivityResultsEvent["dataSchema"] = {
  type: "object",
};

function makeActivityResultsEvent(
  documentUuid: string,
  newFiles: ActivityResultsEvent["newFiles"] = [],
  files: ActivityResultsEvent["files"] = newFiles,
): ActivityResultsEvent {
  return {
    type: "ActivityResults",
    documentUuid,
    target: {
      type: ActivityType.Game,
      studyId: "aging-study",
      studyUuid: "study-uuid-1",
      sessionUuid: "session-uuid-1",
      uuid: "activity-uuid-1",
      id: "color-dots",
      name: "Color Dots",
      publishUuid: "activity-publish-uuid",
    } as ActivityResultsEvent["target"],
    timestamp: 1767323045678,
    iso8601Timestamp: "2026-01-02T03:04:05.678Z",
    newData: { document_uuid: documentUuid },
    newDataSchema: jsonSchema,
    newFiles,
    data: { document_uuid: documentUuid },
    dataSchema: jsonSchema,
    files,
    dataType: "Trial",
    activityConfiguration: {},
    activityConfigurationSchema: jsonSchema,
    activityMetrics: [],
  };
}

describe("makeStoredActivityResultFiles", () => {
  test("stores only new files in event order with explicit metadata", () => {
    const firstFile = new File(["first"], "first.txt", {
      type: "text/plain",
      lastModified: 1700000000001,
    });
    const secondFile = new File([], "second.bin", {
      type: "application/octet-stream",
      lastModified: 1700000000002,
    });
    const cumulativeFile = new File(["old"], "old.txt", {
      type: "text/plain",
    });
    const event = makeActivityResultsEvent(
      "document-1",
      [
        {
          fileUuid: crypto.randomUUID(),
          documentUuid: "document-1",
          file: firstFile,
        },
        {
          fileUuid: crypto.randomUUID(),
          documentUuid: "document-1",
          file: secondFile,
        },
      ],
      [
        {
          fileUuid: crypto.randomUUID(),
          documentUuid: "document-1",
          file: cumulativeFile,
        },
      ],
    );
    const record = makeActivityResultRecord(event);

    const storedFiles = makeStoredActivityResultFiles(event, record);

    expect(storedFiles).toHaveLength(2);
    expect(storedFiles.map((storedFile) => storedFile.filename)).toEqual([
      "first.txt",
      "second.bin",
    ]);
    expect(storedFiles[0]).toEqual({
      schema_version: 1,
      id: expect.any(String),
      record_id: "document-1",
      created_timestamp: record.created_timestamp,
      filename: firstFile.name,
      content_type: firstFile.type,
      size_bytes: firstFile.size,
      last_modified_timestamp: firstFile.lastModified,
      data: firstFile,
    });
    expect(storedFiles[0].data).toBe(firstFile);
    expect(storedFiles[1].data).toBe(secondFile);
    expect(new Set(storedFiles.map((storedFile) => storedFile.id)).size).toBe(
      2,
    );
  });

  test("allows a zero-byte file", () => {
    const file = new File([], "empty.bin", {
      type: "application/octet-stream",
    });
    const event = makeActivityResultsEvent("document-zero", [
      { fileUuid: crypto.randomUUID(), documentUuid: "document-zero", file },
    ]);

    expect(
      makeStoredActivityResultFiles(event, makeActivityResultRecord(event)),
    ).toEqual([
      expect.objectContaining({
        filename: "empty.bin",
        size_bytes: 0,
        data: file,
      }),
    ]);
  });

  test.each([
    [
      "mismatched document uuid",
      new File(["x"], "file.txt", { type: "text/plain" }),
      "other-document",
    ],
    [
      "empty filename",
      new File(["x"], "", { type: "text/plain" }),
      "document-invalid",
    ],
    ["empty type", new File(["x"], "file.txt"), "document-invalid"],
  ])("rejects %s", (_name, file, documentUuid) => {
    const event = makeActivityResultsEvent(documentUuid, [
      { fileUuid: crypto.randomUUID(), documentUuid: "document-invalid", file },
    ]);

    expect(() =>
      makeStoredActivityResultFiles(event, makeActivityResultRecord(event)),
    ).toThrow();
  });

  test("rejects non-File values and exact duplicate filenames", () => {
    const firstFile = new File(["first"], "response.txt", {
      type: "text/plain",
    });
    const secondFile = new File(["second"], "response.txt", {
      type: "text/plain",
    });
    const event = makeActivityResultsEvent("document-duplicate", [
      {
        fileUuid: crypto.randomUUID(),
        documentUuid: "document-duplicate",
        file: firstFile,
      },
      {
        fileUuid: crypto.randomUUID(),
        documentUuid: "document-duplicate",
        file: secondFile,
      },
    ]);

    expect(() =>
      makeStoredActivityResultFiles(event, makeActivityResultRecord(event)),
    ).toThrow("already exists");

    const invalidEvent = makeActivityResultsEvent("document-invalid", [
      {
        fileUuid: crypto.randomUUID(),
        documentUuid: "document-invalid",
        file: { name: "file.txt", type: "text/plain", size: 1 } as File,
      },
    ]);
    expect(() =>
      makeStoredActivityResultFiles(
        invalidEvent,
        makeActivityResultRecord(invalidEvent),
      ),
    ).toThrow("not a File");
  });
});
