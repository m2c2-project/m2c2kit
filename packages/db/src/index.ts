import Dexie from "dexie";
import type { ActivityResultsEvent, IDataStore } from "@m2c2kit/core";
import { M2Error } from "@m2c2kit/core";
import { IActivityResultsTable } from "./IActivityResultsTable";
import { IKeyValueStoreTable } from "./IKeyValueStoreTable";
import { LOCAL_DATABASE_NAME, localDatabaseSchemaV1 } from "./schema";

export interface LocalDatabaseOptions {
  databaseName?: string;
}

export class LocalDatabase extends Dexie implements IDataStore {
  // Declare implicit table properties.
  // (just to inform Typescript. Instantiated by Dexie in stores() method)
  // string = type of the primary key (document_uuid) in activity results table
  activityResults!: Dexie.Table<IActivityResultsTable, string>;
  // string = type of primary key (key) in key-value store table
  keyValueStore!: Dexie.Table<IKeyValueStoreTable, string>;

  constructor(options: LocalDatabaseOptions = {}) {
    super(options.databaseName ?? LOCAL_DATABASE_NAME);
    this.version(1).stores(localDatabaseSchemaV1);
  }

  saveActivityResults(ev: ActivityResultsEvent) {
    const document_uuid = ev.newData["document_uuid"];
    if (typeof document_uuid !== "string") {
      throw new M2Error(
        "ActivityResultsEvents.newData is missing the document_uuid property",
      );
    }
    return this.activityResults.add({
      document_uuid: document_uuid,
      timestamp: Date.parse(ev.iso8601Timestamp),
      activity_publish_uuid: ev.target.publishUuid,
      data: ev.newData,
    });
  }

  getActivityResultsCount() {
    return this.activityResults.count();
  }

  getAllActivityResults() {
    return this.activityResults.toArray();
  }

  setItem(
    key: string,
    value: string | number | boolean | object | undefined | null,
    activityPublishUuid: string,
  ) {
    const tableValue: IKeyValueStoreTable = {
      timestamp: Date.parse(new Date().toISOString()),
      activity_publish_uuid: activityPublishUuid,
      key: key,
      value: value,
    };

    return this.keyValueStore.put(tableValue, key);
  }

  getItem<T>(key: string) {
    return this.keyValueStore.get(key).then((kv) => {
      return <T>kv?.value;
    });
  }

  deleteItem(key: string) {
    return this.keyValueStore.delete(key);
  }

  clearItemsByActivityPublishUuid(activityPublishUuid: string) {
    return this.keyValueStore
      .filter((kv) => kv.activity_publish_uuid === activityPublishUuid)
      .toArray()
      .then((items) =>
        this.keyValueStore.bulkDelete(items.map((item) => item.key)),
      );
  }

  itemsKeysByActivityPublishUuid(activityPublishUuid: string) {
    return this.keyValueStore
      .filter((kv) => kv.activity_publish_uuid === activityPublishUuid)
      .toArray()
      .then((items) => items.map((item) => item.key));
  }

  itemExists(key: string) {
    return this.keyValueStore.get(key).then((kv) => kv !== undefined);
  }
}
