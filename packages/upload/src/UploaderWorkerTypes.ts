import type { UploadStatusEvent } from "./Uploader";

export interface UploaderWorkerConfigureMessage {
  type: "configure";
  databaseName: string;
  batchSize: number;
  lockTimeoutMs: number;
  deleteSucceededUploads: boolean;
}

export interface UploaderWorkerFlushMessage {
  type: "flush";
}

export type UploaderWorkerMessage =
  | UploaderWorkerConfigureMessage
  | UploaderWorkerFlushMessage;

export interface UploaderWorkerStatusMessage {
  type: "status";
  event: UploadStatusEvent;
}

export interface UploaderWorkerReadyMessage {
  type: "ready";
}

export interface UploaderWorkerErrorMessage {
  type: "error";
  phase?: "startup" | "worker";
  message: string;
}

export type UploaderWorkerOutboundMessage =
  | UploaderWorkerStatusMessage
  | UploaderWorkerReadyMessage
  | UploaderWorkerErrorMessage;
