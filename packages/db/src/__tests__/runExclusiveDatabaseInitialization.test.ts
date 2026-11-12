import { afterEach, describe, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { LocalDatabase } from "../index";
import { localDatabaseSchemaV2 } from "../localDatabaseSchema";
import { runExclusiveDatabaseInitialization } from "../runExclusiveDatabaseInitialization";

interface LockRequest {
  name: string;
  options: { mode: "exclusive" };
}

const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  "navigator",
);

const databasesToDelete: string[] = [];

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}

function makeDatabaseName() {
  return `m2c2db-test-${crypto.randomUUID()}`;
}

function setNavigator(value: unknown) {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value,
  });
}

afterEach(async () => {
  jest.restoreAllMocks();

  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
  } else {
    delete (globalThis as { navigator?: unknown }).navigator;
  }

  const databaseNames = databasesToDelete.splice(0);
  await Promise.all(
    databaseNames.map((databaseName) => Dexie.delete(databaseName)),
  );
});

describe("runExclusiveDatabaseInitialization", () => {
  test("runs callback directly when Web Locks are unavailable", async () => {
    setNavigator({});

    await expect(
      runExclusiveDatabaseInitialization("m2c2db-test", async () => "done"),
    ).resolves.toBe("done");
  });

  test("uses an exclusive per-database Web Lock when available", async () => {
    const requests: LockRequest[] = [];

    setNavigator({
      locks: {
        request: async <T>(
          name: string,
          options: { mode: "exclusive" },
          callback: () => Promise<T> | T,
        ) => {
          requests.push({ name, options });
          return callback();
        },
      },
    });

    await expect(
      runExclusiveDatabaseInitialization("m2c2db-test", async () => "done"),
    ).resolves.toBe("done");

    expect(requests).toEqual([
      {
        name: "m2c2kit:m2c2db-test:initialization",
        options: { mode: "exclusive" },
      },
    ]);
  });
});

describe("LocalDatabase initialization coordination", () => {
  test.each(["absent", "current", "unsupported"])(
    "inspects and opens %s storage inside the exclusive initialization lock without deletion",
    async (storage) => {
      const databaseName = makeDatabaseName();
      databasesToDelete.push(databaseName);
      if (storage !== "absent") {
        const fixture = new Dexie(databaseName);
        if (storage === "current") {
          fixture.version(2).stores(localDatabaseSchemaV2);
        } else {
          fixture
            .version(3)
            .stores({ keyValueStore: "key,timestamp,activity_publish_uuid" });
        }
        await fixture.open();
        fixture.close();
      }
      let lockHeld = false;
      const originalOpen = indexedDB.open.bind(indexedDB);
      const deleting = jest.spyOn(indexedDB, "deleteDatabase");
      const opening = jest
        .spyOn(indexedDB, "open")
        .mockImplementation((name, version) => {
          expect(lockHeld).toBe(true);
          return version === undefined
            ? originalOpen(name)
            : originalOpen(name, version);
        });
      const requests: LockRequest[] = [];
      setNavigator({
        locks: {
          request: async <T>(
            name: string,
            options: { mode: "exclusive" },
            callback: () => Promise<T> | T,
          ) => {
            requests.push({ name, options });
            lockHeld = true;
            try {
              return await callback();
            } finally {
              lockHeld = false;
            }
          },
        },
      });
      const db = new LocalDatabase({ databaseName });
      db.on("ready", () => {
        expect(lockHeld).toBe(true);
      });
      try {
        if (storage === "unsupported") {
          await expect(db.open()).rejects.toMatchObject({
            name: "VersionError",
          });
          expect(db.isOpen()).toBe(false);
        } else {
          await expect(db.open()).resolves.toBe(db);
          expect(db.isOpen()).toBe(true);
        }
        expect(requests).toEqual([
          {
            name: `m2c2kit:${databaseName}:initialization`,
            options: { mode: "exclusive" },
          },
        ]);
        expect(opening).toHaveBeenCalled();
        expect(deleting).not.toHaveBeenCalled();
      } finally {
        db.close();
      }
    },
  );
});
