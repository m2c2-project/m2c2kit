import { afterEach, describe, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import type { ActivityResultsEvent } from "@m2c2kit/core";
import { ActivityType } from "@m2c2kit/core";
import { LocalDatabase } from "@m2c2kit/db";
import { makeActivityResultRecord } from "../makeActivityResultRecord";
import { makeStoredActivityResultFiles } from "../makeStoredActivityResultFiles";
import { Uploader } from "../Uploader";
import { UploadQueueStore } from "../UploadQueueStore";
import type { UploadQueueFailure, UploadQueueItem } from "../UploadQueueTypes";
import { UploaderWorkerRunner } from "../UploaderWorkerRunner";

const jsonSchema: ActivityResultsEvent["dataSchema"] = {
  type: "object",
};

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}

function makeDatabaseName() {
  return `m2c2-upload-test-${crypto.randomUUID()}`;
}

async function getQueueItem(
  db: LocalDatabase,
  uploadId: string,
): Promise<UploadQueueItem | undefined> {
  return (await db.durableQueue.get(uploadId)) as UploadQueueItem | undefined;
}

async function getQueueItemsForRecord(
  db: LocalDatabase,
  recordId: string,
): Promise<UploadQueueItem[]> {
  return (await db.durableQueue
    .where("source_record_id")
    .equals(recordId)
    .toArray()) as UploadQueueItem[];
}

async function enqueueAndGetQueueItemId(
  db: LocalDatabase,
  uploader: Uploader,
  event: ActivityResultsEvent,
): Promise<string> {
  const recordId = await uploader.enqueue(event);
  const items = (await db.durableQueue.toArray()) as UploadQueueItem[];
  const item = items.find(
    (candidate) => candidate.source_record_id === recordId,
  );
  if (!item) {
    throw new Error(`No queue item found for source record "${recordId}".`);
  }
  return item.id;
}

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
    iso8601Timestamp: "2026-01-02T03:04:05.678Z",
    newData: {
      document_uuid: documentUuid,
      trial_index: 1,
      activity_version: "1.2.3",
      ...(overrides.newData ?? {}),
    },
    newDataSchema: jsonSchema,
    newFiles: overrides.newFiles ?? [],
    data: {
      document_uuid: documentUuid,
      trial_index: 1,
      activity_version: "1.2.3",
      ...(overrides.data ?? {}),
    },
    dataSchema: jsonSchema,
    files: overrides.files ?? [],
    dataType: "Trial",
    activityConfiguration: {},
    activityConfigurationSchema: jsonSchema,
    activityMetrics: [],
  };
}

function makeRecordBackedQueueItem(
  recordId: string,
  itemId: string,
): UploadQueueItem {
  return {
    schema_version: 1,
    id: itemId,
    status: "queued",
    created_timestamp: 100,
    updated_timestamp: 100,
    available_after_timestamp: 100,
    attempt_count: 0,
    queue_group: "upload_endpoint",
    queue_key: `https://${itemId}.example.test/results`,
    source_record_id: recordId,
    payload: {
      schema_version: 2,
      request: {
        schema_version: 2,
        method: "POST",
        url: `https://${itemId}.example.test/results`,
        headers: { "Idempotency-Key": recordId },
        auth: { kind: "none" },
        body: {
          schema_version: 2,
          kind: "record",
          record_id: recordId,
          record_type: "activity_result",
        },
      },
    },
  };
}

const databasesToClose: LocalDatabase[] = [];
const databasesToDelete: string[] = [];

afterEach(async () => {
  jest.restoreAllMocks();
  for (const db of databasesToClose.splice(0)) {
    db.close();
  }
  for (const databaseName of databasesToDelete.splice(0)) {
    await Dexie.delete(databaseName);
  }
});

