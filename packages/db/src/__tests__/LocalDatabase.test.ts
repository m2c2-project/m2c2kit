import { afterEach, describe, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import type { ResolvedKeyValueStoreScope } from "@m2c2kit/core";
import { LocalDatabase, type DbRecord } from "../index";
import * as databaseCompatibility from "../inspectDatabaseCompatibility";
import * as initialization from "../runExclusiveDatabaseInitialization";
import {
  LOCAL_DATABASE_VERSION,
  localDatabaseSchemaV2,
} from "../localDatabaseSchema";

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}

function makeDatabaseName() {
  return `m2c2db-test-${crypto.randomUUID()}`;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((onResolve) => {
    resolve = onResolve;
  });
  return { promise, resolve };
}

const outdatedDatabaseSchema = {
  activityResults: "document_uuid,timestamp,activity_publish_uuid",
  keyValueStore: "key,timestamp,activity_publish_uuid",
} as const;

const databasesToDelete: string[] = [];
const databasesToClose: LocalDatabase[] = [];

// fake-indexeddb under this Jest jsdom environment does not faithfully
// structured-clone a browser File object and returns a plain object for it.
// Explicit row metadata and indexes are verified here; a real-browser
// IndexedDB verification remains required for File metadata and byte content.

afterEach(async () => {
  jest.restoreAllMocks();
  databasesToClose.splice(0).forEach((database) => database.close());
  await Promise.all(
    databasesToDelete.splice(0).map(async (databaseName) => {
      await Dexie.delete(databaseName);
    }),
  );
});

