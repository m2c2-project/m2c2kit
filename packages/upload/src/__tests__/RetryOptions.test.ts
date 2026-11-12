import {
  afterAll,
  afterEach,
  beforeEach,
  expect,
  jest,
  test,
} from "@jest/globals";
import { serialize, deserialize } from "node:v8";
import Dexie from "dexie";
import { LocalDatabase } from "@m2c2kit/db";
import { Uploader } from "../Uploader";
import { UploadQueueStore } from "../UploadQueueStore";
import { UploaderWorkerRunner } from "../UploaderWorkerRunner";
import { copyRetryOptions, resolveRetryOptions } from "../RetryOptions";
import type { UploadQueueItem, UploadRetryOptions } from "../UploadQueueTypes";
import {
  MAX_TIMER_DELAY_MS,
  getMinimumLockTimeoutMs,
  validateLockTimeoutForRequestTimeout,
} from "../UploadTimeoutValidation";

// Fileless tests: preserve undefined, NaN, and infinities exactly as IndexedDB does.
const originalClone = globalThis.structuredClone;
globalThis.structuredClone = <T>(value: T): T =>
  deserialize(serialize(value)) as T;
const databases: LocalDatabase[] = [];
beforeEach(() => {
  jest.useFakeTimers({
    doNotFake: ["queueMicrotask", "setImmediate", "nextTick"],
  });
});
function database() {
  const db = new LocalDatabase({
    databaseName: `retry-${crypto.randomUUID()}`,
  });
  databases.push(db);
  return db;
}
function item(retry?: UploadRetryOptions): UploadQueueItem {
  return {
    schema_version: 1,
    id: crypto.randomUUID(),
    status: "queued",
    created_timestamp: 0,
    updated_timestamp: 0,
    available_after_timestamp: 0,
    attempt_count: 0,
    payload: {
      schema_version: 2,
      retry,
      request: {
        schema_version: 2,
        method: "POST",
        url: "https://example.test/results",
        body: { schema_version: 1, kind: "json", value: {} },
      },
    },
  };
}
function runner(db: LocalDatabase, fetchFn: typeof fetch) {
  const value = new UploaderWorkerRunner({
    db,
    fetchFn,
    isOnline: () => true,
    deleteSucceededUploads: false,
  });
  return value;
}
afterEach(async () => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
  for (const db of databases.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});
// Restore the environment after this suite, without replacing its clone mid-test.
afterAll(() => {
  globalThis.structuredClone = originalClone;
});

test.each([
  "maxAttemptsPerSession",
  "initialDelayMs",
  "multiplier",
  "maxDelayMs",
  "jitterRatio",
  "requestTimeoutMs",
  "respectRetryAfter",
  "retryableHttpStatusCodes",
] as const)("undefined %s is omitted and resolves to its default", (key) => {
  expect(copyRetryOptions({ [key]: undefined })).toEqual({});
  expect(resolveRetryOptions({ [key]: undefined })).toEqual(
    resolveRetryOptions(undefined),
  );
});

test.each([
  "maxAttemptsPerSession",
  "initialDelayMs",
  "multiplier",
  "maxDelayMs",
  "jitterRatio",
  "requestTimeoutMs",
] as const)(
  "rejects non-finite %s at construction, for normal and file policies",
  (key) => {
    const db = database();
    for (const value of [NaN, Infinity, -Infinity, null, "1000"]) {
      for (const policy of ["retry", "fileRetry"]) {
        expect(
          () =>
            new Uploader({
              db,
              endpoint: "https://example.test/results",
              [policy]: { [key]: value },
            } as ConstructorParameters<typeof Uploader>[0]),
        ).toThrow(key);
      }
    }
  },
);

test.each([
  { maxAttemptsPerSession: 0 },
  { maxAttemptsPerSession: 1.5 },
  { initialDelayMs: -1 },
  { maxDelayMs: -1 },
  { multiplier: 0.5 },
  { jitterRatio: -0.1 },
  { jitterRatio: 1.1 },
  { requestTimeoutMs: 0 },
  { respectRetryAfter: null },
  { retryableHttpStatusCodes: [NaN] },
  { retryableHttpStatusCodes: [200.5] },
  { retryableHttpStatusCodes: new Array(1) },
])("rejects invalid retry policy %p", (retry) => {
  expect(() => resolveRetryOptions(retry as UploadRetryOptions)).toThrow();
});

