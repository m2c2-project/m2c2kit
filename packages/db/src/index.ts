import Dexie from "dexie";
import type {
  ActivityResultsEvent,
  IActivityResultsStore,
  IKeyValueStore,
  SetStoreItemOptions,
  StoreItemScope,
  StoreValue,
} from "@m2c2kit/core";
import type { ActivityResultRecord } from "./ActivityResultRecord";
import type { KeyValueStoreRecord } from "./KeyValueStoreRecord";
import type { LocalDatabaseOptions } from "./LocalDatabaseOptions";
import {
  LOCAL_DATABASE_NAME,
  localDatabaseSchemaV1,
  localDatabaseSchemaV2,
} from "./localDatabaseSchema";
import { makeActivityResultRecord } from "./makeActivityResultRecord";
import { makeStoreItemId } from "./makeStoreItemId";

export class LocalDatabase
  extends Dexie
  implements IKeyValueStore, IActivityResultsStore
{
  activityResults!: Dexie.Table<ActivityResultRecord, string>;
  keyValueStore!: Dexie.Table<KeyValueStoreRecord, string>;

  constructor(options: LocalDatabaseOptions = {}) {
    super(options.databaseName ?? LOCAL_DATABASE_NAME);
    this.version(1).stores(localDatabaseSchemaV2);
  }

  async saveActivityResult(event: ActivityResultsEvent): Promise<string> {
    const record = makeActivityResultRecord(event);
    await this.activityResults.put(record, record.id);
    return record.id;
  }

  /** @deprecated Use saveActivityResult. */
  async saveActivityResults(event: ActivityResultsEvent): Promise<string> {
    return this.saveActivityResult(event);
  }

  async getActivityResultsCount(): Promise<number> {
    return this.activityResults.count();
  }

  async getAllActivityResults(): Promise<ActivityResultRecord[]> {
    return this.activityResults.toArray();
  }

  async setItem(options: SetStoreItemOptions): Promise<string> {
    const now = Date.now();
    const id = makeStoreItemId(options.key, options.scope);
    const existing = await this.keyValueStore.get(id);

    const record: KeyValueStoreRecord = {
      schema_version: 1,
      id,
      key: options.key,
      scope: options.scope.scope,
      study_id: options.scope.study_id ?? null,
      study_uuid: options.scope.study_uuid ?? null,
      activity_publish_uuid: options.scope.activity_publish_uuid ?? null,
      created_timestamp: existing?.created_timestamp ?? now,
      updated_timestamp: now,
      value: options.value,
    };

    await this.keyValueStore.put(record, id);
    return id;
  }

  async getItem<T extends StoreValue>(key: string): Promise<T | undefined> {
    const record = await this.keyValueStore.get(key);
    return record?.value as T | undefined;
  }

  async deleteItem(key: string): Promise<void> {
    await this.keyValueStore.delete(key);
  }

  async clearItemsByScope(scope: StoreItemScope): Promise<void> {
    const records = await this.keyValueStore
      .where("scope")
      .equals(scope.scope)
      .and(
        (record) =>
          (record.study_uuid ?? null) === (scope.study_uuid ?? null) &&
          (record.activity_publish_uuid ?? null) ===
            (scope.activity_publish_uuid ?? null),
      )
      .toArray();

    await this.keyValueStore.bulkDelete(records.map((record) => record.id));
  }

  async itemKeysByScope(scope: StoreItemScope): Promise<string[]> {
    const records = await this.keyValueStore
      .where("scope")
      .equals(scope.scope)
      .and(
        (record) =>
          (record.study_uuid ?? null) === (scope.study_uuid ?? null) &&
          (record.activity_publish_uuid ?? null) ===
            (scope.activity_publish_uuid ?? null),
      )
      .toArray();

    return records.map((record) => record.key);
  }

  /** @deprecated Use clearItemsByScope. */
  async clearItemsByActivityPublishUuid(
    activityPublishUuid: string,
  ): Promise<void> {
    return this.clearItemsByScope({
      scope: "activity",
      activity_publish_uuid: activityPublishUuid,
    });
  }

  /** @deprecated Use itemKeysByScope. */
  async itemsKeysByActivityPublishUuid(
    activityPublishUuid: string,
  ): Promise<string[]> {
    return this.itemKeysByScope({
      scope: "activity",
      activity_publish_uuid: activityPublishUuid,
    });
  }

  async itemExists(key: string): Promise<boolean> {
    return (await this.keyValueStore.get(key)) !== undefined;
  }
}

export type { ActivityResultRecord } from "./ActivityResultRecord";
export type { KeyValueStoreRecord } from "./KeyValueStoreRecord";
export type { LocalDatabaseOptions } from "./LocalDatabaseOptions";
export {
  LOCAL_DATABASE_NAME,
  localDatabaseSchemaV1,
  localDatabaseSchemaV2,
} from "./localDatabaseSchema";
