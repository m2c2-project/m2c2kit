import { resolveUploadBatchSize } from "./UploadBatchValidation";
import { copyRetryOptions, resolveRetryOptions } from "./RetryOptions";
import type { ActivityResultsEvent } from "@m2c2kit/core";
import { M2Error, M2c2KitHelpers } from "@m2c2kit/core";
import { makeActivityResultRecord } from "./makeActivityResultRecord";
import { validateActivityResultManifest } from "./validateActivityResultRecord";
import { makeStoredActivityResultFiles } from "./makeStoredActivityResultFiles";
import type {
  IDurableQueueDatabase,
  QueuedRecordUploadBody,
  QueuedFileUploadBody,
  QueuedUploadRequest,
  UploadQueueFailure,
  UploadQueueItem,
  UploadRetryOptions,
} from "./UploadQueueTypes";
import { validateQueuedUpload } from "./validateQueuedUpload";
import { UploadQueueStore } from "./UploadQueueStore";
import type {
  UploaderWorkerMessage,
  UploaderWorkerOutboundMessage,
} from "./UploaderWorkerTypes";
import {
  DEFAULT_LOCK_TIMEOUT_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  MAX_TIMER_DELAY_MS,
  validateLockTimeoutForRequestTimeout,
} from "./UploadTimeoutValidation";

const UPLOAD_ENDPOINT_QUEUE_GROUP = "upload_endpoint";

/** Configures one upload destination. */
export interface UploadDestinationOptions {
  /** Upload endpoint copied into queued requests for this destination. */
  endpoint: string | URL;
  /** Absolute HTTP(S) template with {documentUuid} and {fileUuid} path placeholders. */
  fileEndpoint?: string;
  /** Request headers copied into queued requests for this destination. */
  headers?: Record<string, string>;
  /** Fetch credentials mode used for this destination. */
  credentials?: RequestCredentials;
}

interface UploaderRemoteBaseOptions {
  /** Generic durable database that stores records, queue rows, and upload state. */
  db: IDurableQueueDatabase;
  /** Upload mode. Defaults to true when omitted. */
  upload?: true;
  /** Default retry policy for queued uploads. fileRetry overrides it for binary requests. */
  retry?: UploadRetryOptions;
  /** Binary retry overrides, inheriting retry settings. */
  fileRetry?: UploadRetryOptions;
  /** Observes individual deliveries; succeeded is not aggregate completion. */
  onStatus?: (event: UploadStatusEvent) => void;
  /** Observes fatal uploader failures, independently of delivery status. */
  onError?: (event: UploaderErrorEvent) => void;
  /** URL for the uploader worker script. Defaults to the package worker bundle URL. */
  workerUrl?: string;
  /** Maximum startup readiness wait; default 30000 ms. */
  startupTimeoutMs?: number;
  /** Maximum number of due items claimed and uploaded in parallel: a positive finite integer (default 5). */
  batchSize?: number;
  /** Duration, in milliseconds, before an in-progress upload lock expires. Defaults to 60000. */
  lockTimeoutMs?: number;
  /** Starts the uploader worker immediately when the uploader is constructed. Defaults to false. */
  autoStart?: boolean;
  /** Deletes local queue rows and uploaded source records after successful upload when true. Defaults to true. */
  deleteSucceededUploads?: boolean;
}

/**
 * Network upload configuration for activity-result ingestion.
 *
 * The singular form preserves the concise top-level destination configuration.
 * The plural form configures two or more destinations, each with its own
 * endpoint, headers, and credentials.
 *
 * The database supplies generic persistence tables. `Uploader` owns converting
 * `ActivityResultsEvent` values into durable records and queue work.
 */