test("persisted undefined options use defaults, retry, and respect the attempt budget", async () => {
  const db = database();
  const upload = item({
    initialDelayMs: undefined,
    requestTimeoutMs: undefined,
    maxAttemptsPerSession: undefined,
    jitterRatio: 0,
  });
  upload.attempt_count = 3;
  await db.durableQueue.put(upload);
  const saved = (await db.durableQueue.get(upload.id)) as UploadQueueItem;
  expect(
    Object.prototype.hasOwnProperty.call(
      saved.payload.retry!,
      "initialDelayMs",
    ),
  ).toBe(true);
  expect(saved.payload.retry!.initialDelayMs).toBeUndefined();
  const fetchFn = jest.fn<typeof fetch>().mockResolvedValue({
    ok: false,
    status: 503,
    headers: new Headers(),
  } as Response);
  const worker = runner(db, fetchFn);
  const before = Date.now();
  await worker.flush();
  const retried = (await db.durableQueue.get(upload.id)) as UploadQueueItem;
  expect(retried.status).toBe("queued");
  expect(retried.available_after_timestamp).toBeGreaterThanOrEqual(
    before + 8000,
  );
  expect(Number.isFinite(retried.available_after_timestamp)).toBe(true);
  await db.durableQueue.update(upload.id, { available_after_timestamp: 0 });
  await worker.flush();
  expect(
    ((await db.durableQueue.get(upload.id)) as UploadQueueItem).status,
  ).toBe("failed");
  expect(fetchFn).toHaveBeenCalledTimes(2);
});

test("malformed saved policies fail diagnostically before fetch, including after a new session", async () => {
  const db = database();
  const upload = item({ initialDelayMs: NaN });
  await db.durableQueue.put(upload);
  expect(
    ((await db.durableQueue.get(upload.id)) as UploadQueueItem).payload.retry!
      .initialDelayMs,
  ).toBeNaN();
  const fetchFn = jest.fn<typeof fetch>();
  await runner(db, fetchFn).flush();
  for (let session = 0; session < 2; session++) {
    const failed = (await db.durableQueue.get(upload.id)) as UploadQueueItem;
    expect(failed.status).toBe("failed");
    expect(failed.last_error).toMatchObject({
      kind: "serialization",
      retryableWithinSession: false,
      message: expect.stringContaining("initialDelayMs"),
    });
    await new UploadQueueStore(db).prepareQueueForUploadSession();
  }
  expect(fetchFn).not.toHaveBeenCalled();
});

test.each([NaN, Infinity, -Infinity, -1, Number.MAX_VALUE, undefined, null])(
  "new session recovers queued timestamp %p and preserves valid backoff",
  async (timestamp) => {
    const db = database();
    const upload = item({ initialDelayMs: undefined });
    const delayed = item();
    delayed.available_after_timestamp = Date.now() + 60_000;
    await db.durableQueue.put({
      ...upload,
      available_after_timestamp: timestamp,
    });
    await db.durableQueue.put(delayed);
    const store = new UploadQueueStore(db);
    await store.prepareQueueForUploadSession();
    expect(
      ((await db.durableQueue.get(delayed.id)) as UploadQueueItem)
        .available_after_timestamp,
    ).toBe(delayed.available_after_timestamp);
    const fetchFn = jest
      .fn<typeof fetch>()
      .mockResolvedValue({ ok: true } as Response);
    await runner(db, fetchFn).flush();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(
      ((await db.durableQueue.get(upload.id)) as UploadQueueItem).status,
    ).toBe("succeeded");
  },
);

