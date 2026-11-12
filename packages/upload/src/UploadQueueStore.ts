import { validateUploadBatchSize } from "./UploadBatchValidation";
import { isValidRetryTimestamp, copyRetryOptions } from "./RetryOptions";
import { Uuid } from "@m2c2kit/core";
import { validateQueuedUpload } from "./validateQueuedUpload";
import type { DbRecord } from "@m2c2kit/db";
import type {
  IDurableQueueDatabase,
  UploadQueueFailure,
  UploadQueueItem,
} from "./UploadQueueTypes";
import type { StoredActivityResultFile } from "./StoredActivityResultFile";

export interface ClaimDurableQueueItemsOptions {
  limit: number;
  lockOwner: string;
  lockTimeoutMs: number;
  now?: number;
}

export interface MarkDurableQueueItemSucceededOptions {
  id: string;
  lockOwner: string;
  deleteSucceededUploads: boolean;
  now?: number;
}

export interface MarkDurableQueueItemFailedOptions {
  id: string;
  lockOwner: string;
  error: UploadQueueFailure;
  nextAvailableTimestamp?: number;
  now?: number;
}

export interface MarkDurableQueueItemUploadAttemptedOptions {
  id: string;
  lockOwner: string;
  now?: number;
}

export interface GetQueueGroupCooldownTimestampOptions {
  queueGroup: string;
  queueKey: string;
  now?: number;
}

export interface DelayQueuedItemsForQueueGroupOptions extends GetQueueGroupCooldownTimestampOptions {
  availableAfterTimestamp: number;
}

/**
 * Persistence boundary for the durable upload queue.
 *
 * This class owns IndexedDB transactions and enforces the queue state machine.
 * Worker code should use these methods instead of mutating queue rows directly
 * so lock ownership, stale-lock reclaim, and source-record deletion rules stay
 * centralized.
 */
export class UploadQueueStore {
  constructor(private readonly db: IDurableQueueDatabase) {}

  async getRecord(
    recordId: string,
  ): Promise<DbRecord<unknown, unknown> | undefined> {
    await this.db.open();
    return this.db.records.get(recordId);
  }

  /**
   * Loads the requested source-owned files for independent file delivery.
   *
   * A missing expected row is durable local corruption and fails only the
   * referenced delivery, without affecting record JSON or sibling files.
   */
  async getFilesForRecord(
    recordId: string,
    fileIds: string[],
  ): Promise<StoredActivityResultFile[]> {
    validateRequestFileIds(recordId, fileIds);
    await this.db.open();

    const storedFiles = await this.db.recordFiles.bulkGet(fileIds);
    return storedFiles.map((storedFile, index) => {
      const fileId = fileIds[index];
      if (storedFile === undefined) {
        throw makeFileFailure(
          "missing_file",
          `Cannot upload missing file "${fileId}" for record "${recordId}".`,
        );
      }

      if (!isValidStoredFileForRequest(storedFile, recordId, fileId)) {
        throw makeFileFailure(
          "invalid_file",
          `Stored file "${fileId}" for record "${recordId}" is invalid or corrupted.`,
        );
      }

      return storedFile;
    });
  }

  async getFileForRecord(
    recordId: string,
    fileId: string,
  ): Promise<StoredActivityResultFile> {
    return (await this.getFilesForRecord(recordId, [fileId]))[0];
  }

  /**
   * Adds a queue item that does not require atomically writing a source record.
   */
  async enqueue(item: UploadQueueItem): Promise<void> {
    await this.db.open();
    await this.db.durableQueue.add(item, item.id);
  }

  /**
   * Persists a write-once record and its source-owned files without creating
   * upload queue work.
   *
   * @returns `true` when inserted; `false` when record already existed.
   */
  async addRecordIfAbsent(
    record: DbRecord<unknown, unknown>,
    storedFiles: StoredActivityResultFile[] = [],
  ): Promise<boolean> {
    validateRecordAndFiles(record, storedFiles);
    await this.db.open();
    return this.db.transaction(
      "rw",
      this.db.records,
      this.db.recordFiles,
      async () => {
        const existingRecord = await this.db.records.get(record.id);
        if (existingRecord) {
          console.warn(
            `Activity result record already exists for document_uuid "${record.id}". Ignoring duplicate enqueue.`,
          );
          return false;
        }

        await this.db.records.add(record, record.id);
        for (const storedFile of storedFiles) {
          await this.db.recordFiles.add(storedFile, storedFile.id);
        }
        return true;
      },
    );
  }

