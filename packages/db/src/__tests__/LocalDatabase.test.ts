import { afterEach, describe, expect, test } from "@jest/globals";
import Dexie from "dexie";
import type { ActivityResultsEvent, StoreItemScope } from "@m2c2kit/core";
import { ActivityType } from "@m2c2kit/core";
import { LocalDatabase } from "../index";
import { makeStoreItemId } from "../makeStoreItemId";
import { localDatabaseSchemaV1 } from "../localDatabaseSchema";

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
  overrides: Partial<ActivityResultsEvent> = {},
): ActivityResultsEvent {
  return {
    type: "ActivityResults",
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
    },
    iso8601Timestamp: "2026-01-02T03:04:05.678Z",
    newData: {
      document_uuid: documentUuid,
      trial_index: 1,
      activity_version: "1.2.3",
      ...(overrides.newData ?? {}),
    },
    newDataSchema: jsonSchema,
    data: {
      document_uuid: documentUuid,
      trial_index: 1,
      activity_version: "1.2.3",
      ...(overrides.data ?? {}),
    },
    dataSchema: jsonSchema,
    dataType: "Trial",
    activityConfiguration: {},
    activityConfigurationSchema: jsonSchema,
    activityMetrics: [{ activity_type: ActivityType.Game, activity_uuid: "activity-uuid-1", iso8601_timestamp: "2026-01-02T03:04:05.678Z" }],
    ...overrides,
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
  const activityScope: StoreItemScope = {
    scope: "activity",
    study_id: "aging-study",
    study_uuid: "study-uuid-1",
    activity_publish_uuid: "activity-1",
  };

  const globalScope: StoreItemScope = {
    scope: "global",
    study_id: "aging-study",
    study_uuid: "study-uuid-1",
  };

  test("instantiates with an isolated database name and current tables", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await db.open();

    expect(db.name).toBe(databaseName);
    expect(db.tables.map((table) => table.name).sort()).toEqual([
      "keyValueStore",
      "records",
    ]);
  });

  test("sets, gets, and deletes items", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    const key = "example-key";
    const id = await db.setItem({
      key,
      value: { value: 42 },
      scope: activityScope,
    });

    expect(id).toBe(makeStoreItemId(key, activityScope));
    expect(await db.getItem<{ value: number }>(key)).toEqual({
      value: 42,
    });
    expect(await db.itemExists(key)).toBe(true);

    await db.deleteItem(key);

    expect(await db.getItem(key)).toBeUndefined();
    expect(await db.itemExists(key)).toBe(false);
  });

  test("returns undefined for a missing key", async () => {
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

  test("saves a lightweight activity result record", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    const event = makeActivityResultsEvent("document-1");

    await expect(db.saveActivityResults(event)).resolves.toBe("document-1");
    await db.records.put(
      {
        id: "diagnostic-1",
        schema_version: 1,
        record_type: "diagnostic",
        created_timestamp: Date.parse("2026-01-02T03:05:00.000Z"),
        content: {
          message: "not an activity result",
        },
      },
      "diagnostic-1",
    );

    await expect(db.getActivityResultsCount()).resolves.toBe(1);
    await expect(db.getAllActivityResults()).resolves.toEqual([
      {
        schema_version: 1,
        id: "document-1",
        record_type: "activity_result",
        created_timestamp: Date.parse("2026-01-02T03:04:05.678Z"),
        context: {
          data_type: "trial",
          document_uuid: "document-1",
          study_uuid: "study-uuid-1",
          session_uuid: "session-uuid-1",
          activity_publish_uuid: "activity-publish-uuid",
        },
        content: {
          new_data: {
            document_uuid: "document-1",
            trial_index: 1,
            activity_version: "1.2.3",
          },
        },
      },
    ]);
  });

  test("upserts duplicate document_uuid values", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await db.saveActivityResults(
      makeActivityResultsEvent("duplicate-document"),
    );
    await db.saveActivityResults(
      makeActivityResultsEvent("duplicate-document", {
        newData: {
          document_uuid: "duplicate-document",
          trial_index: 2,
          activity_version: "1.2.3",
        },
        data: {
          document_uuid: "duplicate-document",
          trial_index: 2,
          activity_version: "1.2.3",
        },
      }),
    );

    await expect(db.getActivityResultsCount()).resolves.toBe(1);
    await expect(db.getAllActivityResults()).resolves.toEqual([
      expect.objectContaining({
        id: "duplicate-document",
        content: {
          new_data: expect.objectContaining({ trial_index: 2 }),
        },
      }),
    ]);
  });

  test("rejects activity results without a string document_uuid", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);

    await expect(
      db.saveActivityResults(
        makeActivityResultsEvent("document-1", {
          newData: {
            document_uuid: undefined,
          },
        }),
      ),
    ).rejects.toThrow(
      "ActivityResultsEvent.newData.document_uuid missing or not a string",
    );
    await expect(db.getActivityResultsCount()).resolves.toBe(0);
  });

  test("migrates v1 key-value rows and deletes v1 activity result rows", async () => {
    const databaseName = makeDatabaseName();
    databasesToDelete.push(databaseName);

    const legacyDb = new Dexie(databaseName);
    legacyDb.version(1).stores(localDatabaseSchemaV1);
    await legacyDb.open();
    await legacyDb.table("activityResults").put({
      document_uuid: "legacy-document",
      timestamp: 1700000000000,
      activity_publish_uuid: "activity-1",
      data: {
        document_uuid: "legacy-document",
      },
    });
    await legacyDb.table("keyValueStore").put({
      timestamp: 1700000001000,
      activity_publish_uuid: "activity-1",
      key: "aging-study:study-uuid-1:color-dotscolor-dots:activity-1:example-key",
      value: "activity-value",
    });
    await legacyDb.table("keyValueStore").put({
      timestamp: 1700000002000,
      activity_publish_uuid: "",
      key: "preferred-locale",
      value: "en-US",
    });
    legacyDb.close();

    const db = new LocalDatabase({ databaseName });
    databasesToClose.push(db);
    await db.open();

    const migratedActivityKey =
      "study-uuid-1:color-dots:activity-1:example-key";
    const migratedGlobalKey = "global:preferred-locale";

    await expect(db.getActivityResultsCount()).resolves.toBe(0);
    await expect(db.getItem<string>(migratedActivityKey)).resolves.toBe(
      "activity-value",
    );
    await expect(db.getItem<string>(migratedGlobalKey)).resolves.toBe("en-US");
    await expect(db.itemKeysByScope(activityScope)).resolves.toEqual([
      migratedActivityKey,
    ]);
    await expect(
      db.itemKeysByScope({ scope: "global", study_uuid: null }),
    ).resolves.toEqual([migratedGlobalKey]);
  });
});
