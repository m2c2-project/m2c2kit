import { SetStoreItemOptions } from "./SetStoreItemOptions";
import { ResolvedKeyValueStoreScope } from "./ResolvedKeyValueStoreScope";
import { StoreValue } from "./StoreValue";

/**
 * Persists arbitrary key-value items that activities can use across sessions.
 *
 * @remarks Library users should typically access key-value items through the
 * `Game` store methods, such as `Game.storeGetItem()`, `Game.storeSetItem()`,
 * etc. Those methods automatically apply the appropriate activity or study
 * scope.
 *
 * `IKeyValueStore` interface is intended mainly for implementing custom
 * key-value store backends supplied to `GameOptions.keyValueStore`.
 */
export interface IKeyValueStore {
  /** Sets the value of an item. */
  setItem(options: SetStoreItemOptions): Promise<void>;
  /** Gets the value of an item by its key. */
  getItem<T extends StoreValue>(key: string): Promise<T | undefined>;
  /** Deletes an item by its key. */
  deleteItem(key: string): Promise<void>;
  /** Deletes all items in the provided scope. */
  clearItemsByScope(scope: ResolvedKeyValueStoreScope): Promise<void>;
  /** Returns keys of all items in the provided scope. */
  itemKeysByScope(scope: ResolvedKeyValueStoreScope): Promise<string[]>;
  /** Determines if the key exists. */
  itemExists(key: string): Promise<boolean>;
}
