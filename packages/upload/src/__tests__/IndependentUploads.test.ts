import { afterEach, describe, expect, jest, test } from "@jest/globals";
import Dexie from "dexie";
import { ActivityType, Uuid } from "@m2c2kit/core";
import type { ActivityResultsEvent } from "@m2c2kit/core";
import { LocalDatabase } from "@m2c2kit/db";
import { Uploader } from "../Uploader";
import type { UploadStatusEvent } from "../Uploader";
import { UploadQueueStore } from "../UploadQueueStore";
import type { UploadQueueItem } from "../UploadQueueTypes";
import { UploaderWorkerRunner } from "../UploaderWorkerRunner";

if (typeof globalThis.structuredClone !== "function") {
  globalThis.structuredClone = <T>(value: T): T =>
    JSON.parse(JSON.stringify(value)) as T;
}
const databases: LocalDatabase[] = [];
function database(): LocalDatabase {
  const db = new LocalDatabase({
    databaseName: `independent-${crypto.randomUUID()}`,
  });
  databases.push(db);
  return db;
}
function event(id = crypto.randomUUID(), count = 2): ActivityResultsEvent {
  const files = Array.from({ length: count }, (_, index) => ({
    fileUuid: crypto.randomUUID(),
    documentUuid: id,
    file: new File(
      index === 0 ? [new Uint8Array([0, 255, 10, 128])] : [],
      `${index}.bin`,
      {
        type: index === 0 ? "application/octet-stream" : "text/plain",
        lastModified: 1700000000000 + index,
      },
    ),
  }));
  return {
    type: "ActivityResults",
    documentUuid: id,
    target: { type: ActivityType.Game } as ActivityResultsEvent["target"],
    timestamp: 1700000000000,
    iso8601Timestamp: "2023-11-14T22:13:20.000Z",
    newData: { document_uuid: id },
    data: { document_uuid: id },
    newDataSchema: {},
    dataSchema: {},
    newFiles: files,
    files,
    dataType: "Trial",
    activityConfiguration: {},
    activityConfigurationSchema: {},
    activityMetrics: [],
  };
}
function destination(host = "one") {
  return {
    endpoint: `https://${host}.example.test/records`,
    fileEndpoint: `https://${host}.example.test/records/{documentUuid}/files/{fileUuid}`,
  };
}
async function rows(db: LocalDatabase): Promise<UploadQueueItem[]> {
  return (await db.durableQueue.toArray()) as UploadQueueItem[];
}
/** Supply browser File prototypes which fake-indexeddb's JSON clone cannot retain. */
function browserFiles(db: LocalDatabase, source: ActivityResultsEvent): void {
  const original = db.recordFiles.bulkGet.bind(db.recordFiles);
  jest.spyOn(db.recordFiles, "bulkGet").mockImplementation((keys) =>
    original(keys).then((stored) =>
      stored.map((row) =>
        row === undefined
          ? undefined
          : {
              ...row,
              data: source.newFiles.find((file) => file.fileUuid === row.id)!
                .file,
            },
      ),
    ),
  );
}
function response(status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
  } as Response;
}
async function bytes(blob: Blob): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(Array.from(new Uint8Array(reader.result as ArrayBuffer)));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}
afterEach(async () => {
  jest.restoreAllMocks();
  for (const db of databases.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});

describe("independent record and binary delivery", () => {
  test("atomic fan-out shares stable file IDs and snapshots an ordered manifest without mutating the event", async () => {
    const db = database();
    const source = event();
    Object.freeze(source.newData);
    Object.freeze(source);
    const queued: UploadStatusEvent[] = [];
    const uploader = new Uploader({
      db,
      endpoints: [destination(), destination("two")],
      onStatus: (status) => queued.push(status),
    });
    const id = await uploader.enqueue(source);
    const items = await rows(db);
    expect(source.newFiles.every((file) => Uuid.isValid(file.fileUuid))).toBe(
      true,
    );
    expect(items).toHaveLength(6);
    expect(new Set(items.map((item) => item.id)).size).toBe(6);
    expect(
      items.filter((item) => item.payload.request.body.kind === "record"),
    ).toHaveLength(2);
    expect(await db.recordFiles.count()).toBe(2);
    const record = await db.records.get(id);
    expect(record?.content).toEqual(source.newData);
    expect(record?.context).toEqual({
      files: source.newFiles.map(({ fileUuid, file }) => ({
        file_uuid: fileUuid,
        filename: file.name,
        content_type: file.type,
        size_bytes: file.size,
        last_modified_timestamp: file.lastModified,
      })),
    });
    expect(source).not.toHaveProperty("context");
    expect(source.newData).not.toHaveProperty("files");
    expect(items.every((item) => item.source_record_id === id)).toBe(true);
    expect(
      items.every((item) => !JSON.stringify(item.payload).includes("file_ids")),
    ).toBe(true);
    expect(queued).toHaveLength(6);
    expect(
      queued.filter((status) => status.resourceKind === "file"),
    ).toHaveLength(4);
    expect(
      queued.every(
        (status) => status.sourceRecordId === id && status.destinationId,
      ),
    ).toBe(true);
    expect(
      items.every(
        (item) => item.id !== item.payload.request.headers?.["Idempotency-Key"],
      ),
    ).toBe(true);
    await uploader.enqueue(source);
    expect(await rows(db)).toEqual(items);
    expect(queued).toHaveLength(6);
  });

  test("sends DbRecord JSON and exact raw File bodies, including zero bytes, to both destinations", async () => {
    const db = database();
    const source = event();
    await new Uploader({
      db,
      endpoints: [destination(), destination("two")],
    }).enqueue(source);
    const expectedRecord = await db.records.get(
      source.newData.document_uuid as string,
    );
    browserFiles(db, source);
    const requests: { url: string; init: RequestInit }[] = [];
    const status: UploadStatusEvent[] = [];
    const runner = new UploaderWorkerRunner({
      db,
      onStatus: (value) => status.push(value),
      fetchFn: (async (url, init) => {
        requests.push({ url: String(url), init: init! });
        return response();
      }) as typeof fetch,
    });
    await runner.flush();
    expect(requests).toHaveLength(6);
    for (const host of ["one", "two"]) {
      const json = requests.find(
        (request) => request.url === destination(host).endpoint,
      )!;
      expect(JSON.parse(json.init.body as string)).toEqual(expectedRecord);
      expect(json.init.method).toBe("POST");
      expect(json.init.headers).toEqual({
        "Content-Type": "application/json",
        "Idempotency-Key": source.newData.document_uuid,
      });
      for (const file of source.newFiles) {
        const binary = requests.find(
          (request) =>
            request.url ===
            `${destination(host).endpoint}/${file.documentUuid}/files/${file.fileUuid}`,
        )!;
        expect(binary.init.method).toBe("PUT");
        expect(binary.init.body).toBe(file.file);
        expect(binary.init.body).not.toBeInstanceOf(FormData);
        expect(binary.init.headers).toEqual({
          "Content-Type": file.file.type,
          "Idempotency-Key": file.fileUuid,
        });
        await expect(bytes(binary.init.body as File)).resolves.toEqual(
          file === source.newFiles[0] ? [0, 255, 10, 128] : [],
        );
      }
    }
    expect(status.filter((value) => value.type === "succeeded")).toHaveLength(
      6,
    );
    expect(
      status
        .filter((value) => value.type === "succeeded")
        .every(
          (value) =>
            value.resourceKind && value.sourceRecordId && value.destinationId,
        ),
    ).toBe(true);
    expect(await rows(db)).toHaveLength(0);
    expect(await db.records.count()).toBe(0);
    expect(await db.recordFiles.count()).toBe(0);
  });

  test.each(["record", "file"] as const)(
    "only retries a failed %s after runner restart, preserving successful resources and keys",
    async (failedKind) => {
      const db = database();
      const source = event();
      await new Uploader({
        db,
        endpoints: [destination(), destination("two")],
        retry: { initialDelayMs: 60000, jitterRatio: 0 },
      }).enqueue(source);
      browserFiles(db, source);
      const initial = await rows(db);
      const failed = initial.find(
        (item) =>
          item.payload.destination_id === destination().endpoint &&
          item.payload.request.body.kind === failedKind,
      )!;
      const seen: string[] = [];
      const fetchFn = jest.fn(
        async (_url: RequestInfo | URL, init?: RequestInit) => {
          const key = (init!.headers as Record<string, string>)[
            "Idempotency-Key"
          ];
          seen.push(key);
          return response(
            key === failed.payload.request.headers!["Idempotency-Key"] &&
              _url === failed.payload.request.url
              ? 503
              : 200,
          );
        },
      );
      const runner = new UploaderWorkerRunner({
        db,
        fetchFn: fetchFn as typeof fetch,
        // All deliveries must start before a failure can cool down an unclaimed sibling.
        batchSize: initial.length,
      });
      await runner.flush();
      expect(await rows(db)).toEqual([
        expect.objectContaining({
          id: failed.id,
          status: "queued",
          attempt_count: 1,
        }),
      ]);
      expect(await db.recordFiles.count()).toBe(2);
      const now = Date.now();
      jest.spyOn(Date, "now").mockReturnValue(now + 120000);
      // Calling flush clears the old runner's wake timer. New runner then proves durable recovery.
      await new UploadQueueStore(db).prepareQueueForUploadSession();
      fetchFn.mockImplementation(async (_url, init) => {
        seen.push((init!.headers as Record<string, string>)["Idempotency-Key"]);
        return response();
      });
      await new UploaderWorkerRunner({
        db,
        fetchFn: fetchFn as typeof fetch,
      }).flush();
      // Clear the original runner timer; it must not replay completed deliveries.
      await runner.flush();
      expect(fetchFn).toHaveBeenCalledTimes(7);
      expect(seen[6]).toBe(failed.payload.request.headers!["Idempotency-Key"]);
      expect(await rows(db)).toHaveLength(0);
      expect(await db.records.count()).toBe(0);
    },
  );

  test.each([
    "missing",
    "record_id",
    "filename",
    "content_type",
    "size_bytes",
    "last_modified_timestamp",
    "created_timestamp",
  ])(
    "%s corruption fails only one file and leaves JSON and its sibling deliverable",
    async (field) => {
      const db = database();
      const source = event();
      await new Uploader({ db, ...destination() }).enqueue(source);
      const fileId = source.newFiles[0].fileUuid;
      if (field === "missing") await db.recordFiles.delete(fileId);
      else
        await db.recordFiles.update(fileId, {
          [field]:
            field.endsWith("timestamp") || field === "size_bytes"
              ? NaN
              : "corrupt",
        });
      browserFiles(db, source);
      const requests: RequestInit[] = [];
      await new UploaderWorkerRunner({
        db,
        fetchFn: (async (_url, init) => {
          requests.push(init!);
          return response();
        }) as typeof fetch,
      }).flush();
      expect(requests).toHaveLength(2);
      expect(requests.filter((init) => init.method === "POST")).toHaveLength(1);
      expect(requests.find((init) => init.method === "PUT")!.body).toBe(
        source.newFiles[1].file,
      );
      expect(await rows(db)).toEqual([
        expect.objectContaining({
          status: "failed",
          last_error: expect.objectContaining({
            kind: field === "missing" ? "missing_file" : "invalid_file",
          }),
        }),
      ]);
      expect(await db.records.count()).toBe(1);
    },
  );

  test("JSON serialization does not read the file store", async () => {
    const db = database();
    const source = event();
    await new Uploader({
      db,
      ...destination(),
      deleteSucceededUploads: false,
    }).enqueue(source);
    for (const row of await rows(db))
      if (row.payload.request.body.kind === "file")
        await db.durableQueue.update(row.id, { status: "failed" });
    const loadFiles = jest
      .spyOn(db.recordFiles, "bulkGet")
      .mockRejectedValue(new Error("must not read files"));
    const fetchFn = jest.fn(async () => response());
    await new UploaderWorkerRunner({
      db,
      deleteSucceededUploads: false,
      fetchFn: fetchFn as typeof fetch,
    }).flush();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(loadFiles).not.toHaveBeenCalled();
  });

  test.each(["record", "file"] as const)(
    "cleanup is safe when %s finishes last, even with concurrent completions",
    async (lastKind) => {
      const db = database();
      const source = event();
      await new Uploader({
        db,
        endpoints: [destination(), destination("two")],
      }).enqueue(source);
      const items = await rows(db);
      const last = items.find(
        (item) => item.payload.request.body.kind === lastKind,
      )!;
      const store = new UploadQueueStore(db);
      await store.claimDurableQueueItems({
        limit: 6,
        lockOwner: "cleanup",
        lockTimeoutMs: 60000,
      });
      await Promise.all(
        items
          .filter((item) => item.id !== last.id)
          .map((item) =>
            store.markDurableQueueItemSucceeded({
              id: item.id,
              lockOwner: "cleanup",
              deleteSucceededUploads: true,
            }),
          ),
      );
      expect(await db.records.count()).toBe(1);
      expect(await db.recordFiles.count()).toBe(2);
      await expect(
        store.markDurableQueueItemSucceeded({
          id: last.id,
          lockOwner: "wrong-owner",
          deleteSucceededUploads: true,
        }),
      ).resolves.toBe(false);
      expect(await db.records.count()).toBe(1);
      await store.markDurableQueueItemSucceeded({
        id: last.id,
        lockOwner: "cleanup",
        deleteSucceededUploads: true,
      });
      expect(await db.records.count()).toBe(0);
      expect(await db.recordFiles.count()).toBe(0);
      const uploader = new Uploader({ db, ...destination() });
      await uploader.enqueue(source);
      const again = await rows(db);
      expect(
        again.every(
          (item) => !items.some((original) => original.id === item.id),
        ),
      ).toBe(true);
      expect(
        again
          .map((item) => item.payload.request.headers!["Idempotency-Key"])
          .sort(),
      ).toEqual(
        [
          source.newData.document_uuid,
          ...source.newFiles.map((file) => file.fileUuid),
        ].sort(),
      );
    },
  );

  test("retained history and local-only sources survive other sources' final cleanup", async () => {
    const db = database();
    const source = event();
    const local = event();
    const pending = event();
    await new Uploader({ db, upload: false }).enqueue(local);
    await new Uploader({
      db,
      ...destination(),
      deleteSucceededUploads: false,
    }).enqueue(source);
    browserFiles(db, source);
    await new UploaderWorkerRunner({
      db,
      deleteSucceededUploads: false,
      fetchFn: (async () => response()) as typeof fetch,
    }).flush();
    expect((await rows(db)).every((item) => item.status === "succeeded")).toBe(
      true,
    );
    expect(await rows(db)).toHaveLength(3);
    await new Uploader({ db, ...destination() }).enqueue(pending);
    const store = new UploadQueueStore(db);
    const claimed = await store.claimDurableQueueItems({
      limit: 3,
      lockOwner: "final",
      lockTimeoutMs: 60000,
    });
    await Promise.all(
      claimed.map((item) =>
        store.markDurableQueueItemSucceeded({
          id: item.id,
          lockOwner: "final",
          deleteSucceededUploads: true,
        }),
      ),
    );
    expect(await db.records.count()).toBe(2);
    expect(await db.recordFiles.count()).toBe(4);
    expect(
      await db.records.get(local.newData.document_uuid as string),
    ).toBeDefined();
  });
});

describe("ingestion and configuration boundaries", () => {
  test.each([undefined, "", "not-a-uuid"])(
    "rejects invalid attachment identity %s before persistence",
    async (value) => {
      const db = database();
      const source = event();
      Object.assign(source.newFiles[0], { fileUuid: value });
      await expect(
        new Uploader({ db, ...destination() }).enqueue(source),
      ).rejects.toThrow("UUID");
      expect(await db.records.count()).toBe(0);
      expect(await db.recordFiles.count()).toBe(0);
      expect(await rows(db)).toHaveLength(0);
    },
  );
  test("duplicate attachment UUIDs and collisions cannot overwrite stored data", async () => {
    const db = database();
    const source = event();
    Object.assign(source.newFiles[1], {
      fileUuid: source.newFiles[0].fileUuid,
    });
    await expect(
      new Uploader({ db, upload: false }).enqueue(source),
    ).rejects.toThrow("unique");
    const original = event();
    const uploader = new Uploader({ db, ...destination() });
    await uploader.enqueue(original);
    const collision = event();
    Object.assign(collision.newFiles[0], {
      fileUuid: original.newFiles[0].fileUuid,
    });
    const before = await rows(db);
    await expect(uploader.enqueue(collision)).rejects.toThrow();
    expect(await rows(db)).toEqual(before);
    expect(await db.records.count()).toBe(1);
    expect(await db.recordFiles.count()).toBe(2);
  });
  test("missing binary endpoint rejects the entire destination fan-out; fileless and local-only need none", async () => {
    const db = database();
    const uploader = new Uploader({
      db,
      endpoints: [destination(), { endpoint: destination("two").endpoint }],
    });
    await expect(uploader.enqueue(event())).rejects.toThrow("fileEndpoint");
    expect(await db.records.count()).toBe(0);
    expect(await rows(db)).toHaveLength(0);
    await uploader.enqueue(event(crypto.randomUUID(), 0));
    expect(await rows(db)).toHaveLength(2);
    expect((await db.records.toArray())[0].context).toBeUndefined();
    await new Uploader({ db, upload: false }).enqueue(event());
    expect(await db.recordFiles.count()).toBe(2);
    expect(await rows(db)).toHaveLength(2);
  });
  test.each([
    "/relative/{documentUuid}/{fileUuid}",
    "ftp://example.test/{documentUuid}/{fileUuid}",
    "https://example.test/{documentUuid}",
    "https://example.test/{fileUuid}",
    "https://example.test/{documentUuid}/{fileUuid}/{fileUuid}",
    "https://example.test/{documentUuid}/{fileUuid}/{unknown}",
    "https://{documentUuid}.example.test/{fileUuid}",
    "https://example.test/{documentUuid}?file={fileUuid}",
    "https://example.test/{documentUuid}#{fileUuid}",
  ])("rejects invalid fileEndpoint %s", (fileEndpoint) => {
    expect(
      () => new Uploader({ db: database(), ...destination(), fileEndpoint }),
    ).toThrow();
  });
  test("snapshots URLs, resource keys, MIME overrides, credentials and separate binary retry policy", async () => {
    const db = database();
    const source = event();
    const options = {
      db,
      ...destination(),
      credentials: "include" as const,
      headers: {
        "content-type": "application/custom+json",
        "IDEMPOTENCY-KEY": "caller-key",
        "Idempotency-Key": "another-key",
      },
      retry: {
        initialDelayMs: 123,
        requestTimeoutMs: 10000,
        retryableHttpStatusCodes: [503],
      },
      fileRetry: { requestTimeoutMs: 60000 },
      lockTimeoutMs: 100000,
    };
    const uploader = new Uploader(options);
    options.fileEndpoint = destination("changed").fileEndpoint;
    options.headers["IDEMPOTENCY-KEY"] = "mutated";
    options.retry.retryableHttpStatusCodes.push(400);
    options.fileRetry.requestTimeoutMs = 1;
    await uploader.enqueue(source);
    const items = await rows(db);
    for (const item of items) {
      const binary = item.payload.request.body.kind === "file";
      const request = item.payload.request;
      expect(request.url.startsWith(destination().endpoint)).toBe(true);
      expect(request.url).not.toMatch(/[{}]/);
      expect(request.credentials).toBe("include");
      expect(
        Object.keys(request.headers!).filter(
          (name) => name.toLowerCase() === "idempotency-key",
        ),
      ).toEqual(["Idempotency-Key"]);
      expect(request.headers!["Idempotency-Key"]).toBe(
        binary
          ? (request.body as { file_id: string }).file_id
          : source.newData.document_uuid,
      );
      expect(item.payload.retry).toEqual(
        expect.objectContaining({
          initialDelayMs: 123,
          requestTimeoutMs: binary ? 60000 : 10000,
          retryableHttpStatusCodes: [503],
        }),
      );
      if (binary)
        expect(request.headers!["Content-Type"]).toBe(
          source.newFiles.find(
            (file) =>
              file.fileUuid === (request.body as { file_id: string }).file_id,
          )!.file.type,
        );
      else
        expect(request.headers!["content-type"]).toBe(
          "application/custom+json",
        );
    }
    browserFiles(db, source);
    const requests: RequestInit[] = [];
    await new UploaderWorkerRunner({
      db,
      lockTimeoutMs: 100000,
      fetchFn: (async (_url, init) => {
        requests.push(init!);
        return response();
      }) as typeof fetch,
    }).flush();
    expect(requests.every((init) => init.redirect === "error")).toBe(true);
  });
  test("file timeouts require a compatible lock before enqueue", () => {
    expect(
      () =>
        new Uploader({
          db: database(),
          ...destination(),
          fileRetry: { requestTimeoutMs: 60000 },
        }),
    ).toThrow("lockTimeoutMs");
  });
  test("binary cooldowns share the configured template and remain separate from JSON", async () => {
    const db = database();
    const uploader = new Uploader({ db, ...destination() });
    await uploader.enqueue(event());
    const first = await rows(db);
    const binary = first.find(
      (item) => item.payload.request.body.kind === "file",
    )!;
    const until = Date.now() + 60000;
    await new UploadQueueStore(db).delayQueuedItemsForQueueGroup({
      queueGroup: binary.queue_group!,
      queueKey: binary.queue_key!,
      availableAfterTimestamp: until,
    });
    await uploader.enqueue(event());
    const all = await rows(db);
    expect(
      new Set(
        all
          .filter((item) => item.payload.request.body.kind === "file")
          .map((item) => item.queue_key),
      ).size,
    ).toBe(1);
    expect(
      all
        .filter((item) => item.payload.request.body.kind === "file")
        .every((item) => item.available_after_timestamp === until),
    ).toBe(true);
    expect(
      all
        .filter((item) => item.payload.request.body.kind === "record")
        .every((item) => item.available_after_timestamp < until),
    ).toBe(true);
  });
  test.each(["manifest", "metadata"])(
    "invalid %s rolls back both local-only and remote ingestion",
    async (corrupt) => {
      const db = database();
      const source = event();
      const original = UploadQueueStore.prototype.addRecordIfAbsent;
      // Exercise the persistence boundary directly with a valid manifest before corruption.
      await new Uploader({ db, ...destination() }).enqueue(source);
      const deliveries = await rows(db);
      const record = (await db.records.toArray())[0];
      const fileRows = await db.recordFiles.toArray();
      const storedFiles = source.newFiles.map(
        (attachment) => fileRows.find((row) => row.id === attachment.fileUuid)!,
      );
      storedFiles.forEach((file) => {
        file.data = source.newFiles.find(
          (value) => value.fileUuid === file.id,
        )!.file;
      });
      await db.durableQueue.clear();
      await db.records.clear();
      await db.recordFiles.clear();
      if (corrupt === "manifest")
        (record.context as { files: unknown[] }).files.reverse();
      else storedFiles[0].size_bytes++;
      await expect(
        original.call(new UploadQueueStore(db), record, storedFiles),
      ).rejects.toThrow();
      await expect(
        new UploadQueueStore(db).enqueueRecordAndUploads(
          record,
          storedFiles,
          deliveries,
        ),
      ).rejects.toThrow();
      expect(await db.records.count()).toBe(0);
      expect(await db.recordFiles.count()).toBe(0);
    },
  );
  test.each(["payload", "request", "body", "multipart", "ownership"])(
    "unsupported persisted %s fails before fetch and preserves data",
    async (part) => {
      const db = database();
      const source = event(crypto.randomUUID(), 0);
      await new Uploader({ db, ...destination() }).enqueue(source);
      const item = (await rows(db))[0];
      const persisted = item as unknown as {
        payload: {
          schema_version: number;
          request: {
            schema_version: number;
            body: { schema_version: number; file_ids?: string[] };
          };
        };
      };
      if (part === "payload") persisted.payload.schema_version = 1;
      if (part === "request") persisted.payload.request.schema_version = 1;
      if (part === "body") persisted.payload.request.body.schema_version = 1;
      if (part === "multipart") persisted.payload.request.body.file_ids = [];
      if (part === "ownership") item.source_record_id = "wrong-source";
      await db.durableQueue.put(item);
      const fetchFn = jest.fn(async () => response());
      await new UploaderWorkerRunner({
        db,
        fetchFn: fetchFn as typeof fetch,
      }).flush();
      expect(fetchFn).not.toHaveBeenCalled();
      expect(await rows(db)).toEqual([
        expect.objectContaining({
          status: "failed",
          last_error: expect.objectContaining({ kind: "serialization" }),
        }),
      ]);
      expect(await db.records.count()).toBe(1);
    },
  );
  test("generic JSON bodies still upload independently of source records", async () => {
    const db = database();
    await db.open();
    const now = Date.now();
    const item: UploadQueueItem = {
      schema_version: 1,
      id: crypto.randomUUID(),
      status: "queued",
      created_timestamp: now,
      updated_timestamp: now,
      available_after_timestamp: now,
      attempt_count: 0,
      payload: {
        schema_version: 2,
        request: {
          schema_version: 2,
          method: "POST",
          url: destination().endpoint,
          body: {
            schema_version: 1,
            kind: "json",
            value: { message: "generic" },
          },
        },
      },
    };
    await db.durableQueue.add(item, item.id);
    const fetchFn = jest.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        expect(init!.body).toBe('{"message":"generic"}');
        return response();
      },
    );
    await new UploaderWorkerRunner({
      db,
      fetchFn: fetchFn as typeof fetch,
    }).flush();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(await rows(db)).toHaveLength(0);
  });
  test("facade forwards worker resource status and isolates observer errors", async () => {
    const db = database();
    const source = event();
    const observed: UploadStatusEvent[] = [];
    const originalWorker = globalThis.Worker;
    let listener: (event: MessageEvent) => void = () => {
      throw new Error("no listener");
    };
    let registered!: () => void;
    const registration = new Promise<void>((resolve) => {
      registered = resolve;
    });
    class FakeWorker {
      postMessage(): void {
        /* no network in this unit test */
      }
      terminate(): void {
        /* no background process */
      }
      addEventListener(_name: string, value: typeof listener): void {
        listener = value;
        registered();
      }
      removeEventListener(): void {
        /* no background process */
      }
    }
    Object.defineProperty(globalThis, "Worker", {
      configurable: true,
      value: FakeWorker,
    });
    const uploader = new Uploader({
      db,
      ...destination(),
      onStatus: (value) => {
        observed.push(value);
        if (value.type === "queued") throw new Error("observer failure");
      },
    });
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await uploader.enqueue(source);
      expect(await rows(db)).toHaveLength(3);
      void uploader.start().catch(() => undefined);
      await registration;
      const status: UploadStatusEvent = {
        type: "succeeded",
        uploadId: "delivery",
        resourceKind: "file",
        sourceRecordId: source.newData.document_uuid as string,
        fileId: source.newFiles[0].fileUuid,
        destinationId: destination().endpoint,
      };
      listener({ data: { type: "status", event: status } } as MessageEvent);
      expect(observed).toContainEqual(status);
    } finally {
      uploader.stop();
      Object.defineProperty(globalThis, "Worker", {
        configurable: true,
        value: originalWorker,
      });
    }
  });
});