export type UploaderRemoteOptions = UploaderRemoteBaseOptions &
  (
    | {
        /** Upload endpoint copied into each queue item at enqueue time. */
        endpoint: string | URL;
        fileEndpoint?: string;
        /** Request headers copied into each queue item at enqueue time. */
        headers?: Record<string, string>;
        /** Fetch credentials mode used for queued upload requests. */
        credentials?: RequestCredentials;
        endpoints?: never;
      }
    | {
        endpoint?: never;
        fileEndpoint?: never;
        headers?: never;
        credentials?: never;
        /** Two or more independently configured upload destinations. */
        endpoints: [
          UploadDestinationOptions,
          UploadDestinationOptions,
          ...UploadDestinationOptions[],
        ];
      }
  );

/**
 * Local-only configuration for activity-result ingestion.
 *
 * Local-only mode stores durable activity result records without creating queue
 * rows, starting the worker, or requiring an endpoint.
 */
export interface UploaderLocalOnlyOptions {
  /** Generic durable database that stores activity result records. */
  db: IDurableQueueDatabase;
  /** Stores activity result records locally without creating upload queue work. */
  upload: false;
  onStatus?: (event: UploadStatusEvent) => void;
  onError?: never;
  startupTimeoutMs?: never;
  fileEndpoint?: never;
  fileRetry?: never;
  endpoint?: never;
  endpoints?: never;
  headers?: never;
  credentials?: never;
  retry?: never;
  workerUrl?: never;
  batchSize?: never;
  lockTimeoutMs?: never;
  autoStart?: false;
  deleteSucceededUploads?: never;
}

/**
 * Configures whether `Uploader.enqueue()` stores and uploads activity results,
 * or only stores them locally.
 *
 * When `upload` is omitted or `true`, configure either one top-level `endpoint`
 * or an `endpoints` tuple containing at least two destinations. When `upload`
 * is `false`, both destination forms and worker options are rejected and
 * enqueueing only writes the activity result record.
 */
export type UploaderOptions = UploaderRemoteOptions | UploaderLocalOnlyOptions;

export type UploadStatusEventType =
  | "queued"
  | "claiming"
  | "uploading"
  | "retry_scheduled"
  | "succeeded"
  | "failed";

export interface UploadStatusEvent {
  type: UploadStatusEventType;
  uploadId?: string;
  resourceKind?: "record" | "file" | "json";
  sourceRecordId?: string;
  fileId?: string;
  /** Canonical JSON endpoint identifying the configured destination. */
  destinationId?: string;
  /** Number of attempts made during the current upload session. */
  attempt_count?: number;
  next_retry_timestamp?: number;
  error?: UploadQueueFailure;
}

export interface UploaderErrorEvent {
  phase: "startup" | "preparation" | "worker";
  error: unknown;
}

/** Intentional stop while readiness is pending; not a background failure. */
export class UploaderStartupCancelledError extends M2Error {
  constructor() {
    super("Uploader startup cancelled by stop()");
    this.name = "UploaderStartupCancelledError";
  }
}

interface UploadSession {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
  worker?: Worker;
  ready: boolean;
  workerReady: boolean;
  prepared: boolean;
  timer?: ReturnType<typeof setTimeout>;
  onMessage: (event: MessageEvent<UploaderWorkerOutboundMessage>) => void;
  onWorkerError: (event: ErrorEvent) => void;
}

interface NormalizedUploadDestinationOptions {
  endpoint: string;
  fileEndpoint?: string;
  headers?: Record<string, string>;
  credentials?: RequestCredentials;
}

interface NormalizedUploaderOptions {
  db: IDurableQueueDatabase;
  upload: boolean;
  destinations: NormalizedUploadDestinationOptions[];
  retry?: UploadRetryOptions;
  fileRetry?: UploadRetryOptions;
  onStatus?: (event: UploadStatusEvent) => void;
  onError?: (event: UploaderErrorEvent) => void;
  startupTimeoutMs?: number;
  workerUrl?: string;
  batchSize?: number;
  lockTimeoutMs?: number;
  autoStart?: boolean;
  deleteSucceededUploads?: boolean;
}

/**
 * Main-thread facade for durable activity result ingestion and uploads.
 *
 * `@m2c2kit/upload` owns the `ActivityResultsEvent` to durable record boundary.
 * The uploader validates enqueue requests, persists records and queue items,
 * and delegates claiming/upload/retry work to a Web Worker. Queue items are
 * durable and use at-least-once delivery, so upload endpoints should handle
 * duplicate requests with the same idempotency key.
 */
