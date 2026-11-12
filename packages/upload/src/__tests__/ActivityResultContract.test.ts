import { afterEach, describe, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { Game, type ActivityResultsEvent } from "@m2c2kit/core";
import { LocalDatabase, type DbRecord } from "@m2c2kit/db";
import { Uploader } from "../Uploader";
import { UploaderWorkerRunner } from "../UploaderWorkerRunner";
import { UploadQueueStore } from "../UploadQueueStore";
import type { UploadQueueItem } from "../UploadQueueTypes";
import { validateActivityResultRecord } from "../validateActivityResultRecord";

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}
const databases: LocalDatabase[] = [];
function database() {
  const db = new LocalDatabase({
    databaseName: `result-contract-${crypto.randomUUID()}`,
  });
  databases.push(db);
  return db;
}
function event(): ActivityResultsEvent {
  return {
    documentUuid: " stable opaque id ",
    type: "ActivityResults",
    target: {} as ActivityResultsEvent["target"],
    timestamp: 1700000000000,
    iso8601Timestamp: "2023-11-14T22:13:20.000Z",
    newData: { document_uuid: " stable opaque id " },
    data: {},
    newFiles: [],
    files: [],
    newDataSchema: {},
    dataSchema: {},
    dataType: "Trial",
    activityConfiguration: {},
    activityConfigurationSchema: {},
  };
}
function uploader(db: LocalDatabase, remote: boolean) {
  return remote
    ? new Uploader({
        db,
        endpoint: "https://receiver.test/records",
        fileEndpoint:
          "https://receiver.test/records/{documentUuid}/files/{fileUuid}",
      })
    : new Uploader({ db, upload: false });
}
async function assertEmpty(db: LocalDatabase) {
  await expect(db.records.count()).resolves.toBe(0);
  await expect(db.recordFiles.count()).resolves.toBe(0);
  await expect(db.durableQueue.count()).resolves.toBe(0);
}
afterEach(async () => {
  jest.restoreAllMocks();
  for (const db of databases.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});

describe.each([false, true])("result ingestion (remote=%s)", (remote) => {
  test.each([
    "missing event id",
    "non-string event id",
    "blank event id",
    "missing content id",
    "blank content id",
    "conflicting content id",
    "invalid timestamp",
  ])("rejects %s without writing any resources", async (problem) => {
    const db = database();
    const source = event();
    const file = {
      fileUuid: crypto.randomUUID(),
      documentUuid: source.documentUuid,
      file: new File(["bytes"], "response.txt", { type: "text/plain" }),
    };
    source.newFiles = [file];
    if (problem === "missing event id")
      Reflect.deleteProperty(source, "documentUuid");
    if (problem === "non-string event id")
      Reflect.set(source, "documentUuid", 123);
    if (problem === "blank event id") source.documentUuid = "  \t";
    if (problem === "missing content id") delete source.newData.document_uuid;
    if (problem === "blank content id") source.newData.document_uuid = "  ";
    if (problem === "conflicting content id")
      source.newData.document_uuid = "other";
    if (problem === "invalid timestamp") source.iso8601Timestamp = "not-a-date";
    await expect(uploader(db, remote).enqueue(source)).rejects.toThrow();
    await assertEmpty(db);
  });

  const badValues: Array<[string, () => unknown]> = [
    ["NaN", () => NaN],
    ["Infinity", () => Infinity],
    ["negative Infinity", () => -Infinity],
    ["function", () => () => 42],
    ["symbol", () => Symbol("response")],
    ["BigInt", () => BigInt(42)],
    ["Date", () => new Date()],
    ["Map", () => new Map()],
    ["Set", () => new Set()],
    [
      "custom instance",
      () =>
        new (class Response {
          response = 42;
        })(),
    ],
    ["File", () => new File(["data"], "response.txt", { type: "text/plain" })],
    ["Blob", () => new Blob(["data"])],
    [
      "object cycle",
      () => {
        const value: Record<string, unknown> = {};
        value.self = value;
        return value;
      },
    ],
    [
      "array cycle",
      () => {
        const value: unknown[] = [];
        value.push(value);
        return value;
      },
    ],
    ["symbol key", () => ({ [Symbol("response")]: 42 })],
  ];
  test.each(badValues)(
    "rejects nested %s with a property path and no partial writes",
    async (_label, makeValue) => {
      const db = database();
      const source = event();
      source.newData.response = { nested: makeValue() };
      source.newFiles = [
        {
          fileUuid: crypto.randomUUID(),
          documentUuid: source.documentUuid,
          file: new File(["valid"], "valid.txt", { type: "text/plain" }),
        },
      ];
      await expect(uploader(db, remote).enqueue(source)).rejects.toThrow(
        /content\["response"\]\["nested"\]/,
      );
      await assertEmpty(db);
    },
  );

  test("snapshots nested content and attachment wrappers before the first await", async () => {
    const db = database();
    const source = event();
    const shared = { score: 42 };
    const nested = {
      entries: [shared],
      repeated: shared,
      omitted: undefined,
      normalized: [undefined, , null],
    };
    source.newData.details = nested;
    // Runtime objects/cycles elsewhere in the event must not be inspected.
    source.activityConfiguration = { self: source };
    const originalFile = new File(["original bytes"], "original.txt", {
      type: "text/plain",
      lastModified: 123,
    });
    const wrapper = {
      fileUuid: crypto.randomUUID(),
      documentUuid: source.documentUuid,
      file: originalFile,
    };
    const fileId = wrapper.fileUuid;
    const files = [wrapper];
    source.newFiles = files;
    const pending = uploader(db, remote).enqueue(source);
    shared.score = 99;
    nested.entries.push({ score: 100 });
    wrapper.fileUuid = crypto.randomUUID();
    wrapper.documentUuid = "different-owner";
    wrapper.file = new File(["replacement"], "replacement.txt", {
      type: "text/plain",
    });
    files.splice(0);
    await expect(pending).resolves.toBe(" stable opaque id ");
    const record = await db.records.get(source.documentUuid);
    expect(record?.content).toEqual({
      document_uuid: " stable opaque id ",
      details: {
        entries: [{ score: 42 }],
        repeated: { score: 42 },
        normalized: [null, null, null],
      },
    });
    expect(record?.context).toEqual({
      files: [
        {
          file_uuid: fileId,
          filename: "original.txt",
          content_type: "text/plain",
          size_bytes: originalFile.size,
          last_modified_timestamp: 123,
        },
      ],
    });
    expect(record).not.toHaveProperty("documentUuid");
    expect(record).not.toHaveProperty("activityConfiguration");
    await expect(db.recordFiles.get(fileId)).resolves.toMatchObject({
      id: fileId,
      record_id: " stable opaque id ",
      filename: "original.txt",
    });
    await expect(db.recordFiles.count()).resolves.toBe(1);
    await expect(db.durableQueue.count()).resolves.toBe(remote ? 2 : 0);
  });
});

test("a later synchronous Game listener cannot alter the earlier uploader snapshot", async () => {
  const db = database();
  const upload = uploader(db, true);
  const game = new Game({
    name: "snapshot",
    id: "snapshot",
    version: "1",
    publishUuid: "00000000-0000-4000-8000-000000000001",
    width: 400,
    height: 800,
    trialSchema: { response: { type: "object" } },
  });
  let pending!: Promise<string>;
  game.onData((source) => {
    pending = upload.enqueue(source);
  });
  game.onData((source) => {
    (source.newData.response as { nested: number[] }).nested[0] = 99;
  });
  game.addTrialData("response", { nested: [42] });
  game.trialComplete();
  const id = await pending;
  await expect(db.records.get(id)).resolves.toMatchObject({
    content: { document_uuid: id, response: { nested: [42] } },
  });
  expect(game.data.trials[0].response).toEqual({ nested: [99] });
});

describe("stored source contract", () => {
  test("missing sources retain the existing missing_record diagnostic", async () => {
    const db = database();
    const source = event();
    await uploader(db, true).enqueue(source);
    await db.records.delete(source.documentUuid);
    const fetchFn = jest.fn<typeof fetch>();
    await new UploaderWorkerRunner({
      db,
      fetchFn,
      isOnline: () => true,
    }).flush();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await db.durableQueue.toArray()).toEqual([
      expect.objectContaining({
        status: "failed",
        last_error: expect.objectContaining({
          kind: "missing_record",
          retryableWithinSession: false,
        }),
      }),
    ]);
  });

  test("binary deliveries do not load or require the source record", async () => {
    const db = database();
    const source = event();
    const file = new File(["binary"], "response.txt", { type: "text/plain" });
    source.newFiles = [
      {
        fileUuid: crypto.randomUUID(),
        documentUuid: source.documentUuid,
        file,
      },
    ];
    await uploader(db, true).enqueue(source);
    for (const row of (await db.durableQueue.toArray()) as UploadQueueItem[]) {
      if (row.payload.request.body.kind === "record")
        await db.durableQueue.delete(row.id);
    }
    await db.records.delete(source.documentUuid);
    const original = db.recordFiles.bulkGet.bind(db.recordFiles);
    jest
      .spyOn(db.recordFiles, "bulkGet")
      .mockImplementation((keys) =>
        original(keys).then((rows) =>
          rows.map((row) => (row ? { ...row, data: file } : undefined)),
        ),
      );
    const reading = jest.spyOn(UploadQueueStore.prototype, "getRecord");
    const fetchFn = jest
      .fn<typeof fetch>()
      .mockResolvedValue({ ok: true, status: 200 } as Response);
    await new UploaderWorkerRunner({
      db,
      fetchFn,
      isOnline: () => true,
    }).flush();
    expect(reading).not.toHaveBeenCalled();
    expect(fetchFn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: "PUT", body: file }),
    );
    await expect(db.durableQueue.count()).resolves.toBe(0);
  });

  const corruptions: Array<[string, Record<string, unknown>]> = [
    ["unknown version", { schema_version: 99 }],
    ["wrong type", { record_type: "unknown" }],
    ["nonfinite timestamp", { created_timestamp: NaN }],
    ["conflicting content identity", { content: { document_uuid: "other" } }],
    ["missing content identity", { content: {} }],
    ["nonobject content", { content: [] }],
    ["malformed manifest", { context: { files: [{ file_uuid: "invalid" }] } }],
    ["malformed context", { context: [] }],
  ];
  test.each(corruptions)(
    "retains %s as a nonretryable serialization failure without fetch",
    async (_problem, patch) => {
      const db = database();
      const source = event();
      await uploader(db, true).enqueue(source);
      await db.records.update(source.documentUuid, patch);
      const before = await db.records.get(source.documentUuid);
      const fetchFn = jest.fn<typeof fetch>();
      const runner = new UploaderWorkerRunner({
        db,
        fetchFn,
        isOnline: () => true,
      });
      await runner.flush();
      expect(fetchFn).not.toHaveBeenCalled();
      const items = (await db.durableQueue.toArray()) as UploadQueueItem[];
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        status: "failed",
        last_error: { kind: "serialization", retryableWithinSession: false },
      });
      await expect(db.records.get(source.documentUuid)).resolves.toEqual(
        before,
      );
    },
  );

  test("a mismatched stored envelope id fails while keeping the actual source", async () => {
    const db = database();
    const source = event();
    await uploader(db, true).enqueue(source);
    const stored = (await db.records.get(source.documentUuid)) as DbRecord;
    jest
      .spyOn(UploadQueueStore.prototype, "getRecord")
      .mockResolvedValue({ ...stored, id: "other" });
    const fetchFn = jest.fn<typeof fetch>();
    const runner = new UploaderWorkerRunner({
      db,
      fetchFn,
      isOnline: () => true,
    });
    await runner.flush();
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(db.records.get(source.documentUuid)).resolves.toEqual(stored);
  });

  test("worker validation rejects unsupported content even if it cannot survive the test database clone", () => {
    const record = {
      schema_version: 1,
      id: "source",
      record_type: "activity_result",
      created_timestamp: 1,
      content: { document_uuid: "source", nested: { callback: () => 42 } },
    };
    expect(() => validateActivityResultRecord(record, "source")).toThrow(
      /callback/,
    );
  });
});
