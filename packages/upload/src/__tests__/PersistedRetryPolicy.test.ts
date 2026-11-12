import { afterEach, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { LocalDatabase } from "@m2c2kit/db";
import type { ActivityResultsEvent } from "@m2c2kit/core";
import { Uploader } from "../Uploader";
import { UploadQueueStore } from "../UploadQueueStore";
import { UploaderWorkerRunner } from "../UploaderWorkerRunner";
import * as policies from "../RetryOptions";
import type { UploadQueueItem } from "../UploadQueueTypes";
const databases: LocalDatabase[] = [];
const codes = [408, 429, ...Array.from({ length: 100 }, (_, i) => 500 + i)];
const expectedDefaults = {
  maxAttemptsPerSession: 5,
  initialDelayMs: 2000,
  multiplier: 2,
  maxDelayMs: 60000,
  jitterRatio: 0.4,
  respectRetryAfter: true,
  requestTimeoutMs: 30000,
  retryableHttpStatusCodes: codes,
};
if (typeof globalThis.structuredClone !== "function") {
  // Fake IndexedDB metadata checks only; real File-byte verification is item 5.
  globalThis.structuredClone = <T>(value: T): T =>
    JSON.parse(JSON.stringify(value)) as T;
}
function database() {
  const db = new LocalDatabase({
    databaseName: `persisted-retry-${crypto.randomUUID()}`,
  });
  databases.push(db);
  return db;
}
function event(): ActivityResultsEvent {
  const id = crypto.randomUUID();
  return {
    documentUuid: id,
    type: "ActivityResults",
    target: {} as ActivityResultsEvent["target"],
    timestamp: 1,
    iso8601Timestamp: "2026-01-01T00:00:00.000Z",
    newData: { document_uuid: id },
    newFiles: [
      {
        fileUuid: crypto.randomUUID(),
        documentUuid: id,
        file: new File(["data"], "data.txt", { type: "text/plain" }),
      },
    ],
    data: {},
    files: [],
    dataType: "Trial",
    dataSchema: {},
    newDataSchema: {},
    activityConfiguration: {},
    activityConfigurationSchema: {},
  };
}
afterEach(async () => {
  jest.restoreAllMocks();
  for (const db of databases.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});
test("new record and file deliveries persist every default, including HTTP classification", async () => {
  const db = database();
  await new Uploader({
    db,
    endpoint: "https://receiver.test/records",
    fileEndpoint: "https://receiver.test/{documentUuid}/{fileUuid}",
  }).enqueue(event());
  const items = (await db.durableQueue.toArray()) as UploadQueueItem[];
  expect(items).toHaveLength(2);
  for (const item of items)
    expect(item.payload.retry).toEqual(expectedDefaults);
});
test("file policy inherits defined normal fields and copies status arrays per delivery", async () => {
  const db = database();
  let captured: UploadQueueItem[] = [];
  jest
    .spyOn(UploadQueueStore.prototype, "enqueueRecordAndUploads")
    .mockImplementation(async (_record, _files, items) => {
      captured = items as unknown as UploadQueueItem[];
      return true;
    });
  const retryableHttpStatusCodes = [429, 503];
  const uploader = new Uploader({
    db,
    endpoints: [
      {
        endpoint: "https://one.test/records",
        fileEndpoint: "https://one.test/{documentUuid}/{fileUuid}",
      },
      {
        endpoint: "https://two.test/records",
        fileEndpoint: "https://two.test/{documentUuid}/{fileUuid}",
      },
    ],
    lockTimeoutMs: 100000,
    retry: { initialDelayMs: 123, retryableHttpStatusCodes },
    fileRetry: {
      requestTimeoutMs: 60000,
      initialDelayMs: undefined,
      retryableHttpStatusCodes: undefined,
    },
  });
  retryableHttpStatusCodes.push(400);
  await uploader.enqueue(event());
  expect(captured).toHaveLength(4);
  for (const item of captured)
    expect(item.payload.retry).toEqual({
      ...expectedDefaults,
      initialDelayMs: 123,
      requestTimeoutMs:
        item.payload.request.body.kind === "file" ? 60000 : 30000,
      retryableHttpStatusCodes: [429, 503],
    });
  const arrays = captured.map(
    (item) => item.payload.retry!.retryableHttpStatusCodes!,
  );
  expect(new Set(arrays).size).toBe(4);
  arrays[0].push(418);
  expect(arrays.slice(1).every((array) => !array.includes(418))).toBe(true);
});
test("explicit empty binary status list disables HTTP retries without changing normal policy", async () => {
  const db = database();
  await new Uploader({
    db,
    endpoint: "https://receiver.test/records",
    fileEndpoint: "https://receiver.test/{documentUuid}/{fileUuid}",
    fileRetry: { retryableHttpStatusCodes: [] },
  }).enqueue(event());
  for (const item of (await db.durableQueue.toArray()) as UploadQueueItem[]) {
    expect(item.payload.retry!.retryableHttpStatusCodes).toEqual(
      item.payload.request.body.kind === "file" ? [] : codes,
    );
  }
});
test("old partial/absent policies use pinned defaults without mutating saved options", () => {
  const saved = { initialDelayMs: 123, retryableHttpStatusCodes: undefined };
  expect(policies.resolveSavedRetryOptions(undefined)).toEqual(
    expectedDefaults,
  );
  expect(policies.resolveSavedRetryOptions(saved)).toEqual({
    ...expectedDefaults,
    initialDelayMs: 123,
  });
  expect(saved).toEqual({
    initialDelayMs: 123,
    retryableHttpStatusCodes: undefined,
  });
});
test("restart consumes saved policy despite changed enqueue defaults, options, and stopped delivery", async () => {
  const db = database();
  const source = event();
  source.newFiles = [];
  await new Uploader({
    db,
    endpoint: "https://receiver.test/records",
    retry: {
      requestTimeoutMs: 1000,
      maxAttemptsPerSession: 2,
      retryableHttpStatusCodes: [],
    },
  }).enqueue(source);
  const original = ((await db.durableQueue.toArray()) as UploadQueueItem[])[0];
  const future = Date.now() + 60000;
  await db.durableQueue.update(original.id, {
    status: "failed",
    attempt_count: 2,
    available_after_timestamp: future,
  });
  jest.spyOn(policies, "resolveRetryOptions").mockReturnValue({
    ...expectedDefaults,
    requestTimeoutMs: 10,
    maxAttemptsPerSession: 99,
    retryableHttpStatusCodes: [400],
  });
  new Uploader({
    db,
    endpoint: "https://receiver.test/new",
    retry: { requestTimeoutMs: 10, maxAttemptsPerSession: 99 },
  });
  await new UploadQueueStore(db).prepareQueueForUploadSession();
  const prepared = (await db.durableQueue.get(original.id)) as UploadQueueItem;
  expect(prepared.payload).toEqual(original.payload);
  const fetchFn = jest.fn<typeof fetch>().mockResolvedValue({
    ok: false,
    status: 400,
    headers: new Headers(),
  } as Response);
  await new UploaderWorkerRunner({ db, fetchFn, isOnline: () => true }).flush();
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(await db.durableQueue.get(original.id)).toMatchObject({
    status: "failed",
    payload: original.payload,
    last_error: { retryableWithinSession: false },
  });
  // Missing legacy fields also use pinned defaults, not the mocked enqueue defaults.
  expect(policies.resolveSavedRetryOptions({ initialDelayMs: 123 })).toEqual({
    ...expectedDefaults,
    initialDelayMs: 123,
  });
});
