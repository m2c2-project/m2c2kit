import { afterEach, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { exportAllTables } from "../exportAllTables";

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}

afterEach(async () => {
  jest.restoreAllMocks();
  await Dexie.delete("m2c2db");
});

test("the data utility reports incompatible storage without deleting or reconciling it", async () => {
  const fixture = new Dexie("m2c2db");
  fixture.version(1).stores({
    activityResults: "document_uuid,timestamp,activity_publish_uuid",
  });
  await fixture.open();
  await fixture.table("activityResults").put({
    document_uuid: "saved-result",
    timestamp: 1700000000000,
    activity_publish_uuid: "activity-1",
    data: { response: 42 },
  });
  const before = await exportAllTables(fixture);
  fixture.close();
  const deleting = jest.spyOn(indexedDB, "deleteDatabase");
  let reported!: (message: unknown) => void;
  const failure = new Promise<unknown>((resolve) => {
    reported = resolve;
  });
  jest.spyOn(console, "error").mockImplementation((message) => {
    reported(message);
  });
  jest.requireActual("../data");
  expect(await failure).toEqual(expect.stringContaining("VersionError"));
  expect(deleting).not.toHaveBeenCalled();
  const verification = new Dexie("m2c2db");
  try {
    await verification.open();
    expect(verification.verno).toBe(1);
    expect(await exportAllTables(verification)).toEqual(before);
  } finally {
    verification.close();
  }
});
