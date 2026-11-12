import { afterEach, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { LocalDatabase } from "@m2c2kit/db";
import { Uploader } from "../Uploader";
import { UploaderWorkerRunner } from "../UploaderWorkerRunner";
import { UploadQueueStore } from "../UploadQueueStore";

const databases: LocalDatabase[] = [];
function database(): LocalDatabase {
  const db = new LocalDatabase({
    databaseName: `batch-size-${crypto.randomUUID()}`,
  });
  databases.push(db);
  return db;
}

afterEach(async () => {
  jest.restoreAllMocks();
  for (const db of databases.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});

const invalidSizes = [
  0,
  -1,
  0.5,
  1.5,
  NaN,
  Infinity,
  -Infinity,
  null,
  "2",
  true,
];
test.each(invalidSizes)(
  "facade rejects batchSize %p before starting a worker",
  (value) => {
    const db = database();
    const open = jest.spyOn(db, "open");
    expect(
      () =>
        new Uploader({
          db,
          endpoint: "https://example.test/records",
          autoStart: true,
          batchSize: value as number,
        }),
    ).toThrow("batchSize must be a positive finite integer");
    expect(open).not.toHaveBeenCalled();
  },
);

test.each(invalidSizes)(
  "worker configuration rejects batchSize %p",
  (value) => {
    const db = database();
    const open = jest.spyOn(db, "open");
    expect(
      () =>
        new UploaderWorkerRunner({
          db,
          fetchFn: jest.fn<typeof fetch>(),
          batchSize: value as number,
        }),
    ).toThrow("batchSize must be a positive finite integer");
    expect(open).not.toHaveBeenCalled();
  },
);

test.each([...invalidSizes, undefined])(
  "store rejects claim limit %p before accessing the database",
  async (value) => {
    const db = database();
    const open = jest.spyOn(db, "open");
    await expect(
      new UploadQueueStore(db).claimDurableQueueItems({
        limit: value as number,
        lockOwner: "test",
        lockTimeoutMs: 60000,
      }),
    ).rejects.toThrow("claim limit must be a positive finite integer");
    expect(open).not.toHaveBeenCalled();
  },
);

test.each([undefined, 1, 5, 10])(
  "accepts batchSize %p and finishes an empty online queue in one pass",
  async (batchSize) => {
    const db = database();
    expect(
      () =>
        new Uploader({
          db,
          endpoint: "https://example.test/records",
          batchSize,
        }),
    ).not.toThrow();
    const claim = jest.spyOn(
      UploadQueueStore.prototype,
      "claimDurableQueueItems",
    );
    const fetchFn = jest.fn<typeof fetch>();
    // Fail a second pass promptly if a regression would otherwise loop forever.
    const isOnline = jest
      .fn<() => boolean>()
      .mockImplementationOnce(() => true)
      .mockImplementation(() => {
        throw new Error("Unexpected second flush pass");
      });
    const worker = new UploaderWorkerRunner({
      db,
      fetchFn,
      batchSize,
      isOnline,
    });
    await worker.flush();
    expect(isOnline).toHaveBeenCalledTimes(1);
    expect(claim).toHaveBeenCalledTimes(1);
    expect(claim).toHaveBeenCalledWith(
      expect.objectContaining({ limit: batchSize ?? 5 }),
    );
    expect(fetchFn).not.toHaveBeenCalled();
  },
);

test("an offline flush reaches idle after one pass without claiming", async () => {
  const db = database();
  const claim = jest.spyOn(
    UploadQueueStore.prototype,
    "claimDurableQueueItems",
  );
  const fetchFn = jest.fn<typeof fetch>();
  const isOnline = jest
    .fn<() => boolean>()
    .mockImplementationOnce(() => false)
    .mockImplementation(() => {
      throw new Error("Unexpected second flush pass");
    });
  await new UploaderWorkerRunner({ db, fetchFn, isOnline }).flush();
  expect(isOnline).toHaveBeenCalledTimes(1);
  expect(claim).not.toHaveBeenCalled();
  expect(fetchFn).not.toHaveBeenCalled();
});
