import type { Dexie } from "dexie";
import type { DbRecord } from "@m2c2kit/db";
import type { StoredActivityResultFile } from "./StoredActivityResultFile";

export type DurableQueueStatus =
  | "queued"
  | "in_progress"
  | "succeeded"
  | "failed";

export interface DurableQueueItem<TPayload = unknown, TError = unknown> {
  schema_version: 1;
  id: string;
  status: DurableQueueStatus;
  created_timestamp: number;
  updated_timestamp: number;
  available_after_timestamp: number;
  /**
   * Number of upload attempts made during the current upload session.
   *
   * This is reset when a new upload session begins or abandoned work is
   * recovered.
   */
  attempt_count: number;
  queue_group?: string;
  queue_key?: string;
  /**
   * Indexed source-record reference for queue bodies backed by a durable
   * record. Both record and file deliveries carry this field.
   */
  source_record_id?: string;
  payload: TPayload;
  lock_owner?: string;
  lock_expires_timestamp?: number;
  last_error?: TError;
}

/**
 * Minimal generic persistence surface required by `@m2c2kit/upload`.
 *
 * `@m2c2kit/db` owns these tables and their schema. `@m2c2kit/upload` owns the
 * queue row semantics and activity-result ingestion behavior built on top.
 */
export interface IDurableQueueDatabase {
  readonly name: string;
  records: Dexie.Table<DbRecord<unknown, unknown>, string>;
  recordFiles: Dexie.Table<StoredActivityResultFile, string>;
  durableQueue: Dexie.Table<unknown, string>;
  open(): PromiseLike<unknown>;
  transaction: Dexie["transaction"];
}

export type UploadQueueStatus = DurableQueueStatus;

export type QueuedUploadBody =
  | QueuedJsonUploadBody
  | QueuedRecordUploadBody
  | QueuedFileUploadBody;

export interface QueuedJsonUploadBody {
  schema_version: 1;
  kind: "json";
  value: unknown;
}

export interface QueuedRecordUploadBody {
  schema_version: 2;
  kind: "record";
  record_id: string;
  record_type?: string;
}

export interface QueuedFileUploadBody {
  schema_version: 2;
  kind: "file";
  record_id: string;
  file_id: string;
}

export interface QueuedUploadRequest {
  schema_version: 2;
  method: "POST" | "PUT";
  url: string;
  headers?: Record<string, string>;
  credentials?: RequestCredentials;
  auth?: QueuedUploadAuth;
  body: QueuedUploadBody;
}

export type QueuedUploadAuth =
  | { kind: "none" }
  | { kind: "cookie" }
  | { kind: "bearer"; tokenName: string };

/**
 * Undefined fields use defaults (or inherit the normal policy for fileRetry).
 * Numeric fields must be finite and at most Number.MAX_SAFE_INTEGER.
 */
export interface UploadRetryOptions {
  /**
   * Maximum upload attempts for an item during one upload session (positive safe integer).
   *
   * The item remains durable and receives a fresh attempt budget in a later
   * upload session.
   */
  maxAttemptsPerSession?: number;
  /** Nonnegative delay before the first retry, in milliseconds. */
  initialDelayMs?: number;
  /** Exponential backoff multiplier, at least one, applied after each failed attempt. */
  multiplier?: number;
  /**
   * Nonnegative maximum local retry delay in milliseconds, including jitter.
   * Server Retry-After and inherited endpoint cooldowns may delay work longer.
   */
  maxDelayMs?: number;
  /** Randomizes retry delays by a ratio from zero to one above or below the calculated delay. */
  jitterRatio?: number;
  /**
   * HTTP status codes that may be retried within the current upload session.
   *
   * When omitted, HTTP 408, HTTP 429, and HTTP 5xx responses are retryable.
   */
  retryableHttpStatusCodes?: number[];
  /** Whether HTTP Retry-After response headers should override backoff timing. */
  respectRetryAfter?: boolean;
  /** Positive per-request timeout, at most 2 ** 31 - 1 milliseconds. Timed-out requests are retryable. */
  requestTimeoutMs?: number;
}

export interface UploadQueueFailure {
  kind:
    | "network"
    | "timeout"
    | "http"
    | "quota"
    | "serialization"
    | "missing_record"
    | "missing_file"
    | "invalid_file"
    | "unknown";
  message: string;
  status?: number;
  /**
   * Whether another attempt may be scheduled automatically during the current
   * upload session. This does not control reactivation in a later session.
   */
  retryableWithinSession: boolean;
  timestamp: number;
  retry_after_timestamp?: number;
}

export interface UploadQueuePayload {
  schema_version: 2;
  /** Canonical JSON endpoint identifying the configured destination. */
  destination_id?: string;
  request: QueuedUploadRequest;
  retry?: UploadRetryOptions;
}

export type UploadQueueItem = DurableQueueItem<
  UploadQueuePayload,
  UploadQueueFailure
>;
