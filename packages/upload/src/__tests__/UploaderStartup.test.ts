import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { ActivityType, type ActivityResultsEvent } from "@m2c2kit/core";
import { LocalDatabase } from "@m2c2kit/db";
import {
  Uploader,
  UploaderStartupCancelledError,
  type UploaderErrorEvent,
} from "../Uploader";
import { UploadQueueStore } from "../UploadQueueStore";
import * as initialization from "../../../db/src/initializeDatabase";
import type {
  UploaderWorkerMessage,
  UploaderWorkerOutboundMessage,
} from "../UploaderWorkerTypes";

const originalWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
const originalNavigator = Object.getOwnPropertyDescriptor(
  globalThis,
  "navigator",
);
if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}
const databases: LocalDatabase[] = [];
const uploaders: Uploader[] = [];
const workers: FakeWorker[] = [];
let failureAt: string | undefined;
function fail(point: string) {
  if (failureAt === point) {
    failureAt = undefined;
    throw failure;
  }
}
const failure = new Error("startup fixture failure");
class FakeWorker {
  onerror: ((event: ErrorEvent) => unknown) | null = null;
  readonly listeners = new Set<
    (event: MessageEvent<UploaderWorkerOutboundMessage>) => void
  >();
  readonly messages: UploaderWorkerMessage[] = [];
  readonly terminate = jest.fn();
  constructor() {
    fail("construction");
    workers.push(this);
  }
  postMessage(message: UploaderWorkerMessage) {
    fail(message.type);
    this.messages.push(message);
  }
  addEventListener(
    _type: string,
    listener: (event: MessageEvent<UploaderWorkerOutboundMessage>) => void,
  ) {
    this.listeners.add(listener);
    fail("message listener");
  }
  removeEventListener(
    _type: string,
    listener: (event: MessageEvent<UploaderWorkerOutboundMessage>) => void,
  ) {
    this.listeners.delete(listener);
  }
  emit(data: UploaderWorkerOutboundMessage) {
    for (const listener of this.listeners)
      listener(new MessageEvent("message", { data }));
  }
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function setup(
  options: Partial<ConstructorParameters<typeof Uploader>[0]> = {},
) {
  const db = new LocalDatabase({
    databaseName: `startup-${crypto.randomUUID()}`,
  });
  databases.push(db);
  const onError = jest.fn<(event: UploaderErrorEvent) => void>();
  const uploader = new Uploader({
    db,
    endpoint: "https://receiver.test/records",
    onError,
    ...options,
  } as ConstructorParameters<typeof Uploader>[0]);
  uploaders.push(uploader);
  return { uploader, onError, db };
}
beforeEach(() => {
  failureAt = undefined;
  workers.splice(0);
  Object.defineProperty(globalThis, "Worker", {
    configurable: true,
    value: FakeWorker,
  });
  jest
    .spyOn(UploadQueueStore.prototype, "prepareQueueForUploadSession")
    .mockResolvedValue(0);
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  for (const uploader of uploaders.splice(0)) uploader.stop();
  jest.useRealTimers();
  jest.restoreAllMocks();
  if (originalNavigator)
    Object.defineProperty(globalThis, "navigator", originalNavigator);
  else Reflect.deleteProperty(globalThis, "navigator");
  if (originalWorker)
    Object.defineProperty(globalThis, "Worker", originalWorker);
  else Reflect.deleteProperty(globalThis, "Worker");
  for (const db of databases.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});

function useLocks() {
  let tail = Promise.resolve();
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      locks: {
        request: (
          _name: string,
          _options: unknown,
          callback: () => Promise<void>,
        ) => {
          const next = tail.then(callback);
          tail = next.catch(() => {});
          return next;
        },
      },
    },
  });
}
async function waitFor(condition: () => boolean) {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("startup condition did not occur");
}
async function legacyFixture(databaseName: string) {
  const db = new Dexie(databaseName);
  db.version(1).stores({
    activityResults: "document_uuid",
    keyValueStore: "key",
  });
  await db.open();
  await db.table("activityResults").put({ document_uuid: "old-result" });
  await db.table("keyValueStore").put({ key: "old-key", value: 42 });
  db.close();
  return db;
}

