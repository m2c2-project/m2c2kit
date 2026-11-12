import { copyRetryOptions } from "./RetryOptions";
import { Uuid } from "@m2c2kit/core";
import type { UploadQueueItem } from "./UploadQueueTypes";

/** Reject incompatible persisted contracts before reading resources or fetching. */
export function validateQueuedUpload(item: UploadQueueItem): void {
  copyRetryOptions(item.payload?.retry);
  if (
    item.schema_version !== 1 ||
    item.payload?.schema_version !== 2 ||
    item.payload.request?.schema_version !== 2
  ) {
    throw new Error(
      "Unsupported upload queue payload/request schema_version; reset development data explicitly.",
    );
  }
  const request = item.payload.request;
  const body = request.body;
  if (
    !body ||
    (body.kind === "json"
      ? body.schema_version !== 1
      : body.schema_version !== 2)
  )
    throw new Error("Unsupported upload body schema_version.");
  if (!["record", "file", "json"].includes(body.kind))
    throw new Error("Unsupported upload body kind.");
  if ("file_ids" in body) throw new Error("Unsupported multipart upload body.");
  if (request.method !== (body.kind === "file" ? "PUT" : "POST"))
    throw new Error("Invalid upload request method.");
  const url = new URL(request.url);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.toString() !== request.url ||
    /[{}]/.test(request.url)
  )
    throw new Error("Invalid concrete upload URL.");
  if (body.kind !== "json") {
    if (
      typeof body.record_id !== "string" ||
      !body.record_id.trim() ||
      item.source_record_id !== body.record_id
    )
      throw new Error("Upload source_record_id must equal body record_id.");
    if (
      body.kind === "file" &&
      (typeof body.file_id !== "string" || !Uuid.isValid(body.file_id))
    )
      throw new Error("Invalid file upload UUID.");
  } else if (item.source_record_id !== undefined)
    throw new Error("JSON upload cannot reference a source record.");
}