test("overflowing computed backoff becomes a diagnostic failure instead of unindexed work", async () => {
  const db = database();
  await db.durableQueue.put(
    item({
      initialDelayMs: Number.MAX_SAFE_INTEGER,
      maxDelayMs: Number.MAX_SAFE_INTEGER,
      jitterRatio: 0,
    }),
  );
  const fetchFn = jest.fn<typeof fetch>().mockResolvedValue({
    ok: false,
    status: 503,
    headers: new Headers(),
  } as Response);
  await runner(db, fetchFn).flush();
  expect((await db.durableQueue.toArray())[0]).toMatchObject({
    status: "failed",
    last_error: {
      kind: "serialization",
      message: expect.stringContaining("timestamp"),
    },
  });
});

test.each([NaN, Infinity, -1, Number.MAX_VALUE])(
  "store refuses invalid retry timestamp %p",
  async (nextAvailableTimestamp) => {
    const db = database();
    const upload = item();
    upload.status = "in_progress";
    upload.lock_owner = "owner";
    await db.durableQueue.put(upload);
    await new UploadQueueStore(db).markDurableQueueItemFailed({
      id: upload.id,
      lockOwner: "owner",
      nextAvailableTimestamp,
      error: {
        kind: "network",
        message: "offline",
        retryableWithinSession: true,
        timestamp: Date.now(),
      },
    });
    expect(
      (await db.durableQueue.get(upload.id)) as UploadQueueItem,
    ).toMatchObject({
      status: "failed",
      last_error: { kind: "serialization", retryableWithinSession: false },
    });
  },
);

test.each(["numeric header", "date header", "local backoff"] as const)(
  "long %s preserves its durable due time across bounded timer arms",
  async (timing) => {
    jest.setSystemTime(new Date("2026-10-22T12:00:00.000Z"));
    const now = Date.now();
    const delay = 30 * 24 * 60 * 60 * 1000;
    const due = now + delay;
    const db = database();
    const upload = item({
      initialDelayMs: delay,
      maxDelayMs: delay,
      jitterRatio: 0,
    });
    await db.durableQueue.put(upload);
    const headers = new Headers();
    if (timing === "numeric header")
      headers.set("Retry-After", String(delay / 1000));
    if (timing === "date header")
      headers.set("Retry-After", new Date(due).toUTCString());
    const fetchFn = jest
      .fn<typeof fetch>()
      .mockResolvedValueOnce({ ok: false, status: 503, headers } as Response)
      .mockResolvedValue({ ok: true } as Response);
    const timeout = jest.spyOn(globalThis, "setTimeout");
    const worker = runner(db, fetchFn);
    await worker.flush();
    expect(timeout.mock.calls[timeout.mock.calls.length - 1][1]).toBe(
      MAX_TIMER_DELAY_MS,
    );
    const saved = (await db.durableQueue.get(upload.id)) as UploadQueueItem;
    expect(saved.available_after_timestamp).toBe(due);
    if (timing !== "local backoff")
      expect(saved.last_error!.retry_after_timestamp).toBe(due);
    const flush = jest.spyOn(worker, "flush");
    jest.advanceTimersByTime(MAX_TIMER_DELAY_MS);
    expect(flush).toHaveBeenCalledTimes(1);
    await flush.mock.results[0].value;
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(await db.durableQueue.get(upload.id)).toEqual(saved);
    const remaining = delay - MAX_TIMER_DELAY_MS;
    expect(timeout.mock.calls[timeout.mock.calls.length - 1][1]).toBe(
      remaining,
    );
    jest.advanceTimersByTime(remaining);
    expect(flush).toHaveBeenCalledTimes(2);
    await flush.mock.results[1].value;
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(
      ((await db.durableQueue.get(upload.id)) as UploadQueueItem).status,
    ).toBe("succeeded");
    expect(
      timeout.mock.calls.every(
        ([, delayMs]) =>
          typeof delayMs === "number" &&
          delayMs >= 0 &&
          delayMs <= MAX_TIMER_DELAY_MS,
      ),
    ).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  },
);