export class Uploader {
  private readonly options: NormalizedUploaderOptions;
  private readonly queueStore: UploadQueueStore;
  private currentSession?: UploadSession;

  constructor(options: UploaderOptions) {
    validateUploaderOptions(options);
    this.options = normalizeUploaderOptions(options);
    this.queueStore = new UploadQueueStore(options.db);

    if (this.options.autoStart === true) {
      void this.start().catch(() => undefined);
    }
  }

  /**
   * Converts an `ActivityResultsEvent` into a durable activity result record.
   *
   * In upload mode, the record, its files, and independent record/file deliveries
   * for every destination are written atomically. Duplicate record ids are treated as duplicate
   * enqueue triggers and do not reset existing queue state or add destinations.
   *
   * In local-only mode, the record is stored if absent and no queue item or
   * worker activity is created.
   *
   * @returns The durable record id, which is also the JSON request
   * `Idempotency-Key`. Per-destination queue item ids remain internal.
   */
  async enqueue(event: ActivityResultsEvent): Promise<string> {
    const record = makeActivityResultRecord(event);
    const storedFiles = makeStoredActivityResultFiles(event, record);
    if (storedFiles.length > 0) {
      record.context = {
        files: storedFiles.map((file) => ({
          file_uuid: file.id,
          filename: file.filename,
          content_type: file.content_type,
          size_bytes: file.size_bytes,
          last_modified_timestamp: file.last_modified_timestamp,
        })),
      };
    }
    if (record.context?.files)
      validateActivityResultManifest(record.context.files);
    if (!this.options.upload) {
      await this.queueStore.addRecordIfAbsent(record, storedFiles);
      return record.id;
    }

    if (this.options.destinations.length === 0) {
      throw new M2Error("Upload mode requires at least one destination.");
    }
    const body: QueuedRecordUploadBody = {
      schema_version: 2,
      kind: "record",
      record_id: record.id,
      record_type: record.record_type,
    };
    const items = M2c2KitHelpers.flatMap(
      this.options.destinations,
      (destination) => {
        if (storedFiles.length > 0 && destination.fileEndpoint === undefined) {
          throw new M2Error(
            `fileEndpoint is required for destination ${destination.endpoint} when attaching files.`,
          );
        }
        return [
          this.makeQueueItem(destination, body),
          ...storedFiles.map((file) =>
            this.makeQueueItem(
              destination,
              {
                schema_version: 2,
                kind: "file",
                record_id: record.id,
                file_id: file.id,
              },
              file.content_type,
            ),
          ),
        ];
      },
    );
    const didEnqueue = await this.queueStore.enqueueRecordAndUploads(
      record,
      storedFiles,
      items,
    );
    if (didEnqueue) {
      for (const item of items)
        this.notifyStatus({
          type: "queued",
          uploadId: item.id,
          resourceKind: item.payload.request.body.kind,
          sourceRecordId: record.id,
          fileId:
            item.payload.request.body.kind === "file"
              ? item.payload.request.body.file_id
              : undefined,
          destinationId: item.payload.destination_id,
        });
      this.flush();
    }
    return record.id;
  }

  /** Resolves after worker/database readiness and queue preparation, not delivery. */
  start(): Promise<void> {
    if (!this.options.upload) {
      return Promise.reject(
        new M2Error("Cannot start the uploader in local-only mode."),
      );
    }
    if (this.currentSession) return this.currentSession.promise;
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<void>((onResolve, onReject) => {
      resolve = onResolve;
      reject = onReject;
    });
    const session: UploadSession = {
      promise,
      resolve,
      reject,
      ready: false,
      workerReady: false,
      prepared: false,
      onMessage: (event) => this.handleWorkerMessage(session, event),
      onWorkerError: (event) =>
        this.failSession(
          session,
          session.ready ? "worker" : "startup",
          event.error ?? event,
          "@m2c2kit/upload main thread worker error",
        ),
    };
    this.currentSession = session;
    try {
      session.timer = setTimeout(
        () =>
          this.failSession(
            session,
            "startup",
            new M2Error("Uploader startup timed out"),
          ),
        this.options.startupTimeoutMs ?? 30_000,
      );
      void this.prepareSession(session);
    } catch (error) {
      this.failSession(session, "startup", error);
    }
    return promise;
  }

