import { expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { ActivityType, type ActivityResultsEvent } from "@m2c2kit/core";
import { LocalDatabase } from "@m2c2kit/db";
import { Uploader } from "../Uploader";
import type { UploaderWorkerMessage } from "../UploaderWorkerTypes";

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}

test("real worker configure and flush accept a short request timeout with a safe lock", async () => {
  const databaseName = `m2c2-worker-configure-${crypto.randomUUID()}`;
  const db = new LocalDatabase({ databaseName });
  const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  const fetchMock = jest.fn(
    async () => ({ ok: true, status: 200 }) as Response,
  );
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

  try {
    jest.requireActual("../uploaderWorker");
    const registration = addListener.mock.calls.find(
      ([type]) => type === "message",
    );
    const handleMessage = registration?.[1] as (
      event: MessageEvent<UploaderWorkerMessage>,
    ) => void;
    expect(handleMessage).toBeDefined();

    const uploader = new Uploader({
      db,
      endpoint: "https://upload.example.test/results",
      retry: { requestTimeoutMs: 1_000 },
      lockTimeoutMs: 10_000,
    });
    const event: ActivityResultsEvent = {
      target: { type: ActivityType.Game } as ActivityResultsEvent["target"],
      type: "ActivityResults",
      documentUuid: "worker-configure-record",
      data: { document_uuid: "worker-configure-record" },
      newData: { document_uuid: "worker-configure-record" },
      iso8601Timestamp: "2026-01-02T03:04:05.678Z",
      newFiles: [],
      files: [],
      dataSchema: { type: "object" },
      newDataSchema: { type: "object" },
      timestamp: Date.parse("2026-01-02T03:04:05.678Z"),
      dataType: "Trial",
      activityConfiguration: {},
      activityConfigurationSchema: { type: "object" },
      activityMetrics: [],
    };
    await uploader.enqueue(event);

    handleMessage(
      new MessageEvent("message", {
        data: {
          type: "configure",
          databaseName,
          batchSize: 5,
          lockTimeoutMs: 10_000,
          deleteSucceededUploads: true,
        },
      }),
    );
    await ready;
    expect(postMessage).toHaveBeenCalledWith({ type: "ready" });

    handleMessage(new MessageEvent("message", { data: { type: "flush" } }));
    for (let i = 0; i < 100 && (await db.durableQueue.count()) > 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(db.durableQueue.count()).resolves.toBe(0);
    expect(
      postMessage.mock.calls.some(([message]) => message.type === "error"),
    ).toBe(false);
  } finally {
    for (const [type, listener] of addListener.mock.calls) {
      if (type === "message" && listener)
        self.removeEventListener(type, listener);
    }
    jest.restoreAllMocks();
    if (fetchDescriptor) {
      Object.defineProperty(globalThis, "fetch", fetchDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "fetch");
    }
    db.close();
    await Dexie.delete(databaseName);
  }
});