  /**
   * Atomically persists a write-once record and all of its upload queue items.
   *
   * Activity result records are considered immutable once written. If a record
   * with the same id already exists, this method treats the enqueue as a
   * duplicate trigger: it logs a warning, leaves both the existing record and
   * any queue state untouched, and returns `false`.
   *
   * This deliberately uses `add()` for new records instead of `put()` so an
   * unexpected id collision cannot overwrite previously captured activity data
   * or reset an existing queue item's retry/lock state.
   *
   * Existing endpoint cooldowns are applied inside the same transaction so a
   * worker cannot establish a cooldown between a lookup and this fan-out.
   *
   * @returns `true` when a new record and all queue items were inserted; `false`
   * when the record already existed and the duplicate enqueue was ignored.
   */
  async enqueueRecordAndUploads(
    record: DbRecord<unknown, unknown>,
    storedFiles: StoredActivityResultFile[],
    items: UploadQueueItem[],
  ): Promise<boolean>;
  async enqueueRecordAndUploads(
    record: DbRecord<unknown, unknown>,
    items: UploadQueueItem[],
    storedFiles?: StoredActivityResultFile[],
  ): Promise<boolean>;
  async enqueueRecordAndUploads(
    record: DbRecord<unknown, unknown>,
    storedFilesOrItems: StoredActivityResultFile[] | UploadQueueItem[],
    maybeItems?: StoredActivityResultFile[] | UploadQueueItem[],
  ): Promise<boolean> {
    let storedFiles: StoredActivityResultFile[];
    let items: UploadQueueItem[];
    if (maybeItems === undefined) {
      storedFiles = [];
      items = storedFilesOrItems as UploadQueueItem[];
    } else {
      if (
        isStoredActivityResultFiles(storedFilesOrItems) &&
        isUploadQueueItems(maybeItems)
      ) {
        storedFiles = storedFilesOrItems;
        items = maybeItems;
      } else if (
        isUploadQueueItems(storedFilesOrItems) &&
        isStoredActivityResultFiles(maybeItems)
      ) {
        storedFiles = maybeItems;
        items = storedFilesOrItems;
      } else {
        throw new Error(
          "enqueueRecordAndUploads requires stored files and upload queue items.",
        );
      }
    }
    if (!isUploadQueueItems(items)) {
      throw new Error(
        "enqueueRecordAndUploads requires upload queue items after stored files.",
      );
    }

    validateRecordAndUploads(record, storedFiles, items);
    await this.db.open();
    return this.db.transaction(
      "rw",
      this.db.records,
      this.db.recordFiles,
      this.db.durableQueue,
      async () => {
        const existingRecord = await this.db.records.get(record.id);
        if (existingRecord) {
          console.warn(
            `Activity result record already exists for document_uuid "${record.id}". Ignoring duplicate enqueue.`,
          );
          return false;
        }

        await this.db.records.add(record, record.id);
        for (const storedFile of storedFiles) {
          await this.db.recordFiles.add(storedFile, storedFile.id);
        }
        for (const item of items) {
          if (item.queue_group && item.queue_key) {
            const cooldownTimestamp =
              await this.findQueueGroupCooldownTimestamp({
                queueGroup: item.queue_group,
                queueKey: item.queue_key,
              });
            if (cooldownTimestamp !== undefined) {
              item.available_after_timestamp = Math.max(
                item.available_after_timestamp,
                cooldownTimestamp,
              );
            }
          }
          await this.db.durableQueue.add(item, item.id);
        }
        return true;
      },
    );
  }