  /** Stops immediately; pending startup rejects without an onError notification. */
  stop(): void {
    const session = this.currentSession;
    if (!session) return;
    this.cleanupSession(session);
    session.reject(new UploaderStartupCancelledError());
  }

  private cleanupSession(session: UploadSession): void {
    if (this.currentSession !== session) return;
    this.currentSession = undefined;
    clearTimeout(session.timer);
    window.removeEventListener("online", this.handleOnline);
    document.removeEventListener(
      "visibilitychange",
      this.handleVisibilityChange,
    );
    session.worker?.removeEventListener("message", session.onMessage);
    if (session.worker) session.worker.onerror = null;
    session.worker?.terminate();
  }

  private failSession(
    session: UploadSession,
    phase: UploaderErrorEvent["phase"],
    error: unknown,
    message = "@m2c2kit/upload failed",
  ): void {
    if (this.currentSession !== session) return;
    this.cleanupSession(session);
    session.reject(error);
    console.error(new M2Error(message, { cause: error }));
    try {
      this.options.onError?.({ phase, error });
    } catch (observerError) {
      console.error(observerError);
    }
  }

  private async prepareSession(session: UploadSession): Promise<void> {
    try {
      await this.queueStore.prepareQueueForUploadSession();
    } catch (error) {
      this.failSession(
        session,
        "preparation",
        error,
        "@m2c2kit/upload failed to prepare upload queue",
      );
      return;
    }
    if (this.currentSession !== session) return;
    session.prepared = true;
    try {
      session.worker = this.createWorker();
      session.worker.onerror = session.onWorkerError;
      session.worker.addEventListener("message", session.onMessage);
      window.addEventListener("online", this.handleOnline);
      document.addEventListener(
        "visibilitychange",
        this.handleVisibilityChange,
      );
      session.worker.postMessage({
        type: "configure",
        databaseName: this.options.db.name,
        batchSize: resolveUploadBatchSize(this.options.batchSize),
        lockTimeoutMs: this.options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS,
        deleteSucceededUploads: this.options.deleteSucceededUploads ?? true,
      } satisfies UploaderWorkerMessage);
      this.completeStartup(session);
    } catch (error) {
      this.failSession(session, "startup", error);
    }
  }

  private completeStartup(session: UploadSession): void {
    if (
      this.currentSession !== session ||
      session.ready ||
      !session.workerReady ||
      !session.prepared
    )
      return;
    clearTimeout(session.timer);
    session.ready = true;
    this.flush();
    if (this.currentSession === session) session.resolve();
  }

  private flush(): void {
    const session = this.currentSession;
    if (!session?.ready) return;
    try {
      session.worker?.postMessage({
        type: "flush",
      } satisfies UploaderWorkerMessage);
    } catch (error) {
      this.failSession(session, "worker", error);
    }
  }

  /**
   * Builds the durable queue row copied from current uploader options.
   *
   * Endpoint, headers, credentials, and retry policy are copied from the
   * caller-independent configuration snapshot into this queue item.
   */
  private makeQueueItem(
    destination: NormalizedUploadDestinationOptions,
    body: QueuedRecordUploadBody | QueuedFileUploadBody,
    contentType?: string,
  ): UploadQueueItem {
    const now = Date.now();
    const request = this.makeRequest(destination, body, contentType);
    const retry =
      body.kind === "file" ? this.options.fileRetry : this.options.retry;
    const id = crypto.randomUUID();
    if (!isNonEmptyString(id)) {
      throw new M2Error("Upload queue item id must be a non-empty string.");
    }

    validateLockTimeoutForRequestTimeout({
      lockTimeoutMs: this.options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS,
      requestTimeoutMs: retry?.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    });

    const item: UploadQueueItem = {
      schema_version: 1,
      id,
      status: "queued",
      created_timestamp: now,
      updated_timestamp: now,
      available_after_timestamp: now,
      attempt_count: 0,
      queue_group: UPLOAD_ENDPOINT_QUEUE_GROUP,
      queue_key:
        body.kind === "file" ? `file:${destination.fileEndpoint}` : request.url,
      source_record_id: body.record_id,
      payload: {
        schema_version: 2,
        destination_id: destination.endpoint,
        request,
        retry: copyRetryOptions(retry),
      },
    };
    validateQueuedUpload(item);
    return item;
  }

