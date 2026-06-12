export const LOCAL_DATABASE_NAME = "m2c2db";

export const localDatabaseSchemaV1 = {
  activityResults: "document_uuid,timestamp,activity_publish_uuid",
  keyValueStore: "key,timestamp,activity_publish_uuid",
} as const;
