import type { ActivityResultsEvent } from "@m2c2kit/core";

export interface ActivityResultRecord {
  schema_version: 1;
  id: string;
  document_uuid?: string;
  data_type: ActivityResultsEvent["dataType"];
  created_timestamp: number;
  iso8601_timestamp: string;

  study_id?: string | null;
  study_uuid?: string | null;
  session_uuid?: string;
  activity_uuid?: string;
  activity_id?: string;
  activity_publish_uuid?: string;
  activity_version?: string;

  target_type: ActivityResultsEvent["target"]["type"];
  target_name?: string;

  new_data: ActivityResultsEvent["newData"];
  new_data_schema: ActivityResultsEvent["newDataSchema"];
  data: ActivityResultsEvent["data"];
  data_schema: ActivityResultsEvent["dataSchema"];
  activity_configuration: ActivityResultsEvent["activityConfiguration"];
  activity_configuration_schema:
    ActivityResultsEvent["activityConfigurationSchema"];
  activity_metrics?: ActivityResultsEvent["activityMetrics"];
}
