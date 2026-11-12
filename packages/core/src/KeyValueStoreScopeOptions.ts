import { KeyValueStoreScope } from "./KeyValueStoreScope";

export interface KeyValueStoreScopeOptions {
  /** The scope for the item in the store, either `activity` or `global`. Default is `activity`. */
  scope?: KeyValueStoreScope;
}
