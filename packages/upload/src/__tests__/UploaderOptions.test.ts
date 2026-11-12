import { afterEach, describe, expect, test } from "@jest/globals";
import Dexie from "dexie";
import { LocalDatabase } from "@m2c2kit/db";
import { Uploader } from "../Uploader";

type UploaderOptions = ConstructorParameters<typeof Uploader>[0];

const databasesToClose: LocalDatabase[] = [];
const databasesToDelete: string[] = [];

function makeDb(): LocalDatabase {
  const databaseName = `m2c2-upload-options-test-${crypto.randomUUID()}`;
  const db = new LocalDatabase({ databaseName });
  databasesToClose.push(db);
  databasesToDelete.push(databaseName);
  return db;
}

function construct(options: unknown): Uploader {
  return new Uploader(options as UploaderOptions);
}

afterEach(async () => {
  for (const db of databasesToClose.splice(0)) {
    db.close();
  }
  for (const databaseName of databasesToDelete.splice(0)) {
    await Dexie.delete(databaseName);
  }
});

describe("Uploader option validation", () => {
  test("requires exactly one own endpoint configuration property", () => {
    const db = makeDb();

    expect(() => construct({ db })).toThrow("exactly one");
    expect(() =>
      construct({
        db,
        endpoint: "https://one.example.test/results",
        endpoints: [
          { endpoint: "https://two.example.test/results" },
          { endpoint: "https://three.example.test/results" },
        ],
      }),
    ).toThrow("exactly one");
    expect(() => construct({ db, endpoint: undefined })).toThrow(
      "non-empty string or URL",
    );
    expect(() => construct({ db, endpoints: undefined })).toThrow(
      "at least two",
    );
  });

  test("validates and canonicalizes singular endpoints", () => {
    const db = makeDb();

    expect(() =>
      construct({ db, endpoint: "https://EXAMPLE.test:443/a/../results" }),
    ).not.toThrow();
    expect(() => construct({ db, endpoint: "/relative" })).toThrow(
      "absolute HTTP or HTTPS URL",
    );
    expect(() =>
      construct({ db, endpoint: "ftp://example.test/results" }),
    ).toThrow("HTTP or HTTPS scheme");
  });

  test("validates singular headers and credentials", () => {
    const db = makeDb();

    for (const credentials of ["omit", "same-origin", "include"]) {
      expect(() =>
        construct({
          db,
          endpoint: "https://example.test/results",
          credentials,
        }),
      ).not.toThrow();
    }
    expect(() =>
      construct({
        db,
        endpoint: "https://example.test/results",
        headers: [],
      }),
    ).toThrow("plain object");
    expect(() =>
      construct({
        db,
        endpoint: "https://example.test/results",
        headers: { valid: 42 },
      }),
    ).toThrow("string keys and string values");
    expect(() =>
      construct({
        db,
        endpoint: "https://example.test/results",
        credentials: "invalid",
      }),
    ).toThrow("Upload credentials");
    expect(() =>
      construct({
        db,
        endpoint: "https://example.test/results",
        headers: { "iDeMpOtEnCy-KeY": "caller-value" },
      }),
    ).not.toThrow();
  });

  test("requires at least two dense object destinations", () => {
    const db = makeDb();

    expect(() => construct({ db, endpoints: [] })).toThrow("at least two");
    expect(() =>
      construct({
        db,
        endpoints: [{ endpoint: "https://one.example.test/results" }],
      }),
    ).toThrow("at least two");

    const sparseEndpoints = new Array(2);
    sparseEndpoints[1] = {
      endpoint: "https://two.example.test/results",
    };
    expect(() => construct({ db, endpoints: sparseEndpoints })).toThrow(
      "dense array",
    );
    expect(() =>
      construct({
        db,
        endpoints: [null, { endpoint: "https://two.example.test/results" }],
      }),
    ).toThrow("non-null object");
  });

  test("validates each plural destination and rejects top-level request options", () => {
    const db = makeDb();
    const validEndpoints = [
      { endpoint: "https://one.example.test/results" },
      { endpoint: "https://two.example.test/results" },
    ];

    expect(() => construct({ db, endpoints: validEndpoints })).not.toThrow();
    expect(() =>
      construct({ db, endpoints: validEndpoints, headers: undefined }),
    ).toThrow("Top-level headers");
    expect(() =>
      construct({ db, endpoints: validEndpoints, credentials: undefined }),
    ).toThrow("Top-level headers");
    expect(() =>
      construct({
        db,
        endpoints: [
          {
            endpoint: "/relative",
          },
          { endpoint: "https://two.example.test/results" },
        ],
      }),
    ).toThrow("absolute HTTP or HTTPS URL");
    expect(() =>
      construct({
        db,
        endpoints: [
          {
            endpoint: "https://one.example.test/results",
            headers: [],
          },
          { endpoint: "https://two.example.test/results" },
        ],
      }),
    ).toThrow("plain object");
    expect(() =>
      construct({
        db,
        endpoints: [
          {
            endpoint: "https://one.example.test/results",
            headers: { valid: 42 },
          },
          { endpoint: "https://two.example.test/results" },
        ],
      }),
    ).toThrow("string keys and string values");
    expect(() =>
      construct({
        db,
        endpoints: [
          {
            endpoint: "https://one.example.test/results",
            headers: { "IDEMPOTENCY-KEY": "caller-value" },
          },
          { endpoint: "https://two.example.test/results" },
        ],
      }),
    ).not.toThrow();
    expect(() =>
      construct({
        db,
        endpoints: [
          {
            endpoint: "https://one.example.test/results",
            credentials: "invalid",
          },
          { endpoint: "https://two.example.test/results" },
        ],
      }),
    ).toThrow("Upload credentials");
  });

  test.each([
    "Idempotency-Key",
    "idempotency-key",
    "IDEMPOTENCY-KEY",
    "iDeMpOtEnCy-KeY",
  ])("rejects caller-owned %s headers in either destination form", (header) => {
    const db = makeDb();

    expect(() =>
      construct({
        db,
        endpoint: "https://one.example.test/results",
        headers: { [header]: "caller-value" },
      }),
    ).not.toThrow();
    expect(() =>
      construct({
        db,
        endpoints: [
          {
            endpoint: "https://one.example.test/results",
            headers: { [header]: "caller-value" },
          },
          { endpoint: "https://two.example.test/results" },
        ],
      }),
    ).not.toThrow();
  });

  test("rejects duplicate canonical plural endpoints despite fragments or destination-specific options", () => {
    const db = makeDb();

    expect(() =>
      construct({
        db,
        endpoints: [
          {
            endpoint: "https://EXAMPLE.test:443/a/../results#first",
            headers: { "X-Account": "one" },
          },
          {
            endpoint: "https://example.test/results#second",
            credentials: "include",
          },
        ],
      }),
    ).toThrow("unique after canonicalization");
  });

  test("rejects undefined and primitive plural destination entries", () => {
    const db = makeDb();

    for (const invalidDestination of [undefined, "destination", 42, true]) {
      expect(() =>
        construct({
          db,
          endpoints: [
            invalidDestination,
            { endpoint: "https://two.example.test/results" },
          ],
        }),
      ).toThrow("non-null object");
    }
  });

  test("local-only mode rejects every remote-only property by own presence", () => {
    const db = makeDb();
    const remoteOnlyOptions: Record<string, unknown> = {
      endpoint: undefined,
      endpoints: undefined,
      headers: undefined,
      credentials: undefined,
      retry: undefined,
      workerUrl: undefined,
      batchSize: undefined,
      lockTimeoutMs: undefined,
      deleteSucceededUploads: undefined,
    };

    for (const [property, value] of Object.entries(remoteOnlyOptions)) {
      expect(() => construct({ db, upload: false, [property]: value })).toThrow(
        `${property} cannot be configured`,
      );
    }
    expect(() =>
      construct({ db, upload: false, autoStart: false }),
    ).not.toThrow();
    expect(() => construct({ db, upload: false, autoStart: true })).toThrow(
      "autoStart cannot be true",
    );
  });
});
