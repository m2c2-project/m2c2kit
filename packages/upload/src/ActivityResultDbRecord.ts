import type { ActivityKeyValueData } from "@m2c2kit/core";
import type { DbRecord } from "@m2c2kit/db";

export interface ActivityResultFileManifestEntry {
  file_uuid: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  last_modified_timestamp: number;
}
export interface ActivityResultContext extends Record<string, unknown> {
  files?: ActivityResultFileManifestEntry[];
}
export type ActivityResultDbRecord = DbRecord<
  ActivityKeyValueData,
  ActivityResultContext
>;