  /**
   * Claims due queued items for a worker.
   *
   * Expired `in_progress` locks are reclaimed first so work abandoned by a
   * crashed or terminated worker can resume. Returned items have already been
   * moved to `in_progress` and must be completed through lock-owner-checked
   * methods.
   */
  async claimDurableQueueItems(
    options: ClaimDurableQueueItemsOptions,
  ): Promise<UploadQueueItem[]> {
    validateUploadBatchSize(options.limit, "claim limit");

    const now = options.now ?? Date.now();
    const lockExpiresTimestamp = now + options.lockTimeoutMs;
    await this.db.open();

    return this.db.transaction("rw", this.db.durableQueue, async () => {
      await this.reclaimExpiredLocks(now);

      const dueItems = (await this.db.durableQueue
        .where("[status+available_after_timestamp]")
        .between(["queued", 0], ["queued", now], true, true)
        .limit(options.limit)
        .toArray()) as UploadQueueItem[];

      await Promise.all(
        dueItems.map((item) =>
          this.db.durableQueue.update(item.id, {
            status: "in_progress",
            updated_timestamp: now,
            lock_owner: options.lockOwner,
            lock_expires_timestamp: lockExpiresTimestamp,
          }),
        ),
      );

      return dueItems.map((item) => ({
        ...item,
        status: "in_progress",
        updated_timestamp: now,
        lock_owner: options.lockOwner,
        lock_expires_timestamp: lockExpiresTimestamp,
      }));
    });
  }

  /**
   * Moves stale `in_progress` items back to `queued`.
   *
   * A stale lock is treated as an abandoned attempt. The original request may
   * still have reached the server, which is why uploads use idempotency keys.
   * Recovered work receives a fresh upload-session attempt budget.
   */
  private async reclaimExpiredLocks(now: number): Promise<void> {
    const expiredItems = (await this.db.durableQueue
      .where("[status+lock_expires_timestamp]")
      .between(["in_progress", 0], ["in_progress", now], true, true)
      .toArray()) as UploadQueueItem[];

    await Promise.all(
      expiredItems.map((item) =>
        this.db.durableQueue.update(item.id, {
          status: "queued",
          updated_timestamp: now,
          available_after_timestamp: now,
          attempt_count: 0,
          lock_owner: undefined,
          lock_expires_timestamp: undefined,
        }),
      ),
    );
  }

  /**
   * Records that a claimed item is about to be sent.
   *
   * Attempt count is incremented before `fetch()` starts because the browser can
   * exit after the request reaches the server but before local success is
   * recorded.
   *
   * @returns The updated item, or `undefined` if this worker no longer owns it.
   */
  async markDurableQueueItemUploadAttempted(
    options: MarkDurableQueueItemUploadAttemptedOptions,
  ): Promise<UploadQueueItem | undefined> {
    const now = options.now ?? Date.now();
    await this.db.open();

    return this.db.transaction("rw", this.db.durableQueue, async () => {
      const item = (await this.db.durableQueue.get(options.id)) as
        | UploadQueueItem
        | undefined;
      if (!item || item.lock_owner !== options.lockOwner) {
        return undefined;
      }

      const attemptCount = item.attempt_count + 1;
      await this.db.durableQueue.update(options.id, {
        updated_timestamp: now,
        attempt_count: attemptCount,
      });

      return {
        ...item,
        updated_timestamp: now,
        attempt_count: attemptCount,
      };
    });
  }

  /**
   * Returns the next timestamp at which queue work may become claimable.
   *
   * This includes both delayed queued items and in-progress items whose locks
   * will expire. Including lock expiration ensures an abandoned item is
   * reconsidered even when no later enqueue requests another flush.
   */
  async getNextQueueWakeTimestamp(): Promise<number | undefined> {
    await this.db.open();
    const [queuedItem, inProgressItem] = (await Promise.all([
      this.db.durableQueue
        .where("[status+available_after_timestamp]")
        .between(["queued", 0], ["queued", Number.MAX_SAFE_INTEGER], true, true)
        .first(),
      this.db.durableQueue
        .where("[status+lock_expires_timestamp]")
        .between(
          ["in_progress", 0],
          ["in_progress", Number.MAX_SAFE_INTEGER],
          true,
          true,
        )
        .first(),
    ])) as [UploadQueueItem | undefined, UploadQueueItem | undefined];

    const queuedTimestamp = queuedItem?.available_after_timestamp;
    const lockExpirationTimestamp = inProgressItem?.lock_expires_timestamp;
    if (queuedTimestamp === undefined) {
      return lockExpirationTimestamp;
    }
    if (lockExpirationTimestamp === undefined) {
      return queuedTimestamp;
    }
    return Math.min(queuedTimestamp, lockExpirationTimestamp);
  }

  /**
   * Returns the latest future cooldown for queued items in a queue group.
   *
   * New items use this to inherit endpoint-level backoff created by earlier
   * retryable failures.
   */
  async getQueueGroupCooldownTimestamp(
    options: GetQueueGroupCooldownTimestampOptions,
  ): Promise<number | undefined> {
    await this.db.open();
    return this.findQueueGroupCooldownTimestamp(options);
  }