test("long lock expiration uses bounded wakes and does not reclaim early", async () => {
  const db = database();
  const upload = item();
  const delay = MAX_TIMER_DELAY_MS + 100000;
  upload.status = "in_progress";
  upload.lock_owner = "other-worker";
  upload.lock_expires_timestamp = Date.now() + delay;
  await db.durableQueue.put(upload);
  const fetchFn = jest
    .fn<typeof fetch>()
    .mockResolvedValue({ ok: true } as Response);
  const worker = runner(db, fetchFn);
  const timeout = jest.spyOn(globalThis, "setTimeout");
  await worker.flush();
  expect(timeout.mock.calls[timeout.mock.calls.length - 1][1]).toBe(
    MAX_TIMER_DELAY_MS,
  );
  const flush = jest.spyOn(worker, "flush");
  jest.advanceTimersByTime(MAX_TIMER_DELAY_MS);
  await flush.mock.results[0].value;
  expect(await db.durableQueue.get(upload.id)).toEqual(upload);
  expect(fetchFn).not.toHaveBeenCalled();
  expect(timeout.mock.calls[timeout.mock.calls.length - 1][1]).toBe(100000);
  jest.advanceTimersByTime(100000);
  await flush.mock.results[1].value;
  expect(fetchFn).toHaveBeenCalledTimes(1);
});

test.each([
  "1e309",
  "Infinity",
  String(Number.MAX_VALUE),
  String(Number.MAX_SAFE_INTEGER / 1000),
  "-1",
  "invalid-date",
  "Wed, 31 Dec 1969 23:59:59 GMT",
])(
  "invalid Retry-After %s falls back to local backoff without invalid durable metadata",
  async (header) => {
    const db = database();
    const upload = item({ initialDelayMs: 1000, jitterRatio: 0 });
    await db.durableQueue.put(upload);
    const fetchFn = jest.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers({ "Retry-After": header }),
    } as Response);
    const now = Date.now();
    await runner(db, fetchFn).flush();
    expect(await db.durableQueue.get(upload.id)).toMatchObject({
      status: "queued",
      available_after_timestamp: now + 1000,
    });
    expect(
      ((await db.durableQueue.get(upload.id)) as UploadQueueItem).last_error!
        .retry_after_timestamp,
    ).toBeUndefined();
  },
);

test.each(["retry", "fileRetry"] as const)(
  "%s request timeout must fit one timer arm",
  (policy) => {
    const db = database();
    const requestTimeoutMs = MAX_TIMER_DELAY_MS + 1;
    const lockTimeoutMs = getMinimumLockTimeoutMs(requestTimeoutMs);
    expect(
      () =>
        new Uploader({
          db,
          endpoint: "https://example.test/results",
          lockTimeoutMs,
          [policy]: { requestTimeoutMs },
        }),
    ).toThrow("requestTimeoutMs must be at most");
    expect(() =>
      validateLockTimeoutForRequestTimeout({ lockTimeoutMs, requestTimeoutMs }),
    ).toThrow("requestTimeoutMs must be at most");
  },
);

test("oversized saved request timeout fails before fetch rather than arming an overflowing timer", async () => {
  const db = database();
  const upload = item({ requestTimeoutMs: MAX_TIMER_DELAY_MS + 1 });
  await db.durableQueue.put(upload);
  const fetchFn = jest.fn<typeof fetch>();
  const timeout = jest.spyOn(globalThis, "setTimeout");
  await runner(db, fetchFn).flush();
  expect(fetchFn).not.toHaveBeenCalled();
  expect(timeout).not.toHaveBeenCalled();
  expect(await db.durableQueue.get(upload.id)).toMatchObject({
    status: "failed",
    attempt_count: 0,
    last_error: {
      kind: "serialization",
      message: expect.stringContaining("requestTimeoutMs must be at most"),
    },
  });
});

test("maximum timer-sized request timeout is accepted and reaches fetch unchanged", async () => {
  const db = database();
  const requestTimeoutMs = MAX_TIMER_DELAY_MS;
  const lockTimeoutMs = getMinimumLockTimeoutMs(requestTimeoutMs);
  expect(
    () =>
      new Uploader({
        db,
        endpoint: "https://example.test/results",
        lockTimeoutMs,
        retry: { requestTimeoutMs },
        fileRetry: { requestTimeoutMs },
      }),
  ).not.toThrow();
  await db.durableQueue.put(item({ requestTimeoutMs }));
  const fetchFn = jest
    .fn<typeof fetch>()
    .mockResolvedValue({ ok: true } as Response);
  const timeout = jest.spyOn(globalThis, "setTimeout");
  await new UploaderWorkerRunner({
    db,
    fetchFn,
    lockTimeoutMs,
    isOnline: () => true,
  }).flush();
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(timeout.mock.calls.map(([, delay]) => delay)).toEqual([
    MAX_TIMER_DELAY_MS,
  ]);
  expect(jest.getTimerCount()).toBe(0);
});

