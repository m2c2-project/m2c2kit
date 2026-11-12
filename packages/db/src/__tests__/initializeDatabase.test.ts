import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { LocalDatabase } from "../index";
import { initializeDatabase } from "../initializeDatabase";
import * as migration from "../migrateDatabase";
import { inspectDatabase } from "../inspectDatabaseCompatibility";
import * as inspection from "../inspectDatabaseCompatibility";
import { exportAllTables } from "../exportAllTables";

const schema = {
  records: "id,record_type,created_timestamp",
  keyValueStore: "id,key,scope",
  durableQueue:
    "id,status,[status+available_after_timestamp],[status+lock_expires_timestamp],[status+queue_group+queue_key+available_after_timestamp],source_record_id",
  recordFiles: "id,record_id,created_timestamp,&[record_id+filename]",
};
const navigatorDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  "navigator",
);
const connections: Dexie[] = [];
const names: string[] = [];
if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}
let held = false;
function locks(enabled = true) {
  let tail = Promise.resolve();
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: enabled
      ? {
          locks: {
            request: (
              _name: string,
              _options: unknown,
              callback: () => Promise<void>,
            ) => {
              const result = tail.then(async () => {
                held = true;
                try {
                  return await callback();
                } finally {
                  held = false;
                }
              });
              tail = result.catch(() => {});
              return result;
            },
          },
        }
      : {},
  });
}
function name() {
  const value = `initialization-${crypto.randomUUID()}`;
  names.push(value);
  return value;
}
function local(databaseName: string) {
  const db = new LocalDatabase({ databaseName });
  connections.push(db);
  return db;
}
async function fixture(databaseName: string, version = 1, stores = schema) {
  const db = new Dexie(databaseName);
  connections.push(db);
  db.version(version).stores(stores);
  await db.open();
  for (const table of db.tables) {
    await table.put({
      id: table.name,
      document_uuid: table.name,
      key: table.name,
      value: "retained",
      content: { result: 42 },
      record_id: "source",
      filename: "file.bin",
      size_bytes: 4,
      last_modified_timestamp: 123,
    });
  }
  db.close();
  return db;
}
async function snapshot(databaseName: string) {
  const db = new Dexie(databaseName);
  await db.open();
  try {
    return {
      version: db.backendDB().version,
      schema: db.tables.map((table) => [
        table.name,
        table.schema.primKey.src,
        table.schema.indexes.map((index) => index.src),
      ]),
      rows: await exportAllTables(db),
    };
  } finally {
    db.close();
  }
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
beforeEach(() => {
  held = false;
  locks();
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  jest.restoreAllMocks();
  connections.splice(0).forEach((db) => db.close());
  if (navigatorDescriptor)
    Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
  else Reflect.deleteProperty(globalThis, "navigator");
  await Promise.all(names.splice(0).map((value) => Dexie.delete(value)));
});

test.each([
  schema,
  {
    activityResults: "document_uuid,timestamp,activity_publish_uuid",
    keyValueStore: "key,timestamp,activity_publish_uuid",
  },
  { unrelated: "id" },
])(
  "v1 resets the entire named database regardless of layout: %p",
  async (stores) => {
    const databaseName = name();
    await fixture(databaseName, 1, stores as typeof schema);
    const other = name();
    await fixture(other, 2);
    const beforeOther = await snapshot(other);
    const deleting = jest.spyOn(indexedDB, "deleteDatabase");
    const db = local(databaseName);
    const first = db.open();
    const second = db.open();
    await Promise.all([first, second]);
    expect(deleting).toHaveBeenCalledTimes(1);
    expect(deleting).toHaveBeenCalledWith(databaseName);
    expect(db.backendDB().version).toBe(20);
    expect(db.tables.map((table) => table.name).sort()).toEqual(
      Object.keys(schema).sort(),
    );
    for (const table of db.tables) expect(await table.count()).toBe(0);
    await db.records.put({
      id: "new",
      schema_version: 1,
      record_type: "test",
      created_timestamp: 1,
      content: 42,
    });
    db.close();
    await db.open();
    expect(await db.records.count()).toBe(1);
    expect(deleting).toHaveBeenCalledTimes(1);
    expect(await snapshot(other)).toEqual(beforeOther);
  },
);

test.each([false, true])(
  "no Web Locks: absent/current open, v1 is preserved (current=%p)",
  async (current) => {
    locks(false);
    const databaseName = name();
    if (current) await fixture(databaseName, 2);
    await local(databaseName).open();
    const legacyName = name();
    await fixture(legacyName);
    const before = await snapshot(legacyName);
    const deleting = jest.spyOn(indexedDB, "deleteDatabase");
    const migrate = jest.spyOn(migration, "migrateDatabase");
    await expect(local(legacyName).open()).rejects.toMatchObject({
      name: "OpenFailedError",
      message: expect.stringContaining("requires Web Locks"),
    });
    expect(deleting).not.toHaveBeenCalled();
    expect(migrate).not.toHaveBeenCalled();
    expect(await snapshot(legacyName)).toEqual(before);
  },
);

test.each([1, 9, 11, 19, 21, 30])(
  "native version %p rejects unchanged without reset/migration",
  async (nativeVersion) => {
    const databaseName = name();
    await fixture(databaseName, nativeVersion / 10);
    const before = await snapshot(databaseName);
    const deleting = jest.spyOn(indexedDB, "deleteDatabase");
    const migrate = jest.spyOn(migration, "migrateDatabase");
    await expect(local(databaseName).open()).rejects.toMatchObject({
      name: "VersionError",
    });
    expect(deleting).not.toHaveBeenCalled();
    expect(migrate).not.toHaveBeenCalled();
    expect(await snapshot(databaseName)).toEqual(before);
  },
);

test("future v2 migration throws once and preserves all tables and metadata", async () => {
  const databaseName = name();
  await fixture(databaseName, 2);
  const before = await snapshot(databaseName);
  const migrate = jest.spyOn(migration, "migrateDatabase");
  const open = jest.fn<() => Promise<void>>();
  const deleting = jest.spyOn(indexedDB, "deleteDatabase");
  await expect(
    initializeDatabase(databaseName, () => {}, open, 3),
  ).rejects.toMatchObject({
    name: "VersionError",
    message: expect.stringContaining("No migration v2 implemented."),
  });
  expect(migrate).toHaveBeenCalledTimes(1);
  expect(migrate).toHaveBeenCalledWith(databaseName, 2, 3);
  expect(open).not.toHaveBeenCalled();
  expect(deleting).not.toHaveBeenCalled();
  expect(await snapshot(databaseName)).toEqual(before);
});

test("malformed current schema rejects without reset or migration", async () => {
  const databaseName = name();
  await fixture(databaseName, 2, { ...schema, records: "id" });
  const before = await snapshot(databaseName);
  const deleting = jest.spyOn(indexedDB, "deleteDatabase");
  const migrate = jest.spyOn(migration, "migrateDatabase");
  await expect(local(databaseName).open()).rejects.toMatchObject({
    name: "SchemaError",
  });
  expect(deleting).not.toHaveBeenCalled();
  expect(migrate).not.toHaveBeenCalled();
  expect(await snapshot(databaseName)).toEqual(before);
});

test.each(["noop", "incorrect schema", "success"])(
  "migration postconditions: %s",
  async (outcome) => {
    const databaseName = name();
    await fixture(databaseName, 2);
    jest.spyOn(migration, "migrateDatabase").mockImplementation(async () => {
      if (outcome === "noop") return;
      const db = new Dexie(databaseName);
      db.version(2).stores(schema);
      db.version(3).stores(
        outcome === "success" ? schema : { ...schema, unexpected: "id" },
      );
      try {
        await db.open();
      } finally {
        db.close();
      }
    });
    const open = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const deleting = jest.spyOn(indexedDB, "deleteDatabase");
    const initializing = initializeDatabase(databaseName, () => {}, open, 3);
    if (outcome === "success") {
      await initializing;
      expect(open).toHaveBeenCalledTimes(1);
    } else {
      await expect(initializing).rejects.toMatchObject({
        name: outcome === "noop" ? "VersionError" : "SchemaError",
      });
      expect(open).not.toHaveBeenCalled();
    }
    expect(deleting).not.toHaveBeenCalled();
  },
);

test("blocked deletion retains ownership across cancellation, retry and another instance", async () => {
  const databaseName = name();
  const blocking = await fixture(databaseName);
  await blocking.open();
  blocking.on("versionchange", () => false);
  const blocked = deferred();
  const warn = jest.spyOn(console, "warn").mockImplementation((message) => {
    if (String(message).includes("is blocked")) blocked.resolve();
  });
  const originalDelete = indexedDB.deleteDatabase.bind(indexedDB);
  const deleting = jest
    .spyOn(indexedDB, "deleteDatabase")
    .mockImplementation((value) => {
      expect(held).toBe(true);
      return originalDelete(value);
    });
  const db = local(databaseName);
  const cancelled = expect(db.open()).rejects.toMatchObject({
    name: "DatabaseClosedError",
  });
  await blocked.promise;
  db.close();
  await cancelled;
  const retry = db.open();
  const second = local(databaseName);
  const concurrent = second.open();
  await Promise.resolve();
  expect(deleting).toHaveBeenCalledTimes(1);
  expect(held).toBe(true);
  expect(db.isOpen()).toBe(false);
  blocking.close();
  await Promise.all([retry, concurrent]);
  expect(deleting).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalled();
  expect(db.backendDB().version).toBe(20);
});

test("cooperating instances reset once and preserve rows written by the first opener", async () => {
  const databaseName = name();
  await fixture(databaseName);
  const deleting = jest.spyOn(indexedDB, "deleteDatabase");
  const openFirst = initializeDatabase(
    databaseName,
    () => {},
    async () => {
      const db = new Dexie(databaseName);
      connections.push(db);
      db.version(2).stores(schema);
      await db.open();
      await db.table("records").put({ id: "written-after-reset", content: 42 });
    },
  );
  const second = local(databaseName);
  await Promise.all([openFirst, second.open()]);
  expect(deleting).toHaveBeenCalledTimes(1);
  expect(await second.records.get("written-after-reset")).toMatchObject({
    content: 42,
  });
});

test("deletion failure rejects without creation and a later retry succeeds", async () => {
  const databaseName = name();
  await fixture(databaseName);
  const failure = new DOMException("Deletion failed", "UnknownError");
  const request = { error: failure } as IDBOpenDBRequest;
  const deleting = jest
    .spyOn(indexedDB, "deleteDatabase")
    .mockImplementationOnce(() => {
      queueMicrotask(() => request.onerror?.call(request, new Event("error")));
      return request;
    });
  const db = local(databaseName);
  await expect(db.open()).rejects.toMatchObject({
    name: failure.name,
    message: expect.stringContaining(failure.message),
  });
  expect(await inspectDatabase(databaseName)).toMatchObject({
    nativeVersion: 10,
  });
  await db.open();
  expect(deleting).toHaveBeenCalledTimes(2);
  expect(db.backendDB().version).toBe(20);
});

test("creation failure after deletion leaves absence and retry creates normally", async () => {
  const databaseName = name();
  await fixture(databaseName);
  const failure = new Error("creation failed");
  const deleting = jest.spyOn(indexedDB, "deleteDatabase");
  const db = local(databaseName);
  jest.spyOn(Dexie.prototype, "open").mockRejectedValueOnce(failure);
  await expect(db.open()).rejects.toBe(failure);
  expect(await inspectDatabase(databaseName)).toEqual({ present: false });
  await db.open();
  expect(deleting).toHaveBeenCalledTimes(1);
});

test("inspection operational errors never reset or migrate", async () => {
  const databaseName = name();
  await fixture(databaseName);
  const failure = new DOMException("permission denied", "SecurityError");
  jest.spyOn(indexedDB, "open").mockImplementationOnce(() => {
    throw failure;
  });
  const deleting = jest.spyOn(indexedDB, "deleteDatabase");
  const migrate = jest.spyOn(migration, "migrateDatabase");
  await expect(local(databaseName).open()).rejects.toBe(failure);
  expect(deleting).not.toHaveBeenCalled();
  expect(migrate).not.toHaveBeenCalled();
});

test("cancellation after v1 inspection prevents deletion", async () => {
  const databaseName = name();
  await fixture(databaseName);
  const before = await snapshot(databaseName);
  const db = local(databaseName);
  const inspect = inspection.inspectDatabase;
  jest
    .spyOn(inspection, "inspectDatabase")
    .mockImplementationOnce(async (...args) => {
      const metadata = await inspect(...args);
      db.close();
      return metadata;
    });
  const deleting = jest.spyOn(indexedDB, "deleteDatabase");
  await expect(db.open()).rejects.toMatchObject({
    name: "DatabaseClosedError",
  });
  expect(deleting).not.toHaveBeenCalled();
  expect(await snapshot(databaseName)).toEqual(before);
});

test("cancellation when migration completes prevents application opening", async () => {
  const databaseName = name();
  await fixture(databaseName, 2);
  let cancelled = false;
  jest.spyOn(migration, "migrateDatabase").mockImplementation(async () => {
    cancelled = true;
  });
  const open = jest.fn<() => Promise<void>>();
  await expect(
    initializeDatabase(
      databaseName,
      () => {
        if (cancelled) throw new Dexie.DatabaseClosedError("cancelled");
      },
      open,
      3,
    ),
  ).rejects.toMatchObject({ name: "DatabaseClosedError" });
  expect(open).not.toHaveBeenCalled();
});

test("limitation: a noncooperating schema upgrade between inspection and delete is unconditionally deleted", async () => {
  const databaseName = name();
  await fixture(databaseName);
  const originalDelete = indexedDB.deleteDatabase.bind(indexedDB);
  const deleted = deferred();
  jest.spyOn(indexedDB, "deleteDatabase").mockImplementationOnce((value) => {
    // Queue an external upgrade first, after the inspection connection closed.
    const upgrade = indexedDB.open(value, 30);
    upgrade.onupgradeneeded = () =>
      upgrade.result.createObjectStore("external");
    upgrade.onsuccess = () => {
      upgrade.result.close();
      deleted.resolve();
    };
    return originalDelete(value);
  });
  const db = local(databaseName);
  await db.open();
  await deleted.promise;
  expect(db.backendDB().version).toBe(20);
  expect(db.tables.map((table) => table.name)).not.toContain("external");
});
