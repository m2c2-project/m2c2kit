import Dexie, { type PromiseExtended } from "dexie";
import type {
  ActivityResultsEvent,
  IActivityResultsStore,
  IKeyValueStore,
  ResolvedKeyValueStoreScope,
  SetStoreItemOptions,
  StoreValue,
} from "@m2c2kit/core";
import type { ActivityResultDbRecord } from "./ActivityResultDbRecord";
import type { DbRecord } from "./DbRecord";
import type { KeyValueStoreRecord } from "./KeyValueStoreRecord";
import type { LocalDatabaseOptions } from "./LocalDatabaseOptions";
import {
  LOCAL_DATABASE_NAME,
  localDatabaseSchemaV2,
} from "./localDatabaseSchema";
import { makeActivityResultRecord } from "./makeActivityResultRecord";
import { makeStoreItemId } from "./makeStoreItemId";
import { migrateLegacyDatabase } from "./migrateV1ToV2";

export class LocalDatabase
  extends Dexie
  implements IKeyValueStore, IActivityResultsStore
{
  records!: Dexie.Table<DbRecord<unknown, unknown>, string>;
  keyValueStore!: Dexie.Table<KeyValueStoreRecord, string>;
  private readyPromise?: Promise<void>;

  constructor(options: LocalDatabaseOptions = {}) {
    super(options.databaseName ?? LOCAL_DATABASE_NAME);
    this.version(1).stores(localDatabaseSchemaV2);
  }

  override open(): PromiseExtended<this> {
    return Dexie.Promise.resolve(this.ensureReady()).then(() => this);
  }

  private ensureReady(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = this.prepareDatabase();
    }
    return this.readyPromise;
  }

  private async prepareDatabase(): Promise<void> {
    const migratedKeyValueRecords = await migrateLegacyDatabase(this.name);
    if (!this.isOpen()) {
      await super.open();
    }
    if (migratedKeyValueRecords.length > 0) {
      await this.keyValueStore.bulkPut(migratedKeyValueRecords);
    }
  }

  async saveActivityResults(event: ActivityResultsEvent): Promise<string> {
    await this.ensureReady();
    const record = makeActivityResultRecord(event);
    await this.records.put(record, record.id);
    return record.id;
  }

  async getActivityResultsCount(): Promise<number> {
    await this.ensureReady();
    return this.records.where("record_type").equals("activity_result").count();
  }

  async getAllActivityResults(): Promise<ActivityResultDbRecord[]> {
    await this.ensureReady();
    const records = await this.records
      .where("record_type")
      .equals("activity_result")
      .toArray();
    return records as ActivityResultDbRecord[];
  }

  async setItem(options: SetStoreItemOptions): Promise<void> {
    await this.ensureReady();
    const now = Date.now();
    const id = makeStoreItemId(options.key);
    const existing = await this.keyValueStore
      .where("key")
      .equals(options.key)
      .first();

    const record: KeyValueStoreRecord = {
      schema_version: 1,
      id,
      key: options.key,
      scope: options.scope.scope,
      study_uuid: options.scope.study_uuid ?? null,
      activity_publish_uuid: options.scope.activity_publish_uuid ?? null,
      created_timestamp: existing?.created_timestamp ?? now,
      updated_timestamp: now,
      value: options.value,
    };

    if (existing && existing.id !== id) {
      await this.keyValueStore.delete(existing.id);
    }
    await this.keyValueStore.put(record, id);
  }

  async getItem<T extends StoreValue>(key: string): Promise<T | undefined> {
    await this.ensureReady();
    const record = await this.keyValueStore.where("key").equals(key).first();
    return record?.value as T | undefined;
  }

  async deleteItem(key: string): Promise<void> {
    await this.ensureReady();
    const record = await this.keyValueStore.where("key").equals(key).first();
    if (record) {
      await this.keyValueStore.delete(record.id);
    }
  }

  async clearItemsByScope(scope: ResolvedKeyValueStoreScope): Promise<void> {
    await this.ensureReady();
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

  async itemKeysByScope(scope: ResolvedKeyValueStoreScope): Promise<string[]> {
    await this.ensureReady();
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
    await this.ensureReady();
    return (await this.keyValueStore.where("key").equals(key).first()) !==
      undefined;
  }
}

export type {
  ActivityResultContent,
  ActivityResultContext,
  ActivityResultDbRecord,
  PersistedActivityDataType,
} from "./ActivityResultDbRecord";
export type { DbRecord } from "./DbRecord";
export type { KeyValueStoreRecord } from "./KeyValueStoreRecord";
export type { LocalDatabaseOptions } from "./LocalDatabaseOptions";
export {
  LOCAL_DATABASE_NAME,
  localDatabaseSchemaV1,
  localDatabaseSchemaV2,
} from "./localDatabaseSchema";
