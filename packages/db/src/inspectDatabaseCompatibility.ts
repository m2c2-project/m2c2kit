import Dexie from "dexie";
import {
  LOCAL_DATABASE_VERSION,
  localDatabaseSchemaV2,
} from "./localDatabaseSchema";

// Parse the frozen declaration with Dexie, without opening this definition.
// The inspection connection below is native and never declares a new schema.
const definition = new Dexie("m2c2kit-schema-definition", { autoOpen: false });
definition.version(LOCAL_DATABASE_VERSION).stores(localDatabaseSchemaV2);

function openForInspection(
  databaseName: string,
): Promise<IDBDatabase | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName);
    let absent = false;
    let blocked = false;
    request.onupgradeneeded = () => {
      // A versionless open upgrades only when the database is absent. Abort
      // creation rather than creating/deleting an empty inspection database.
      absent = true;
      request.transaction?.abort();
    };
    request.onerror = (event) => {
      if (absent) {
        event.preventDefault();
        resolve(undefined);
      } else {
        reject(request.error);
      }
    };
    request.onblocked = () => {
      blocked = true;
      reject(
        new Dexie.OpenFailedError(
          `Compatibility inspection of database ${databaseName} is blocked. ` +
            "Close other connections and retry; stored data has not been changed.",
        ),
      );
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      if (blocked) {
        // IndexedDB requests cannot be cancelled after a blocked notification.
        database.close();
      } else {
        resolve(database);
      }
    };
  });
}

function indexSignature(
  keyPath: string | string[] | null | undefined,
  unique: boolean,
  multiEntry: boolean,
): string {
  return JSON.stringify([keyPath ?? null, unique, multiEntry]);
}

function assertCurrentSchema(
  database: IDBDatabase,
  targetVersion: number,
): void {
  const incompatible = (detail: string): never => {
    throw new Dexie.SchemaError(
      `Database ${database.name} has an unsupported version-${targetVersion} layout (${detail}). ` +
        "Stored data was preserved; no automatic migration is supported. " +
        "Use a fresh database name, or explicitly reset a disposable development database.",
    );
  };
  const names = Array.from(database.objectStoreNames).sort();
  const expectedNames = definition.tables.map((table) => table.name).sort();
  if (JSON.stringify(names) !== JSON.stringify(expectedNames)) {
    incompatible(
      `tables: expected ${expectedNames.join(", ")}; found ${names.join(", ")}`,
    );
  }
  const transaction = database.transaction(names, "readonly");
  for (const table of definition.tables) {
    const actual = transaction.objectStore(table.name);
    const expected = table.schema;
    if (
      JSON.stringify(actual.keyPath) !==
        JSON.stringify(expected.primKey.keyPath ?? null) ||
      actual.autoIncrement !== Boolean(expected.primKey.auto)
    ) {
      incompatible(`${table.name} primary key`);
    }
    // Compare semantic index properties. Enumeration order and index names do
    // not change lookup semantics; Dexie supports existing alternate names.
    const actualIndexes = Array.from(actual.indexNames)
      .map((name) => {
        const index = actual.index(name);
        return indexSignature(index.keyPath, index.unique, index.multiEntry);
      })
      .sort();
    const expectedIndexes = expected.indexes
      .map((index) =>
        indexSignature(
          index.keyPath,
          Boolean(index.unique),
          Boolean(index.multi),
        ),
      )
      .sort();
    if (JSON.stringify(actualIndexes) !== JSON.stringify(expectedIndexes)) {
      incompatible(`${table.name} indexes`);
    }
  }
}

/** Dexie uses ten native IndexedDB version units per library version. */
export function nativeDatabaseVersion(libraryVersion: number): number {
  return libraryVersion * 10;
}

export type DatabaseInspection =
  | { present: false }
  | {
      present: true;
      nativeVersion: number;
      libraryVersion: number | undefined;
    };

/** Inspect without declaring a schema, upgrading, or deleting storage. */
export async function inspectDatabase(
  databaseName: string,
  targetVersion = LOCAL_DATABASE_VERSION,
): Promise<DatabaseInspection> {
  const database = await openForInspection(databaseName);
  if (!database) return { present: false };
  try {
    const nativeVersion = database.version;
    // Only released schemas and the target are recognized. Never round an
    // unusual native version into a supported historical schema.
    const libraryVersion = [1, 2, targetVersion].find(
      (version) => nativeDatabaseVersion(version) === nativeVersion,
    );
    if (nativeVersion === nativeDatabaseVersion(targetVersion)) {
      assertCurrentSchema(database, targetVersion);
    }
    return { present: true, nativeVersion, libraryVersion };
  } finally {
    database.close();
  }
}

export function unsupportedDatabaseVersion(
  databaseName: string,
  inspection: Extract<DatabaseInspection, { present: true }>,
  targetVersion: number,
): Error {
  return new Dexie.VersionError(
    `Database ${databaseName} uses unsupported native version ${inspection.nativeVersion}` +
      ` (library version ${inspection.libraryVersion ?? "unrecognized"}); ` +
      (inspection.nativeVersion > nativeDatabaseVersion(targetVersion)
        ? `newer than supported version ${targetVersion}. `
        : `supported version is ${targetVersion}. `) +
      "Stored data was preserved. Use a compatible application or a fresh database name.",
  );
}

/** Read-only compatibility policy for inspection/export; never resets v1. */
export async function inspectDatabaseCompatibility(
  databaseName: string,
): Promise<void> {
  const inspection = await inspectDatabase(databaseName);
  if (
    inspection.present &&
    inspection.libraryVersion !== LOCAL_DATABASE_VERSION
  ) {
    throw unsupportedDatabaseVersion(
      databaseName,
      inspection,
      LOCAL_DATABASE_VERSION,
    );
  }
}
