import Dexie from "dexie";

export interface ExportedTableRows {
  table: string;
  rows: unknown[];
}

/**
 * Returns native database rows in memory. JSON serialization of the returned
 * rows does not preserve `File` content from the `recordFiles` table; binary
 * database export is intentionally unsupported.
 */
export async function exportAllTables(
  db: Dexie,
): Promise<Array<ExportedTableRows>> {
  return db.transaction("r", db.tables, async () =>
    Promise.all(
      db.tables.map(async (table) => ({
        table: table.name,
        rows: await table.toArray(),
      })),
    ),
  );
}
