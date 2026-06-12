import type Dexie from "dexie";

export interface ExportedTableRows {
  table: string;
  rows: unknown[];
}

export async function exportAllTables(
  db: Dexie,
): Promise<Array<ExportedTableRows>> {
  return db.transaction(
    "r",
    db.tables,
    async () =>
      Promise.all(
        db.tables.map(async (table) => ({
          table: table.name,
          rows: await table.toArray(),
        })),
      ),
  );
}
