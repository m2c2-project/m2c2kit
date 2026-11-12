import { resolveUploadBatchSize } from "./UploadBatchValidation";
import {
  resolveSavedRetryOptions,
  isValidRetryTimestamp,
  type ResolvedUploadRetryOptions,
} from "./RetryOptions";
import { validateQueuedUpload } from "./validateQueuedUpload";
import { validateActivityResultRecord } from "./validateActivityResultRecord";
import { UploadQueueStore } from "./UploadQueueStore";
import { M2Error } from "@m2c2kit/core";
import type {
  IDurableQueueDatabase,
  QueuedUploadBody,
  QueuedUploadRequest,
  UploadQueueFailure,
  UploadQueueItem,
} from "./UploadQueueTypes";
import type { UploadStatusEvent } from "./Uploader";
import {
  DEFAULT_LOCK_TIMEOUT_MS,
  MAX_TIMER_DELAY_MS,
  validateRequestTimeoutMs,
  validateLockTimeoutForRequestTimeout,
} from "./UploadTimeoutValidation";

export interface UploaderWorkerRunnerOptions {
  db: IDurableQueueDatabase;
  batchSize?: number;
  lockTimeoutMs?: number;
  deleteSucceededUploads?: boolean;
  fetchFn?: typeof fetch;
  isOnline?: () => boolean;
  lockOwner?: string;
  onStatus?: (event: UploadStatusEvent) => void;
  /** Synchronously reports background timer flush failures. */
  onError?: (error: unknown) => void;
}

interface UploadFlushPassResult {
  claimedCount: number;
  nextWakeTimestamp?: number;
}

/**
 * Worker-side upload engine.
 *
 * The runner claims durable queue items, builds fetch requests, records
 * success/failure transitions, and schedules retry timers. It is written so a
 * worker can disappear at any point; durable queue state is the source of truth.
 */
export class UploaderWorkerRunner {
  private readonly queueStore: UploadQueueStore;
  private readonly fetchFn: typeof fetch;
  private readonly lockOwner: string;
  private readonly batchSize: number;
  private readonly lockTimeoutMs: number;
  private readonly deleteSucceededUploads: boolean;
  private readonly isOnline: () => boolean;
  private readonly onStatus?: (event: UploadStatusEvent) => void;
  private readonly onError?: (error: unknown) => void;
  private flushPromise?: Promise<void>;
  private flushRequested = false;
  private retryTimer?: ReturnType<typeof setTimeout>;

  constructor(options: UploaderWorkerRunnerOptions) {
    this.queueStore = new UploadQueueStore(options.db);
    this.fetchFn = options.fetchFn ?? fetch.bind(globalThis);
    this.lockOwner = options.lockOwner ?? makeWorkerId();
    this.batchSize = resolveUploadBatchSize(options.batchSize);
    this.lockTimeoutMs = options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
    if (!Number.isFinite(this.lockTimeoutMs) || this.lockTimeoutMs <= 0) {
      throw new M2Error(
        "Upload lockTimeoutMs must be a positive finite number.",
      );
    }
    this.deleteSucceededUploads = options.deleteSucceededUploads ?? true;
    this.isOnline = options.isOnline ?? isNavigatorOnline;
    this.onStatus = options.onStatus;
    this.onError = options.onError;
  }

  /**
   * Processes currently due queue work.
   *
   * Concurrent flush requests are coalesced into one active pass. If another
   * flush is requested while one is running, the active loop performs another
   * pass before becoming idle.
   */
  async flush(): Promise<void> {
    this.clearRetryTimer();

    if (this.flushPromise) {
      this.flushRequested = true;
      return this.flushPromise;
    }

    const promise = this.flushUntilIdle();
    this.flushPromise = promise;

    try {
      return await promise;
    } finally {
      if (this.flushPromise === promise) {
        this.flushPromise = undefined;
      }
    }
  }

  /**
   * Repeats flush passes until no immediate work appears to remain.
   *
   * A full claimed batch may mean more due items exist beyond the batch limit,
   * so the loop requests another pass whenever `claimedCount >= batchSize`.
   */
  private async flushUntilIdle(): Promise<void> {
    do {
      this.flushRequested = false;
      const result = await this.flushOnce();

      if (result.claimedCount >= this.batchSize) {
        this.flushRequested = true;
      }

      if (!this.flushRequested) {
        this.scheduleWakeTimer(result.nextWakeTimestamp);
      }
    } while (this.flushRequested);
  }

