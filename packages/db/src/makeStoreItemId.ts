import type { StoreItemScope } from "@m2c2kit/core";

export function makeStoreItemId(key: string, scope: StoreItemScope): string {
  return [
    scope.scope,
    scope.study_uuid ?? "",
    scope.activity_publish_uuid ?? "",
    key,
  ].join(":");
}
