import { afterEach, describe, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { LocalDatabase } from "../index";
import { exportAllTables } from "../exportAllTables";
import { inspectDatabaseCompatibility } from "../inspectDatabaseCompatibility";

// Independent fixture: changing the production declaration must not change
// the schema this test considers the frozen first-release contract.
const frozenV2 = {
  records: "id,record_type,created_timestamp",
  keyValueStore: "id,key,scope",
  durableQueue:
    "id,status,[status+available_after_timestamp],[status+lock_expires_timestamp],[status+queue_group+queue_key+available_after_timestamp],source_record_id",
  recordFiles: "id,record_id,created_timestamp,&[record_id+filename]",
};
const databases: Dexie[] = [];
const names: string[] = [];
if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}

function databaseName() {
  const name = `m2c2db-compatibility-${crypto.randomUUID()}`;
  names.push(name);
  return name;
}

function seedRows() {
  const records = [
    "queued",
    "failed",
    "in_progress",
    "succeeded",
    "local-only",
  ].map((status, i) => ({
    schema_version: 1,
    id: `record-${status}`,
    record_type: "activity-result",
    created_timestamp: 1700000000000 + i,
    context: {
      session_uuid: "session-1",
      files: [{ file_uuid: `file-${status}`, filename: `${status}.txt` }],
    },
    content: { document_uuid: `record-${status}`, response: i },
  }));
  return {
    records,
    activityResults: [
      {
        id: "legacy-result",
        document_uuid: "legacy-result",
        data_type: "trial",
        timestamp: 1700000000000,
        created_timestamp: 1700000000000,
        session_uuid: "session-1",
        activity_publish_uuid: "activity-1",
        data: { document_uuid: "legacy-result", response: 42 },
      },
    ],
    recordFiles: records.map((record) => ({
      schema_version: 1,
      id: `file-${record.id.slice(7)}`,
      record_id: record.id,
      created_timestamp: record.created_timestamp,
      filename: `${record.id.slice(7)}.txt`,
      content_type: "text/plain",
      size_bytes: 5,
      last_modified_timestamp: 1700000000123,
      data: new File(["bytes"], `${record.id.slice(7)}.txt`, {
        type: "text/plain",
        lastModified: 1700000000123,
      }),
    })),
    durableQueue: ["queued", "failed", "in_progress", "succeeded"].map(
      (status, i) => ({
        schema_version: 1,
        id: `delivery-${status}`,
        source_record_id: `record-${status}`,
        status,
        created_timestamp: 1700000000000 + i,
        updated_timestamp: 1700000001000 + i,
        available_after_timestamp: 1700000060000 + i,
        attempt_count: i + 1,
        queue_group: "https://receiver.test/records",
        queue_key: "destination-1",
        ...(status === "in_progress"
          ? { lock_owner: "worker-1", lock_expires_timestamp: 1700000090000 }
          : {}),
        ...(status === "failed"
          ? {
              last_error: {
                kind: "http",
                status: 503,
                message: "offline",
                retryableWithinSession: true,
                timestamp: 1700000001001,
              },
            }
          : {}),
        payload: {
          schema_version: 2,
          destination_id: "https://receiver.test/records",
          request: {
            schema_version: 2,
            method: "POST",
            url: "https://receiver.test/records",
            headers: { "X-Study": "study-1" },
            credentials: "include",
            body: {
              schema_version: 2,
              kind: "record",
              record_id: `record-${status}`,
            },
          },
          retry: {
            maxAttemptsPerSession: 7,
            initialDelayMs: 1200,
            jitterRatio: 0.2,
            requestTimeoutMs: 45000,
          },
        },
      }),
    ),
    keyValueStore: [
      {
        schema_version: 1,
        id: "key-1",
        key: "key-1",
        scope: "activity",
        study_uuid: "study-1",
        activity_publish_uuid: "activity-1",
        created_timestamp: 1700000000000,
        updated_timestamp: 1700000001234,
        value: { saved: true },
      },
    ],
  };
}

async function fixture(
  name: string,
  version: number,
  schema: Record<string, string>,
) {
  const db = new Dexie(name);
  databases.push(db);
  db.version(version).stores(schema);
  await db.open();
  const rows = seedRows();
  for (const [tableName, values] of Object.entries(rows)) {
    if (db.tables.some((table) => table.name === tableName)) {
      // Also supply the alternate primary key used by a mismatch fixture.
      await db
        .table(tableName)
        .bulkPut(values.map((row) => ({ ...row, alternate_id: row.id })));
    }
  }
  return db;
}

