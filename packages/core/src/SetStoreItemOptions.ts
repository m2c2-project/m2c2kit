import { StoreItemScope } from "./StoreItemScope";
import { StoreValue } from "./StoreValue";

export interface SetStoreItemOptions {
  key: string;
  value: StoreValue;
  scope: StoreItemScope;
}