  private makeRequest(
    destination: NormalizedUploadDestinationOptions,
    body: QueuedRecordUploadBody | QueuedFileUploadBody,
    contentType?: string,
  ): QueuedUploadRequest {
    const credentials = destination.credentials;
    const auth =
      credentials === "include" || credentials === "same-origin"
        ? { kind: "cookie" as const }
        : { kind: "none" as const };

    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(destination.headers ?? {})) {
      if (
        key.toLowerCase() !== "idempotency-key" &&
        (body.kind !== "file" || key.toLowerCase() !== "content-type")
      ) {
        headers[key] = value;
      }
    }
    headers["Idempotency-Key"] =
      body.kind === "file" ? body.file_id : body.record_id;
    let url = destination.endpoint;
    if (body.kind === "file") {
      if (
        destination.fileEndpoint === undefined ||
        !isNonEmptyString(contentType)
      ) {
        throw new M2Error(
          "File delivery requires fileEndpoint and validated MIME metadata.",
        );
      }
      headers["Content-Type"] = contentType;
      url = normalizeEndpoint(
        destination.fileEndpoint
          .replace("{documentUuid}", encodeURIComponent(body.record_id))
          .replace("{fileUuid}", encodeURIComponent(body.file_id)),
      );
    }
    return {
      schema_version: 2,
      method: body.kind === "file" ? "PUT" : "POST",
      url,
      headers,
      credentials,
      auth,
      body: { ...body },
    };
  }

  private notifyStatus(event: UploadStatusEvent): void {
    try {
      this.options.onStatus?.(event);
    } catch (error) {
      console.error(error);
    }
  }

  private createWorker(): Worker {
    const workerUrl =
      // @ts-expect-error Using import.meta here, even though it's not supported in our tsconfig module version. That's OK, because we'll include a browser polyfill.
      this.options.workerUrl ?? new URL("./uploaderWorker.js", import.meta.url);
    return new Worker(workerUrl);
  }

  private handleWorkerMessage(
    session: UploadSession,
    event: MessageEvent<UploaderWorkerOutboundMessage>,
  ): void {
    if (this.currentSession !== session) return;
    switch (event.data.type) {
      case "ready":
        session.workerReady = true;
        this.completeStartup(session);
        return;
      case "status":
        this.notifyStatus(event.data.event);
        return;
      case "error":
        this.failSession(
          session,
          event.data.phase ?? (session.ready ? "worker" : "startup"),
          new Error(event.data.message),
          "@m2c2kit/upload worker reported an error",
        );
    }
  }

  private readonly handleOnline = (): void => {
    this.flush();
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState === "visible") {
      this.flush();
    }
  };
}

function isUploadMode(
  options: UploaderOptions,
): options is UploaderRemoteOptions {
  return options.upload !== false;
}

