import { M2Error } from "@m2c2kit/core";
import type { UploadRetryOptions } from "./UploadQueueTypes";
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  validateRequestTimeoutMs,
} from "./UploadTimeoutValidation";

export type ResolvedUploadRetryOptions = Required<UploadRetryOptions>;

// Compatibility defaults for persisted payload version 2 are frozen. Future
// enqueue defaults must not change how old partial policies are interpreted.
const PAYLOAD_V2_RETRY_DEFAULTS = Object.freeze({
  maxAttemptsPerSession: 5,
  initialDelayMs: 2_000,
  multiplier: 2,
  maxDelayMs: 60_000,
  jitterRatio: 0.4,
  respectRetryAfter: true,
  requestTimeoutMs: 30_000,
  retryableHttpStatusCodes: Object.freeze([
    408,
    429,
    ...Array.from({ length: 100 }, (_, i) => 500 + i),
  ]),
});
const DEFAULT_RETRY_OPTIONS = {
  ...PAYLOAD_V2_RETRY_DEFAULTS,
  requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
};

/** Undefined overrides are absent, including when inheriting a file policy. */
export function copyRetryOptions(
  options: UploadRetryOptions | undefined,
): UploadRetryOptions | undefined {
  if (options === undefined) return undefined;
  if (
    options === null ||
    typeof options !== "object" ||
    Array.isArray(options)
  ) {
    throw new M2Error("Upload retry options must be an object.");
  }
  const definedOptions: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined) definedOptions[key] = value;
  }
  const copy = definedOptions as UploadRetryOptions;
  for (const key of [
    "maxAttemptsPerSession",
    "initialDelayMs",
    "multiplier",
    "maxDelayMs",
    "jitterRatio",
    "requestTimeoutMs",
  ] as const) {
    const value = copy[key];
    if (value === undefined) continue;
    if (
      !Number.isFinite(value) ||
      value < 0 ||
      value > Number.MAX_SAFE_INTEGER ||
      (key === "maxAttemptsPerSession" &&
        (!Number.isSafeInteger(value) || value < 1)) ||
      (key === "multiplier" && value < 1) ||
      (key === "jitterRatio" && value > 1) ||
      (key === "requestTimeoutMs" && value === 0)
    ) {
      throw new M2Error(`Invalid upload retry ${key}.`);
    }
  }
  if (copy.requestTimeoutMs !== undefined)
    validateRequestTimeoutMs(copy.requestTimeoutMs);
  if (
    copy.respectRetryAfter !== undefined &&
    typeof copy.respectRetryAfter !== "boolean"
  ) {
    throw new M2Error("Upload retry respectRetryAfter must be a boolean.");
  }
  if (copy.retryableHttpStatusCodes !== undefined) {
    const codes = copy.retryableHttpStatusCodes;
    if (
      !Array.isArray(codes) ||
      Array.from(codes).some(
        (code) => !Number.isInteger(code) || code < 100 || code > 599,
      )
    ) {
      throw new M2Error(
        "Upload retry retryableHttpStatusCodes must contain HTTP status integers from 100 to 599.",
      );
    }
    copy.retryableHttpStatusCodes = [...codes];
  }
  return copy;
}

export function resolveRetryOptions(
  options: UploadRetryOptions | undefined,
): ResolvedUploadRetryOptions {
  return resolveWithDefaults(options, DEFAULT_RETRY_OPTIONS);
}

/** Read old partial/absent policies with their pinned payload-v2 defaults. */
export function resolveSavedRetryOptions(
  options: UploadRetryOptions | undefined,
): ResolvedUploadRetryOptions {
  return resolveWithDefaults(options, PAYLOAD_V2_RETRY_DEFAULTS);
}

function resolveWithDefaults(
  options: UploadRetryOptions | undefined,
  defaults: Omit<ResolvedUploadRetryOptions, "retryableHttpStatusCodes"> & {
    retryableHttpStatusCodes: readonly number[];
  },
): ResolvedUploadRetryOptions {
  const resolved = { ...defaults, ...copyRetryOptions(options) };
  return {
    ...resolved,
    retryableHttpStatusCodes: [...resolved.retryableHttpStatusCodes],
  };
}

/** Matches the nonnegative timestamp range used by queue scheduling indexes. */
export function isValidRetryTimestamp(
  value: number | undefined,
): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}
