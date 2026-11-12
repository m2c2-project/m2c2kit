import { afterEach, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { LocalDatabase } from "@m2c2kit/db";
import type {
  UploaderWorkerMessage,
  UploaderWorkerOutboundMessage,
} from "../UploaderWorkerTypes";

const originalNavigator = Object.getOwnPropertyDescriptor(
  globalThis,
  "navigator",
);
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch");
const names: string[] = [];
const connections: LocalDatabase[] = [];
if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T) =>
    JSON.parse(JSON.stringify(value)) as T;
}
// Exercise the real worker configure handler, including its LocalDatabase open.
const addListener = jest.spyOn(self, "addEventListener");
jest.requireActual("../uploaderWorker");
const handler = addListener.mock.calls.find(
  ([type]) => type === "message",
)?.[1] as (event: MessageEvent<UploaderWorkerMessage>) => void;
addListener.mockRestore();

afterEach(async () => {
  jest.restoreAllMocks();
  connections.splice(0).forEach((db) => db.close());
  if (originalNavigator)
    Object.defineProperty(globalThis, "navigator", originalNavigator);
  else Reflect.deleteProperty(globalThis, "navigator");
  if (originalFetch) Object.defineProperty(globalThis, "fetch", originalFetch);
  else Reflect.deleteProperty(globalThis, "fetch");
  await Promise.all(names.splice(0).map((name) => Dexie.delete(name)));
});

test.each([false, true])(
  "worker v1 entry uses shared policy (Web Locks=%p)",
  async (withLocks) => {
    const fetching = jest.fn<typeof fetch>();
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      value: fetching,
    });
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: withLocks
        ? {
            locks: {
              request: (
                _name: string,
                _options: unknown,
                callback: () => Promise<void>,
              ) => callback(),
            },
          }
        : {},
    });
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const name = `worker-initialization-${crypto.randomUUID()}`;
    names.push(name);
    const fixture = new Dexie(name);
    fixture
      .version(1)
      .stores({ activityResults: "document_uuid", keyValueStore: "key" });
    await fixture.open();
    await fixture.table("activityResults").put({ document_uuid: "legacy" });
    await fixture.table("keyValueStore").put({ key: "legacy", value: 42 });
    fixture.close();
    const open = LocalDatabase.prototype.open;
    jest.spyOn(LocalDatabase.prototype, "open").mockImplementation(function (
      this: LocalDatabase,
    ) {
      connections.push(this);
      return open.call(this);
    });
    let report!: (message: UploaderWorkerOutboundMessage) => void;
    const reported = new Promise<UploaderWorkerOutboundMessage>((resolve) => {
      report = resolve;
    });
    const post = jest
      .spyOn(self, "postMessage")
      .mockImplementation((message) =>
        report(message as UploaderWorkerOutboundMessage),
      );
    const deleting = jest.spyOn(indexedDB, "deleteDatabase");
    handler(
      new MessageEvent("message", {
        data: {
          type: "configure",
          databaseName: name,
          batchSize: 5,
          lockTimeoutMs: 60_000,
          deleteSucceededUploads: true,
        },
      }),
    );
    const message = await reported;
    expect(post).toHaveBeenCalledTimes(1);
    expect(fetching).not.toHaveBeenCalled();
    if (withLocks) {
      expect(message).toEqual({ type: "ready" });
      expect(deleting).toHaveBeenCalledTimes(1);
      expect(connections[0].backendDB().version).toBe(20);
      expect(await connections[0].records.count()).toBe(0);
      expect(await connections[0].durableQueue.count()).toBe(0);
    } else {
      expect(message).toMatchObject({
        type: "error",
        phase: "startup",
        message: expect.stringContaining("requires Web Locks"),
      });
      expect(deleting).not.toHaveBeenCalled();
      await fixture.open();
      try {
        expect(fixture.backendDB().version).toBe(10);
        expect(await fixture.table("activityResults").toArray()).toEqual([
          { document_uuid: "legacy" },
        ]);
        expect(await fixture.table("keyValueStore").toArray()).toEqual([
          { key: "legacy", value: 42 },
        ]);
      } finally {
        fixture.close();
      }
    }
  },
);