  /**
   * Claims one batch of due work and uploads the claimed items in parallel.
   *
   * No items are claimed while the browser reports offline; leaving them queued
   * avoids starting locks that cannot make progress.
   */
  private async flushOnce(): Promise<UploadFlushPassResult> {
    if (!this.isOnline()) {
      return { claimedCount: 0 };
    }

    this.emit({ type: "claiming" });
    const items = await this.queueStore.claimDurableQueueItems({
      limit: this.batchSize,
      lockOwner: this.lockOwner,
      lockTimeoutMs: this.lockTimeoutMs,
    });

    await Promise.all(items.map((item) => this.uploadItem(item)));

    return {
      claimedCount: items.length,
      nextWakeTimestamp: await this.queueStore.getNextQueueWakeTimestamp(),
    };
  }

  /**
   * Uploads a single claimed item and records the resulting queue transition.
   *
   * All completion paths go back through `UploadQueueStore`, which verifies this
   * worker still owns the item before mutating durable state.
   */
  private async uploadItem(item: UploadQueueItem): Promise<void> {
    let retry: ResolvedUploadRetryOptions | undefined;
    let attemptedItem = item;

    try {
      try {
        validateQueuedUpload(item);
        retry = resolveSavedRetryOptions(item.payload?.retry);
      } catch (error) {
        throw makeFailure(
          "serialization",
          error instanceof Error ? error.message : "Invalid queue payload",
          false,
        );
      }
      validateLockTimeoutForRequestTimeout({
        lockTimeoutMs: this.lockTimeoutMs,
        requestTimeoutMs: retry.requestTimeoutMs,
      });
      const requestInit = await this.makeFetchRequestInit(item);
      const markedAttempt =
        await this.queueStore.markDurableQueueItemUploadAttempted({
          id: item.id,
          lockOwner: this.lockOwner,
        });
      if (!markedAttempt) {
        return;
      }
      attemptedItem = markedAttempt;
      this.emit({
        type: "uploading",
        ...resourceStatus(attemptedItem),
        uploadId: attemptedItem.id,
        attempt_count: attemptedItem.attempt_count,
      });

      const response = await fetchWithTimeout(
        this.fetchFn,
        item.payload.request.url,
        requestInit,
        retry.requestTimeoutMs,
      );

      if (!response.ok) {
        throw makeHttpFailure(response, retry);
      }

      const marked = await this.queueStore.markDurableQueueItemSucceeded({
        id: item.id,
        lockOwner: this.lockOwner,
        deleteSucceededUploads: this.deleteSucceededUploads,
      });
      if (marked) {
        this.emit({
          type: "succeeded",
          ...resourceStatus(attemptedItem),
          uploadId: attemptedItem.id,
          attempt_count: attemptedItem.attempt_count,
        });
      }
    } catch (error) {
      let failure = toUploadQueueFailure(error);
      let nextRetryTimestamp =
        retry === undefined
          ? undefined
          : getNextRetryTimestamp(attemptedItem, failure, retry);
      if (
        nextRetryTimestamp !== undefined &&
        !isValidRetryTimestamp(nextRetryTimestamp)
      ) {
        failure = makeFailure(
          "serialization",
          "Invalid computed upload retry timestamp.",
          false,
        );
        nextRetryTimestamp = undefined;
      }
      const marked = await this.queueStore.markDurableQueueItemFailed({
        id: attemptedItem.id,
        lockOwner: this.lockOwner,
        error: failure,
        nextAvailableTimestamp: nextRetryTimestamp,
      });

      if (!marked) {
        return;
      }

      if (marked.status === "queued") {
        this.emit({
          type: "retry_scheduled",
          ...resourceStatus(attemptedItem),
          uploadId: attemptedItem.id,
          attempt_count: attemptedItem.attempt_count,
          next_retry_timestamp: marked.available_after_timestamp,
          error: marked.last_error,
        });
      } else {
        this.emit({
          type: "failed",
          ...resourceStatus(attemptedItem),
          uploadId: attemptedItem.id,
          attempt_count: attemptedItem.attempt_count,
          error: marked.last_error,
        });
      }
    }
  }