test("v1 preparation completes recovery before worker creation; reset queue is empty", async () => {
  jest
    .mocked(UploadQueueStore.prototype.prepareQueueForUploadSession)
    .mockRestore();
  useLocks();
  jest.spyOn(console, "warn").mockImplementation(() => {});
  const { db, uploader } = setup();
  await legacyFixture(db.name);
  const deleting = jest.spyOn(indexedDB, "deleteDatabase");
  const fetchMock = jest.fn();
  const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: fetchMock,
  });
  try {
    const starting = uploader.start();
    expect(workers).toHaveLength(0);
    await waitFor(() => workers.length === 1);
    expect(db.backendDB().version).toBe(20);
    expect(await db.durableQueue.count()).toBe(0);
    expect(await db.records.count()).toBe(0);
    expect(await db.keyValueStore.count()).toBe(0);
    expect(deleting).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(workers[0].messages.map((message) => message.type)).toEqual([
      "configure",
    ]);
    workers[0].emit({ type: "ready" });
    await starting;
    expect(workers[0].messages.map((message) => message.type)).toEqual([
      "configure",
      "flush",
    ]);
    const documentUuid = crypto.randomUUID();
    const event: ActivityResultsEvent = {
      type: "ActivityResults",
      documentUuid,
      target: { type: ActivityType.Game } as ActivityResultsEvent["target"],
      timestamp: Date.now(),
      iso8601Timestamp: new Date().toISOString(),
      newData: { document_uuid: documentUuid },
      data: { document_uuid: documentUuid },
      newDataSchema: {},
      dataSchema: {},
      files: [],
      newFiles: [],
      dataType: "Trial",
      activityConfiguration: {},
      activityConfigurationSchema: {},
      activityMetrics: [],
    };
    await expect(uploader.enqueue(event)).resolves.toBe(documentUuid);
    expect(await db.records.count()).toBe(1);
    expect(await db.durableQueue.count()).toBe(1);
    expect(workers[0].messages.map((message) => message.type)).toEqual([
      "configure",
      "flush",
      "flush",
    ]);
  } finally {
    if (fetchDescriptor)
      Object.defineProperty(globalThis, "fetch", fetchDescriptor);
    else Reflect.deleteProperty(globalThis, "fetch");
  }
});

test.each(["stop", "timeout"])(
  "%s during blocked v1 reset cannot create a worker or start another deletion",
  async (action) => {
    jest
      .mocked(UploadQueueStore.prototype.prepareQueueForUploadSession)
      .mockRestore();
    useLocks();
    let blocked = false;
    jest.spyOn(console, "warn").mockImplementation((message) => {
      if (String(message).includes("is blocked")) blocked = true;
    });
    const { db, uploader, onError } = setup({
      startupTimeoutMs: action === "timeout" ? 100 : 30_000,
    });
    const blocking = await legacyFixture(db.name);
    await blocking.open();
    blocking.on("versionchange", () => false);
    const deleting = jest.spyOn(indexedDB, "deleteDatabase");
    const rejected = expect(uploader.start()).rejects.toThrow(
      action === "stop" ? "cancelled" : "timed out",
    );
    try {
      await waitFor(() => blocked);
      if (action === "stop") uploader.stop();
      await rejected;
      expect(workers).toHaveLength(0);
      const retry = uploader.start();
      expect(deleting).toHaveBeenCalledTimes(1);
      expect(workers).toHaveLength(0);
      blocking.close();
      await waitFor(() => workers.length === 1);
      workers[0].emit({ type: "ready" });
      await retry;
      expect(deleting).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledTimes(action === "stop" ? 0 : 1);
    } finally {
      blocking.close();
    }
  },
);

test("future migration error is a preparation failure and never creates a worker", async () => {
  jest
    .mocked(UploadQueueStore.prototype.prepareQueueForUploadSession)
    .mockRestore();
  const { db, uploader, onError } = setup();
  await db.open();
  db.close();
  const initialize = initialization.initializeDatabase;
  jest
    .spyOn(initialization, "initializeDatabase")
    .mockImplementationOnce((name, assertActive, open) =>
      initialize(name, assertActive, open, 3),
    );
  await expect(uploader.start()).rejects.toThrow(
    "No migration v2 implemented.",
  );
  expect(workers).toHaveLength(0);
  expect(onError).toHaveBeenCalledWith({
    phase: "preparation",
    error: expect.objectContaining({ name: "VersionError" }),
  });
});