describe("per-resource recovery and transaction failures", () => {
  test("queue insertion failure rolls back the record, all files, and earlier deliveries", async () => {
    const db = database();
    const source = event();
    const original = db.durableQueue.add.bind(db.durableQueue);
    const add = jest
      .spyOn(db.durableQueue, "add")
      .mockImplementationOnce(original)
      .mockRejectedValueOnce(new Error("queue quota exceeded"));
    await expect(
      new Uploader({ db, ...destination() }).enqueue(source),
    ).rejects.toThrow("queue quota exceeded");
    expect(add).toHaveBeenCalledTimes(2);
    expect(await rows(db)).toHaveLength(0);
    expect(await db.records.count()).toBe(0);
    expect(await db.recordFiles.count()).toBe(0);
  });
  test("a binary timeout exhausts only its own budget and keeps source data", async () => {
    const db = database();
    const source = event();
    await new Uploader({
      db,
      ...destination(),
      retry: { maxAttemptsPerSession: 1 },
      fileRetry: { requestTimeoutMs: 5 },
    }).enqueue(source);
    browserFiles(db, source);
    const fetchFn = jest.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).endsWith(source.newFiles[0].fileUuid)) {
          return await new Promise<Response>((_resolve, reject) =>
            init!.signal!.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          );
        }
        return response();
      },
    );
    await new UploaderWorkerRunner({
      db,
      fetchFn: fetchFn as typeof fetch,
    }).flush();
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(await rows(db)).toEqual([
      expect.objectContaining({
        status: "failed",
        attempt_count: 1,
        last_error: expect.objectContaining({ kind: "timeout" }),
      }),
    ]);
    expect(await db.recordFiles.count()).toBe(2);
    await new UploadQueueStore(db).prepareQueueForUploadSession();
    fetchFn.mockImplementation(async () => response());
    await new UploaderWorkerRunner({
      db,
      fetchFn: fetchFn as typeof fetch,
    }).flush();
    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(await db.records.count()).toBe(0);
  });
  test("expired binary locks recover after restart without replaying a completed JSON delivery", async () => {
    const db = database();
    const source = event();
    await new Uploader({ db, ...destination() }).enqueue(source);
    browserFiles(db, source);
    const store = new UploadQueueStore(db);
    const now = Date.now();
    const claimed = await store.claimDurableQueueItems({
      limit: 3,
      lockOwner: "terminated",
      lockTimeoutMs: 60000,
      now,
    });
    const record = claimed.find(
      (item) => item.payload.request.body.kind === "record",
    )!;
    await store.markDurableQueueItemSucceeded({
      id: record.id,
      lockOwner: "terminated",
      deleteSucceededUploads: true,
    });
    for (const item of claimed.filter((value) => value.id !== record.id))
      await store.markDurableQueueItemUploadAttempted({
        id: item.id,
        lockOwner: "terminated",
      });
    await store.prepareQueueForUploadSession(now + 1);
    expect(
      (await rows(db)).every((item) => item.status === "in_progress"),
    ).toBe(true);
    jest.spyOn(Date, "now").mockReturnValue(now + 60001);
    const fetchFn = jest.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        expect(init!.method).toBe("PUT");
        expect(
          source.newFiles.some(
            (file) =>
              file.fileUuid ===
              (init!.headers as Record<string, string>)["Idempotency-Key"],
          ),
        ).toBe(true);
        return response();
      },
    );
    await new UploaderWorkerRunner({
      db,
      fetchFn: fetchFn as typeof fetch,
    }).flush();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(await rows(db)).toHaveLength(0);
    expect(await db.recordFiles.count()).toBe(0);
  });
});

