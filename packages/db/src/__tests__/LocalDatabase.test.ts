import { afterEach, describe, expect, test } from "@jest/globals";
import Dexie from "dexie";
import type { ActivityResultsEvent } from "@m2c2kit/core";
import { LocalDatabase } from "../index";

const jsonSchema = {
  type: "object",
};

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}

function makeDatabaseName() {
  return `m2c2db-test-${crypto.randomUUID()}`;
}

function makeActivityResultsEvent(
  documentUuid: string,
): ActivityResultsEvent {
  return {
    type: "ActivityResults",
    target: {
      publishUuid: "activity-publish-uuid",
    },
    iso8601Timestamp: "2026-01-02T03:04:05.678Z",
    newData: {
      document_uuid: documentUuid,
      trial_index: 1,
    },
    newDataSchema: jsonSchema,
    data: {
      document_uuid: documentUuid,
      trial_index: 1,
    },
    dataSchema: jsonSchema,
    dataType: "Trial",
    activityConfiguration: {},
    activityConfigurationSchema: jsonSchema,
  } as unknown as ActivityResultsEvent;
}

const databasesToDelete: string[] = [];
const databasesToClose: LocalDatabase[] = [];

afterEach(async () => {
  databasesToClose.splice(0).forEach((database) => database.close());
  await Promise.all(
    databasesToDelete.splice(0).map(async (databaseName) => {
      await Dexie.delete(databaseName);
    }),
  );
});

describe("LocalDatabase", () => {
  test("instantiates with an isolated database name and current tables", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await db.open();

    expect(db.name).toBe(databaseName);
    expect(db.tables.map((table) => table.name).sort()).toEqual([
      "activityResults",
      "keyValueStore",
    ]);

  });

  test("sets, gets, and deletes items", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await db.setItem("example-key", { value: 42 }, "activity-1");
    expect(await db.getItem<{ value: number }>("example-key")).toEqual({
      value: 42,
    });
    expect(await db.itemExists("example-key")).toBe(true);

    await db.deleteItem("example-key");

    expect(await db.getItem("example-key")).toBeUndefined();
    expect(await db.itemExists("example-key")).toBe(false);

  });

  test("returns undefined for a missing key", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await expect(db.getItem("missing-key")).resolves.toBeUndefined();
  });

  test("saves an activity result event", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const event = makeActivityResultsEvent("document-1");

    await expect(db.saveActivityResults(event)).resolves.toBe("document-1");
    await expect(db.getActivityResultsCount()).resolves.toBe(1);
    await expect(db.getAllActivityResults()).resolves.toEqual([
      {
        document_uuid: "document-1",
        timestamp: Date.parse("2026-01-02T03:04:05.678Z"),
        activity_publish_uuid: "activity-publish-uuid",
        data: {
          document_uuid: "document-1",
          trial_index: 1,
        },
      },
    ]);
  });

  test("rejects duplicate document_uuid values", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const event = makeActivityResultsEvent("duplicate-document");

    await db.saveActivityResults(event);

    await expect(db.saveActivityResults(event)).rejects.toMatchObject({
      name: "ConstraintError",
    });
  });
});
