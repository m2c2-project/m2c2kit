import { KeyValueStoreScope } from "./KeyValueStoreScope";

export interface KeyValueStoreItemOptions {
  /** The key for the item in the store. */
  key: string;
  /** The scope for the item in the store, either "activity" or "global". Default is "activity". */
  scope?: KeyValueStoreScope;
}
