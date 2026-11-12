import { KeyValueStoreItemOptions } from "./KeyValueStoreItemOptions";
import { StoreValue } from "./StoreValue";

export interface KeyValueStoreSetItemOptions extends KeyValueStoreItemOptions {
  /** The value for the item in the store. */
  value: StoreValue;
}