async function snapshot(name: string) {
  const inspection = new Dexie(name);
  try {
    await inspection.open();
    return {
      version: inspection.backendDB().version,
      schema: inspection.tables
        .map((table) => ({
          name: table.name,
          primary: table.schema.primKey.src,
          indexes: table.schema.indexes.map((index) => index.src).sort(),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      rows: (await exportAllTables(inspection)).sort((a, b) =>
        a.table.localeCompare(b.table),
      ),
    };
  } finally {
    inspection.close();
  }
}

afterEach(async () => {
  jest.restoreAllMocks();
  databases.splice(0).forEach((db) => db.close());
  await Promise.all(names.splice(0).map((name) => Dexie.delete(name)));
});

describe("database compatibility", () => {
  test("blocked inspection rejects with a diagnostic and closes a late connection", async () => {
    const name = databaseName();
    const request = {} as IDBOpenDBRequest;
    jest.spyOn(indexedDB, "open").mockReturnValue(request);
    const checking = inspectDatabaseCompatibility(name);
    request.onblocked?.call(
      request,
      new Event("blocked") as IDBVersionChangeEvent,
    );
    await expect(checking).rejects.toMatchObject({
      name: "OpenFailedError",
      message: expect.stringContaining("Close other connections and retry"),
    });
    const close = jest.fn();
    Object.defineProperty(request, "result", {
      value: { close, onversionchange: null },
    });
    request.onsuccess?.call(request, new Event("success"));
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("absent inspection does not create or delete a database", async () => {
    const name = databaseName();
    const deleting = jest.spyOn(indexedDB, "deleteDatabase");
    await expect(inspectDatabaseCompatibility(name)).resolves.toBeUndefined();
    expect(deleting).not.toHaveBeenCalled();
    // An attempted creation still upgrades from native version zero.
    const request = indexedDB.open(name);
    await new Promise<void>((resolve, reject) => {
      request.onupgradeneeded = (event) => {
        expect(event.oldVersion).toBe(0);
        request.transaction?.abort();
      };
      request.onerror = (event) => {
        event.preventDefault();
        resolve();
      };
      request.onsuccess = () => {
        request.result.close();
        reject(new Error("inspection created storage"));
      };
    });
  });

  test("current frozen schema preserves every row across open and reopen", async () => {
    const name = databaseName();
    const old = await fixture(name, 2, frozenV2);
    const before = await snapshot(name);
    const deleting = jest.spyOn(indexedDB, "deleteDatabase");
    // Keep an existing connection open; current startup must not upgrade it.
    const versionchange = jest.fn();
    old.backendDB().addEventListener("versionchange", versionchange);
    const db = new LocalDatabase({ databaseName: name });
    databases.push(db);
    await db.open();
    db.close();
    await db.open();
    expect(db.isOpen()).toBe(true);
    db.close();
    expect(versionchange).not.toHaveBeenCalled();
    expect(deleting).not.toHaveBeenCalled();
    expect(await snapshot(name)).toEqual(before);
    // File bytes need real-browser item-5 coverage; fake IndexedDB verifies
    // explicit metadata, IDs, ownership and persisted values here.
  });

  const mismatches: Array<[string, number, Record<string, string>]> = [
    ["newer version with complete data", 3, frozenV2],
    [
      "early two-table version 2",
      2,
      { records: frozenV2.records, keyValueStore: frozenV2.keyValueStore },
    ],
    [
      "activityResults version-2 development layout",
      2,
      {
        activityResults:
          "id,document_uuid,data_type,created_timestamp,session_uuid,activity_publish_uuid,[session_uuid+data_type]",
        keyValueStore:
          "id,key,scope,study_uuid,activity_publish_uuid,updated_timestamp,[scope+activity_publish_uuid],[scope+study_uuid+activity_publish_uuid]",
      },
    ],
    [
      "missing file table",
      2,
      {
        records: frozenV2.records,
        keyValueStore: frozenV2.keyValueStore,
        durableQueue: frozenV2.durableQueue,
      },
    ],
    ["extra table", 2, { ...frozenV2, unexpected: "id" }],
    ["missing index", 2, { ...frozenV2, records: "id,record_type" }],
    [
      "extra index",
      2,
      { ...frozenV2, records: `${frozenV2.records},unexpected` },
    ],
    [
      "changed primary key",
      2,
      { ...frozenV2, records: "alternate_id,record_type,created_timestamp" },
    ],
    [
      "auto-increment primary key",
      2,
      { ...frozenV2, records: "++id,record_type,created_timestamp" },
    ],
    [
      "changed key path",
      2,
      { ...frozenV2, records: "id,other_type,created_timestamp" },
    ],
    [
      "nonunique file ownership index",
      2,
      {
        ...frozenV2,
        recordFiles: "id,record_id,created_timestamp,[record_id+filename]",
      },
    ],
    [
      "multi-entry index",
      2,
      { ...frozenV2, records: "id,*record_type,created_timestamp" },
    ],
    [
      "reversed compound key path",
      2,
      {
        ...frozenV2,
        recordFiles: "id,record_id,created_timestamp,&[filename+record_id]",
      },
    ],
  ];
  test.each(mismatches)(
    "preserves and rejects %s",
    async (_label, version, schema) => {
      const name = databaseName();
      const old = await fixture(name, version, schema);
      old.close();
      const before = await snapshot(name);
      const deleting = jest.spyOn(indexedDB, "deleteDatabase");
      const db = new LocalDatabase({ databaseName: name });
      databases.push(db);
      await expect(db.open()).rejects.toMatchObject({
        name: version === 2 ? "SchemaError" : "VersionError",
        message: expect.stringContaining("preserved"),
      });
      expect(db.isOpen()).toBe(false);
      expect(deleting).not.toHaveBeenCalled();
      expect(await snapshot(name)).toEqual(before);
    },
  );

  test("accepts equivalent index names without changing storage", async () => {
    const name = databaseName();
    const old = new Dexie(name);
    databases.push(old);
    old.version(2).stores(frozenV2);
    old.on("populate", (transaction) => {
      transaction.idbtrans.objectStore("records").index("record_type").name =
        "type_alias";
    });
    await old.open();
    old.close();
    const before = await snapshot(name);
    const db = new LocalDatabase({ databaseName: name });
    databases.push(db);
    await db.open();
    await db.records.put({
      id: "alias-record",
      schema_version: 1,
      record_type: "diagnostic",
      created_timestamp: 1,
      content: "saved",
    });
    await expect(
      db.records.where("record_type").equals("diagnostic").primaryKeys(),
    ).resolves.toEqual(["alias-record"]);
    await db.records.delete("alias-record");
    db.close();
    expect(await snapshot(name)).toEqual(before);
  });

  test("accepts different index enumeration order without changing storage", async () => {
    const name = databaseName();
    const old = await fixture(name, 2, {
      ...frozenV2,
      records: "id,created_timestamp,record_type",
      keyValueStore: "id,scope,key",
    });
    old.close();
    const before = await snapshot(name);
    const db = new LocalDatabase({ databaseName: name });
    databases.push(db);
    await db.open();
    db.close();
    expect(await snapshot(name)).toEqual(before);
  });

  test("rejected inspection closes its connection so an external version correction can proceed", async () => {
    const name = databaseName();
    const old = await fixture(name, 1, frozenV2);
    old.close();
    const before = await snapshot(name);
    const db = new LocalDatabase({ databaseName: name });
    databases.push(db);
    await expect(inspectDatabaseCompatibility(name)).rejects.toMatchObject({
      name: "VersionError",
    });
    const request = indexedDB.open(name, 20);
    await new Promise<void>((resolve, reject) => {
      request.onblocked = () =>
        reject(new Error("inspection leaked an open connection"));
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
    await db.open();
    db.close();
    expect(await snapshot(name)).toEqual({ ...before, version: 20 });
  });

  test("queued inspection waits behind a blocked external version change without claiming readiness", async () => {
    const name = databaseName();
    const old = await fixture(name, 1, frozenV2);
    // This old connection deliberately ignores versionchange to exercise the
    // browser's actual blocked path. Inspection waits for that external upgrade.
    old.on("versionchange", () => false);
    const before = await snapshot(name);
    const upgrade = indexedDB.open(name, 20);
    const blocked = new Promise<void>((resolve) => {
      upgrade.onblocked = () => resolve();
    });
    const upgraded = new Promise<void>((resolve, reject) => {
      upgrade.onerror = () => reject(upgrade.error);
      upgrade.onsuccess = () => {
        upgrade.result.close();
        resolve();
      };
    });
    await blocked;
    const db = new LocalDatabase({ databaseName: name });
    databases.push(db);
    let ready = false;
    const opening = db.open().then(() => {
      ready = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ready).toBe(false);
    expect(db.isOpen()).toBe(false);
    old.close();
    await upgraded;
    await opening;
    expect(db.isOpen()).toBe(true);
    db.close();
    expect(await snapshot(name)).toEqual({ ...before, version: 20 });
  });
});
