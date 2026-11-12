/**
 * Keys with a scope of `activity` are accessible only within the current
 * activity. Keys with a scope of `global` are shared across activities within
 * the same study.
 *
 * @remarks Activities are identified by `publishUuid`. Studies are identified
 * by `studyUuid`. If `studyUuid` is `null`, activity-scoped keys are shared by
 * activities with the same `publishUuid`, and global-scoped keys are shared by
 * all activities with no study UUID.
 */
export type KeyValueStoreScope = "activity" | "global";
