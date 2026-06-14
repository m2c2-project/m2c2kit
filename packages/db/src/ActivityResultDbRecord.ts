import type { ActivityKeyValueData } from "@m2c2kit/core";
import type { DbRecord } from "./DbRecord";

export type PersistedActivityDataType = "trial" | "scoring" | "survey";

export interface ActivityResultContent {
  new_data: ActivityKeyValueData;
}

export interface ActivityResultContext {
  data_type: PersistedActivityDataType;
  document_uuid: string;
  study_uuid: string | null;
  session_uuid: string;
  activity_publish_uuid: string;
}

export type ActivityResultDbRecord = DbRecord<
  ActivityResultContent,
  ActivityResultContext
>;
