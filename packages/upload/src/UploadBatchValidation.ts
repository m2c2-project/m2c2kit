import { M2Error } from "@m2c2kit/core";

const DEFAULT_BATCH_SIZE = 5;

/** Validate before claiming work or using the size to decide whether to loop. */
export function validateUploadBatchSize(
  value: number,
  name = "batchSize",
): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new M2Error(`Upload ${name} must be a positive finite integer.`);
  }
}

/** Only an omitted or explicitly undefined size selects the default. */
export function resolveUploadBatchSize(value: number | undefined): number {
  const size = value === undefined ? DEFAULT_BATCH_SIZE : value;
  validateUploadBatchSize(size);
  return size;
}
