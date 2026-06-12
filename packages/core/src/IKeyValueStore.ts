import { SetStoreItemOptions } from "./SetStoreItemOptions";
import { StoreItemScope } from "./StoreItemScope";
import { StoreValue } from "./StoreValue";

/**
 * Persists arbitrary key-value items that activities can use.
 */
export interface IKeyValueStore {
  /** Sets the value of an item. */
  setItem(options: SetStoreItemOptions): Promise<string>;
  /** Gets the value of an item by its key. */
  getItem<T extends StoreValue>(key: string): Promise<T | undefined>;
  /** Deletes an item by its key. */
  deleteItem(key: string): Promise<void>;
  /** Deletes all items in the provided scope. */
  clearItemsByScope(scope: StoreItemScope): Promise<void>;
  /** Returns keys of all items in the provided scope. */
  itemKeysByScope(scope: StoreItemScope): Promise<string[]>;
  /** Determines if the key exists. */
  itemExists(key: string): Promise<boolean>;
}