describe("LocalDatabase", () => {
  const activityScope: ResolvedKeyValueStoreScope = {
    scope: "activity",
    study_uuid: "study-uuid-1",
    activity_publish_uuid: "activity-1",
  };

  const globalScope: ResolvedKeyValueStoreScope = {
    scope: "global",
    study_uuid: "study-uuid-1",
  };

  test("reopens the same instance and preserves records and key-value data", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    await db.open();
    const record: DbRecord<string> = {
      id: "retained-record",
      schema_version: 1,
      record_type: "diagnostic",
      created_timestamp: 1,
      content: "saved content",
    };
    await db.records.put(record);
    await db.setItem({ key: "saved-key", value: 42, scope: globalScope });
    db.close();
    expect(db.isOpen()).toBe(false);

    await expect(db.open()).resolves.toBe(db);
    expect(db.isOpen()).toBe(true);
    await expect(db.records.get(record.id)).resolves.toEqual(record);
    await expect(db.getItem("saved-key")).resolves.toBe(42);
    await db.setItem({ key: "new-key", value: 43, scope: globalScope });
    await expect(db.getItem("new-key")).resolves.toBe(43);
    db.close();
    await expect(db.getItem("saved-key")).resolves.toBe(42);
    expect(db.isOpen()).toBe(true);
  });

  test("retries initialization on the same instance after a transient failure", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const failure = new Error("temporary initialization failure");
    const prepare = jest
      .spyOn(databaseCompatibility, "inspectDatabase")
      .mockRejectedValueOnce(failure);

    await Promise.all([
      expect(db.open()).rejects.toBe(failure),
      expect(db.open()).rejects.toBe(failure),
      expect(db.getItem("missing")).rejects.toBe(failure),
    ]);
    expect(db.isOpen()).toBe(false);
    await expect(db.open()).resolves.toBe(db);
    expect(db.isOpen()).toBe(true);
    expect(prepare).toHaveBeenCalledTimes(2);
    await db.setItem({ key: "retry-key", value: 1, scope: globalScope });
    await expect(db.getItem("retry-key")).resolves.toBe(1);
  });

  test("shares initialization across concurrent open and key-value callers", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const entered = deferred();
    const release = deferred();
    const original = databaseCompatibility.inspectDatabase;
    const prepare = jest
      .spyOn(databaseCompatibility, "inspectDatabase")
      .mockImplementationOnce(async (name) => {
        entered.resolve();
        await release.promise;
        return original(name);
      });
    const first = db.open();
    await entered.promise;
    const second = db.open();
    const read = db.getItem("missing");
    const write = db.setItem({ key: "shared", value: 42, scope: globalScope });
    expect(prepare).toHaveBeenCalledTimes(1);
    release.resolve();
    await Promise.all([first, second, read, write]);
    expect(prepare).toHaveBeenCalledTimes(1);
    await expect(db.getItem("shared")).resolves.toBe(42);
  });

  test("close cancels callers waiting for the initialization lock without later opening", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const entered = deferred();
    const release = deferred();
    const finished = deferred();
    jest
      .spyOn(initialization, "runExclusiveDatabaseInitialization")
      .mockImplementationOnce(async (_name, callback) => {
        entered.resolve();
        await release.promise;
        try {
          return await callback(false);
        } finally {
          finished.resolve();
        }
      });
    const prepare = jest.spyOn(databaseCompatibility, "inspectDatabase");
    const opening = expect(db.open()).rejects.toMatchObject({
      name: "DatabaseClosedError",
    });
    const reading = expect(db.getItem("missing")).rejects.toMatchObject({
      name: "DatabaseClosedError",
    });
    await entered.promise;
    db.close();
    await Promise.all([opening, reading]);
    expect(db.isOpen()).toBe(false);
    release.resolve();
    await finished.promise;
    expect(prepare).not.toHaveBeenCalled();
    expect(db.isOpen()).toBe(false);
    await expect(db.open()).resolves.toBe(db);
    expect(db.isOpen()).toBe(true);
  });

  test.each(["resolve", "reject"])(
    "an old initialization that will %s cannot clear or close its replacement",
    async (outcome) => {
      const databaseName = makeDatabaseName();
      databasesToDelete.push(databaseName);
      const db = new LocalDatabase({ databaseName });
      databasesToClose.push(db);
      const firstEntered = deferred();
      const firstRelease = deferred();
      const secondEntered = deferred();
      const secondRelease = deferred();
      const original = databaseCompatibility.inspectDatabase;
      const prepare = jest
        .spyOn(databaseCompatibility, "inspectDatabase")
        .mockImplementationOnce(async () => {
          firstEntered.resolve();
          await firstRelease.promise;
          if (outcome === "reject") {
            throw new Error("stale initialization failure");
          }
          return { present: false };
        })
        .mockImplementationOnce(async (name) => {
          secondEntered.resolve();
          await secondRelease.promise;
          return original(name);
        });
      const cancelled = expect(db.open()).rejects.toMatchObject({
        name: "DatabaseClosedError",
      });
      await firstEntered.promise;
      db.close();
      await cancelled;
      const replacement = db.open();
      firstRelease.resolve();
      await secondEntered.promise;
      const concurrent = db.open();
      const read = db.getItem("missing");
      secondRelease.resolve();
      await Promise.all([replacement, concurrent, read]);
      expect(prepare).toHaveBeenCalledTimes(2);
      expect(db.isOpen()).toBe(true);
      await db.setItem({ key: "replacement", value: 42, scope: globalScope });
      await expect(db.getItem("replacement")).resolves.toBe(42);
    },
  );

  test("close during Dexie ready callbacks permits an immediate explicit reopen", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const entered = deferred();
    const release = deferred();
    db.on("ready", () => {
      entered.resolve();
      return release.promise;
    });
    const cancelled = expect(db.open()).rejects.toMatchObject({
      name: "DatabaseClosedError",
    });
    await entered.promise;
    expect(db.isOpen()).toBe(true);
    const reading = expect(db.getItem("missing")).rejects.toMatchObject({
      name: "DatabaseClosedError",
    });
    db.close();
    await Promise.all([cancelled, reading]);
    const replacement = db.open();
    release.resolve();
    await expect(replacement).resolves.toBe(db);
    expect(db.isOpen()).toBe(true);
    await db.setItem({ key: "reopened", value: 42, scope: globalScope });
    await expect(db.getItem("reopened")).resolves.toBe(42);
  });

  test("forwards Dexie close options and preserves table auto-open behavior", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    await db.open();
    const close = jest.spyOn(Dexie.prototype, "close");
    const options = { disableAutoOpen: false };
    db.close(options);
    expect(close).toHaveBeenCalledWith(options);
    expect(db.isOpen()).toBe(false);
    await expect(db.records.count()).resolves.toBe(0);
    expect(db.isOpen()).toBe(true);
    db.close();
    await expect(db.records.count()).rejects.toMatchObject({
      name: "DatabaseClosedError",
    });
  });

  test("retries after an externally corrected version failure on the same instance", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const newerDb = new Dexie(databaseName);
    newerDb.version(LOCAL_DATABASE_VERSION + 1).stores(localDatabaseSchemaV2);
    await newerDb.open();
    newerDb.close();
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    await expect(db.open()).rejects.toMatchObject({ name: "VersionError" });
    // Only this isolated development fixture is explicitly reset by the test.
    await Dexie.delete(databaseName);
    const correctedDb = new Dexie(databaseName);
    correctedDb.version(LOCAL_DATABASE_VERSION).stores(localDatabaseSchemaV2);
    await correctedDb.open();
    await correctedDb.table("records").put({
      schema_version: 1,
      id: "corrected-record",
      record_type: "diagnostic",
      created_timestamp: 1,
      content: "corrected externally",
    });
    correctedDb.close();
    await expect(db.open()).resolves.toBe(db);
    expect(db.isOpen()).toBe(true);
    await expect(db.records.get("corrected-record")).resolves.toMatchObject({
      content: "corrected externally",
    });
  });

  test("instantiates isolated database name with current tables", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await db.open();

    expect(db.name).toBe(databaseName);
    expect(db.tables.map((table) => table.name).sort()).toEqual([
      "durableQueue",
      "keyValueStore",
      "recordFiles",
      "records",
    ]);
  });

  test("creates durable queue table without queue behavior methods", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await db.open();

    await db.durableQueue.put({
      schema_version: 1 as const,
      id: "queue-item-1",
      status: "queued",
      created_timestamp: 1,
      updated_timestamp: 1,
      available_after_timestamp: 1,
      attempt_count: 0,
      payload: {
        example: true,
      },
    });

    await expect(db.durableQueue.get("queue-item-1")).resolves.toEqual(
      expect.objectContaining({
        id: "queue-item-1",
        status: "queued",
      }),
    );
    expect("claimDurableQueueItems" in db).toBe(false);
  });

  test("stores and retrieves record files with explicit metadata", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const file = new File(["response bytes"], "response.txt", {
      type: "text/plain",
      lastModified: 1700000000123,
    });
    const row = {
      schema_version: 1 as const,
      id: "record-file-1",
      record_id: "record-1",
      created_timestamp: 1700000000456,
      filename: file.name,
      content_type: file.type,
      size_bytes: file.size,
      last_modified_timestamp: file.lastModified,
      data: file,
    };

    await db.recordFiles.put(row, row.id);

    const stored = (await db.recordFiles.get(row.id)) as typeof row | undefined;
    expect(stored).toBeDefined();
    if (!stored) {
      throw new Error("record file was not stored");
    }

    expect(stored).toMatchObject({
      schema_version: 1,
      id: row.id,
      record_id: row.record_id,
      created_timestamp: row.created_timestamp,
      filename: file.name,
      content_type: file.type,
      size_bytes: file.size,
      last_modified_timestamp: file.lastModified,
    });
    // The fake IndexedDB implementation drops the File object's own data;
    // browser verification must assert its name, type, size, lastModified,
    // and byte content after the round trip.
    expect(stored.data).toBeDefined();

    await expect(
      db.recordFiles.where("record_id").equals(row.record_id).toArray(),
    ).resolves.toEqual([expect.objectContaining({ id: row.id })]);
    expect(db.recordFiles.schema.indexes.map((index) => index.name)).toEqual(
      expect.arrayContaining([
        "record_id",
        "created_timestamp",
        "[record_id+filename]",
      ]),
    );
  });

  test("enforces filename uniqueness within a record only", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const makeRow = (id: string, recordId: string) => ({
      schema_version: 1 as const,
      id,
      record_id: recordId,
      created_timestamp: 1700000000456,
      filename: "response.txt",
      content_type: "text/plain",
      size_bytes: 1,
      last_modified_timestamp: 1700000000123,
      data: new File(["x"], "response.txt", {
        type: "text/plain",
        lastModified: 1700000000123,
      }),
    });

    await db.recordFiles.add(makeRow("record-file-1", "record-1"));
    await expect(
      db.recordFiles.add(makeRow("record-file-2", "record-2")),
    ).resolves.toBe("record-file-2");
    await expect(
      db.recordFiles.add(makeRow("record-file-3", "record-1")),
    ).rejects.toMatchObject({ name: "ConstraintError" });
  });

  test.todo(
    "verify browser IndexedDB preserves File metadata and byte content",
  );

  test("indexes the optional durable queue source-record reference", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await db.open();

    const makeQueueRow = (id: string, sourceRecordId?: string) => ({
      schema_version: 1,
      id,
      status: "queued",
      created_timestamp: 1,
      updated_timestamp: 1,
      available_after_timestamp: 1,
      attempt_count: 0,
      ...(sourceRecordId === undefined
        ? {}
        : { source_record_id: sourceRecordId }),
      payload: {
        example: true,
      },
    });
    await db.durableQueue.bulkPut([
      makeQueueRow("queue-item-1", "source-record-1"),
      makeQueueRow("queue-item-2", "source-record-1"),
      makeQueueRow("queue-item-3", "source-record-2"),
      makeQueueRow("queue-item-without-source"),
    ]);

    expect(db.durableQueue.schema.indexes.map((index) => index.name)).toContain(
      "source_record_id",
    );
    await expect(
      db.durableQueue
        .where("source_record_id")
        .equals("source-record-1")
        .toArray(),
    ).resolves.toEqual([
      expect.objectContaining({ id: "queue-item-1" }),
      expect.objectContaining({ id: "queue-item-2" }),
    ]);
    await expect(db.durableQueue.count()).resolves.toBe(4);
  });

  test("stores generic durable records", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    const record: DbRecord<{ message: string }> = {
      id: "diagnostic-1",
      schema_version: 1,
      record_type: "diagnostic",
      created_timestamp: Date.parse("2026-01-02T03:05:00.000Z"),
      content: {
        message: "generic record",
      },
    };

    await db.records.put(record, record.id);

    await expect(db.records.get("diagnostic-1")).resolves.toEqual(record);
  });

  test("sets, gets, deletes items", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    const key = "example-key";
    await db.setItem({
      key,
      value: { value: 42 },
      scope: activityScope,
    });
    expect(await db.getItem<{ value: number }>(key)).toEqual({
      value: 42,
    });
    expect(await db.itemExists(key)).toBe(true);

    await db.deleteItem(key);

    expect(await db.getItem(key)).toBeUndefined();
    expect(await db.itemExists(key)).toBe(false);
  });

  test("returns undefined for missing key", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await expect(db.getItem("missing-key")).resolves.toBeUndefined();
  });

  test("clears and lists items by scope", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await db.setItem({ key: "activity-key-1", value: 1, scope: activityScope });
    await db.setItem({ key: "activity-key-2", value: 2, scope: activityScope });
    await db.setItem({ key: "global-key", value: 3, scope: globalScope });

    await expect(db.itemKeysByScope(activityScope)).resolves.toEqual([
      "activity-key-1",
      "activity-key-2",
    ]);
    await expect(db.itemKeysByScope(globalScope)).resolves.toEqual([
      "global-key",
    ]);

    await db.clearItemsByScope(activityScope);

    await expect(db.itemKeysByScope(activityScope)).resolves.toEqual([]);
    await expect(db.itemKeysByScope(globalScope)).resolves.toEqual([
      "global-key",
    ]);
  });

  test("without Web Locks rejects v1 and preserves its rows and schema", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const outdatedDb = new Dexie(databaseName);
    outdatedDb.version(1).stores(outdatedDatabaseSchema);
    await outdatedDb.open();
    await outdatedDb.table("activityResults").put({
      document_uuid: "legacy-document",
      timestamp: 1700000000000,
      activity_publish_uuid: "activity-1",
      data: {
        document_uuid: "legacy-document",
      },
    });
    await outdatedDb.table("keyValueStore").put({
      timestamp: 1700000001000,
      activity_publish_uuid: "activity-1",
      key: "aging-study:study-uuid-1:color-dotscolor-dots:activity-1:example-key",
      value: "activity-value",
    });
    outdatedDb.close();

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    await expect(db.open()).rejects.toMatchObject({ name: "OpenFailedError" });
    expect(db.isOpen()).toBe(false);
    const verification = new Dexie(databaseName);
    try {
      await verification.open();
      expect(verification.verno).toBe(1);
      expect(verification.tables.map((table) => table.name).sort()).toEqual([
        "activityResults",
        "keyValueStore",
      ]);
      await expect(
        verification.table("activityResults").toArray(),
      ).resolves.toEqual([
        {
          document_uuid: "legacy-document",
          timestamp: 1700000000000,
          activity_publish_uuid: "activity-1",
          data: { document_uuid: "legacy-document" },
        },
      ]);
      await expect(
        verification.table("keyValueStore").toArray(),
      ).resolves.toEqual([
        {
          timestamp: 1700000001000,
          activity_publish_uuid: "activity-1",
          key: "aging-study:study-uuid-1:color-dotscolor-dots:activity-1:example-key",
          value: "activity-value",
        },
      ]);
    } finally {
      verification.close();
    }
  });

  test("rejects an incompatible version-2 layout without Dexie schema reconciliation", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);
    const fixture = new Dexie(databaseName);
    fixture.version(2).stores({
      records: "id,record_type,created_timestamp",
      keyValueStore: "id,key,scope",
    });
    await fixture.open();
    await fixture
      .table("records")
      .put({ id: "preserve-me", content: "original" });
    fixture.close();
    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    await expect(db.open()).rejects.toMatchObject({ name: "SchemaError" });
    expect(db.isOpen()).toBe(false);
    const verification = new Dexie(databaseName);
    try {
      await verification.open();
      expect(verification.verno).toBe(2);
      expect(verification.tables.map((table) => table.name).sort()).toEqual([
        "keyValueStore",
        "records",
      ]);
      await expect(verification.table("records").toArray()).resolves.toEqual([
        { id: "preserve-me", content: "original" },
      ]);
    } finally {
      verification.close();
    }
  });

  test("retains data in an existing current-version database", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const currentDb = new Dexie(databaseName);
    currentDb.version(LOCAL_DATABASE_VERSION).stores(localDatabaseSchemaV2);
    await currentDb.open();
    await currentDb.table("keyValueStore").put({
      schema_version: 1,
      id: "retained-key",
      key: "retained-key",
      scope: "activity",
      study_uuid: "study-uuid-1",
      activity_publish_uuid: "activity-1",
      created_timestamp: 1700000001000,
      updated_timestamp: 1700000001000,
      value: "retained-value",
    });
    currentDb.close();

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    await db.open();

    await expect(db.getItem("retained-key")).resolves.toBe("retained-value");
  });

  test("does not delete a database newer than the supported version", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const newerDb = new Dexie(databaseName);
    newerDb.version(LOCAL_DATABASE_VERSION + 1).stores(localDatabaseSchemaV2);
    await newerDb.open();
    await newerDb.table("keyValueStore").put({
      schema_version: 1,
      id: "future-key",
      key: "future-key",
      scope: "global",
      study_uuid: null,
      activity_publish_uuid: null,
      created_timestamp: 1700000001000,
      updated_timestamp: 1700000001000,
      value: "future-value",
    });
    newerDb.close();

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    await expect(db.open()).rejects.toMatchObject({
      name: "VersionError",
      message: expect.stringContaining("newer than supported version"),
    });
    db.close();

    const verificationDb = new Dexie(databaseName);
    await verificationDb.open();
    await expect(
      verificationDb.table("keyValueStore").get("future-key"),
    ).resolves.toEqual(expect.objectContaining({ value: "future-value" }));
    verificationDb.close();
  });
});
