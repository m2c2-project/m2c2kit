import Dexie from "dexie";
import type { KeyValueStoreRecord } from "./KeyValueStoreRecord";
import type { IKeyValueStoreTable } from "./IKeyValueStoreTable";
import { makeStoreItemId } from "./makeStoreItemId";

function normalizeDuplicatedActivityId(activityToken: string): string {
  if (activityToken.length % 2 !== 0) {
    return activityToken;
  }

  const midpoint = activityToken.length / 2;
  const firstHalf = activityToken.slice(0, midpoint);
  const secondHalf = activityToken.slice(midpoint);

  return firstHalf === secondHalf ? firstHalf : activityToken;
}

function migrateActivityScopedKeyValueRecord(
  record: IKeyValueStoreTable,
): KeyValueStoreRecord {
  const parts = record.key.split(":");
  const publishIndex = parts.lastIndexOf(record.activity_publish_uuid);

  let migratedKey = record.key;
  let studyUuid: string | null = null;

  if (publishIndex >= 1 && publishIndex < parts.length - 1) {
    const activityToken = parts[publishIndex - 1];
    const userKey = parts.slice(publishIndex + 1).join(":");
    if (publishIndex >= 3) {
      studyUuid = parts[publishIndex - 2];
    }
    migratedKey = [
      ...(studyUuid ? [studyUuid] : []),
      normalizeDuplicatedActivityId(activityToken),
      record.activity_publish_uuid,
      userKey,
    ].join(":");
  }

  const scope = {
    scope: "activity" as const,
    study_uuid: studyUuid,
    activity_publish_uuid: record.activity_publish_uuid,
  };

  return {
    schema_version: 1,
    id: makeStoreItemId(migratedKey, scope),
    key: migratedKey,
    scope: "activity",
    study_id: null,
    study_uuid: studyUuid,
    activity_publish_uuid: record.activity_publish_uuid,
    created_timestamp: record.timestamp,
    updated_timestamp: record.timestamp,
    value: record.value,
  };
}

function migrateGlobalScopedKeyValueRecord(
  record: IKeyValueStoreTable,
): KeyValueStoreRecord {
  const parts = record.key.split(":");
  const globalIndex = parts.lastIndexOf("global");
  let studyUuid: string | null = null;
  let migratedKey = `global:${record.key}`;

  if (globalIndex >= 0 && globalIndex < parts.length - 1) {
    if (globalIndex >= 2) {
      studyUuid = parts[globalIndex - 1];
    }
    migratedKey = [
      ...(studyUuid ? [studyUuid] : []),
      "global",
      parts.slice(globalIndex + 1).join(":"),
    ].join(":");
  }

  const scope = {
    scope: "global" as const,
    study_uuid: studyUuid,
  };

  return {
    schema_version: 1,
    id: makeStoreItemId(migratedKey, scope),
    key: migratedKey,
    scope: "global",
    study_id: null,
    study_uuid: studyUuid,
    activity_publish_uuid: null,
    created_timestamp: record.timestamp,
    updated_timestamp: record.timestamp,
    value: record.value,
  };
}

function migrateKeyValueStoreRecord(
  record: IKeyValueStoreTable,
): KeyValueStoreRecord {
  if (record.activity_publish_uuid !== "") {
    return migrateActivityScopedKeyValueRecord(record);
  }

  return migrateGlobalScopedKeyValueRecord(record);
}

function getAllFromObjectStore<T>(objectStore: IDBObjectStore): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const request = objectStore.getAll();
    request.onsuccess = () => {
      resolve(request.result as T[]);
    };
    request.onerror = () => {
      reject(request.error);
    };
  });
}

function openIndexedDbDatabase(databaseName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName);
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error);
    };
  });
}

function deleteIndexedDbDatabase(databaseName: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName);
    request.onsuccess = () => {
      resolve();
    };
    request.onerror = () => {
      reject(request.error);
    };
    request.onblocked = () => {
      reject(new Error(`Could not delete blocked database ${databaseName}`));
    };
  });
}

function isLegacyKeyValueStoreDatabase(db: IDBDatabase): boolean {
  if (!db.objectStoreNames.contains("keyValueStore")) {
    return false;
  }

  const transaction = db.transaction(["keyValueStore"], "readonly");
  const keyValueStore = transaction.objectStore("keyValueStore");

  return keyValueStore.keyPath === "key" && !keyValueStore.indexNames.contains("scope");
}

export async function migrateLegacyDatabase(
  databaseName: string,
): Promise<KeyValueStoreRecord[]> {
  if (!(await Dexie.exists(databaseName))) {
    return [];
  }

  const db = await openIndexedDbDatabase(databaseName);
  if (!isLegacyKeyValueStoreDatabase(db)) {
    db.close();
    return [];
  }

  const transaction = db.transaction(["keyValueStore"], "readonly");
  const legacyKeyValueStore = transaction.objectStore("keyValueStore");
  const legacyKeyValueRecords =
    await getAllFromObjectStore<IKeyValueStoreTable>(legacyKeyValueStore);
  db.close();

  await deleteIndexedDbDatabase(databaseName);
  return legacyKeyValueRecords.map(migrateKeyValueStoreRecord);
}
