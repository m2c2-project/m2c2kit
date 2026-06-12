import type { StoreValue } from "@m2c2kit/core";

export interface KeyValueStoreRecord {
  schema_version: 1;
  id: string;
  key: string;
  scope: "activity" | "global";
  study_id?: string | null;
  study_uuid?: string | null;
  activity_publish_uuid?: string | null;
  created_timestamp: number;
  updated_timestamp: number;
  value: StoreValue;
}
