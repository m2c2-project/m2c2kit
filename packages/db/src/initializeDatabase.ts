import Dexie from "dexie";
import { LOCAL_DATABASE_VERSION } from "./localDatabaseSchema";
import {
  inspectDatabase,
  unsupportedDatabaseVersion,
} from "./inspectDatabaseCompatibility";
import { migrateDatabase } from "./migrateDatabase";
import { runExclusiveDatabaseInitialization } from "./runExclusiveDatabaseInitialization";

/** Must be called only by the coordinator while it owns the Web Lock. */
async function resetVersionOne(databaseName: string): Promise<void> {
  console.warn(
    `Database ${databaseName}: intentionally resetting version 1; all stored data will be discarded.`,
  );
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    // Deletion cannot be cancelled. Keep ownership until success/error, even
    // after the public readiness promise has been cancelled by close().
    request.onblocked = () => {
      console.warn(
        `Reset of database ${databaseName} is blocked. Close other connections; initialization is still waiting for deletion.`,
      );
    };
  });
}

/** Internal target seam permits testing future dispatch without changing v2. */
export async function initializeDatabase(
  databaseName: string,
  assertActive: () => void,
  open: () => Promise<unknown>,
  targetVersion = LOCAL_DATABASE_VERSION,
): Promise<void> {
  await runExclusiveDatabaseInitialization(databaseName, async (lockHeld) => {
    assertActive();
    const inspection = await inspectDatabase(databaseName, targetVersion);
    assertActive();
    if (inspection.present) {
      const fromVersion = inspection.libraryVersion;
      if (fromVersion === undefined || fromVersion > targetVersion) {
        throw unsupportedDatabaseVersion(
          databaseName,
          inspection,
          targetVersion,
        );
      }
      if (fromVersion === 1) {
        if (!lockHeld) {
          throw new Dexie.OpenFailedError(
            `Database ${databaseName}: automatic version-1 reset requires Web Locks, which are unavailable in this environment. Stored data was preserved.`,
          );
        }
        assertActive();
        await resetVersionOne(databaseName);
      } else if (fromVersion < targetVersion) {
        await migrateDatabase(databaseName, fromVersion, targetVersion);
        assertActive();
        // Ordinary Dexie opening must never mask a no-op/incomplete migration.
        const migrated = await inspectDatabase(databaseName, targetVersion);
        if (!migrated.present || migrated.libraryVersion !== targetVersion) {
          throw new Dexie.VersionError(
            `Migration of database ${databaseName} did not produce target version ${targetVersion}.`,
          );
        }
      }
    }
    assertActive();
    await open();
    assertActive();
  });
}