  private async findQueueGroupCooldownTimestamp(
    options: GetQueueGroupCooldownTimestampOptions,
  ): Promise<number | undefined> {
    const now = options.now ?? Date.now();
    const item = (await this.db.durableQueue
      .where("[status+queue_group+queue_key+available_after_timestamp]")
      .between(
        ["queued", options.queueGroup, options.queueKey, now],
        [
          "queued",
          options.queueGroup,
          options.queueKey,
          Number.MAX_SAFE_INTEGER,
        ],
        false,
        true,
      )
      .reverse()
      .first()) as UploadQueueItem | undefined;

    return item?.available_after_timestamp;
  }

  /**
   * Pushes queued items in the same queue group behind a retry cooldown.
   *
   * This prevents a batch of uploads from repeatedly hitting an endpoint that
   * has already produced a retryable network, timeout, or HTTP failure.
   */
  async delayQueuedItemsForQueueGroup(
    options: DelayQueuedItemsForQueueGroupOptions,
  ): Promise<number> {
    const now = options.now ?? Date.now();
    await this.db.open();

    return this.db.transaction("rw", this.db.durableQueue, async () => {
      return this.delayQueuedItemsForQueueGroupInTransaction(options, now);
    });
  }

  private async delayQueuedItemsForQueueGroupInTransaction(
    options: DelayQueuedItemsForQueueGroupOptions,
    now: number,
  ): Promise<number> {
    const items = (await this.db.durableQueue
      .where("[status+queue_group+queue_key+available_after_timestamp]")
      .between(
        ["queued", options.queueGroup, options.queueKey, 0],
        [
          "queued",
          options.queueGroup,
          options.queueKey,
          options.availableAfterTimestamp,
        ],
        true,
        false,
      )
      .toArray()) as UploadQueueItem[];

    await Promise.all(
      items.map((item) =>
        this.db.durableQueue.update(item.id, {
          updated_timestamp: now,
          available_after_timestamp: options.availableAfterTimestamp,
        }),
      ),
    );

    return items.length;
  }

  /**
   * Prepares outstanding durable work for a new upload session.
   *
   * Queued items receive a fresh attempt budget without losing an existing
   * backoff or server-directed cooldown. Failed and already-abandoned items
   * become immediately queued with a fresh budget. Unexpired in-progress items
   * remain locked until their current owner completes or their lock expires.
   * Invalid queued timestamps are repaired using the status index; malformed
   * retry policies stay failed with a diagnostic until repaired.
   */
  async prepareQueueForUploadSession(now = Date.now()): Promise<number> {
    await this.db.open();

    return this.db.transaction("rw", this.db.durableQueue, async () => {
      const [queuedItems, failedItems, expiredItems] = (await Promise.all([
        this.db.durableQueue.where("status").equals("queued").toArray(),
        this.db.durableQueue.where("status").equals("failed").toArray(),
        this.db.durableQueue
          .where("[status+lock_expires_timestamp]")
          .between(["in_progress", 0], ["in_progress", now], true, true)
          .toArray(),
      ])) as [UploadQueueItem[], UploadQueueItem[], UploadQueueItem[]];

      for (const item of [...queuedItems, ...failedItems, ...expiredItems]) {
        let policyError: unknown;
        try {
          copyRetryOptions(item.payload?.retry);
        } catch (error) {
          policyError = error;
        }
        await this.db.durableQueue.update(item.id, {
          status: policyError ? "failed" : "queued",
          updated_timestamp: now,
          available_after_timestamp:
            item.status === "queued" &&
            isValidRetryTimestamp(item.available_after_timestamp)
              ? item.available_after_timestamp
              : now,
          attempt_count: 0,
          lock_owner: undefined,
          lock_expires_timestamp: undefined,
          ...(policyError
            ? {
                last_error: {
                  kind: "serialization",
                  message:
                    policyError instanceof Error
                      ? policyError.message
                      : "Invalid upload retry policy.",
                  retryableWithinSession: false,
                  timestamp: now,
                },
              }
            : {}),
        });
      }
      return queuedItems.length + failedItems.length + expiredItems.length;
    });
  }