test("undefined binary overrides inherit the normalized normal retry policy", async () => {
  const db = database();
  const source = event();
  const uploader = new Uploader({
    db,
    ...destination(),
    retry: {
      initialDelayMs: 1234,
      requestTimeoutMs: undefined,
      jitterRatio: 0,
      maxAttemptsPerSession: 3,
    },
    fileRetry: {
      initialDelayMs: undefined,
      maxAttemptsPerSession: undefined,
      requestTimeoutMs: 1000,
    },
  });
  await uploader.enqueue(source);
  const items = (await db.durableQueue.toArray()) as UploadQueueItem[];
  const record = items.find(
    (item) => item.payload.request.body.kind === "record",
  )!;
  const files = items.filter(
    (item) => item.payload.request.body.kind === "file",
  );
  expect(record.payload.retry).toEqual({
    initialDelayMs: 1234,
    jitterRatio: 0,
    maxAttemptsPerSession: 3,
    maxDelayMs: 60000,
    multiplier: 2,
    respectRetryAfter: true,
    requestTimeoutMs: 30000,
    retryableHttpStatusCodes: [
      408,
      429,
      ...Array.from({ length: 100 }, (_, i) => 500 + i),
    ],
  });
  expect(files).toHaveLength(2);
  for (const file of files)
    expect(file.payload.retry).toEqual({
      ...record.payload.retry,
      requestTimeoutMs: 1000,
    });
});

