import { Dexie, type PromiseExtended } from "dexie";
import type {
  IKeyValueStore,
  ResolvedKeyValueStoreScope,
  SetStoreItemOptions,
  StoreValue,
} from "@m2c2kit/core";
import type { DbRecord } from "./DbRecord";
import type { KeyValueStoreRecord } from "./KeyValueStoreRecord";
import type { LocalDatabaseOptions } from "./LocalDatabaseOptions";
import {
  LOCAL_DATABASE_NAME,
  LOCAL_DATABASE_VERSION,
  localDatabaseSchemaV2,
} from "./localDatabaseSchema";
import { initializeDatabase } from "./initializeDatabase";
import { makeStoreItemId } from "./makeStoreItemId";

/**
 * Structural row type for the generic recordFiles table.
 *
 * Upload owns the activity-result meaning of these fields; this local shape
 * keeps the concrete database compatible with typed consumers without adding a
 * package dependency from db to upload.
 */
interface RecordFileTableRow {
  schema_version: 1;
  id: string;
  record_id: string;
  created_timestamp: number;
  filename: string;
  content_type: string;
  size_bytes: number;
  last_modified_timestamp: number;
  data: File;
}

export class LocalDatabase extends Dexie implements IKeyValueStore {
  records!: Dexie.Table<DbRecord<unknown, unknown>, string>;
  keyValueStore!: Dexie.Table<KeyValueStoreRecord, string>;
  durableQueue!: Dexie.Table<unknown, string>;
  recordFiles!: Dexie.Table<RecordFileTableRow, string>;
  private readiness?: {
    promise: Promise<void>;
    cancel: (options?: Parameters<Dexie["close"]>[0]) => void;
  };
  // A cancelled attempt must finish touching Dexie's connection state before
  // another attempt opens it. Its public callers are rejected immediately.
  private initializationTask: Promise<void> = Promise.resolve();

  constructor(options: LocalDatabaseOptions = {}) {
    super(options.databaseName ?? LOCAL_DATABASE_NAME);
    this.version(LOCAL_DATABASE_VERSION).stores(localDatabaseSchemaV2);
  }

  override open(): PromiseExtended<this> {
    return Dexie.Promise.resolve(this.ensureReady()).then(() => this);
  }

  override close(options?: Parameters<Dexie["close"]>[0]): void {
    const readiness = this.readiness;
    this.readiness = undefined;
    readiness?.cancel(options);
    super.close(options);
  }

  private ensureReady(): Promise<void> {
    if (this.readiness) {
      return this.readiness.promise;
    }
    if (this.isOpen()) {
      return Promise.resolve();
    }

    let cancelled = false;
    let closeOptions: Parameters<Dexie["close"]>[0];
    let resolve!: () => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<void>((onResolve, onReject) => {
      resolve = onResolve;
      reject = onReject;
    });
    const readiness = {
      promise,
      cancel: (options?: Parameters<Dexie["close"]>[0]) => {
        cancelled = true;
        closeOptions = options;
        reject(
          new Dexie.DatabaseClosedError("Database initialization was closed"),
        );
      },
    };
    this.readiness = readiness;
    const assertActive = () => {
      if (cancelled) {
        throw new Dexie.DatabaseClosedError(
          "Database initialization was closed",
        );
      }
    };
    const clear = () => {
      if (this.readiness === readiness) {
        this.readiness = undefined;
      }
    };
    this.initializationTask = this.initializationTask
      .then(() =>
        this.prepareDatabase(assertActive, () => {
          if (cancelled) {
            // Dexie resets its open canceller only after isBeingOpened clears.
            // This runs before the next serialized attempt can touch Dexie.
            super.close(closeOptions);
          }
        }),
      )
      .then(
        () => {
          clear();
          resolve();
        },
        (error: unknown) => {
          clear();
          reject(error);
        },
      );
    return promise;
  }

  private async prepareDatabase(
    assertActive: () => void,
    finishOpen: () => void,
  ): Promise<void> {
    assertActive();
    await initializeDatabase(this.name, assertActive, async () => {
      if (!this.isOpen()) {
        try {
          await super.open();
        } finally {
          finishOpen();
        }
      }
    });
    assertActive();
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
    return (
      (await this.keyValueStore.where("key").equals(key).first()) !== undefined
    );
  }
}

export type { DbRecord } from "./DbRecord";
export type { KeyValueStoreRecord } from "./KeyValueStoreRecord";
export type { LocalDatabaseOptions } from "./LocalDatabaseOptions";
export {
  LOCAL_DATABASE_NAME,
  LOCAL_DATABASE_VERSION,
  localDatabaseSchemaV2,
} from "./localDatabaseSchema";