  /**
   * Reconstructs a fetch request from the durable queue payload.
   */
  private async makeFetchRequestInit(
    item: UploadQueueItem,
  ): Promise<RequestInit> {
    const request = item.payload.request;
    const body = await this.makeFetchBody(request.body);
    const headers = makeFetchHeaders(request);
    if (request.body.kind === "file") {
      // The validated File is the body; its MIME metadata is authoritative.
      headers["Content-Type"] = (body as File).type;
    }

    return {
      method: request.method,
      credentials: request.credentials,
      redirect: "error",
      headers,
      body,
    };
  }

  /**
   * Builds the request body from durable references.
   *
   * Missing or corrupt durable records/files are not retried again in the
   * current upload session because the worker cannot recover them by retrying
   * the network request.
   */
  private async makeFetchBody(body: QueuedUploadBody): Promise<BodyInit> {
    try {
      switch (body.kind) {
        case "record": {
          const record = await this.queueStore.getRecord(body.record_id);
          if (!record) {
            throw makeFailure(
              "missing_record",
              `Cannot upload missing record: ${body.record_id}`,
              false,
            );
          }

          validateActivityResultRecord(record, body.record_id);
          return JSON.stringify(record);
        }
        case "file": {
          const file = await this.queueStore.getFileForRecord(
            body.record_id,
            body.file_id,
          );
          return file.data;
        }
        case "json":
          return JSON.stringify(body.value);
      }
    } catch (error) {
      if (isUploadQueueFailure(error)) {
        throw error;
      }
      throw makeFailure(
        "serialization",
        error instanceof Error
          ? error.message
          : "Upload body serialization failed.",
        false,
      );
    }
  }

  private emit(event: UploadStatusEvent): void {
    try {
      this.onStatus?.(event);
    } catch (error) {
      console.error(error);
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== undefined) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
  }

  private reportBackgroundError(error: unknown): void {
    try {
      if (this.onError) {
        this.onError(error);
      } else {
        console.error(error);
      }
    } catch (reportingError) {
      console.error(reportingError);
    }
  }

  /**
   * Arms a timer for the next delayed queue item or expiring lock, if any.
   *
   * The timer only asks for another flush; queue state is always read again from
   * IndexedDB when the timer fires.
   */
  private scheduleWakeTimer(nextWakeTimestamp: number | undefined): void {
    this.clearRetryTimer();
    if (nextWakeTimestamp === undefined) {
      return;
    }

    // Long durable waits are split across safe timer arms. Each callback
    // rereads the queue, preserving the due time instead of sending early.
    const delayMs = Math.min(
      MAX_TIMER_DELAY_MS,
      Math.max(0, nextWakeTimestamp - Date.now()),
    );
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.flush().catch((error: unknown) => {
        this.reportBackgroundError(error);
      });
    }, delayMs);
  }
}

function makeFetchHeaders(
  request: QueuedUploadRequest,
): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(request.headers ?? {})) {
    if (
      (request.body.kind === "json" ||
        name.toLowerCase() !== "idempotency-key") &&
      (request.body.kind !== "file" || name.toLowerCase() !== "content-type")
    ) {
      headers[name] = value;
    }
  }

  const hasContentType = Object.keys(headers).some(
    (name) => name.toLowerCase() === "content-type",
  );

  if (
    (request.body.kind === "record" || request.body.kind === "json") &&
    !hasContentType
  ) {
    headers["Content-Type"] = headers["Content-Type"] ?? "application/json";
  }
  if (request.body.kind !== "json")
    headers["Idempotency-Key"] =
      request.body.kind === "file"
        ? request.body.file_id
        : request.body.record_id;
  return headers;
}

/**
 * Runs `fetch` with an upload request timeout and normalizes aborts.
 *
 * Timeouts become retryable queue failures so they follow the same durable retry
 * path as network errors.
 */