test.each([
  {
    initialDelayMs: 1000,
    maxDelayMs: 1000,
    jitterRatio: 0.4,
    random: 0,
    expected: 600,
  },
  {
    initialDelayMs: 1000,
    maxDelayMs: 1000,
    jitterRatio: 0.4,
    random: 0.5,
    expected: 1000,
  },
  {
    initialDelayMs: 1000,
    maxDelayMs: 1000,
    jitterRatio: 0.4,
    random: 0.999,
    expected: 1000,
  },
  {
    initialDelayMs: 500,
    maxDelayMs: 1000,
    jitterRatio: 0.4,
    random: 0,
    expected: 300,
  },
  {
    initialDelayMs: 500,
    maxDelayMs: 1000,
    jitterRatio: 0.4,
    random: 0.999,
    expected: 700,
  },
  {
    initialDelayMs: 1000,
    maxDelayMs: 1000,
    jitterRatio: 0,
    random: 0.999,
    expected: 1000,
  },
  {
    initialDelayMs: 1000,
    maxDelayMs: 1000,
    jitterRatio: 1,
    random: 0,
    expected: 0,
  },
  {
    initialDelayMs: 1000,
    maxDelayMs: 1000,
    jitterRatio: 1,
    random: 0.999,
    expected: 1000,
  },
  {
    initialDelayMs: 1000.5,
    maxDelayMs: 1000.5,
    jitterRatio: 0.4,
    random: 0.5,
    expected: 1000.5,
  },
  {
    initialDelayMs: 1000,
    maxDelayMs: 0,
    jitterRatio: 0.4,
    random: 0.999,
    expected: 0,
  },
  {
    initialDelayMs: 1000,
    maxDelayMs: 1000,
    jitterRatio: 0.4,
    random: 0.999,
    expected: 1000,
    previousAttempts: 3,
  },
])(
  "local retry delay including jitter obeys maxDelayMs: %p",
  async (options) => {
    jest.spyOn(Math, "random").mockReturnValue(options.random);
    const db = database();
    const upload = item({
      initialDelayMs: options.initialDelayMs,
      maxDelayMs: options.maxDelayMs,
      jitterRatio: options.jitterRatio,
    });
    upload.attempt_count = options.previousAttempts ?? 0;
    await db.durableQueue.put(upload);
    const fetchFn = jest.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers(),
    } as Response);
    const now = Date.now();
    await runner(db, fetchFn).flush();
    const saved = (await db.durableQueue.get(upload.id)) as UploadQueueItem;
    const delay = saved.available_after_timestamp - now;
    expect(saved.status).toBe("queued");
    expect(delay).toBe(options.expected);
    expect(delay).toBeGreaterThanOrEqual(0);
    expect(delay).toBeLessThanOrEqual(options.maxDelayMs);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  },
);

test.each([true, false])(
  "maxDelayMs bounds local backoff while respectRetryAfter is %p",
  async (respectRetryAfter) => {
    jest.spyOn(Math, "random").mockReturnValue(0.999);
    const db = database();
    const upload = item({
      initialDelayMs: 1000,
      maxDelayMs: 1000,
      jitterRatio: 0.4,
      respectRetryAfter,
    });
    await db.durableQueue.put(upload);
    const fetchFn = jest.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers({ "Retry-After": "3600" }),
    } as Response);
    const now = Date.now();
    await runner(db, fetchFn).flush();
    const saved = (await db.durableQueue.get(upload.id)) as UploadQueueItem;
    expect(saved.available_after_timestamp - now).toBe(
      respectRetryAfter ? 3600000 : 1000,
    );
  },
);