  /**
   * Completes a claimed item after a successful upload.
   *
   * The lock owner check prevents a stale worker from completing an item after
   * another worker has reclaimed it. When deletion is enabled, source records are
   * removed only if no other queue item still references them.
   */
  async markDurableQueueItemSucceeded(
    options: MarkDurableQueueItemSucceededOptions,
  ): Promise<boolean> {
    const now = options.now ?? Date.now();
    await this.db.open();

    return this.db.transaction(
      "rw",
      this.db.records,
      this.db.recordFiles,
      this.db.durableQueue,
      async () => {
        const item = (await this.db.durableQueue.get(options.id)) as
          | UploadQueueItem
          | undefined;
        if (!item || item.lock_owner !== options.lockOwner) {
          return false;
        }

        validateQueuedUpload(item);
        if (options.deleteSucceededUploads) {
          // Remove the completing row before checking the source index so it
          // cannot keep its own source record alive.
          await this.db.durableQueue.delete(options.id);
          if (item.source_record_id !== undefined) {
            const recordId = item.source_record_id;
            const otherRecordReference = await this.db.durableQueue
              .where("source_record_id")
              .equals(recordId)
              .first();
            if (otherRecordReference === undefined) {
              await this.db.recordFiles
                .where("record_id")
                .equals(recordId)
                .delete();
              await this.db.records.delete(recordId);
            }
          }
        } else {
          await this.db.durableQueue.update(options.id, {
            status: "succeeded",
            updated_timestamp: now,
            lock_owner: undefined,
            lock_expires_timestamp: undefined,
          });
        }
        return true;
      },
    );
  }

  /**
   * Records failure for a claimed item.
   *
   * Failures retryable within this upload session move back to `queued` with a
   * future availability time. Other failures remain `failed` for the rest of
   * the session, preserving the last error for diagnostics and reactivation by
   * a later upload session. Returning work inherits the group's longest active
   * cooldown; endpoint failures extend sibling cooldowns in this same transaction.
   * Returns the saved item, or undefined when lock ownership was lost.
   */
  async markDurableQueueItemFailed(
    options: MarkDurableQueueItemFailedOptions,
  ): Promise<UploadQueueItem | undefined> {
    const now = options.now ?? Date.now();
    await this.db.open();

    return this.db.transaction("rw", this.db.durableQueue, async () => {
      const item = (await this.db.durableQueue.get(options.id)) as
        | UploadQueueItem
        | undefined;
      if (!item || item.lock_owner !== options.lockOwner) {
        return undefined;
      }

      let nextAvailableTimestamp = options.nextAvailableTimestamp;
      let error = options.error;
      if (
        nextAvailableTimestamp !== undefined &&
        !isValidRetryTimestamp(nextAvailableTimestamp)
      ) {
        nextAvailableTimestamp = undefined;
        error = {
          kind: "serialization",
          message: "Invalid computed upload retry timestamp.",
          retryableWithinSession: false,
          timestamp: now,
        };
      }
      const queueGroup = item.queue_group;
      const queueKey = item.queue_key;
      let status: "queued" | "failed" = "failed";
      let availableAfterTimestamp = item.available_after_timestamp;
      if (
        error.retryableWithinSession &&
        nextAvailableTimestamp !== undefined
      ) {
        status = "queued";
        availableAfterTimestamp = nextAvailableTimestamp;
        if (queueGroup && queueKey) {
          const cooldownTimestamp = await this.findQueueGroupCooldownTimestamp({
            queueGroup,
            queueKey,
            now,
          });
          availableAfterTimestamp = Math.max(
            availableAfterTimestamp,
            cooldownTimestamp ?? 0,
          );
        }
      }
      const updatedItem: UploadQueueItem = {
        ...item,
        status,
        updated_timestamp: now,
        available_after_timestamp: availableAfterTimestamp,
        lock_owner: undefined,
        lock_expires_timestamp: undefined,
        last_error: error,
      };
      await this.db.durableQueue.put(updatedItem, item.id);
      if (
        updatedItem.status === "queued" &&
        queueGroup &&
        queueKey &&
        (error.kind === "network" ||
          error.kind === "timeout" ||
          error.kind === "http")
      ) {
        // The returning item and queued siblings must become claimable together.
        await this.delayQueuedItemsForQueueGroupInTransaction(
          {
            queueGroup,
            queueKey,
            availableAfterTimestamp: updatedItem.available_after_timestamp,
          },
          now,
        );
      }
      return updatedItem;
    });
  }
}