async function fetchWithTimeout(
  fetchFn: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit,
  requestTimeoutMs: number,
): Promise<Response> {
  validateRequestTimeoutMs(requestTimeoutMs);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);

  try {
    return await fetchFn(input, {
      ...init,
      signal: controller.signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw makeFailure(
        "timeout",
        `Upload timed out after ${requestTimeoutMs} ms.`,
        true,
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Converts a non-OK HTTP response into queue failure metadata.
 *
 * A future `Retry-After` timestamp is preserved so retry scheduling can honor a
 * server-directed cooldown.
 */
function makeHttpFailure(
  response: Response,
  retry: ResolvedUploadRetryOptions,
): UploadQueueFailure {
  const retryAfterTimestamp = retry.respectRetryAfter
    ? parseRetryAfter(response.headers.get("Retry-After"))
    : undefined;
  return makeFailure(
    "http",
    `Upload failed with HTTP status ${response.status}.`,
    isRetryableHttpStatus(response.status, retry),
    {
      status: response.status,
      retry_after_timestamp: retryAfterTimestamp,
    },
  );
}

function makeFailure(
  kind: UploadQueueFailure["kind"],
  message: string,
  retryableWithinSession: boolean,
  options: { status?: number; retry_after_timestamp?: number } = {},
): UploadQueueFailure {
  return {
    kind,
    message,
    retryableWithinSession,
    status: options.status,
    timestamp: Date.now(),
    retry_after_timestamp: options.retry_after_timestamp,
  };
}

/**
 * Normalizes thrown values into durable failure records.
 */
function toUploadQueueFailure(error: unknown): UploadQueueFailure {
  if (isUploadQueueFailure(error)) {
    return error;
  }

  if (isAbortError(error)) {
    return makeFailure("timeout", "Upload timed out.", true);
  }

  if (error instanceof TypeError) {
    return makeFailure("network", error.message, true);
  }

  if (error instanceof Error) {
    return makeFailure("unknown", error.message, false);
  }

  return makeFailure("unknown", "Unknown upload failure.", false);
}

function isRetryableHttpStatus(
  status: number,
  retry: ResolvedUploadRetryOptions,
): boolean {
  return retry.retryableHttpStatusCodes.includes(status);
}

function isUploadQueueFailure(value: unknown): value is UploadQueueFailure {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    "message" in value &&
    "retryableWithinSession" in value &&
    "timestamp" in value
  );
}

/**
 * Computes the next retry time for a failed upload.
 *
 * Returns `undefined` when the failure should not be retried again in this
 * upload session or the item has exhausted its per-session attempt budget.
 */
function getNextRetryTimestamp(
  item: UploadQueueItem,
  failure: UploadQueueFailure,
  retry: ResolvedUploadRetryOptions,
): number | undefined {
  if (
    !failure.retryableWithinSession ||
    item.attempt_count >= retry.maxAttemptsPerSession
  ) {
    return undefined;
  }

  if (
    retry.respectRetryAfter &&
    failure.retry_after_timestamp !== undefined &&
    failure.retry_after_timestamp > Date.now()
  ) {
    return failure.retry_after_timestamp;
  }

  return Date.now() + calculateBackoffDelayMs(item.attempt_count, retry);
}

/**
 * Calculates exponential backoff with optional jitter, capped after rounding.
 *
 * Jitter keeps many queued uploads from retrying in lockstep after the same
 * outage or HTTP failure.
 */
function calculateBackoffDelayMs(
  attemptCount: number,
  retry: ResolvedUploadRetryOptions,
): number {
  const exponent = Math.max(0, attemptCount - 1);
  const baseDelay = Math.min(
    retry.maxDelayMs,
    retry.initialDelayMs === 0
      ? 0
      : retry.initialDelayMs * retry.multiplier ** exponent,
  );
  const jitter = Math.max(0, retry.jitterRatio);
  if (jitter === 0) {
    return baseDelay;
  }

  const spread = baseDelay * jitter;
  const min = Math.max(0, baseDelay - spread);
  return Math.min(
    retry.maxDelayMs,
    Math.round(min + Math.random() * spread * 2),
  );
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value?.trim()) {
    return undefined;
  }

  const seconds = Number(value);
  if (!Number.isNaN(seconds)) {
    const timestamp = Date.now() + seconds * 1_000;
    return Number.isFinite(seconds) &&
      seconds >= 0 &&
      isValidRetryTimestamp(timestamp)
      ? timestamp
      : undefined;
  }

  const httpDate = Date.parse(value);
  return isValidRetryTimestamp(httpDate) ? httpDate : undefined;
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function isNavigatorOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

function makeWorkerId(): string {
  return `uploader-worker-${crypto.randomUUID()}`;
}

function resourceStatus(item: UploadQueueItem): Partial<UploadStatusEvent> {
  const body = item.payload?.request?.body;
  return {
    resourceKind: body?.kind,
    sourceRecordId: item.source_record_id,
    fileId: body?.kind === "file" ? body.file_id : undefined,
    destinationId: item.payload?.destination_id,
  };
}
