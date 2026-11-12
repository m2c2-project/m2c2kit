import { M2Error } from "@m2c2kit/core";

/** Largest delay representable by browser and worker setTimeout APIs. */
export const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

export const DEFAULT_LOCK_TIMEOUT_MS = 60_000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
export const LOCK_TIMEOUT_REQUEST_TIMEOUT_MULTIPLIER = 1.5;
export const LOCK_TIMEOUT_REQUEST_TIMEOUT_MARGIN_MS = 5_000;

/**
 * Returns the shortest safe lock timeout for a request timeout.
 *
 * The margin gives the worker time to classify and persist timeout failures
 * before another worker can reclaim the same item.
 */
export function getMinimumLockTimeoutMs(requestTimeoutMs: number): number {
  return (
    requestTimeoutMs * LOCK_TIMEOUT_REQUEST_TIMEOUT_MULTIPLIER +
    LOCK_TIMEOUT_REQUEST_TIMEOUT_MARGIN_MS
  );
}

/**
 * Ensures an upload lock cannot expire while its fetch request should still be
 * running.
 *
 * If the lock timeout is too short, two workers could upload the same queue
 * item concurrently: one still waiting on fetch, another reclaiming the
 * apparently stale lock.
 */
export function validateLockTimeoutForRequestTimeout(options: {
  lockTimeoutMs: number;
  requestTimeoutMs: number;
}): void {
  const { lockTimeoutMs, requestTimeoutMs } = options;

  if (!Number.isFinite(lockTimeoutMs) || lockTimeoutMs <= 0) {
    throw new M2Error("Upload lockTimeoutMs must be a positive finite number.");
  }

  validateRequestTimeoutMs(requestTimeoutMs);

  const minimumLockTimeoutMs = getMinimumLockTimeoutMs(requestTimeoutMs);
  if (lockTimeoutMs < minimumLockTimeoutMs) {
    throw new M2Error(
      `Upload lockTimeoutMs must be at least ${minimumLockTimeoutMs} ms when requestTimeoutMs is ${requestTimeoutMs} ms.`,
    );
  }
}

/** Request timeouts use one timer and must fit its signed 32-bit delay. */
export function validateRequestTimeoutMs(requestTimeoutMs: number): void {
  if (!Number.isFinite(requestTimeoutMs) || requestTimeoutMs <= 0) {
    throw new M2Error(
      "Upload requestTimeoutMs must be a positive finite number.",
    );
  }
  if (requestTimeoutMs > MAX_TIMER_DELAY_MS) {
    throw new M2Error(
      `Upload requestTimeoutMs must be at most ${MAX_TIMER_DELAY_MS} ms.`,
    );
  }
}
