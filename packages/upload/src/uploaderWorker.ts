import { LocalDatabase } from "@m2c2kit/db";
import { UploaderWorkerRunner } from "./UploaderWorkerRunner";
import type {
  UploaderWorkerConfigureMessage,
  UploaderWorkerMessage,
  UploaderWorkerOutboundMessage,
} from "./UploaderWorkerTypes";

let runner: UploaderWorkerRunner | undefined;

self.addEventListener(
  "message",
  (event: MessageEvent<UploaderWorkerMessage>) => {
    void handleMessage(event.data);
  },
);

async function handleMessage(message: UploaderWorkerMessage): Promise<void> {
  try {
    switch (message.type) {
      case "configure":
        await configure(message);
        post({ type: "ready" });
        return;
      case "flush":
        if (!runner) {
          throw new Error("Uploader worker must be configured before flush.");
        }
        await runner.flush();
        return;
    }
  } catch (error) {
    reportWorkerError(
      error,
      message.type === "configure" ? "startup" : "worker",
    );
  }
}

function reportWorkerError(
  error: unknown,
  phase: "startup" | "worker" = "worker",
): void {
  post({
    type: "error",
    phase,
    message: error instanceof Error ? error.message : "Unknown worker error.",
  });
}

async function configure(
  message: UploaderWorkerConfigureMessage,
): Promise<void> {
  const db = new LocalDatabase({ databaseName: message.databaseName });
  runner = undefined;
  try {
    await db.open();
    runner = new UploaderWorkerRunner({
      db,
      batchSize: message.batchSize,
      lockTimeoutMs: message.lockTimeoutMs,
      deleteSucceededUploads: message.deleteSucceededUploads,
      onStatus: (event) => post({ type: "status", event }),
      onError: reportWorkerError,
    });
  } catch (error) {
    db.close();
    throw error;
  }
}

function post(message: UploaderWorkerOutboundMessage): void {
  self.postMessage(message);
}