function validateUploaderOptions(options: UploaderOptions): void {
  if (!isUploadMode(options)) {
    const remoteOnlyProperties = [
      "endpoint",
      "fileEndpoint",
      "fileRetry",
      "endpoints",
      "headers",
      "credentials",
      "retry",
      "workerUrl",
      "startupTimeoutMs",
      "onError",
      "batchSize",
      "lockTimeoutMs",
      "deleteSucceededUploads",
    ] as const;
    const configuredRemoteProperty = remoteOnlyProperties.find((property) =>
      hasOwn(options, property),
    );
    if (configuredRemoteProperty !== undefined) {
      throw new M2Error(
        `${configuredRemoteProperty} cannot be configured when uploader upload mode is false.`,
      );
    }
    if ((options as { autoStart?: unknown }).autoStart === true) {
      throw new M2Error(
        "autoStart cannot be true when uploader upload mode is false.",
      );
    }
    return;
  }

  const hasEndpoint = hasOwn(options, "endpoint");
  const hasEndpoints = hasOwn(options, "endpoints");
  if (hasEndpoint === hasEndpoints) {
    throw new M2Error(
      'Upload endpoint configuration requires exactly one of "endpoint" or "endpoints".',
    );
  }

  if (hasEndpoint) {
    validateDestination(options);
  } else {
    if (
      hasOwn(options, "headers") ||
      hasOwn(options, "credentials") ||
      hasOwn(options, "fileEndpoint")
    ) {
      throw new M2Error(
        "Top-level headers, credentials, and fileEndpoint cannot be configured with endpoints.",
      );
    }

    const endpoints = (options as { endpoints?: unknown }).endpoints;
    if (!Array.isArray(endpoints) || endpoints.length < 2) {
      throw new M2Error(
        "Upload endpoints must be an array containing at least two destinations.",
      );
    }

    const canonicalEndpoints = new Set<string>();
    for (let index = 0; index < endpoints.length; index++) {
      if (!hasOwn(endpoints, index)) {
        throw new M2Error("Upload endpoints must be a dense array.");
      }
      const canonicalEndpoint = validateDestination(endpoints[index]);
      if (canonicalEndpoints.has(canonicalEndpoint)) {
        throw new M2Error(
          `Upload endpoints must be unique after canonicalization: ${canonicalEndpoint}`,
        );
      }
      canonicalEndpoints.add(canonicalEndpoint);
    }
  }

  const startupTimeoutMs =
    options.startupTimeoutMs === undefined ? 30_000 : options.startupTimeoutMs;
  if (
    !Number.isSafeInteger(startupTimeoutMs) ||
    startupTimeoutMs <= 0 ||
    startupTimeoutMs > MAX_TIMER_DELAY_MS
  ) {
    throw new M2Error(
      "Upload startupTimeoutMs must be a positive safe integer within the timer range.",
    );
  }
  if (options.onError !== undefined && typeof options.onError !== "function")
    throw new M2Error("Upload onError must be a function.");
  resolveUploadBatchSize(options.batchSize);
  copyRetryOptions(options.retry);
  copyRetryOptions(options.fileRetry);

  validateLockTimeoutForRequestTimeout({
    lockTimeoutMs: options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS,
    requestTimeoutMs:
      options.fileRetry?.requestTimeoutMs ??
      options.retry?.requestTimeoutMs ??
      DEFAULT_REQUEST_TIMEOUT_MS,
  });
  validateLockTimeoutForRequestTimeout({
    lockTimeoutMs: options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS,
    requestTimeoutMs:
      options.retry?.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
  });
}

function normalizeUploaderOptions(
  options: UploaderOptions,
): NormalizedUploaderOptions {
  if (!isUploadMode(options)) {
    return {
      db: options.db,
      upload: false,
      destinations: [],
      autoStart: options.autoStart,
      onStatus: options.onStatus,
    };
  }

  const configuredDestinations: UploadDestinationOptions[] =
    options.endpoints === undefined
      ? [
          {
            endpoint: options.endpoint,
            fileEndpoint: options.fileEndpoint,
            headers: options.headers,
            credentials: options.credentials,
          },
        ]
      : options.endpoints;

  const retry = resolveRetryOptions(options.retry);
  const fileRetry = resolveRetryOptions({
    ...retry,
    ...copyRetryOptions(options.fileRetry),
  });
  return {
    db: options.db,
    upload: true,
    destinations: configuredDestinations.map((destination) => ({
      endpoint: normalizeEndpoint(destination.endpoint),
      fileEndpoint:
        destination.fileEndpoint === undefined
          ? undefined
          : normalizeFileEndpoint(destination.fileEndpoint),
      headers:
        destination.headers === undefined
          ? undefined
          : { ...destination.headers },
      credentials: destination.credentials,
    })),
    retry,
    fileRetry,
    onStatus: options.onStatus,
    onError: options.onError,
    startupTimeoutMs: options.startupTimeoutMs,
    workerUrl: options.workerUrl,
    batchSize: options.batchSize,
    lockTimeoutMs: options.lockTimeoutMs,
    autoStart: options.autoStart,
    deleteSucceededUploads: options.deleteSucceededUploads,
  };
}

