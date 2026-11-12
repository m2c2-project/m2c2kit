import { expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { LocalDatabase } from "@m2c2kit/db";
import { Uploader, type UploaderErrorEvent } from "../Uploader";
import { UploaderWorkerRunner } from "../UploaderWorkerRunner";
import { UploadQueueStore } from "../UploadQueueStore";
import type {
  UploaderWorkerMessage,
  UploaderWorkerOutboundMessage,
} from "../UploaderWorkerTypes";
if (typeof globalThis.structuredClone !== "function")
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
test("real worker wake failure reaches the public onError observer and preserves durable work", async () => {
  const name = `error-observer-${crypto.randomUUID()}`;
  const db = new LocalDatabase({ databaseName: name });
  const originalWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  const fetchFn = jest.fn<typeof fetch>();
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: fetchFn,
  });
  let handle!: (event: MessageEvent<UploaderWorkerMessage>) => void;
  let bridge!: WorkerBridge;
  class WorkerBridge {
    onerror: ((event: ErrorEvent) => void) | null = null;
    readonly listeners = new Set<
      (event: MessageEvent<UploaderWorkerOutboundMessage>) => void
    >();
    readonly terminate = jest.fn();
    constructor() {
      bridge = this;
    }
    addEventListener(
      _type: string,
      listener: (event: MessageEvent<UploaderWorkerOutboundMessage>) => void,
    ) {
      this.listeners.add(listener);
    }
    removeEventListener(
      _type: string,
      listener: (event: MessageEvent<UploaderWorkerOutboundMessage>) => void,
    ) {
      this.listeners.delete(listener);
    }
    postMessage(message: UploaderWorkerMessage) {
      handle(new MessageEvent("message", { data: message }));
    }
  }
  Object.defineProperty(globalThis, "Worker", {
    configurable: true,
    value: WorkerBridge,
  });
  const open = jest.spyOn(LocalDatabase.prototype, "open");
  const registration = jest.spyOn(self, "addEventListener");
  jest
    .spyOn(self, "postMessage")
    .mockImplementation((message: UploaderWorkerOutboundMessage) => {
      for (const listener of bridge.listeners)
        listener(new MessageEvent("message", { data: message }));
    });
  const flushing = jest.spyOn(UploaderWorkerRunner.prototype, "flush");
  const timers = jest.spyOn(globalThis, "setTimeout");
  let received!: (event: UploaderErrorEvent) => void;
  const failed = new Promise<UploaderErrorEvent>((resolve) => {
    received = resolve;
  });
  const onError = jest.fn((event: UploaderErrorEvent) => received(event));
  const uploader = new Uploader({
    db,
    endpoint: "https://receiver.test/records",
    onError,
  });
  jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    await db.durableQueue.put({
      schema_version: 1,
      id: "pending",
      status: "queued",
      created_timestamp: 1,
      updated_timestamp: 1,
      available_after_timestamp: Date.now() + 120000,
      attempt_count: 0,
      payload: {
        schema_version: 2,
        request: {
          schema_version: 2,
          method: "POST",
          url: "https://receiver.test/records",
          body: { schema_version: 1, kind: "json", value: { saved: true } },
        },
      },
    });
    jest.requireActual("../uploaderWorker");
    handle = registration.mock.calls.find(
      ([type]) => type === "message",
    )![1] as typeof handle;
    await uploader.start();
    await flushing.mock.results[0].value;
    const before = await db.durableQueue.toArray();
    const index = timers.mock.calls.findIndex(
      ([, delay]) => typeof delay === "number" && delay > 30000,
    );
    expect(index).toBeGreaterThanOrEqual(0);
    clearTimeout(
      timers.mock.results[index].value as ReturnType<typeof setTimeout>,
    );
    const claim = jest
      .spyOn(UploadQueueStore.prototype, "claimDurableQueueItems")
      .mockRejectedValueOnce(new Error("wake claim failed"));
    (timers.mock.calls[index][0] as () => void)();
    const observed = await failed;
    expect(observed.phase).toBe("worker");
    expect((observed.error as Error).message).toBe("wake claim failed");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(claim).toHaveBeenCalledTimes(1);
    expect(bridge.terminate).toHaveBeenCalledTimes(1);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await db.durableQueue.toArray()).toEqual(before);
  } finally {
    uploader.stop();
    for (const [type, listener] of registration.mock.calls)
      if (type === "message" && listener)
        self.removeEventListener(type, listener);
    for (const database of new Set(open.mock.contexts as LocalDatabase[]))
      database.close();
    jest.restoreAllMocks();
    if (originalWorker)
      Object.defineProperty(globalThis, "Worker", originalWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
    if (originalFetch)
      Object.defineProperty(globalThis, "fetch", originalFetch);
    else Reflect.deleteProperty(globalThis, "fetch");
    db.close();
    await Dexie.delete(name);
  }
});