function validateRecordAndFiles(
  record: DbRecord<unknown, unknown>,
  storedFiles: StoredActivityResultFile[],
): void {
  if (!Array.isArray(storedFiles)) {
    throw new Error("Source record files must be an array.");
  }

  const fileIds = new Set<string>();
  const filenames = new Set<string>();
  for (let index = 0; index < storedFiles.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(storedFiles, index)) {
      throw new Error("Source record files must be dense.");
    }

    const storedFile = storedFiles[index];
    if (storedFile === null || typeof storedFile !== "object") {
      throw new Error("Source record files contain an invalid row.");
    }
    if (storedFile.schema_version !== 1) {
      throw new Error("Unsupported source record file schema_version.");
    }
    if (typeof storedFile.id !== "string" || !Uuid.isValid(storedFile.id)) {
      throw new Error("Source record file ids must be valid UUIDs.");
    }
    if (fileIds.has(storedFile.id)) {
      throw new Error(
        `Source record file ids must be unique: "${storedFile.id}".`,
      );
    }
    if (storedFile.record_id !== record.id) {
      throw new Error(
        `Source record file "${storedFile.id}" must reference source record "${record.id}".`,
      );
    }
    if (
      typeof storedFile.filename !== "string" ||
      storedFile.filename.length === 0
    ) {
      throw new Error("Source record file filename cannot be empty.");
    }
    if (filenames.has(storedFile.filename)) {
      throw new Error(
        `Source record filenames must be unique: "${storedFile.filename}".`,
      );
    }
    if (
      typeof storedFile.content_type !== "string" ||
      storedFile.content_type.length === 0
    ) {
      throw new Error("Source record file content_type cannot be empty.");
    }
    if (
      typeof storedFile.size_bytes !== "number" ||
      !Number.isFinite(storedFile.size_bytes) ||
      storedFile.size_bytes < 0
    ) {
      throw new Error(
        "Source record file size_bytes must be a non-negative number.",
      );
    }
    if (
      typeof storedFile.last_modified_timestamp !== "number" ||
      !Number.isFinite(storedFile.last_modified_timestamp)
    ) {
      throw new Error(
        "Source record file last_modified_timestamp must be a finite number.",
      );
    }
    if (
      typeof storedFile.created_timestamp !== "number" ||
      !Number.isFinite(storedFile.created_timestamp) ||
      storedFile.created_timestamp !== record.created_timestamp
    ) {
      throw new Error(
        "Source record file created_timestamp must match the source record.",
      );
    }
    if (!isFile(storedFile.data)) {
      throw new Error("Source record file data must be a File.");
    }
    if (
      storedFile.filename !== storedFile.data.name ||
      storedFile.content_type !== storedFile.data.type ||
      storedFile.size_bytes !== storedFile.data.size ||
      storedFile.last_modified_timestamp !== storedFile.data.lastModified
    ) {
      throw new Error(
        `Source record file "${storedFile.id}" metadata does not match its File data.`,
      );
    }

    fileIds.add(storedFile.id);
    filenames.add(storedFile.filename);
  }
  const files = (record.context as { files?: unknown } | undefined)?.files;
  const expected = storedFiles.map((file) => ({
    file_uuid: file.id,
    filename: file.filename,
    content_type: file.content_type,
    size_bytes: file.size_bytes,
    last_modified_timestamp: file.last_modified_timestamp,
  }));
  if (
    storedFiles.length === 0
      ? files !== undefined
      : !Array.isArray(files) ||
        files.length !== expected.length ||
        expected.some((entry, index) =>
          Object.entries(entry).some(
            ([key, value]) =>
              (files[index] as Record<string, unknown> | null)?.[key] !== value,
          ),
        )
  ) {
    throw new Error("Source record manifest must match stored files in order.");
  }
}

