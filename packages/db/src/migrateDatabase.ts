import Dexie from "dexie";

/**
 * Future migrations must preserve data, explicitly implement historical
 * upgrades, and close all temporary connections before returning. The caller
 * already owns the initialization lock and verifies the resulting schema.
 */
export async function migrateDatabase(
  databaseName: string,
  fromVersion: number,
  toVersion: number,
): Promise<void> {
  throw new Dexie.VersionError(
    `No migration v${fromVersion} implemented. Database ${databaseName}, target version ${toVersion}. Stored data was preserved.`,
  );
}
