import { IActivityResultsStore } from "./IActivityResultsStore";
import { IKeyValueStore } from "./IKeyValueStore";

/**
 * A deprecated aggregate interface for persistence providers.
 *
 * @remarks Prefer implementing `IKeyValueStore` and `IActivityResultsStore`
 * separately. This compatibility type remains so existing code can continue
 * to compile during the transition.
 *
 * The underlying persistence provider of the store must
 * be previously set in the activity's `Session` before use. The
 * implementation of the store is not provided by the \@m2c2kit/core library.
 *
 * @example
 * ```
 * import { LocalDatabase } from "@m2c2kit/db";
 * ...
 * const db: IDataStore = new LocalDatabase();
 * session.keyValueStore = db;
 * session.onActivityData((ev) => {
 *   void db.saveActivityResults(ev);
 * });
 * session.initialize();
 * ```
 *
 * @deprecated Use `IKeyValueStore` and `IActivityResultsStore`.
 */
export type IDataStore = IKeyValueStore & IActivityResultsStore;