test.each([
  ["record", 3600, 60],
  ["record", 60, 3600],
  ["file", 3600, 60],
  ["file", 60, 3600],
] as const)(
  "%s parallel failures honor longest cooldown when Retry-After resolves %i then %i",
  async (kind, firstDelay, secondDelay) => {
    jest.useFakeTimers({
      doNotFake: ["queueMicrotask", "setImmediate", "nextTick"],
    });
    try {
      const db = database();
      const statuses: UploadStatusEvent[] = [];
      let firstRetry!: () => void;
      const firstRetrySaved = new Promise<void>((resolve) => {
        firstRetry = resolve;
      });
      const uploader = new Uploader({
        db,
        ...destination(),
        retry: { jitterRatio: 0 },
      });
      if (kind === "record") {
        for (let index = 0; index < 3; index++)
          await uploader.enqueue(event(crypto.randomUUID(), 0));
      } else {
        const source = event(crypto.randomUUID(), 3);
        await uploader.enqueue(source);
        browserFiles(db, source);
        // Isolate binary scheduling, retaining the independently successful JSON row.
        const record = (await rows(db)).find(
          (item) => item.payload.request.body.kind === "record",
        )!;
        await db.durableQueue.update(record.id, { status: "succeeded" });
      }
      const initial = await rows(db);
      const group = initial.find(
        (item) => item.payload.request.body.kind === kind,
      )!;
      // Keep an unrelated endpoint queued beyond this test's longest cooldown.
      const unrelated: UploadQueueItem = {
        ...group,
        id: crypto.randomUUID(),
        queue_key: "https://unrelated.example.test/records",
        available_after_timestamp: Date.now() + 7200000,
      };
      await db.durableQueue.add(unrelated);
      const pending: ((value: Response) => void)[] = [];
      let started!: () => void;
      const bothStarted = new Promise<void>((resolve) => {
        started = resolve;
      });
      const fetchMock = jest.fn<typeof fetch>(
        () =>
          new Promise<Response>((resolve) => {
            pending.push(resolve);
            if (pending.length === 2) started();
          }),
      );
      const worker = new UploaderWorkerRunner({
        db,
        fetchFn: fetchMock,
        batchSize: 2,
        isOnline: () => true,
        onStatus: (status) => {
          statuses.push(status);
          if (status.type === "retry_scheduled") firstRetry();
        },
      });
      const flush = worker.flush();
      await bothStarted;
      const fail = (delay: number) => ({
        ...response(503),
        headers: new Headers({ "Retry-After": String(delay) }),
      });
      pending[0](fail(firstDelay));
      await firstRetrySaved;
      const intermediate = (await rows(db)).filter(
        (item) =>
          item.queue_key === group.queue_key && item.status !== "succeeded",
      );
      const firstTimestamp = statuses.find(
        (status) => status.type === "retry_scheduled",
      )!.next_retry_timestamp!;
      expect(
        intermediate.filter((item) => item.status === "in_progress"),
      ).toHaveLength(1);
      expect(
        intermediate
          .filter((item) => item.status === "queued")
          .map((item) => item.available_after_timestamp),
      ).toEqual([firstTimestamp, firstTimestamp]);
      pending[1](fail(secondDelay));
      await flush;

      const queued = (await rows(db)).filter(
        (item) =>
          item.queue_key === group.queue_key && item.status === "queued",
      );
      const longestTimestamp = Date.now() + 3600000;
      expect(queued).toHaveLength(3);
      expect(
        queued.every(
          (item) => item.available_after_timestamp === longestTimestamp,
        ),
      ).toBe(true);
      expect(queued.map((item) => item.attempt_count).sort()).toEqual([
        0, 1, 1,
      ]);
      expect(await new UploadQueueStore(db).getNextQueueWakeTimestamp()).toBe(
        longestTimestamp,
      );
      expect(await db.durableQueue.get(unrelated.id)).toEqual(unrelated);
      const retries = statuses.filter(
        (status) => status.type === "retry_scheduled",
      );
      expect(retries).toHaveLength(2);
      expect(retries[1].next_retry_timestamp).toBe(longestTimestamp);
      await worker.flush();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  },
);

test("failure cooldown writes roll back together and reject a stale lock owner", async () => {
  const db = database();
  const uploader = new Uploader({ db, ...destination() });
  for (let index = 0; index < 2; index++)
    await uploader.enqueue(event(crypto.randomUUID(), 0));
  const store = new UploadQueueStore(db);
  const [claimed] = await store.claimDurableQueueItems({
    limit: 1,
    lockOwner: "owner",
    lockTimeoutMs: 60000,
  });
  const before = await rows(db);
  const options = {
    id: claimed.id,
    lockOwner: "owner",
    nextAvailableTimestamp: Date.now() + 3600000,
    error: {
      kind: "http" as const,
      status: 503,
      message: "unavailable",
      retryableWithinSession: true,
      timestamp: Date.now(),
    },
  };
  await expect(
    store.markDurableQueueItemFailed({ ...options, lockOwner: "stale" }),
  ).resolves.toBeUndefined();
  expect(await rows(db)).toEqual(before);
  // Fail the sibling write after the returning row has been written in the transaction.
  const update = jest
    .spyOn(db.durableQueue, "update")
    .mockRejectedValueOnce(new Error("sibling write failed"));
  await expect(store.markDurableQueueItemFailed(options)).rejects.toThrow(
    "sibling write failed",
  );
  expect(update).toHaveBeenCalledTimes(1);
  update.mockRestore();
  expect(await rows(db)).toEqual(before);
});
