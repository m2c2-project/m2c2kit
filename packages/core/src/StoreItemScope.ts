export interface StoreItemScope {
  scope: "activity" | "global";
  study_id?: string | null;
  study_uuid?: string | null;
  activity_publish_uuid?: string | null;
}