function validateDestination(destination: unknown): string {
  if (destination === null || typeof destination !== "object") {
    throw new M2Error("Upload destination must be a non-null object.");
  }

  const candidate = destination as {
    endpoint?: unknown;
    fileEndpoint?: unknown;
    headers?: unknown;
    credentials?: unknown;
  };
  const canonicalEndpoint = normalizeEndpoint(candidate.endpoint);
  validateHeaders(candidate.headers);
  validateCredentials(candidate.credentials);
  if (candidate.fileEndpoint !== undefined)
    normalizeFileEndpoint(candidate.fileEndpoint);
  return canonicalEndpoint;
}

function normalizeEndpoint(endpoint: unknown): string {
  if (typeof endpoint !== "string" && !(endpoint instanceof URL)) {
    throw new M2Error("Upload endpoint must be a non-empty string or URL.");
  }

  const value = endpoint instanceof URL ? endpoint.toString() : endpoint;
  if (!isNonEmptyString(value)) {
    throw new M2Error("Upload endpoint must be a non-empty string or URL.");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new M2Error("Upload endpoint must be an absolute HTTP or HTTPS URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new M2Error("Upload endpoint must use the HTTP or HTTPS scheme.");
  }
  url.hash = "";
  return url.toString();
}

function validateHeaders(headers: unknown): void {
  if (headers === undefined) {
    return;
  }
  if (
    headers === null ||
    typeof headers !== "object" ||
    Object.getPrototypeOf(headers) !== Object.prototype
  ) {
    throw new M2Error("Upload headers must be a plain object.");
  }
  for (const [key, value] of Object.entries(headers)) {
    if (!isNonEmptyString(key) || typeof value !== "string") {
      throw new M2Error(
        "Upload headers must use string keys and string values.",
      );
    }
  }
}

function validateCredentials(credentials: unknown): void {
  if (
    credentials !== undefined &&
    credentials !== "omit" &&
    credentials !== "same-origin" &&
    credentials !== "include"
  ) {
    throw new M2Error(
      'Upload credentials must be "omit", "same-origin", or "include".',
    );
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function hasOwn(object: object, property: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(object, property);
}

function normalizeFileEndpoint(value: unknown): string {
  if (typeof value !== "string")
    throw new M2Error("fileEndpoint must be a string template.");
  for (const placeholder of ["documentUuid", "fileUuid"]) {
    if (value.split(`{${placeholder}}`).length !== 2)
      throw new M2Error(
        `fileEndpoint requires exactly one {${placeholder}} placeholder.`,
      );
  }
  let token = "M2PLACEHOLDER";
  while (value.includes(token)) token += "X";
  const documentToken = `${token}DOCUMENT`;
  const fileToken = `${token}FILE`;
  const replaced = value
    .replace("{documentUuid}", documentToken)
    .replace("{fileUuid}", fileToken);
  if (/[{}]/.test(replaced))
    throw new M2Error("Unknown fileEndpoint placeholder.");
  const url = new URL(normalizeEndpoint(replaced));
  if (
    !url.pathname.includes(documentToken) ||
    !url.pathname.includes(fileToken)
  )
    throw new M2Error("fileEndpoint placeholders must be in the URL path.");
  return url
    .toString()
    .replace(documentToken, "{documentUuid}")
    .replace(fileToken, "{fileUuid}");
}
