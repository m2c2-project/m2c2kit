export const LOCAL_DATABASE_NAME = "m2c2db";

// Frozen first-release schema. Future store, primary-key, or index changes must
// use a higher version and an explicit preservation/migration policy. Earlier
// version-2 development layouts are preserved and rejected. Application startup
// resets v1 under a Web Lock; future older released schemas dispatch migration.
export const LOCAL_DATABASE_VERSION = 2;

export const localDatabaseSchemaV2 = Object.freeze({
  records: "id,record_type,created_timestamp",
  keyValueStore: "id,key,scope",
  // Queue row semantics are intentionally owned by companion packages such as
  // @m2c2kit/upload; @m2c2kit/db only owns table names, indexes, database
  // lifecycle, and export support.
  durableQueue:
    "id,status,[status+available_after_timestamp]," +
    "[status+lock_expires_timestamp]," +
    "[status+queue_group+queue_key+available_after_timestamp]," +
    "source_record_id",
  recordFiles: "id,record_id,created_timestamp,&[record_id+filename]",
} as const);
