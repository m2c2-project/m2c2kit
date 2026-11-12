import { KeyValueStoreScope } from "./KeyValueStoreScope";

/**
 * Fully resolved key-value store scope metadata passed to persistence providers.
 *
 * `KeyValueStoreScope` is the public caller choice (`activity` or
 * `global`). `ResolvedKeyValueStoreScope` is the internal form after a
 * `Game` adds study and activity identifiers needed for storage, lookup, and
 * clearing operations.
 */
export interface ResolvedKeyValueStoreScope {
  scope: KeyValueStoreScope;
  study_uuid?: string | null;
  activity_publish_uuid?: string | null;
}