function validateRequestFileIds(recordId: string, fileIds: string[]): void {
  if (!Array.isArray(fileIds)) {
    throw makeFileFailure(
      "invalid_file",
      `Record "${recordId}" has an invalid file id list.`,
    );
  }

  const seen = new Set<string>();
  for (let index = 0; index < fileIds.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(fileIds, index)) {
      throw makeFileFailure(
        "invalid_file",
        `Record "${recordId}" has a sparse file id list.`,
      );
    }

    const fileId = fileIds[index];
    if (typeof fileId !== "string" || fileId.trim().length === 0) {
      throw makeFileFailure(
        "invalid_file",
        `Record "${recordId}" has an invalid file id.`,
      );
    }
    if (seen.has(fileId)) {
      throw makeFileFailure(
        "invalid_file",
        `Record "${recordId}" contains duplicate file id "${fileId}".`,
      );
    }
    seen.add(fileId);
  }
}

function isValidStoredFileForRequest(
  value: unknown,
  recordId: string,
  fileId: string,
): value is StoredActivityResultFile {
  if (value === null || typeof value !== "object") {
    return false;
  }

  const storedFile = value as Partial<StoredActivityResultFile>;
  if (
    storedFile.schema_version !== 1 ||
    !Uuid.isValid(fileId) ||
    typeof storedFile.created_timestamp !== "number" ||
    !Number.isFinite(storedFile.created_timestamp) ||
    storedFile.id !== fileId ||
    storedFile.record_id !== recordId ||
    typeof storedFile.filename !== "string" ||
    storedFile.filename.length === 0 ||
    typeof storedFile.content_type !== "string" ||
    storedFile.content_type.length === 0 ||
    typeof storedFile.size_bytes !== "number" ||
    !Number.isFinite(storedFile.size_bytes) ||
    storedFile.size_bytes < 0 ||
    typeof storedFile.last_modified_timestamp !== "number" ||
    !Number.isFinite(storedFile.last_modified_timestamp) ||
    !isFile(storedFile.data)
  ) {
    return false;
  }

  return (
    storedFile.filename === storedFile.data.name &&
    storedFile.content_type === storedFile.data.type &&
    storedFile.size_bytes === storedFile.data.size &&
    storedFile.last_modified_timestamp === storedFile.data.lastModified
  );
}

function makeFileFailure(
  kind: "missing_file" | "invalid_file",
  message: string,
): UploadQueueFailure {
  return {
    kind,
    message,
    retryableWithinSession: false,
    timestamp: Date.now(),
  };
}

function validateRecordAndUploads(
  record: DbRecord<unknown, unknown>,
  storedFiles: StoredActivityResultFile[],
  items: UploadQueueItem[],
): void {
  if (items.length === 0) {
    throw new Error(
      "A source record must be enqueued with at least one upload queue item.",
    );
  }
  validateRecordAndFiles(record, storedFiles);

  const itemIds = new Set<string>();
  const destinations = new Map<
    string,
    { records: number; files: Set<string> }
  >();
  for (const item of items) {
    validateQueuedUpload(item);
    if (itemIds.has(item.id))
      throw new Error(`Upload queue item ids must be unique: "${item.id}".`);
    itemIds.add(item.id);
    const body = item.payload.request.body;
    if (body.kind === "json" || body.record_id !== record.id)
      throw new Error("Queue item must reference its source record.");
    const destination = item.payload.destination_id ?? item.payload.request.url;
    const group = destinations.get(destination) ?? {
      records: 0,
      files: new Set<string>(),
    };
    if (body.kind === "record") group.records++;
    else {
      if (
        group.files.has(body.file_id) ||
        !storedFiles.some((file) => file.id === body.file_id)
      )
        throw new Error("Invalid or duplicate file delivery.");
      group.files.add(body.file_id);
    }
    destinations.set(destination, group);
  }
  for (const group of destinations.values()) {
    if (group.records !== 1 || group.files.size !== storedFiles.length)
      throw new Error(
        "Every destination must receive one record and every file.",
      );
  }
}

function isStoredActivityResultFiles(
  value: StoredActivityResultFile[] | UploadQueueItem[],
): value is StoredActivityResultFile[] {
  return (
    Array.isArray(value) &&
    value.every(
      (candidate) =>
        candidate !== null &&
        typeof candidate === "object" &&
        "data" in candidate,
    )
  );
}

function isUploadQueueItems(value: unknown): value is UploadQueueItem[] {
  return (
    Array.isArray(value) &&
    value.every(
      (candidate) =>
        candidate !== null &&
        typeof candidate === "object" &&
        "payload" in candidate,
    )
  );
}

function isFile(value: unknown): value is File {
  return typeof File !== "undefined" && value instanceof File;
}
