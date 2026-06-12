import { StoreValue } from "./StoreValue";

/**
 * Persists arbitrary key-value items that activities can use.
 */
export interface IKeyValueStore {
  /** Sets the value of an item. The key will be saved to the store as provided;
   * if namespacing or other formatting is desired, it must be done before
   * calling this method. activityId can be used by the store for indexing. */
  setItem(
    key: string,
    value: StoreValue,
    activityPublishUuid: string,
  ): Promise<string>;
  /** Gets the value of an item by its key. */
  getItem<T extends StoreValue>(key: string): Promise<T>;
  /** Deletes an item by its key. */
  deleteItem(key: string): Promise<void>;
  /** Deletes all items for an activity publish UUID. */
  clearItemsByActivityPublishUuid(activityPublishUuid: string): Promise<void>;
  /** Returns keys of all items for an activity publish UUID. */
  itemsKeysByActivityPublishUuid(
    activityPublishUuid: string,
  ): Promise<string[]>;
  /** Determines if the key exists. */
  itemExists(key: string): Promise<boolean>;
}
