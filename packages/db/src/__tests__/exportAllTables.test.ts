import { describe, expect, test } from "@jest/globals";
import Dexie from "dexie";
import { exportAllTables } from "../exportAllTables";
import { LocalDatabase } from "../index";

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}

describe("exportAllTables", () => {
  test("returns all rows for all tables", async () => {
    const databaseName = `m2c2db-export-test-${crypto.randomUUID()}`;
    const db = new Dexie(databaseName);

    db.version(1).stores({
      first: "id",
      second: "id",
    });

    try {
      await db.open();

      await db.table("first").put({ id: "a", value: 1 });
      await db.table("second").put({ id: "b", value: 2 });

      await expect(exportAllTables(db)).resolves.toEqual([
        {
          table: "first",
          rows: [{ id: "a", value: 1 }],
        },
        {
          table: "second",
          rows: [{ id: "b", value: 2 }],
        },
      ]);
    } finally {
      db.close();
      await Dexie.delete(databaseName);
    }
  });

  test("exports local database queue tables", async () => {
    const databaseName = `m2c2db-export-test-${crypto.randomUUID()}`;
    const db = new LocalDatabase({ databaseName });

    try {
      await db.open();

      const exportedTables = await exportAllTables(db);

      expect(exportedTables.map((table) => table.table).sort()).toEqual([
        "durableQueue",
        "keyValueStore",
        "recordFiles",
        "records",
      ]);
    } finally {
      db.close();
      await Dexie.delete(databaseName);
    }
  });

  test("returns native record file rows in memory", async () => {
    const databaseName = `m2c2db-export-test-${crypto.randomUUID()}`;
    const db = new LocalDatabase({ databaseName });
    const file = new File(["exported bytes"], "exported.txt", {
      type: "text/plain",
      lastModified: 1700000000123,
    });

    try {
      await db.open();
      await db.recordFiles.put(
        {
          schema_version: 1,
          id: "record-file-1",
          record_id: "record-1",
          created_timestamp: 1700000000456,
          filename: file.name,
          content_type: file.type,
          size_bytes: file.size,
          last_modified_timestamp: file.lastModified,
          data: file,
        },
        "record-file-1",
      );

      const exportedTables = await exportAllTables(db);
      const recordFilesTable = exportedTables.find(
        (table) => table.table === "recordFiles",
      );
      expect(recordFilesTable).toBeDefined();
      const row = recordFilesTable?.rows[0] as {
        filename: string;
        content_type: string;
        size_bytes: number;
        last_modified_timestamp: number;
        data: unknown;
      };
      expect(row).toMatchObject({
        filename: file.name,
        content_type: file.type,
        size_bytes: file.size,
        last_modified_timestamp: file.lastModified,
      });
      expect(row.data).toBeDefined();
    } finally {
      db.close();
      await Dexie.delete(databaseName);
    }
  });
});
