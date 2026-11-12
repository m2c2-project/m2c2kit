import { expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import {
  ActivityType,
  type ActivityResultsEvent,
  M2c2KitHelpers,
} from "@m2c2kit/core";
import { LocalDatabase } from "@m2c2kit/db";
import { Uploader } from "../Uploader";
import { UploadQueueStore } from "../UploadQueueStore";
import { UploaderWorkerRunner } from "../UploaderWorkerRunner";
import type {
  UploaderWorkerMessage,
  UploaderWorkerOutboundMessage,
} from "../UploaderWorkerTypes";
import process from "node:process";

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}

// Keep observer polling out of the spy that tracks runner timer scheduling.
const scheduleTurn = globalThis.setTimeout.bind(globalThis);
const nextTurn = () => new Promise<void>((resolve) => scheduleTurn(resolve, 0));

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let turn = 0; turn < 100; turn++) {
    if (predicate()) return;
    await nextTurn();
  }
  throw new Error(
    "Worker did not report its error within 100 event-loop turns.",
  );
}

test("real worker reports a wake timer claim failure without changing durable data", async () => {
  const databaseName = `m2c2-worker-timer-${crypto.randomUUID()}`;
  const db = new LocalDatabase({ databaseName });
  const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  const fetchMock = jest.fn<typeof fetch>();
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: fetchMock,
  });
  const addListener = jest.spyOn(self, "addEventListener");
  let signalReady!: () => void;
  const ready = new Promise<void>((resolve) => {
    signalReady = resolve;
  });
  const postMessage = jest
    .spyOn(self, "postMessage")
    .mockImplementation((message) => {
      if (message.type === "ready") signalReady();
    });
  // Capture all connections, including the one constructed inside the worker.
  const open = jest.spyOn(LocalDatabase.prototype, "open");
  const flush = jest.spyOn(UploaderWorkerRunner.prototype, "flush");
  const timeout = jest.spyOn(globalThis, "setTimeout");
  const unhandled: unknown[] = [];
  const observeRejection = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", observeRejection);
  const errors = () =>
    postMessage.mock.calls
      .map(([message]) => message as UploaderWorkerOutboundMessage)
      .filter((message) => message.type === "error");

  try {
    const documentUuid = crypto.randomUUID();
    const files = [
      {
        documentUuid,
        fileUuid: crypto.randomUUID(),
        file: new File([new Uint8Array([0, 255, 10, 128])], "trial.bin", {
          type: "application/octet-stream",
          lastModified: 1700000000000,
        }),
      },
    ];
    const event: ActivityResultsEvent = {
      target: { type: ActivityType.Game } as ActivityResultsEvent["target"],
      type: "ActivityResults",
      documentUuid: documentUuid,
      data: { document_uuid: documentUuid },
      newData: { document_uuid: documentUuid },
      dataSchema: {},
      newDataSchema: {},
      dataType: "Trial",
      activityConfiguration: {},
      activityConfigurationSchema: {},
      activityMetrics: [],
      files,
      newFiles: files,
      iso8601Timestamp: "2026-01-02T03:04:05.678Z",
      timestamp: Date.parse("2026-01-02T03:04:05.678Z"),
    };
    const uploader = new Uploader({
      db,
      endpoint: "https://upload.example.test/results",
      fileEndpoint:
        "https://upload.example.test/results/{documentUuid}/files/{fileUuid}",
    });
    await uploader.enqueue(event);
    const availableAfter = Date.now() + 60_000;
    await db.durableQueue.toCollection().modify({
      available_after_timestamp: availableAfter,
    });
    const snapshot = async () => ({
      queue: await db.durableQueue.toArray(),
      records: await db.records.toArray(),
      files: await db.recordFiles.toArray(),
    });
    const before = await snapshot();
    expect(before.queue).toHaveLength(2);
    expect(before.records).toHaveLength(1);
    expect(before.files).toHaveLength(1);

    // This file loads the worker only once so its real listener is registered.
    jest.requireActual("../uploaderWorker");
    const registration = addListener.mock.calls.find(
      ([type]) => type === "message",
    );
    const handleMessage = registration?.[1] as (
      event: MessageEvent<UploaderWorkerMessage>,
    ) => void;
    expect(handleMessage).toBeDefined();
    handleMessage(
      new MessageEvent("message", {
        data: {
          type: "configure",
          databaseName,
          batchSize: 5,
          lockTimeoutMs: 60_000,
          deleteSucceededUploads: true,
        },
      }),
    );
    await ready;
    handleMessage(new MessageEvent("message", { data: { type: "flush" } }));
    expect(flush).toHaveBeenCalledTimes(1);
    await flush.mock.results[0].value;

    const wakeTimers = () =>
      M2c2KitHelpers.flatMap(timeout.mock.calls, ([callback, delay], index) =>
        typeof delay === "number" && delay > 30_000
          ? [
              {
                callback,
                handle: timeout.mock.results[index].value as ReturnType<
                  typeof setTimeout
                >,
              },
            ]
          : [],
      );
    expect(wakeTimers()).toHaveLength(1);
    const wake = wakeTimers()[0];
    clearTimeout(wake.handle);
    expect(errors()).toEqual([]);
    const claim = jest
      .spyOn(UploadQueueStore.prototype, "claimDurableQueueItems")
      .mockRejectedValueOnce(new Error("timer claim failed"));
    const scheduledBeforeFailure = timeout.mock.calls.length;

    // Do not handle the promise exposed by the flush spy: the timer must own it.
    (wake.callback as () => void)();
    await waitFor(() => errors().length > 0);
    await nextTurn();
    expect(flush).toHaveBeenCalledTimes(2);
    expect(claim).toHaveBeenCalledTimes(1);
    expect(errors()).toEqual([
      { type: "error", phase: "worker", message: "timer claim failed" },
    ]);
    expect(unhandled).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(timeout).toHaveBeenCalledTimes(scheduledBeforeFailure);
    expect(await snapshot()).toEqual(before);
    expect(wakeTimers()).toHaveLength(1);

    // Message-triggered failures share the same normalization, including strings.
    for (const [reason, message] of [
      [new Error("message claim failed"), "message claim failed"],
      ["non-Error failure", "Unknown worker error."],
    ] as const) {
      postMessage.mockClear();
      claim.mockRejectedValueOnce(reason);
      handleMessage(new MessageEvent("message", { data: { type: "flush" } }));
      await waitFor(() => errors().length > 0);
      await nextTurn();
      expect(errors()).toEqual([{ type: "error", phase: "worker", message }]);
    }
    expect(unhandled).toEqual([]);
  } finally {
    for (const [index, [, delay]] of timeout.mock.calls.entries()) {
      if (typeof delay === "number" && delay > 30_000) {
        clearTimeout(
          timeout.mock.results[index].value as ReturnType<typeof setTimeout>,
        );
      }
    }
    for (const [type, listener] of addListener.mock.calls) {
      self.removeEventListener(type, listener);
    }
    process.removeListener("unhandledRejection", observeRejection);
    const connections = new Set([
      db,
      ...open.mock.contexts.filter(
        (connection): connection is LocalDatabase =>
          connection instanceof LocalDatabase,
      ),
    ]);
    jest.restoreAllMocks();
    if (fetchDescriptor) {
      Object.defineProperty(globalThis, "fetch", fetchDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "fetch");
    }
    for (const connection of connections) connection.close();
    await Dexie.delete(databaseName);
  }
});
