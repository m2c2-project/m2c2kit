import { describe, expect, test } from "@jest/globals";
import Dexie from "dexie";
import { exportAllTables } from "../exportAllTables";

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
});