describe("Uploader", () => {
  test("constructor accepts upload endpoint mode", () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    expect(
      () =>
        new Uploader({ db, endpoint: "https://upload.example.test/results" }),
    ).not.toThrow();
  });

  test("constructor accepts local-only mode", () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    expect(() => new Uploader({ db, upload: false })).not.toThrow();
  });

  test("local-only start throws without creating a worker or preparing existing queue work", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const remoteUploader = new Uploader({
      db,
      endpoint: "https://upload.example.test/results",
      fileEndpoint:
        "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    await remoteUploader.enqueue(makeActivityResultsEvent("previous-upload"));
    const queueBefore = await db.durableQueue.toArray();
    const prepareQueue = jest.spyOn(
      UploadQueueStore.prototype,
      "prepareQueueForUploadSession",
    );
    const workerDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "Worker",
    );
    const workerConstructor = jest.fn();
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      value: workerConstructor,
    });

    try {
      const uploader = new Uploader({ db, upload: false });

      // Repeated calls must keep rejecting without changing lifecycle state.
      for (let i = 0; i < 2; i++) {
        await expect(uploader.start()).rejects.toThrow(
          "Cannot start the uploader in local-only mode.",
        );
      }

      expect(workerConstructor).not.toHaveBeenCalled();
      expect(prepareQueue).not.toHaveBeenCalled();
      await expect(db.durableQueue.toArray()).resolves.toEqual(queueBefore);
    } finally {
      if (workerDescriptor) {
        Object.defineProperty(globalThis, "Worker", workerDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, "Worker");
      }
    }
  });

  test("constructor rejects missing endpoint in upload mode", () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    expect(
      () =>
        new Uploader({
          db,
        } as unknown as ConstructorParameters<typeof Uploader>[0]),
    ).toThrow("Upload endpoint");
  });

  test("constructor rejects endpoint in local-only mode", () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    expect(
      () =>
        new Uploader({
          db,
          upload: false,
          endpoint: "https://upload.example.test/results",
          fileEndpoint:
            "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
        } as unknown as ConstructorParameters<typeof Uploader>[0]),
    ).toThrow("endpoint cannot be configured");
  });

  test("constructor rejects autoStart in local-only mode", () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    expect(
      () =>
        new Uploader({
          db,
          upload: false,
          autoStart: true,
        } as unknown as ConstructorParameters<typeof Uploader>[0]),
    ).toThrow("autoStart cannot be true");
  });

  test("enqueue stores activity result record and queue item", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://upload-a.example.test/results",
      fileEndpoint:
        "https://upload-a.example.test/results/{documentUuid}/files/{fileUuid}",
      headers: { "X-Client": "m2c2kit" },
    });

    const recordId = await uploader.enqueue(
      makeActivityResultsEvent("document-1"),
    );
    const [item] = (await db.durableQueue.toArray()) as UploadQueueItem[];

    expect(recordId).toBe("document-1");
    await expect(db.records.get("document-1")).resolves.toEqual(
      expect.objectContaining({
        id: "document-1",
        record_type: "activity_result",
      }),
    );
    expect(item).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        source_record_id: "document-1",
        status: "queued",
        payload: expect.objectContaining({
          request: expect.objectContaining({
            method: "POST",
            url: "https://upload-a.example.test/results",
            headers: {
              "X-Client": "m2c2kit",
              "Idempotency-Key": "document-1",
            },
            body: {
              schema_version: 2,
              kind: "record",
              record_id: "document-1",
              record_type: "activity_result",
            },
          }),
        }),
      }),
    );
    expect(item.id).not.toBe("document-1");
    expect(item.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  test("enqueue in local-only mode stores activity result record without queue item", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({ db, upload: false });

    const uploadId = await uploader.enqueue(
      makeActivityResultsEvent("document-local-only"),
    );

    expect(uploadId).toBe("document-local-only");
    await expect(db.records.get("document-local-only")).resolves.toEqual(
      expect.objectContaining({
        id: "document-local-only",
        record_type: "activity_result",
      }),
    );
    await expect(db.durableQueue.count()).resolves.toBe(0);
  });

  test("local-only enqueue atomically stores files without queue rows", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const file = new File(["local bytes"], "local.txt", {
      type: "text/plain",
      lastModified: 1700000000003,
    });
    const uploader = new Uploader({ db, upload: false });

    const recordId = await uploader.enqueue(
      makeActivityResultsEvent("document-local-file", {
        newFiles: [
          {
            fileUuid: crypto.randomUUID(),
            documentUuid: "document-local-file",
            file,
          },
        ],
      }),
    );

    await expect(db.records.get(recordId)).resolves.toEqual(
      expect.objectContaining({ id: recordId }),
    );
    await expect(
      db.recordFiles.where("record_id").equals(recordId).count(),
    ).resolves.toBe(1);
    await expect(db.durableQueue.count()).resolves.toBe(0);
  });

  test("uploader validates file boundaries before persistence", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://upload.example.test/results",
      fileEndpoint:
        "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const validFile = new File(["valid"], "valid.txt", {
      type: "text/plain",
    });

    const invalidEvents: ActivityResultsEvent[] = [
      makeActivityResultsEvent("document-boundary-mismatch", {
        newFiles: [
          {
            fileUuid: crypto.randomUUID(),
            documentUuid: "different-document",
            file: validFile,
          },
        ],
      }),
      makeActivityResultsEvent("document-boundary-empty-name", {
        newFiles: [
          {
            fileUuid: crypto.randomUUID(),
            documentUuid: "document-boundary-empty-name",
            file: new File(["value"], "", { type: "text/plain" }),
          },
        ],
      }),
      makeActivityResultsEvent("document-boundary-empty-type", {
        newFiles: [
          {
            fileUuid: crypto.randomUUID(),
            documentUuid: "document-boundary-empty-type",
            file: new File(["value"], "value.txt"),
          },
        ],
      }),
      makeActivityResultsEvent("document-boundary-duplicate", {
        newFiles: [
          {
            fileUuid: crypto.randomUUID(),
            documentUuid: "document-boundary-duplicate",
            file: new File(["first"], "same.txt", { type: "text/plain" }),
          },
          {
            fileUuid: crypto.randomUUID(),
            documentUuid: "document-boundary-duplicate",
            file: new File(["second"], "same.txt", { type: "text/plain" }),
          },
        ],
      }),
      makeActivityResultsEvent("document-boundary-non-file", {
        newFiles: [
          {
            fileUuid: crypto.randomUUID(),
            documentUuid: "document-boundary-non-file",
            file: { name: "not-a-file", type: "text/plain" } as File,
          },
        ],
      }),
    ];

    for (const event of invalidEvents) {
      await expect(uploader.enqueue(event)).rejects.toThrow();
    }

    await expect(db.records.count()).resolves.toBe(0);
    await expect(db.recordFiles.count()).resolves.toBe(0);
    await expect(db.durableQueue.count()).resolves.toBe(0);
  });

  test("file row failure rolls back the record, files, and queue fan-out", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoints: [
        {
          endpoint: "https://upload-a.example.test/results",
          fileEndpoint:
            "https://upload-a.example.test/results/{documentUuid}/files/{fileUuid}",
        },
        {
          endpoint: "https://upload-b.example.test/results",
          fileEndpoint:
            "https://upload-b.example.test/results/{documentUuid}/files/{fileUuid}",
        },
      ],
    });
    jest
      .spyOn(db.recordFiles, "add")
      .mockRejectedValueOnce(new Error("file quota exceeded"));

    await expect(
      uploader.enqueue(
        makeActivityResultsEvent("document-file-row-rollback", {
          newFiles: [
            {
              fileUuid: crypto.randomUUID(),
              documentUuid: "document-file-row-rollback",
              file: new File(["bytes"], "response.txt", {
                type: "text/plain",
              }),
            },
          ],
        }),
      ),
    ).rejects.toThrow("file quota exceeded");

    await expect(db.records.count()).resolves.toBe(0);
    await expect(db.recordFiles.count()).resolves.toBe(0);
    await expect(db.durableQueue.count()).resolves.toBe(0);
  });

  test("local-only file-write failure rolls back the record and previously inserted files", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({ db, upload: false });
    const originalAddFile = db.recordFiles.add.bind(db.recordFiles);
    const addFile = jest
      .spyOn(db.recordFiles, "add")
      .mockImplementationOnce(originalAddFile)
      .mockRejectedValueOnce(new Error("file quota exceeded"));
    const documentUuid = "document-local-file-rollback";
    const files = ["first.txt", "second.txt"].map((filename) => ({
      fileUuid: crypto.randomUUID(),
      documentUuid,
      file: new File(["bytes"], filename, { type: "text/plain" }),
    }));

    await expect(
      uploader.enqueue(
        makeActivityResultsEvent(documentUuid, {
          newFiles: files,
          files,
        }),
      ),
    ).rejects.toThrow("file quota exceeded");

    expect(addFile).toHaveBeenCalledTimes(2);
    await expect(db.records.count()).resolves.toBe(0);
    await expect(db.recordFiles.count()).resolves.toBe(0);
    await expect(db.durableQueue.count()).resolves.toBe(0);
  });

  test("JSON-only enqueue accepts a configured Content-Type header", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://upload.example.test/results",
      fileEndpoint:
        "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
      headers: { "content-type": "application/custom+json" },
    });

    const recordId = await uploader.enqueue(
      makeActivityResultsEvent("document-json-header"),
    );
    const [item] = await getQueueItemsForRecord(db, recordId);

    expect(item.payload.request.headers).toEqual({
      "content-type": "application/custom+json",
      "Idempotency-Key": recordId,
    });
  });

  test("duplicate document uuid does not replace its stored files", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://upload.example.test/results",
      fileEndpoint:
        "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const firstFile = new File(["first"], "first.txt", {
      type: "text/plain",
    });
    const secondFile = new File(["second"], "second.txt", {
      type: "text/plain",
    });

    await uploader.enqueue(
      makeActivityResultsEvent("document-immutable-files", {
        newFiles: [
          {
            fileUuid: crypto.randomUUID(),
            documentUuid: "document-immutable-files",
            file: firstFile,
          },
        ],
      }),
    );
    const originalRecord = await db.records.get("document-immutable-files");
    const originalFiles = await db.recordFiles
      .where("record_id")
      .equals("document-immutable-files")
      .toArray();
    const originalQueue = await getQueueItemsForRecord(
      db,
      "document-immutable-files",
    );

    await uploader.enqueue(
      makeActivityResultsEvent("document-immutable-files", {
        newData: {
          document_uuid: "document-immutable-files",
          trial_index: 2,
        },
        newFiles: [
          {
            fileUuid: crypto.randomUUID(),
            documentUuid: "document-immutable-files",
            file: secondFile,
          },
        ],
      }),
    );

    await expect(db.records.get("document-immutable-files")).resolves.toEqual(
      originalRecord,
    );
    await expect(
      db.recordFiles
        .where("record_id")
        .equals("document-immutable-files")
        .toArray(),
    ).resolves.toEqual(originalFiles);
    await expect(
      getQueueItemsForRecord(db, "document-immutable-files"),
    ).resolves.toEqual(originalQueue);
  });

  test("enqueue atomically creates one queue item per destination and returns the source record id", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoints: [
        {
          endpoint: "https://upload-a.example.test/results",
          fileEndpoint:
            "https://upload-a.example.test/results/{documentUuid}/files/{fileUuid}",
          headers: { "X-Destination": "a" },
        },
        {
          endpoint: "https://upload-b.example.test/results",
          fileEndpoint:
            "https://upload-b.example.test/results/{documentUuid}/files/{fileUuid}",
          credentials: "include",
        },
      ],
    });

    const recordId = await uploader.enqueue(
      makeActivityResultsEvent("document-fan-out"),
    );
    const items = (await db.durableQueue.toArray()) as UploadQueueItem[];

    expect(recordId).toBe("document-fan-out");
    expect(items).toHaveLength(2);
    expect(new Set(items.map((item) => item.id)).size).toBe(2);
    expect(
      items.every((item) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          item.id,
        ),
      ),
    ).toBe(true);
    expect(items.map((item) => item.source_record_id)).toEqual([
      recordId,
      recordId,
    ]);
    expect(
      items.map((item) => {
        const body = item.payload.request.body;
        return body.kind === "record" ? body.record_id : undefined;
      }),
    ).toEqual([recordId, recordId]);
    expect(items.map((item) => item.payload.request.url)).toEqual(
      expect.arrayContaining([
        "https://upload-a.example.test/results",
        "https://upload-b.example.test/results",
      ]),
    );
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source_record_id: recordId,
          payload: expect.objectContaining({
            request: expect.objectContaining({
              headers: {
                "X-Destination": "a",
                "Idempotency-Key": recordId,
              },
            }),
          }),
        }),
        expect.objectContaining({
          source_record_id: recordId,
          payload: expect.objectContaining({
            request: expect.objectContaining({
              credentials: "include",
              headers: { "Idempotency-Key": recordId },
            }),
          }),
        }),
      ]),
    );
    expect(items.every((item) => item.id !== recordId)).toBe(true);
    expect(
      items.every(
        (item) =>
          item.payload.request.headers?.["Idempotency-Key"] === recordId &&
          item.payload.request.headers?.["Idempotency-Key"] !== item.id,
      ),
    ).toBe(true);
  });

  test("queue store rejects an empty source-record fan-out before persistence", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const queueStore = new UploadQueueStore(db);
    const record = makeActivityResultRecord(
      makeActivityResultsEvent("document-empty-fan-out"),
    );

    await expect(
      queueStore.enqueueRecordAndUploads(record, []),
    ).rejects.toThrow("at least one upload queue item");
    await expect(db.records.count()).resolves.toBe(0);
    await expect(db.durableQueue.count()).resolves.toBe(0);
  });

  test("queue store rejects duplicate queue item ids before persistence", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const queueStore = new UploadQueueStore(db);
    const record = makeActivityResultRecord(
      makeActivityResultsEvent("document-duplicate-queue-ids"),
    );
    const items = [
      makeRecordBackedQueueItem(record.id, "duplicate-queue-id"),
      makeRecordBackedQueueItem(record.id, "duplicate-queue-id"),
    ];

    await expect(
      queueStore.enqueueRecordAndUploads(record, items),
    ).rejects.toThrow("queue item ids must be unique");
    await expect(db.records.count()).resolves.toBe(0);
    await expect(db.durableQueue.count()).resolves.toBe(0);
  });

  test.each([
    {
      name: "top-level source_record_id",
      mutate: (item: UploadQueueItem) => {
        item.source_record_id = "other-record";
      },
    },
    {
      name: "body record_id",
      mutate: (item: UploadQueueItem) => {
        const body = item.payload.request.body;
        if (body.kind === "record") {
          body.record_id = "other-record";
        }
      },
    },
  ])(
    "queue store rejects a mismatched $name before persistence",
    async ({ mutate }) => {
      const databaseName = makeDatabaseName();
      databasesToDelete.push(databaseName);
      const db = new LocalDatabase({ databaseName });
      databasesToClose.push(db);
      const queueStore = new UploadQueueStore(db);
      const record = makeActivityResultRecord(
        makeActivityResultsEvent("document-mismatched-reference"),
      );
      const item = makeRecordBackedQueueItem(record.id, "mismatched-item");
      mutate(item);

      await expect(
        queueStore.enqueueRecordAndUploads(record, [item]),
      ).rejects.toThrow();
      await expect(db.records.count()).resolves.toBe(0);
      await expect(db.durableQueue.count()).resolves.toBe(0);
    },
  );

  test("queue-row failure rolls back the source record and earlier fan-out rows", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const queueStore = new UploadQueueStore(db);
    const event = makeActivityResultsEvent("document-rollback");
    const record = makeActivityResultRecord(event);
    const storedFiles = makeStoredActivityResultFiles(event, record);
    if (storedFiles.length)
      record.context = {
        files: storedFiles.map((file) => ({
          file_uuid: file.id,
          filename: file.filename,
          content_type: file.content_type,
          size_bytes: file.size_bytes,
          last_modified_timestamp: file.last_modified_timestamp,
        })),
      };
    const collidingId = "existing-queue-id";
    const existingItem = makeRecordBackedQueueItem(
      "existing-record",
      collidingId,
    );
    await db.durableQueue.add(existingItem, existingItem.id);
    const firstItem = makeRecordBackedQueueItem(record.id, "new-queue-id");
    const collidingItem = makeRecordBackedQueueItem(record.id, collidingId);

    await expect(
      queueStore.enqueueRecordAndUploads(record, storedFiles, [
        firstItem,
        collidingItem,
      ]),
    ).rejects.toThrow();

    await expect(db.records.get(record.id)).resolves.toBeUndefined();
    await expect(
      db.recordFiles.where("record_id").equals(record.id).count(),
    ).resolves.toBe(0);
    await expect(db.durableQueue.get(firstItem.id)).resolves.toBeUndefined();
    await expect(db.durableQueue.toArray()).resolves.toEqual([existingItem]);
  });

  test("enqueue ignores duplicate document_uuid without replacing record or queue item", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://upload-a.example.test/results",
      fileEndpoint:
        "https://upload-a.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    const recordId = await uploader.enqueue(
      makeActivityResultsEvent("document-1"),
    );
    const duplicateRecordId = await uploader.enqueue(
      makeActivityResultsEvent("document-1", {
        newData: {
          document_uuid: "document-1",
          trial_index: 2,
          activity_version: "1.2.3",
        },
        data: {
          document_uuid: "document-1",
          trial_index: 2,
          activity_version: "1.2.3",
        },
      }),
    );

    expect(recordId).toBe("document-1");
    expect(duplicateRecordId).toBe(recordId);
    await expect(db.records.get("document-1")).resolves.toEqual(
      expect.objectContaining({
        content: expect.objectContaining({ trial_index: 1 }),
      }),
    );
    await expect(db.durableQueue.toArray()).resolves.toEqual([
      expect.objectContaining({
        id: expect.any(String),
        source_record_id: "document-1",
        status: "queued",
      }),
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      'Activity result record already exists for document_uuid "document-1". Ignoring duplicate enqueue.',
    );
  });

  test.each<UploadQueueItem["status"]>([
    "queued",
    "failed",
    "in_progress",
    "succeeded",
  ])("duplicate enqueue preserves an existing %s queue row", async (status) => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://upload-a.example.test/results",
      fileEndpoint:
        "https://upload-a.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    jest.spyOn(console, "warn").mockImplementation(() => undefined);

    const recordId = await uploader.enqueue(
      makeActivityResultsEvent(`document-duplicate-${status}`),
    );
    const [item] = await getQueueItemsForRecord(db, recordId);
    await db.durableQueue.update(item.id, {
      status,
      attempt_count: 3,
      available_after_timestamp: 123_456,
      ...(status === "failed"
        ? {
            last_error: {
              kind: "http" as const,
              message: "permanent failure",
              retryableWithinSession: false,
              httpStatus: 400,
            },
          }
        : {}),
      ...(status === "in_progress"
        ? {
            lock_owner: "existing-worker",
            lock_expires_timestamp: 234_567,
          }
        : {}),
    });
    const existingItem = await getQueueItem(db, item.id);

    await expect(
      uploader.enqueue(
        makeActivityResultsEvent(recordId, {
          newData: {
            document_uuid: recordId,
            trial_index: 99,
            activity_version: "9.9.9",
          },
        }),
      ),
    ).resolves.toBe(recordId);

    await expect(getQueueItemsForRecord(db, recordId)).resolves.toEqual([
      existingItem,
    ]);
    await expect(db.records.get(recordId)).resolves.toEqual(
      expect.objectContaining({
        content: expect.objectContaining({ trial_index: 1 }),
      }),
    );
  });

  test("duplicate enqueue through a later destination list does not expand the stored fan-out", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const firstUploader = new Uploader({
      db,
      endpoint: "https://upload-a.example.test/results",
      fileEndpoint:
        "https://upload-a.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const laterUploader = new Uploader({
      db,
      endpoints: [
        {
          endpoint: "https://upload-b.example.test/results",
          fileEndpoint:
            "https://upload-b.example.test/results/{documentUuid}/files/{fileUuid}",
        },
        {
          endpoint: "https://upload-c.example.test/results",
          fileEndpoint:
            "https://upload-c.example.test/results/{documentUuid}/files/{fileUuid}",
        },
      ],
    });
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const event = makeActivityResultsEvent("document-destination-change");

    await firstUploader.enqueue(event);
    const originalItems = await getQueueItemsForRecord(
      db,
      "document-destination-change",
    );
    await expect(laterUploader.enqueue(event)).resolves.toBe(
      "document-destination-change",
    );

    await expect(
      getQueueItemsForRecord(db, "document-destination-change"),
    ).resolves.toEqual(originalItems);
    await expect(db.durableQueue.count()).resolves.toBe(1);
  });

  test("copies endpoint at enqueue time", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploaderA = new Uploader({
      db,
      endpoint: "https://upload-a.example.test/results",
      fileEndpoint:
        "https://upload-a.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const uploaderB = new Uploader({
      db,
      endpoint: "https://upload-b.example.test/results",
      fileEndpoint:
        "https://upload-b.example.test/results/{documentUuid}/files/{fileUuid}",
    });

    const uploadA = await enqueueAndGetQueueItemId(
      db,
      uploaderA,
      makeActivityResultsEvent("document-a"),
    );
    const uploadB = await enqueueAndGetQueueItemId(
      db,
      uploaderB,
      makeActivityResultsEvent("document-b"),
    );

    await expect(db.durableQueue.get(uploadA)).resolves.toEqual(
      expect.objectContaining({
        payload: expect.objectContaining({
          request: expect.objectContaining({
            url: "https://upload-a.example.test/results",
          }),
        }),
      }),
    );
    await expect(db.durableQueue.get(uploadB)).resolves.toEqual(
      expect.objectContaining({
        payload: expect.objectContaining({
          request: expect.objectContaining({
            url: "https://upload-b.example.test/results",
          }),
        }),
      }),
    );
  });

  test("snapshots the plural destination array, destination objects, headers, URLs, and retry configuration", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const endpointA = new URL(
      "https://UPLOAD.example.test:443/a/../results#ignored",
    );
    const endpointB = new URL("https://backup.example.test/results");
    const headersA = { "X-Client": "original" };
    const destinationA = {
      endpoint: endpointA,
      headers: headersA,
      credentials: "include" as RequestCredentials,
    };
    const destinationB = { endpoint: endpointB };
    const endpoints: [typeof destinationA, typeof destinationB] = [
      destinationA,
      destinationB,
    ];
    const retry = {
      initialDelayMs: 100,
      retryableHttpStatusCodes: [408, 429],
    };
    const uploader = new Uploader({
      db,
      endpoints,
      retry,
    });

    endpoints.reverse();
    endpointA.hostname = "mutated.example.test";
    endpointB.hostname = "mutated-backup.example.test";
    headersA["X-Client"] = "mutated";
    destinationA.credentials = "omit";
    retry.initialDelayMs = 999;
    retry.retryableHttpStatusCodes.push(500);

    const recordId = await uploader.enqueue(
      makeActivityResultsEvent("document-snapshot"),
    );
    const items = await getQueueItemsForRecord(db, recordId);
    const itemA = items.find(
      (item) =>
        item.payload.request.url === "https://upload.example.test/results",
    );
    const itemB = items.find(
      (item) =>
        item.payload.request.url === "https://backup.example.test/results",
    );

    expect(items).toHaveLength(2);
    expect(itemA).toEqual(
      expect.objectContaining({
        queue_key: "https://upload.example.test/results",
        source_record_id: "document-snapshot",
        payload: expect.objectContaining({
          retry: expect.objectContaining({
            initialDelayMs: 100,
            retryableHttpStatusCodes: [408, 429],
          }),
          request: expect.objectContaining({
            url: "https://upload.example.test/results",
            headers: {
              "X-Client": "original",
              "Idempotency-Key": "document-snapshot",
            },
            credentials: "include",
          }),
        }),
      }),
    );
    expect(itemB).toEqual(
      expect.objectContaining({
        queue_key: "https://backup.example.test/results",
        payload: expect.objectContaining({
          retry: expect.objectContaining({
            initialDelayMs: 100,
            retryableHttpStatusCodes: [408, 429],
          }),
          request: expect.objectContaining({
            url: "https://backup.example.test/results",
            headers: { "Idempotency-Key": "document-snapshot" },
          }),
        }),
      }),
    );
  });

  test("enqueue inherits latest future endpoint cooldown", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://upload.example.test/results",
      fileEndpoint:
        "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const firstCooldownTimestamp = Date.now() + 60_000;
    const latestCooldownTimestamp = Date.now() + 120_000;

    const firstUploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-cooldown-first"),
    );
    const latestUploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-cooldown-latest"),
    );
    await db.durableQueue.update(firstUploadId, {
      available_after_timestamp: firstCooldownTimestamp,
    });
    await db.durableQueue.update(latestUploadId, {
      available_after_timestamp: latestCooldownTimestamp,
    });

    const inheritedUploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-cooldown-inherited"),
    );

    await expect(db.durableQueue.get(inheritedUploadId)).resolves.toEqual(
      expect.objectContaining({
        available_after_timestamp: latestCooldownTimestamp,
      }),
    );
  });

  test("enqueue racing with a newly established endpoint cooldown cannot bypass it", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const queueStore = new UploadQueueStore(db);
    const record = makeActivityResultRecord(
      makeActivityResultsEvent("document-race-new"),
    );
    const item = makeRecordBackedQueueItem(record.id, "race-queue-item");
    const cooldownTimestamp = Date.now() + 120_000;
    const transactionalLookup = queueStore as unknown as {
      findQueueGroupCooldownTimestamp(options: {
        queueGroup: string;
        queueKey: string;
        now?: number;
      }): Promise<number | undefined>;
    };
    const findCooldown = jest
      .spyOn(transactionalLookup, "findQueueGroupCooldownTimestamp")
      .mockImplementation(async () => {
        expect(Dexie.currentTransaction).not.toBeNull();
        return cooldownTimestamp;
      });

    await queueStore.enqueueRecordAndUploads(record, [item]);
    if (item.queue_key === undefined) {
      throw new Error("Expected the upload queue item to have a queue key.");
    }

    expect(findCooldown).toHaveBeenCalledWith({
      queueGroup: "upload_endpoint",
      queueKey: item.queue_key,
    });
    await expect(db.durableQueue.get(item.id)).resolves.toEqual(
      expect.objectContaining({
        available_after_timestamp: cooldownTimestamp,
      }),
    );
  });

  test("enqueue stores none auth when credentials are omitted", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://upload.example.test/results",
      fileEndpoint:
        "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
      credentials: "omit",
    });

    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-credentials-omit"),
    );

    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        payload: expect.objectContaining({
          request: expect.objectContaining({
            credentials: "omit",
            auth: { kind: "none" },
          }),
        }),
      }),
    );
  });

  test("start configures worker and flushes only after start", async () => {
    const originalWorker = globalThis.Worker;
    const fakeWorkers: FakeWorker[] = [];

    class FakeWorker {
      readonly messages: unknown[] = [];
      terminated = false;
      private readonly listeners = new Set<
        (event: MessageEvent<unknown>) => void
      >();

      constructor(
        readonly url: string | URL,
        readonly options?: WorkerOptions,
      ) {
        fakeWorkers.push(this);
      }

      postMessage(message: unknown): void {
        this.messages.push(message);
      }

      addEventListener(
        type: string,
        listener: (event: MessageEvent<unknown>) => void,
      ): void {
        if (type === "message") {
          this.listeners.add(listener);
          queueMicrotask(() =>
            listener(new MessageEvent("message", { data: { type: "ready" } })),
          );
        }
      }

      removeEventListener(
        type: string,
        listener: (event: MessageEvent<unknown>) => void,
      ): void {
        if (type === "message") {
          this.listeners.delete(listener);
        }
      }

      terminate(): void {
        this.terminated = true;
      }
    }

    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      value: FakeWorker,
    });

    try {
      const databaseName = makeDatabaseName();
      databasesToDelete.push(databaseName);
      const db = new LocalDatabase({ databaseName });
      databasesToClose.push(db);
      const uploader = new Uploader({
        db,
        endpoint: "https://upload.example.test/results",
        fileEndpoint:
          "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
        workerUrl: "/uploaderWorker.js",
        batchSize: 2,
        lockTimeoutMs: 10_000,
        retry: { requestTimeoutMs: 1_000 },
        deleteSucceededUploads: false,
      });

      await uploader.enqueue(makeActivityResultsEvent("queued"));
      expect(fakeWorkers).toHaveLength(0);

      const startup = uploader.start();
      expect(fakeWorkers).toHaveLength(0);
      await startup;

      expect(fakeWorkers).toHaveLength(1);
      expect(fakeWorkers[0].url).toBe("/uploaderWorker.js");
      expect(fakeWorkers[0].options).toBeUndefined();
      for (let i = 0; i < 10 && fakeWorkers[0].messages.length < 2; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(fakeWorkers[0].messages).toEqual([
        {
          type: "configure",
          databaseName,
          batchSize: 2,
          lockTimeoutMs: 10_000,
          deleteSucceededUploads: false,
        },
        { type: "flush" },
      ]);

      window.dispatchEvent(new Event("online"));
      expect(
        fakeWorkers[0].messages[fakeWorkers[0].messages.length - 1],
      ).toEqual({ type: "flush" });

      const visibilityState = jest.spyOn(document, "visibilityState", "get");
      visibilityState.mockReturnValue("hidden");
      const messageCountBeforeHidden = fakeWorkers[0].messages.length;
      document.dispatchEvent(new Event("visibilitychange"));
      expect(fakeWorkers[0].messages).toHaveLength(messageCountBeforeHidden);

      visibilityState.mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      expect(
        fakeWorkers[0].messages[fakeWorkers[0].messages.length - 1],
      ).toEqual({ type: "flush" });

      await uploader.enqueue(makeActivityResultsEvent("queued-after-start"));
      expect(
        fakeWorkers[0].messages[fakeWorkers[0].messages.length - 1],
      ).toEqual({ type: "flush" });
      const flushCount = fakeWorkers[0].messages.filter(
        (message) => (message as { type?: unknown }).type === "flush",
      ).length;

      await uploader.enqueue(makeActivityResultsEvent("queued-after-start"));
      expect(
        fakeWorkers[0].messages.filter(
          (message) => (message as { type?: unknown }).type === "flush",
        ),
      ).toHaveLength(flushCount);

      const messageCountBeforeStop = fakeWorkers[0].messages.length;
      uploader.stop();
      expect(fakeWorkers[0].terminated).toBe(true);
      window.dispatchEvent(new Event("online"));
      document.dispatchEvent(new Event("visibilitychange"));
      expect(fakeWorkers[0].messages).toHaveLength(messageCountBeforeStop);
    } finally {
      Object.defineProperty(globalThis, "Worker", {
        configurable: true,
        value: originalWorker,
      });
    }
  });

  test("queue preparation failure stops the current upload session", async () => {
    const originalWorker = globalThis.Worker;
    const fakeWorkers: FakeWorker[] = [];

    class FakeWorker {
      readonly messages: unknown[] = [];
      terminated = false;
      onerror: ((event: ErrorEvent) => unknown) | null = null;

      constructor(
        readonly _url: string | URL,
        readonly _options?: WorkerOptions,
      ) {
        fakeWorkers.push(this);
      }

      postMessage(message: unknown): void {
        this.messages.push(message);
      }

      addEventListener(
        _type: string,
        listener: (event: MessageEvent) => void,
      ): void {
        queueMicrotask(() =>
          listener(new MessageEvent("message", { data: { type: "ready" } })),
        );
      }
      removeEventListener(): void {}

      terminate(): void {
        this.terminated = true;
      }
    }

    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      value: FakeWorker,
    });

    const preparationError = new Error("database unavailable");
    jest
      .spyOn(UploadQueueStore.prototype, "prepareQueueForUploadSession")
      .mockRejectedValueOnce(preparationError)
      .mockResolvedValue(0);
    const consoleError = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      const databaseName = makeDatabaseName();
      databasesToDelete.push(databaseName);
      const db = new LocalDatabase({ databaseName });
      databasesToClose.push(db);
      const uploader = new Uploader({
        db,
        endpoint: "https://upload.example.test/results",
        fileEndpoint:
          "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
      });

      void uploader.start().catch(() => undefined);
      await Promise.resolve();
      await Promise.resolve();

      expect(fakeWorkers).toHaveLength(0);
      expect(consoleError).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "@m2c2kit/upload failed to prepare upload queue",
        }),
      );

      void uploader.start().catch(() => undefined);
      await Promise.resolve();
      await Promise.resolve();

      expect(fakeWorkers).toHaveLength(1);
      expect(fakeWorkers[0].terminated).toBe(false);
      expect(fakeWorkers[0].messages).toContainEqual({ type: "flush" });
      uploader.stop();
    } finally {
      Object.defineProperty(globalThis, "Worker", {
        configurable: true,
        value: originalWorker,
      });
    }
  });

  test.each(["onerror", "message"] as const)(
    "worker %s error stops the session and allows restart",
    async (channel) => {
      const originalWorker = globalThis.Worker;
      const fakeWorkers: FakeWorker[] = [];

      class FakeWorker {
        terminated = false;
        onerror: ((event: ErrorEvent) => unknown) | null = null;

        constructor(
          readonly _url: string | URL,
          readonly _options?: WorkerOptions,
        ) {
          fakeWorkers.push(this);
        }

        readonly listeners = new Set<(event: MessageEvent) => void>();
        postMessage(): void {}
        addEventListener(
          type: string,
          listener: (event: MessageEvent) => void,
        ): void {
          if (type === "message") {
            this.listeners.add(listener);
            queueMicrotask(() =>
              listener(
                new MessageEvent("message", { data: { type: "ready" } }),
              ),
            );
          }
        }
        removeEventListener(
          type: string,
          listener: (event: MessageEvent) => void,
        ): void {
          if (type === "message") this.listeners.delete(listener);
        }

        terminate(): void {
          this.terminated = true;
        }
      }

      Object.defineProperty(globalThis, "Worker", {
        configurable: true,
        value: FakeWorker,
      });

      jest
        .spyOn(UploadQueueStore.prototype, "prepareQueueForUploadSession")
        .mockResolvedValue(0);
      const consoleError = jest
        .spyOn(console, "error")
        .mockImplementation(() => undefined);

      try {
        const databaseName = makeDatabaseName();
        databasesToDelete.push(databaseName);
        const db = new LocalDatabase({ databaseName });
        databasesToClose.push(db);
        const uploader = new Uploader({
          db,
          endpoint: "https://upload.example.test/results",
          fileEndpoint:
            "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
        });

        void uploader.start().catch(() => undefined);
        await Promise.resolve();
        await Promise.resolve();

        const workerError = new Error("worker failed");
        expect(() => {
          if (channel === "onerror") {
            fakeWorkers[0].onerror?.(
              new ErrorEvent("error", { error: workerError }),
            );
          } else {
            for (const listener of fakeWorkers[0].listeners) {
              listener(
                new MessageEvent("message", {
                  data: { type: "error", message: workerError.message },
                }),
              );
            }
          }
        }).not.toThrow();

        expect(fakeWorkers[0].terminated).toBe(true);
        expect(consoleError).toHaveBeenCalledWith(
          expect.objectContaining({
            message:
              channel === "onerror"
                ? "@m2c2kit/upload main thread worker error"
                : "@m2c2kit/upload worker reported an error",
            cause: expect.objectContaining({ message: "worker failed" }),
          }),
        );

        void uploader.start().catch(() => undefined);
        await Promise.resolve();
        expect(fakeWorkers).toHaveLength(2);
        uploader.stop();
      } finally {
        Object.defineProperty(globalThis, "Worker", {
          configurable: true,
          value: originalWorker,
        });
      }
    },
  );

  test("worker runner uploads stored record body to stored URL", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const event = makeActivityResultsEvent("document-worker");
    const expectedRecord = makeActivityResultRecord(event);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      retry: { initialDelayMs: 1_000, jitterRatio: 0 },
    });
    const uploadId = await enqueueAndGetQueueItemId(db, uploader, event);
    const statusEvents: unknown[] = [];
    const fetchMock = jest.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        ({ ok: true, status: 200 }) as Response,
    );
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
      onStatus: (ev) => statusEvents.push(ev),
    });

    await runner.flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://stored.example.test/results",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "Idempotency-Key": "document-worker",
        }),
      }),
    );
    const requestInit = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(requestInit.body as string)).toEqual(expectedRecord);
    await expect(db.durableQueue.get(uploadId)).resolves.toBeUndefined();
    expect(statusEvents).toEqual([
      { type: "claiming" },
      expect.objectContaining({ type: "uploading", uploadId }),
      expect.objectContaining({ type: "succeeded", uploadId }),
    ]);
  });

  test("worker runner preserves a configured JSON Content-Type regardless of casing", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const event = makeActivityResultsEvent("document-worker-json-header");
    const uploadId = await enqueueAndGetQueueItemId(db, uploader, event);
    const item = await getQueueItem(db, uploadId);
    if (!item) {
      throw new Error("Expected a queue item.");
    }
    await db.durableQueue.put({
      ...item,
      payload: {
        ...item.payload,
        request: {
          ...item.payload.request,
          headers: { "content-type": "application/custom+json" },
        },
      },
    });
    const fetchMock = jest.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        ({ ok: true, status: 200 }) as Response,
    );
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
    });

    await runner.flush();

    const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(requestInit.headers).toEqual(
      expect.objectContaining({ "content-type": "application/custom+json" }),
    );
    expect(Object.keys(requestInit.headers as Record<string, string>)).toEqual(
      expect.not.arrayContaining(["Content-Type"]),
    );
  });

  test("worker runner processes destinations independently with endpoint-specific cooldown", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const endpointA = "https://upload-a.example.test/results";
    const endpointB = "https://upload-b.example.test/results";
    const uploader = new Uploader({
      db,
      endpoints: [{ endpoint: endpointA }, { endpoint: endpointB }],
      retry: { initialDelayMs: 60_000, jitterRatio: 0 },
    });
    const firstRecordId = await uploader.enqueue(
      makeActivityResultsEvent("document-multi-worker-1"),
    );
    const firstItems = await getQueueItemsForRecord(db, firstRecordId);
    const firstItemA = firstItems.find(
      (item) => item.payload.request.url === endpointA,
    );
    const firstItemB = firstItems.find(
      (item) => item.payload.request.url === endpointB,
    );
    if (!firstItemA || !firstItemB) {
      throw new Error("Expected one queue item for each destination.");
    }
    const statusEvents: unknown[] = [];
    const fetchMock = jest.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) => {
        if (input.toString() === endpointA) {
          throw new TypeError("destination A unavailable");
        }
        return { ok: true, status: 200 } as Response;
      },
    );
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "multi-destination-worker",
      batchSize: 2,
      onStatus: (event) => statusEvents.push(event),
    });

    expect(firstItems).toHaveLength(2);
    expect(firstItemA.id).toEqual(expect.any(String));
    expect(firstItemB.id).toEqual(expect.any(String));
    expect(firstItemA.id).not.toBe(firstItemB.id);
    expect(
      firstItems.map(
        (item) => item.payload.request.headers?.["Idempotency-Key"],
      ),
    ).toEqual([firstRecordId, firstRecordId]);

    await runner.flush();

    await expect(db.durableQueue.get(firstItemA.id)).resolves.toEqual(
      expect.objectContaining({
        status: "queued",
        attempt_count: 1,
        last_error: expect.objectContaining({
          kind: "network",
          retryableWithinSession: true,
        }),
      }),
    );
    await expect(db.durableQueue.get(firstItemB.id)).resolves.toBeUndefined();
    await expect(db.records.get(firstRecordId)).resolves.toEqual(
      expect.objectContaining({ id: firstRecordId }),
    );
    expect(statusEvents).toContainEqual(
      expect.objectContaining({
        type: "retry_scheduled",
        uploadId: firstItemA.id,
      }),
    );
    expect(statusEvents).toContainEqual(
      expect.objectContaining({
        type: "succeeded",
        uploadId: firstItemB.id,
      }),
    );

    const secondRecordId = await uploader.enqueue(
      makeActivityResultsEvent("document-multi-worker-2"),
    );
    const secondItems = await getQueueItemsForRecord(db, secondRecordId);
    const secondItemA = secondItems.find(
      (item) => item.payload.request.url === endpointA,
    );
    const secondItemB = secondItems.find(
      (item) => item.payload.request.url === endpointB,
    );
    if (!secondItemA || !secondItemB) {
      throw new Error("Expected one queue item for each destination.");
    }
    const firstItemAAfterFailure = await getQueueItem(db, firstItemA.id);
    if (!firstItemAAfterFailure) {
      throw new Error("Expected destination A to remain queued.");
    }

    expect(secondItemA.available_after_timestamp).toBe(
      firstItemAAfterFailure.available_after_timestamp,
    );
    expect(secondItemB.available_after_timestamp).toBeLessThan(
      firstItemAAfterFailure.available_after_timestamp,
    );

    await runner.flush();

    const callsByEndpoint = fetchMock.mock.calls.reduce<Record<string, number>>(
      (counts, [input]) => {
        const url = input.toString();
        counts[url] = (counts[url] ?? 0) + 1;
        return counts;
      },
      {},
    );
    expect(callsByEndpoint).toEqual({
      [endpointA]: 1,
      [endpointB]: 2,
    });
    await expect(db.durableQueue.get(secondItemA.id)).resolves.toEqual(
      expect.objectContaining({
        status: "queued",
        attempt_count: 0,
      }),
    );
    await expect(db.durableQueue.get(secondItemB.id)).resolves.toBeUndefined();

    const firstRecordCalls = fetchMock.mock.calls.filter(([, init]) => {
      const record = JSON.parse(init?.body as string) as { id: string };
      return record.id === firstRecordId;
    });
    expect(firstRecordCalls).toHaveLength(2);
    expect(
      firstRecordCalls.every(
        ([, init]) =>
          (init?.headers as Record<string, string>)["Idempotency-Key"] ===
          firstRecordId,
      ),
    ).toBe(true);
    expect(
      firstRecordCalls.map(([, init]) => JSON.parse(init?.body as string)),
    ).toEqual([
      makeActivityResultRecord(
        makeActivityResultsEvent("document-multi-worker-1"),
      ),
      makeActivityResultRecord(
        makeActivityResultsEvent("document-multi-worker-1"),
      ),
    ]);
  });

  test("worker runner does not block later uploads when one item fails", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const failedUploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-fails"),
    );
    const succeededUploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-succeeds"),
    );
    await db.durableQueue.update(failedUploadId, {
      available_after_timestamp: 0,
    });
    await db.durableQueue.update(succeededUploadId, {
      available_after_timestamp: 0,
    });
    const fetchMock = jest.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        const record = JSON.parse(init?.body as string) as { id: string };
        if (record.id === "document-fails") {
          throw new TypeError("network unavailable");
        }
        return { ok: true, status: 200 } as Response;
      },
    );
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
      batchSize: 2,
    });

    await runner.flush();

    await expect(
      db.durableQueue.get(succeededUploadId),
    ).resolves.toBeUndefined();
    await expect(db.records.get("document-succeeds")).resolves.toBeUndefined();
    await expect(db.records.get("document-fails")).resolves.toEqual(
      expect.objectContaining({
        id: "document-fails",
      }),
    );
    await expect(db.durableQueue.get(failedUploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "queued",
        available_after_timestamp: expect.any(Number),
        last_error: expect.objectContaining({
          kind: "network",
          retryableWithinSession: true,
        }),
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("worker runner fails an HTTP status within the session when retryableHttpStatusCodes excludes it", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      retry: { retryableHttpStatusCodes: [] },
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-terminal-http"),
    );
    const fetchMock = jest.fn(
      async () =>
        ({ ok: false, status: 400, headers: new Headers() }) as Response,
    );
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
    });

    await runner.flush();

    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "failed",
        last_error: expect.objectContaining({
          kind: "http",
          status: 400,
          retryableWithinSession: false,
        }),
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("worker runner does not retry HTTP 400 within a session by default", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      retry: { initialDelayMs: 1_000, jitterRatio: 0 },
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-default-http-retry"),
    );
    const fetchMock = jest.fn(
      async () =>
        ({ ok: false, status: 400, headers: new Headers() }) as Response,
    );
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
    });

    await runner.flush();

    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "failed",
        last_error: expect.objectContaining({
          kind: "http",
          status: 400,
          retryableWithinSession: false,
        }),
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("worker runner schedules retryable HTTP failure using Retry-After", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      retry: { jitterRatio: 0 },
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-retry-after"),
    );
    const beforeFlush = Date.now();
    const fetchMock = jest.fn(
      async () =>
        ({
          ok: false,
          status: 503,
          headers: new Headers({ "Retry-After": "2" }),
        }) as Response,
    );
    const statusEvents: unknown[] = [];
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
      onStatus: (event) => statusEvents.push(event),
    });

    await runner.flush();

    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "queued",
        available_after_timestamp: expect.any(Number),
        last_error: expect.objectContaining({
          kind: "http",
          status: 503,
          retryableWithinSession: true,
        }),
      }),
    );
    const item = await getQueueItem(db, uploadId);
    expect(item?.available_after_timestamp).toBeGreaterThanOrEqual(
      beforeFlush + 2_000,
    );
    expect(statusEvents).toContainEqual(
      expect.objectContaining({
        type: "retry_scheduled",
        uploadId,
        next_retry_timestamp: item?.available_after_timestamp,
      }),
    );
  });

  test("worker runner retries scheduled items without another external flush", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      retry: { initialDelayMs: 5, jitterRatio: 0 },
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-auto-retry"),
    );
    const fetchMock = jest
      .fn<() => Promise<Response>>()
      .mockRejectedValueOnce(new TypeError("network unavailable"))
      .mockResolvedValueOnce({ ok: true, status: 200 } as Response);
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
    });

    await runner.flush();
    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "queued",
        last_error: expect.objectContaining({ kind: "network" }),
      }),
    );

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    await expect(db.durableQueue.get(uploadId)).resolves.toBeUndefined();
  });

  test("worker runner retries an abandoned item when its lock expires", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-abandoned-lock"),
    );
    await db.durableQueue.update(uploadId, {
      status: "in_progress",
      attempt_count: 4,
      lock_owner: "abandoned-worker",
      lock_expires_timestamp: Date.now() + 100,
    });
    const fetchMock = jest.fn(
      async () => ({ ok: true, status: 200 }) as Response,
    );
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "replacement-worker",
      deleteSucceededUploads: false,
    });

    await runner.flush();

    expect(fetchMock).not.toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "succeeded",
        attempt_count: 1,
      }),
    );
  });

  test("worker runner continues flushing when a full batch was claimed", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const uploadIds = await Promise.all(
      ["document-batch-1", "document-batch-2", "document-batch-3"].map((id) =>
        enqueueAndGetQueueItemId(db, uploader, makeActivityResultsEvent(id)),
      ),
    );
    const fetchMock = jest.fn(
      async () => ({ ok: true, status: 200 }) as Response,
    );
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
      batchSize: 2,
    });

    await runner.flush();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    await Promise.all(
      uploadIds.map((uploadId) =>
        expect(db.durableQueue.get(uploadId)).resolves.toBeUndefined(),
      ),
    );
  });

  test("worker runner cools down a failing endpoint without counting skipped items as attempts", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      retry: { initialDelayMs: 1_000, jitterRatio: 0 },
    });
    const uploadIds = await Promise.all(
      ["document-cooldown-1", "document-cooldown-2", "document-cooldown-3"].map(
        (id) =>
          enqueueAndGetQueueItemId(db, uploader, makeActivityResultsEvent(id)),
      ),
    );
    const fetchMock = jest.fn(async () => {
      throw new TypeError("network unavailable");
    });
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
      batchSize: 2,
    });

    await runner.flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const items = await Promise.all(
      uploadIds.map((uploadId) => getQueueItem(db, uploadId)),
    );
    expect(
      items.filter(
        (item) =>
          item?.attempt_count === 1 && item.last_error?.kind === "network",
      ),
    ).toHaveLength(2);
    const skippedItem = items.find((item) => item?.attempt_count === 0);
    expect(skippedItem).toEqual(
      expect.objectContaining({
        status: "queued",
        attempt_count: 0,
      }),
    );
    expect(skippedItem?.last_error).toBeUndefined();
    expect(skippedItem?.lock_owner).toBeUndefined();
    expect(skippedItem?.lock_expires_timestamp).toBeUndefined();
  });

  test("worker runner uses durable queued retries as endpoint cooldown after runner restart", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      retry: { initialDelayMs: 1_000, jitterRatio: 0 },
    });
    const failedUploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-durable-cooldown-1"),
    );
    const firstFetchMock = jest.fn(async () => {
      throw new TypeError("network unavailable");
    });
    const firstRunner = new UploaderWorkerRunner({
      db,
      fetchFn: firstFetchMock as unknown as typeof fetch,
      lockOwner: "worker-test-1",
    });

    await firstRunner.flush();

    const failedItem = await getQueueItem(db, failedUploadId);
    expect(failedItem).toEqual(
      expect.objectContaining({
        status: "queued",
        attempt_count: 1,
        last_error: expect.objectContaining({
          kind: "network",
          retryableWithinSession: true,
        }),
      }),
    );

    const newUploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-durable-cooldown-2"),
    );
    const secondFetchMock = jest.fn(
      async () => ({ ok: true, status: 200 }) as Response,
    );
    const secondRunner = new UploaderWorkerRunner({
      db,
      fetchFn: secondFetchMock as unknown as typeof fetch,
      lockOwner: "worker-test-2",
    });

    await secondRunner.flush();

    expect(secondFetchMock).not.toHaveBeenCalled();
    await expect(db.durableQueue.get(newUploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "queued",
        attempt_count: 0,
        available_after_timestamp: failedItem?.available_after_timestamp,
      }),
    );
  });

  test("worker runner fails a retryable item after its session attempt budget", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      retry: {
        maxAttemptsPerSession: 1,
        initialDelayMs: 1_000,
        jitterRatio: 0,
      },
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-max-attempts"),
    );
    const fetchMock = jest.fn(async () => {
      throw new TypeError("network unavailable");
    });
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
    });

    await runner.flush();

    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "failed",
        last_error: expect.objectContaining({
          kind: "network",
          retryableWithinSession: true,
        }),
      }),
    );
  });

  test("uploader start reactivates failed items for a new upload session", async () => {
    const originalWorker = globalThis.Worker;
    class FakeWorker {
      readonly messages: unknown[] = [];
      constructor(
        readonly _url: string | URL,
        readonly _options?: WorkerOptions,
      ) {}
      postMessage(message: unknown): void {
        this.messages.push(message);
      }
      addEventListener(
        _type: string,
        listener: (event: MessageEvent) => void,
      ): void {
        queueMicrotask(() =>
          listener(new MessageEvent("message", { data: { type: "ready" } })),
        );
      }
      removeEventListener(): void {}
      terminate(): void {}
    }
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      value: FakeWorker,
    });

    try {
      const databaseName = makeDatabaseName();
      databasesToDelete.push(databaseName);
      const db = new LocalDatabase({ databaseName });
      databasesToClose.push(db);
      const uploader = new Uploader({
        db,
        endpoint: "https://stored.example.test/results",
        fileEndpoint:
          "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
        retry: {
          maxAttemptsPerSession: 1,
          initialDelayMs: 1_000,
          jitterRatio: 0,
        },
      });
      const uploadId = await enqueueAndGetQueueItemId(
        db,
        uploader,
        makeActivityResultsEvent("document-retryable-failed-start"),
      );
      const fetchMock = jest.fn(async () => {
        throw new TypeError("network unavailable");
      });
      const runner = new UploaderWorkerRunner({
        db,
        fetchFn: fetchMock as unknown as typeof fetch,
        lockOwner: "worker-test",
      });
      await runner.flush();
      await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
        expect.objectContaining({
          status: "failed",
          attempt_count: 1,
          last_error: expect.objectContaining({
            retryableWithinSession: true,
          }),
        }),
      );

      void uploader.start().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 0));

      await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
        expect.objectContaining({
          status: "queued",
          attempt_count: 0,
          last_error: expect.objectContaining({
            retryableWithinSession: true,
          }),
        }),
      );
      uploader.stop();
    } finally {
      Object.defineProperty(globalThis, "Worker", {
        configurable: true,
        value: originalWorker,
      });
    }
  });

  test("uploader defers flushes until upload-session preparation finishes", async () => {
    const originalWorker = globalThis.Worker;
    let createdWorker: { messages: unknown[] } | undefined;
    class FakeWorker {
      readonly messages: unknown[] = [];
      constructor(
        readonly _url: string | URL,
        readonly _options?: WorkerOptions,
      ) {
        createdWorker = this;
      }
      postMessage(message: unknown): void {
        this.messages.push(message);
      }
      addEventListener(
        _type: string,
        listener: (event: MessageEvent) => void,
      ): void {
        queueMicrotask(() =>
          listener(new MessageEvent("message", { data: { type: "ready" } })),
        );
      }
      removeEventListener(): void {}
      terminate(): void {}
    }
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      value: FakeWorker,
    });

    let resolvePreparation!: (value: number) => void;
    const preparationPromise = new Promise<number>((resolve) => {
      resolvePreparation = resolve;
    });
    const preparationSpy = jest
      .spyOn(UploadQueueStore.prototype, "prepareQueueForUploadSession")
      .mockReturnValue(preparationPromise);

    try {
      const databaseName = makeDatabaseName();
      databasesToDelete.push(databaseName);
      const db = new LocalDatabase({ databaseName });
      databasesToClose.push(db);
      const uploader = new Uploader({
        db,
        endpoint: "https://stored.example.test/results",
        fileEndpoint:
          "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      });

      void uploader.start().catch(() => undefined);
      window.dispatchEvent(new Event("online"));

      expect(createdWorker).toBeUndefined();

      resolvePreparation(0);
      await preparationPromise;
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(createdWorker?.messages).toEqual([
        expect.objectContaining({ type: "configure" }),
        { type: "flush" },
      ]);
      uploader.stop();
    } finally {
      preparationSpy.mockRestore();
      Object.defineProperty(globalThis, "Worker", {
        configurable: true,
        value: originalWorker,
      });
    }
  });

  test.each([
    { outcome: "success", replacementPrepared: false },
    { outcome: "failure", replacementPrepared: false },
    { outcome: "success", replacementPrepared: true },
    { outcome: "failure", replacementPrepared: true },
  ])(
    "old preparation $outcome does not affect replacement session (prepared: $replacementPrepared)",
    async ({ outcome, replacementPrepared }) => {
      const originalWorker = globalThis.Worker;
      const workers: FakeWorker[] = [];
      class FakeWorker {
        readonly messages: unknown[] = [];
        terminated = false;
        constructor() {
          workers.push(this);
        }
        postMessage(message: unknown): void {
          this.messages.push(message);
        }
        addEventListener(
          _type: string,
          listener: (event: MessageEvent) => void,
        ): void {
          queueMicrotask(() =>
            listener(new MessageEvent("message", { data: { type: "ready" } })),
          );
        }
        removeEventListener(): void {}
        terminate(): void {
          this.terminated = true;
        }
      }
      Object.defineProperty(globalThis, "Worker", {
        configurable: true,
        value: FakeWorker,
      });
      let resolveOld!: (value: number) => void;
      let rejectOld!: (error: Error) => void;
      const oldPreparation = new Promise<number>((resolve, reject) => {
        resolveOld = resolve;
        rejectOld = reject;
      });
      let resolveReplacement!: (value: number) => void;
      const replacementPreparation = new Promise<number>((resolve) => {
        resolveReplacement = resolve;
      });
      const preparationSpy = jest
        .spyOn(UploadQueueStore.prototype, "prepareQueueForUploadSession")
        .mockReturnValueOnce(oldPreparation)
        .mockReturnValueOnce(replacementPreparation);
      const consoleError = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const databaseName = makeDatabaseName();
      databasesToDelete.push(databaseName);
      const db = new LocalDatabase({ databaseName });
      databasesToClose.push(db);
      const uploader = new Uploader({
        db,
        endpoint: "https://stored.example.test/results",
        fileEndpoint:
          "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      });

      try {
        void uploader.start().catch(() => undefined);
        uploader.stop();
        void uploader.start().catch(() => undefined);
        expect(preparationSpy).toHaveBeenCalledTimes(2);
        expect(workers).toHaveLength(0);

        if (replacementPrepared) {
          resolveReplacement(0);
          await replacementPreparation;
        }
        if (outcome === "success") {
          resolveOld(0);
        } else {
          rejectOld(new Error("old session preparation failed"));
        }
        // Drain both preparation continuations and the rejection handler.
        await new Promise((resolve) => setTimeout(resolve, 0));
        window.dispatchEvent(new Event("online"));

        expect(consoleError).not.toHaveBeenCalled();
        if (!replacementPrepared) {
          expect(workers).toHaveLength(0);
          resolveReplacement(0);
          await replacementPreparation;
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        expect(workers).toHaveLength(1);
        expect(workers[0].terminated).toBe(false);
        expect(workers[0].messages).toContainEqual({ type: "flush" });
        void uploader.start().catch(() => undefined);
        expect(workers).toHaveLength(1);
      } finally {
        uploader.stop();
        Object.defineProperty(globalThis, "Worker", {
          configurable: true,
          value: originalWorker,
        });
      }
    },
  );

  test("queue preparation resets outstanding session attempt budgets", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const [queuedId, failedId, expiredId, activeId] = await Promise.all(
      ["queued", "failed", "expired", "active"].map((suffix) =>
        enqueueAndGetQueueItemId(
          db,
          uploader,
          makeActivityResultsEvent(`document-session-${suffix}`),
        ),
      ),
    );
    const now = Date.now();
    const futureAvailability = now + 10_000;
    const futureLockExpiration = now + 20_000;

    await db.durableQueue.update(queuedId, {
      attempt_count: 3,
      available_after_timestamp: futureAvailability,
    });
    await db.durableQueue.update(failedId, {
      status: "failed",
      attempt_count: 2,
      last_error: {
        kind: "http",
        message: "Upload failed with HTTP status 400.",
        status: 400,
        retryableWithinSession: false,
        timestamp: now - 1_000,
      },
    });
    await db.durableQueue.update(expiredId, {
      status: "in_progress",
      attempt_count: 4,
      lock_owner: "expired-worker",
      lock_expires_timestamp: now - 1,
    });
    await db.durableQueue.update(activeId, {
      status: "in_progress",
      attempt_count: 4,
      lock_owner: "active-worker",
      lock_expires_timestamp: futureLockExpiration,
    });

    const queueStore = new UploadQueueStore(db);
    await expect(queueStore.prepareQueueForUploadSession(now)).resolves.toBe(3);

    await expect(db.durableQueue.get(queuedId)).resolves.toEqual(
      expect.objectContaining({
        status: "queued",
        attempt_count: 0,
        available_after_timestamp: futureAvailability,
      }),
    );
    await expect(db.durableQueue.get(failedId)).resolves.toEqual(
      expect.objectContaining({
        status: "queued",
        attempt_count: 0,
        available_after_timestamp: now,
        last_error: expect.objectContaining({
          retryableWithinSession: false,
        }),
      }),
    );
    await expect(db.durableQueue.get(expiredId)).resolves.toEqual(
      expect.objectContaining({
        status: "queued",
        attempt_count: 0,
        available_after_timestamp: now,
      }),
    );
    const recoveredItem = await getQueueItem(db, expiredId);
    expect(recoveredItem).not.toHaveProperty("lock_owner");
    expect(recoveredItem).not.toHaveProperty("lock_expires_timestamp");
    await expect(db.durableQueue.get(activeId)).resolves.toEqual(
      expect.objectContaining({
        status: "in_progress",
        attempt_count: 4,
        lock_owner: "active-worker",
        lock_expires_timestamp: futureLockExpiration,
      }),
    );
  });

  test("direct runner flush rejects without reporting a background error", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const failure = new Error("direct claim failed");
    const onError = jest.fn();
    jest
      .spyOn(UploadQueueStore.prototype, "claimDurableQueueItems")
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce([]);
    jest
      .spyOn(UploadQueueStore.prototype, "getNextQueueWakeTimestamp")
      .mockResolvedValue(undefined);
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: jest.fn<typeof fetch>(),
      isOnline: () => true,
      onError,
    });

    await expect(runner.flush()).rejects.toBe(failure);
    expect(onError).not.toHaveBeenCalled();
    // The rejected pass must still clear the active promise for later flushes.
    await expect(runner.flush()).resolves.toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
  });

  test.each(["throws", "absent"] as const)(
    "timer runner logs and contains errors when its reporter is %s",
    async (reporter) => {
      const databaseName = makeDatabaseName();
      databasesToDelete.push(databaseName);
      const db = new LocalDatabase({ databaseName });
      databasesToClose.push(db);
      const failure = new Error("timer claim failed");
      const reportingFailure = new Error("reporter failed");
      const onError = jest.fn<(error: unknown) => void>(() => {
        throw reportingFailure;
      });
      jest
        .spyOn(UploadQueueStore.prototype, "claimDurableQueueItems")
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(failure);
      jest
        .spyOn(UploadQueueStore.prototype, "getNextQueueWakeTimestamp")
        .mockResolvedValue(Date.now() + 60_000);
      const consoleError = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const timeout = jest.spyOn(globalThis, "setTimeout");
      const runner = new UploaderWorkerRunner({
        db,
        fetchFn: jest.fn<typeof fetch>(),
        isOnline: () => true,
        onError: reporter === "throws" ? onError : undefined,
      });

      try {
        await runner.flush();
        const timerIndex = timeout.mock.calls.findIndex(
          ([, delay]) => typeof delay === "number" && delay > 30_000,
        );
        expect(timerIndex).toBeGreaterThanOrEqual(0);
        clearTimeout(
          timeout.mock.results[timerIndex].value as ReturnType<
            typeof setTimeout
          >,
        );
        const callback = timeout.mock.calls[timerIndex][0] as () => void;
        callback();
        // Real turns let the detached catch settle and unhandled rejections surface.
        await new Promise((resolve) => setTimeout(resolve, 0));
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(consoleError).toHaveBeenCalledTimes(1);
        expect(consoleError).toHaveBeenCalledWith(
          reporter === "throws" ? reportingFailure : failure,
        );
        if (reporter === "throws") {
          expect(onError).toHaveBeenCalledTimes(1);
          expect(onError).toHaveBeenCalledWith(failure);
        }
        expect(
          timeout.mock.calls.filter(
            ([, delay]) => typeof delay === "number" && delay > 30_000,
          ),
        ).toHaveLength(1);
      } finally {
        for (const [index, [, delay]] of timeout.mock.calls.entries()) {
          if (typeof delay === "number" && delay > 30_000) {
            clearTimeout(
              timeout.mock.results[index].value as ReturnType<
                typeof setTimeout
              >,
            );
          }
        }
      }
    },
  );

  test("worker runner does not claim or upload when offline", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-offline"),
    );
    const originalItem = await getQueueItem(db, uploadId);
    const fetchMock = jest.fn(
      async () => ({ ok: true, status: 200 }) as Response,
    );
    const statusEvents: unknown[] = [];
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      isOnline: () => false,
      lockOwner: "worker-test",
      onStatus: (event) => statusEvents.push(event),
    });

    await runner.flush();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(statusEvents).toEqual([]);
    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(originalItem);
  });

  test("worker runner times out requests and releases the lock", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
      retry: { requestTimeoutMs: 1, initialDelayMs: 1_000, jitterRatio: 0 },
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-timeout"),
    );
    const fetchMock = jest.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    );
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
    });

    await runner.flush();

    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "queued",
        last_error: expect.objectContaining({
          kind: "timeout",
          retryableWithinSession: true,
        }),
      }),
    );
    const item = await getQueueItem(db, uploadId);
    expect(item?.lock_owner).toBeUndefined();
    expect(item?.lock_expires_timestamp).toBeUndefined();
  });

  test("uploader rejects lock timeout shorter than request timeout safety margin", () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    expect(
      () =>
        new Uploader({
          db,
          endpoint: "https://stored.example.test/results",
          fileEndpoint:
            "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
          lockTimeoutMs: 6_000,
          retry: { requestTimeoutMs: 1_000 },
        }),
    ).toThrow("lockTimeoutMs must be at least");
  });

  test("worker runner fails unsafe preexisting request timeout without fetching", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-unsafe-timeout"),
    );
    const item = await getQueueItem(db, uploadId);
    await db.durableQueue.put({
      ...item,
      payload: {
        ...item?.payload,
        retry: { requestTimeoutMs: 60_000 },
      },
    });
    const fetchMock = jest.fn(
      async () => ({ ok: true, status: 200 }) as Response,
    );
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn: fetchMock as unknown as typeof fetch,
      lockOwner: "worker-test",
    });

    await runner.flush();

    expect(fetchMock).not.toHaveBeenCalled();
    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "failed",
        last_error: expect.objectContaining({
          kind: "unknown",
          retryableWithinSession: false,
        }),
      }),
    );
    const failedItem = await getQueueItem(db, uploadId);
    expect(failedItem).not.toHaveProperty("lock_owner");
    expect(failedItem).not.toHaveProperty("lock_expires_timestamp");
  });

  test("queue store does not let two workers claim the same due item", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-single-claim"),
    );
    await db.durableQueue.update(uploadId, { available_after_timestamp: 0 });
    const workerAStore = new UploadQueueStore(db);
    const workerBStore = new UploadQueueStore(db);

    const [workerAItems, workerBItems] = await Promise.all([
      workerAStore.claimDurableQueueItems({
        limit: 1,
        lockOwner: "worker-a",
        lockTimeoutMs: 1_000,
        now: 100,
      }),
      workerBStore.claimDurableQueueItems({
        limit: 1,
        lockOwner: "worker-b",
        lockTimeoutMs: 1_000,
        now: 100,
      }),
    ]);

    const claimedItems = [...workerAItems, ...workerBItems];
    expect(claimedItems).toHaveLength(1);
    expect(claimedItems[0]).toEqual(
      expect.objectContaining({
        id: uploadId,
        status: "in_progress",
      }),
    );
    const storedItem = await getQueueItem(db, uploadId);
    expect(storedItem?.lock_owner).toBe(claimedItems[0].lock_owner);
    expect(["worker-a", "worker-b"]).toContain(storedItem?.lock_owner);
  });

  test("queue store reclaims expired locks before claiming due items", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const uploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-stale-lock"),
    );
    await db.durableQueue.update(uploadId, {
      status: "in_progress",
      available_after_timestamp: 0,
      lock_owner: "worker-a",
      lock_expires_timestamp: 99,
    });
    const queueStore = new UploadQueueStore(db);

    const claimedItems = await queueStore.claimDurableQueueItems({
      limit: 1,
      lockOwner: "worker-b",
      lockTimeoutMs: 1_000,
      now: 100,
    });

    expect(claimedItems).toHaveLength(1);
    expect(claimedItems[0]).toEqual(
      expect.objectContaining({
        id: uploadId,
        status: "in_progress",
        lock_owner: "worker-b",
        lock_expires_timestamp: 1_100,
      }),
    );
    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "in_progress",
        lock_owner: "worker-b",
        lock_expires_timestamp: 1_100,
      }),
    );
    await expect(
      queueStore.markDurableQueueItemSucceeded({
        id: uploadId,
        lockOwner: "worker-a",
        deleteSucceededUploads: true,
        now: 101,
      }),
    ).resolves.toBe(false);
    await expect(db.durableQueue.get(uploadId)).resolves.toEqual(
      expect.objectContaining({
        status: "in_progress",
        lock_owner: "worker-b",
      }),
    );
  });

  test("queue store wakes at the earlier queued retry or lock expiration", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoint: "https://stored.example.test/results",
      fileEndpoint:
        "https://stored.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    const queuedUploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-delayed-queue"),
    );
    const lockedUploadId = await enqueueAndGetQueueItemId(
      db,
      uploader,
      makeActivityResultsEvent("document-active-lock"),
    );
    await db.durableQueue.update(queuedUploadId, {
      available_after_timestamp: 300,
    });
    await db.durableQueue.update(lockedUploadId, {
      status: "in_progress",
      lock_owner: "worker-a",
      lock_expires_timestamp: 200,
    });
    const queueStore = new UploadQueueStore(db);

    await expect(queueStore.getNextQueueWakeTimestamp()).resolves.toBe(200);
  });

  test("retryable and failed queue rows retain their source files", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const uploader = new Uploader({
      db,
      endpoints: [
        {
          endpoint: "https://upload-a.example.test/results",
          fileEndpoint:
            "https://upload-a.example.test/results/{documentUuid}/files/{fileUuid}",
        },
        {
          endpoint: "https://upload-b.example.test/results",
          fileEndpoint:
            "https://upload-b.example.test/results/{documentUuid}/files/{fileUuid}",
        },
      ],
    });
    const recordId = await uploader.enqueue(
      makeActivityResultsEvent("document-failed-files", {
        newFiles: [
          {
            fileUuid: crypto.randomUUID(),
            documentUuid: "document-failed-files",
            file: new File(["retained bytes"], "retained.txt", {
              type: "text/plain",
            }),
          },
        ],
      }),
    );
    const [retryableItem, failedItem] = await getQueueItemsForRecord(
      db,
      recordId,
    );
    await Promise.all([
      db.durableQueue.update(retryableItem.id, {
        status: "in_progress",
        lock_owner: "retryable-worker",
        lock_expires_timestamp: Date.now() + 60_000,
      }),
      db.durableQueue.update(failedItem.id, {
        status: "in_progress",
        lock_owner: "failed-worker",
        lock_expires_timestamp: Date.now() + 60_000,
      }),
    ]);
    const queueStore = new UploadQueueStore(db);
    const retryableError: UploadQueueFailure = {
      kind: "network",
      message: "temporary outage",
      retryableWithinSession: true,
      timestamp: Date.now(),
    };
    const failedError: UploadQueueFailure = {
      kind: "http",
      message: "permanent response",
      status: 400,
      retryableWithinSession: false,
      timestamp: Date.now(),
    };

    await expect(
      queueStore.markDurableQueueItemFailed({
        id: retryableItem.id,
        lockOwner: "retryable-worker",
        error: retryableError,
        nextAvailableTimestamp: Date.now() + 60_000,
      }),
    ).resolves.toMatchObject({ id: retryableItem.id, status: "queued" });
    await expect(
      queueStore.markDurableQueueItemFailed({
        id: failedItem.id,
        lockOwner: "failed-worker",
        error: failedError,
      }),
    ).resolves.toMatchObject({ id: failedItem.id, status: "failed" });

    await expect(db.records.get(recordId)).resolves.toEqual(
      expect.objectContaining({ id: recordId }),
    );
    await expect(
      db.recordFiles.where("record_id").equals(recordId).count(),
    ).resolves.toBe(1);
    await expect(db.durableQueue.get(retryableItem.id)).resolves.toEqual(
      expect.objectContaining({ status: "queued" }),
    );
    await expect(db.durableQueue.get(failedItem.id)).resolves.toEqual(
      expect.objectContaining({ status: "failed" }),
    );
  });
});
