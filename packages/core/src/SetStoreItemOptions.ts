import { ResolvedKeyValueStoreScope } from "./ResolvedKeyValueStoreScope";
import { StoreValue } from "./StoreValue";

export interface SetStoreItemOptions {
  key: string;
  value: StoreValue;
  scope: ResolvedKeyValueStoreScope;
}