test("preparation precedes worker creation and readiness precedes flushing", async () => {
  const preparation = deferred<number>();
  const prepare = jest
    .spyOn(UploadQueueStore.prototype, "prepareQueueForUploadSession")
    .mockReturnValue(preparation.promise);
  const { uploader } = setup();
  const startup = uploader.start();
  expect(uploader.start()).toBe(startup);
  let ready = false;
  void startup.then(() => {
    ready = true;
  });
  expect(workers).toHaveLength(0);
  window.dispatchEvent(new Event("online"));
  document.dispatchEvent(new Event("visibilitychange"));
  preparation.resolve(0);
  await preparation.promise;
  expect(ready).toBe(false);
  expect(workers).toHaveLength(1);
  expect(workers[0].messages.map((message) => message.type)).toEqual([
    "configure",
  ]);
  workers[0].emit({ type: "ready" });
  await startup;
  expect(workers[0].messages.map((message) => message.type)).toEqual([
    "configure",
    "flush",
  ]);
  expect(uploader.start()).toBe(startup);
  expect(prepare).toHaveBeenCalledTimes(1);
  workers[0].emit({ type: "ready" });
  expect(workers[0].messages).toHaveLength(2);
});

test.each([
  "construction",
  "message listener",
  "online listener",
  "visibility listener",
  "configure",
  "flush",
])("%s failure rejects once, cleans up and permits retry", async (point) => {
  failureAt = point;
  const online = window.addEventListener.bind(window);
  jest
    .spyOn(window, "addEventListener")
    .mockImplementation((type, listener, options) => {
      online(type, listener, options);
      if (type === "online") fail("online listener");
    });
  const visibility = document.addEventListener.bind(document);
  jest
    .spyOn(document, "addEventListener")
    .mockImplementation((type, listener, options) => {
      visibility(type, listener, options);
      if (type === "visibilitychange") fail("visibility listener");
    });
  const onlineRemove = jest.spyOn(window, "removeEventListener");
  const visibilityRemove = jest.spyOn(document, "removeEventListener");
  const { uploader, onError } = setup();
  const rejected = expect(uploader.start()).rejects.toBe(failure);
  await Promise.resolve();
  if (point === "flush") workers[0].emit({ type: "ready" });
  await rejected;
  expect(onError).toHaveBeenCalledTimes(1);
  expect(onError.mock.calls[0][0].error).toBe(failure);
  const abandoned = workers[0];
  if (abandoned) {
    expect(abandoned.terminate).toHaveBeenCalledTimes(1);
    expect(abandoned.listeners.size).toBe(0);
    expect(abandoned.onerror).toBeNull();
  }
  expect(onlineRemove).toHaveBeenCalled();
  expect(visibilityRemove).toHaveBeenCalled();
  const retry = uploader.start();
  await Promise.resolve();
  workers[workers.length - 1].emit({ type: "ready" });
  await retry;
  expect(workers[workers.length - 1].terminate).not.toHaveBeenCalled();
});

test("preparation failure is observable, preserving the original rejection even if the observer throws", async () => {
  jest
    .spyOn(UploadQueueStore.prototype, "prepareQueueForUploadSession")
    .mockRejectedValueOnce(failure);
  const onError = jest.fn<(event: UploaderErrorEvent) => void>(() => {
    throw new Error("observer failure");
  });
  const { uploader } = setup({ onError });
  await expect(uploader.start()).rejects.toBe(failure);
  expect(onError).toHaveBeenCalledTimes(1);
  expect(onError).toHaveBeenCalledWith({
    phase: "preparation",
    error: failure,
  });
  expect(workers).toHaveLength(0);
  const retry = uploader.start();
  await Promise.resolve();
  workers[0].emit({ type: "ready" });
  await retry;
});

test("startup timeout is bounded, reported once, cleared, and retryable", async () => {
  jest.useFakeTimers();
  const { uploader, onError } = setup({ startupTimeoutMs: 123 });
  const rejected = expect(uploader.start()).rejects.toThrow("timed out");
  await jest.advanceTimersByTimeAsync(123);
  await rejected;
  expect(onError).toHaveBeenCalledTimes(1);
  expect(onError.mock.calls[0][0].phase).toBe("startup");
  expect(workers[0].terminate).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
  const retry = uploader.start();
  await Promise.resolve();
  workers[1].emit({ type: "ready" });
  await retry;
  expect(jest.getTimerCount()).toBe(0);
});

