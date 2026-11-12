import { describe, expect, test } from "@jest/globals";
import type { ActivityResultsEvent } from "@m2c2kit/core";
import { ActivityType } from "@m2c2kit/core";
import { makeActivityResultRecord } from "../makeActivityResultRecord";

const jsonSchema: ActivityResultsEvent["dataSchema"] = {
  type: "object",
};

function makeActivityResultsEvent(
  documentUuid: string,
  overrides: Partial<ActivityResultsEvent> = {},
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
      ...(overrides.target ?? {}),
    } as ActivityResultsEvent["target"],
    timestamp: 1767323045678,
    iso8601Timestamp: overrides.iso8601Timestamp ?? "2026-01-02T03:04:05.678Z",
    newData: {
      document_uuid: documentUuid,
      trial_index: 1,
      activity_version: "1.2.3",
      ...(overrides.newData ?? {}),
    },
    newDataSchema: jsonSchema,
    newFiles: [],
    data: {
      document_uuid: documentUuid,
      trial_index: 1,
      activity_version: "1.2.3",
      ...(overrides.data ?? {}),
    },
    dataSchema: jsonSchema,
    files: [],
    dataType: "Trial",
    activityConfiguration: {},
    activityConfigurationSchema: jsonSchema,
    activityMetrics: [],
  };
}

describe("makeActivityResultRecord", () => {
  test("takes an independent nested snapshot immediately", () => {
    const details = { values: [{ response: 42 }] };
    const event = makeActivityResultsEvent("snapshot", {
      newData: { details },
    });
    const record = makeActivityResultRecord(event);
    details.values[0].response = 99;
    expect(record.content.details).toEqual({ values: [{ response: 42 }] });
  });

  test("rejects nonfinite content instead of silently serializing null", () => {
    const event = makeActivityResultsEvent("nonfinite", {
      newData: { response: NaN },
    });
    expect(() => makeActivityResultRecord(event)).toThrow(/response/);
  });

  test("creates an activity result record from event data", () => {
    const event = makeActivityResultsEvent("document-1");

    expect(makeActivityResultRecord(event)).toEqual({
      schema_version: 1,
      id: "document-1",
      record_type: "activity_result",
      created_timestamp: Date.parse("2026-01-02T03:04:05.678Z"),
      content: {
        document_uuid: "document-1",
        trial_index: 1,
        activity_version: "1.2.3",
      },
    });
  });

  test("keeps ActivityResultFile values out of the JSON record", () => {
    const file = new File(["response"], "response.webm", {
      type: "audio/webm",
    });
    const event = makeActivityResultsEvent("document-with-file", {
      newFiles: [
        {
          fileUuid: crypto.randomUUID(),
          documentUuid: "document-with-file",
          file,
        },
      ],
      files: [
        {
          fileUuid: crypto.randomUUID(),
          documentUuid: "document-with-file",
          file,
        },
      ],
    });

    const record = makeActivityResultRecord(event);

    expect(record.content).toEqual({
      document_uuid: "document-with-file",
      trial_index: 1,
      activity_version: "1.2.3",
    });
    expect(JSON.stringify(record)).not.toContain("response.webm");
  });

  test("rejects missing document_uuid", () => {
    const event = makeActivityResultsEvent("document-1");
    event.newData = {
      trial_index: 1,
    };

    expect(() => makeActivityResultRecord(event)).toThrow(
      "document_uuid missing or not string",
    );
  });

  test("rejects non-string document_uuid", () => {
    const event = makeActivityResultsEvent("document-1", {
      newData: {
        document_uuid: 123,
      },
    });

    expect(() => makeActivityResultRecord(event)).toThrow(
      "document_uuid missing or not string",
    );
  });

  test("rejects invalid iso8601Timestamp", () => {
    const event = makeActivityResultsEvent("document-1", {
      iso8601Timestamp: "not-a-date",
    });

    expect(() => makeActivityResultRecord(event)).toThrow(
      "ActivityResultsEvent.iso8601Timestamp invalid: not-a-date",
    );
  });
});
