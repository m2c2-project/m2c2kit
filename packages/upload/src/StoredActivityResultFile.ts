/**
 * Source-record-owned activity-result file persisted by the upload package.
 *
 * The explicit metadata is kept alongside the browser File so durable rows can
 * be validated and diagnosed without relying on non-enumerable File fields.
 */
export interface StoredActivityResultFile {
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
