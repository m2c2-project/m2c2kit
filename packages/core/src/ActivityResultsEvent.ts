import { ActivityEvent } from "./ActivityEvent";
import { ActivityKeyValueData } from "./ActivityKeyValueData";
import { ActivityResultFile } from "./ActivityResultFile";
import { ActivityResults } from "./ActivityResults";
import { JsonSchema } from "./JsonSchema";

/**
 * Dispatched when new data is created by an activity.
 *
 * @remarks `newData` and `newFiles` contain only the data and files associated
 * with the result that dispatched this event. ActivityResultsEvent inherits
 * cumulative `data` and `files` from ActivityResults, which contain all
 * result data and files up to this point.
 */
export interface ActivityResultsEvent extends ActivityEvent, ActivityResults {
  /** Stable identity of this new result. Matches newData.document_uuid in JSON. */
  documentUuid: string;
  /** New data created by the activity, which dispatched this event */
  newData: ActivityKeyValueData;
  /** New files created by the activity, which dispatched this event. */
  newFiles: ReadonlyArray<ActivityResultFile>;
  /** JSON schema describing the new data */
  newDataSchema: JsonSchema;
  // the following are inherited from ActivityResults:
  // data: ActivityKeyValueData;
  // files: ReadonlyArray<ActivityResultFile>;
  // dataSchema: JsonSchema;
  // activityConfiguration: unknown;
  // activityConfigurationSchema: JsonSchema;
  // activityMetrics?: Array<ActivityMetric>;
  /** ISO 8601 timestamp of the event. Specifically, value of "new Date().toISOString()" executed on the device when the ActivityResultsEvent occurred. */
  iso8601Timestamp: string;
}