test.each(["resolve", "reject"])(
  "stop during preparation prevents stale worker creation after %s",
  async (outcome) => {
    const oldPreparation = deferred<number>();
    const replacementPreparation = deferred<number>();
    jest
      .spyOn(UploadQueueStore.prototype, "prepareQueueForUploadSession")
      .mockReturnValueOnce(oldPreparation.promise)
      .mockReturnValueOnce(replacementPreparation.promise);
    const { uploader, onError } = setup();
    const cancelled = expect(uploader.start()).rejects.toBeInstanceOf(
      UploaderStartupCancelledError,
    );
    expect(workers).toHaveLength(0);
    uploader.stop();
    await cancelled;
    const retry = uploader.start();
    expect(workers).toHaveLength(0);
    if (outcome === "resolve") oldPreparation.resolve(0);
    else oldPreparation.reject(failure);
    await oldPreparation.promise.catch(() => undefined);
    expect(workers).toHaveLength(0);
    replacementPreparation.resolve(0);
    await replacementPreparation.promise;
    workers[0].emit({ type: "ready" });
    await retry;
    expect(onError).not.toHaveBeenCalled();
    expect(workers).toHaveLength(1);
    expect(workers[0].terminate).not.toHaveBeenCalled();
  },
);

test("timeout covers preparation and stale completion cannot create a worker", async () => {
  jest.useFakeTimers();
  const preparation = deferred<number>();
  jest
    .spyOn(UploadQueueStore.prototype, "prepareQueueForUploadSession")
    .mockReturnValueOnce(preparation.promise);
  const { uploader, onError } = setup({ startupTimeoutMs: 123 });
  const rejected = expect(uploader.start()).rejects.toThrow("timed out");
  await jest.advanceTimersByTimeAsync(123);
  await rejected;
  expect(workers).toHaveLength(0);
  preparation.resolve(0);
  await preparation.promise;
  expect(workers).toHaveLength(0);
  expect(onError).toHaveBeenCalledTimes(1);
  const retry = uploader.start();
  await Promise.resolve();
  workers[0].emit({ type: "ready" });
  await retry;
});

test.each(["message", "onerror"])(
  "fatal %s after readiness reports once and stops; delivery failures stay onStatus",
  async (channel) => {
    const onStatus = jest.fn();
    const { uploader, onError } = setup({ onStatus });
    const startup = uploader.start();
    await Promise.resolve();
    workers[0].emit({ type: "ready" });
    await startup;
    workers[0].emit({
      type: "status",
      event: { type: "failed", uploadId: "delivery-1" },
    });
    expect(onStatus).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    const message = [...workers[0].listeners][0];
    const error = workers[0].onerror!;
    if (channel === "message")
      workers[0].emit({
        type: "error",
        message: "worker failed",
        phase: "worker",
      });
    else error(new ErrorEvent("error", { error: failure }));
    message(
      new MessageEvent("message", {
        data: { type: "error", message: "duplicate" },
      }),
    );
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].phase).toBe("worker");
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
  },
);

test("worker database/configuration failure rejects readiness", async () => {
  const { uploader, onError } = setup();
  const rejected = expect(uploader.start()).rejects.toThrow(
    "database unavailable",
  );
  await Promise.resolve();
  workers[0].emit({
    type: "error",
    phase: "startup",
    message: "database unavailable",
  });
  await rejected;
  expect(onError).toHaveBeenCalledTimes(1);
});

test("autoStart handles startup rejection without throwing or an unhandled rejection", async () => {
  failureAt = "construction";
  const error = deferred<UploaderErrorEvent>();
  const onError = jest.fn((event: UploaderErrorEvent) => error.resolve(event));
  expect(() => setup({ autoStart: true, onError })).not.toThrow();
  expect((await error.promise).error).toBe(failure);
  await Promise.resolve();
  expect(onError).toHaveBeenCalledTimes(1);
});

test.each([0, -1, 1.5, NaN, Infinity, 2 ** 31, null, "100"])(
  "rejects invalid startup timeout %p",
  (startupTimeoutMs) => {
    expect(() =>
      setup({ startupTimeoutMs } as Partial<
        ConstructorParameters<typeof Uploader>[0]
      >),
    ).toThrow("startupTimeoutMs");
  },
);

test("local-only rejects lifecycle-only options", () => {
  const { db } = setup();
  expect(
    () => new Uploader({ db, upload: false, startupTimeoutMs: 1 } as never),
  ).toThrow("startupTimeoutMs");
  expect(
    () => new Uploader({ db, upload: false, onError: () => {} } as never),
  ).toThrow("onError");
});
