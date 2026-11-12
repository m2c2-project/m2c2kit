import { expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { LocalDatabase } from "@m2c2kit/db";
import type {
  UploaderWorkerMessage,
  UploaderWorkerOutboundMessage,
} from "../UploaderWorkerTypes";
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
test("real worker reports DB failure as startup error and awaits DB readiness before ready", async () => {
  const databaseName = `worker-readiness-${crypto.randomUUID()}`;
  const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: jest.fn(),
  });
  const first = deferred<void>(),
    second = deferred<void>();
  const errorReceived = deferred<UploaderWorkerOutboundMessage>(),
    readyReceived = deferred<void>();
  const opened: LocalDatabase[] = [];
  jest
    .spyOn(LocalDatabase.prototype, "open")
    .mockImplementationOnce(function (this: LocalDatabase) {
      opened.push(this);
      return Dexie.Promise.resolve(first.promise).then(() => this);
    })
    .mockImplementationOnce(function (this: LocalDatabase) {
      opened.push(this);
      return Dexie.Promise.resolve(second.promise).then(() => this);
    });
  const registrations = jest.spyOn(self, "addEventListener");
  const post = jest
    .spyOn(self, "postMessage")
    .mockImplementation((message: UploaderWorkerOutboundMessage) => {
      if (message.type === "error") errorReceived.resolve(message);
      if (message.type === "ready") readyReceived.resolve();
    });
  try {
    jest.requireActual("../uploaderWorker");
    const handle = registrations.mock.calls.find(
      ([type]) => type === "message",
    )![1] as (event: MessageEvent<UploaderWorkerMessage>) => void;
    const configure = () =>
      handle(
        new MessageEvent("message", {
          data: {
            type: "configure",
            databaseName,
            batchSize: 5,
            lockTimeoutMs: 60000,
            deleteSucceededUploads: true,
          },
        }),
      );
    configure();
    expect(post).not.toHaveBeenCalled();
    first.reject(new Error("database unavailable"));
    expect(await errorReceived.promise).toEqual({
      type: "error",
      phase: "startup",
      message: "database unavailable",
    });
    configure();
    expect(post).toHaveBeenCalledTimes(1);
    second.resolve();
    await readyReceived.promise;
    expect(post).toHaveBeenLastCalledWith({ type: "ready" });
  } finally {
    for (const [type, listener] of registrations.mock.calls)
      if (type === "message" && listener)
        self.removeEventListener(type, listener);
    opened.forEach((db) => db.close());
    jest.restoreAllMocks();
    if (fetchDescriptor)
      Object.defineProperty(globalThis, "fetch", fetchDescriptor);
    else Reflect.deleteProperty(globalThis, "fetch");
    await Dexie.delete(databaseName);
  }
});
