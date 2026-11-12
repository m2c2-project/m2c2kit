# Upload Queue Architecture

This document explains the durable upload queue used by `@m2c2kit/upload`.
It is intended for maintainers who need to change queue, retry, locking, or
worker behavior.

The independent JSON/binary client implementation and focused automated validation are complete.
Real-browser and receiver verification are deferred to a separate scope by user direction;
full end-to-end acceptance is outstanding. Timer-triggered flush errors are
reported through the worker channel and have focused automated coverage.

## Design Goals

The uploader is designed to keep locally captured activity results from being
lost when the browser reloads, loses connectivity, or exits while upload is in
progress. Source records, shared File rows and per-resource delivery rows are
stored in IndexedDB through the shared
local database so work can resume in a later page session.

Network delivery is at least once. A request can reach the server and still be
retried if the browser exits before the queue item is marked succeeded. Upload
endpoints should therefore treat repeated requests with the same
`Idempotency-Key` as duplicates for the same logical upload. The key is the
source activity result's `document_uuid` for JSON, or the attachment `fileUuid` for binary data; queue IDs identify only deliveries.

## Package Boundary

`@m2c2kit/core` owns `ActivityResultsEvent` and generic key-value storage
abstractions such as `IKeyValueStore`, and exposes storage helpers to assessment
developers. It does not own activity-result persistence or concrete database
and upload implementations, and does not depend on those implementations.

`@m2c2kit/db` owns the generic storage substrate: key-value storage, generic
`DbRecord` rows, the `records`, `recordFiles`, and `durableQueue` tables, the
database schema and lifecycle, and a helper that returns native table rows in
memory. It should not own activity-result ingestion or upload semantics. Its
current data utility serializes those rows to JSON; that JSON path does not
preserve `File` bytes.

`@m2c2kit/upload` owns the activity-result ingestion boundary: converting
`ActivityResultsEvent` values into durable records, deciding whether those
records are stored only locally or also sent over the network, creating upload
queue work, and running the uploader worker.

## Database Initialization

Initialization is shared only while in progress. A failed attempt can be
retried on the same `LocalDatabase`; closing a ready instance and explicitly
reopening it creates a usable connection with its current-version data intact.
Closing during startup rejects pending readiness callers with
`DatabaseClosedError`. Replacement initialization waits for the cancelled
attempt to settle, and stale completion handlers cannot clear the replacement
readiness state. Initialization retains the exclusive per-database Web Lock
when available. These lifecycle guarantees have Jest/fake-IndexedDB coverage;
real-browser and production receiver acceptance remain separate work.

`@m2c2kit/db` owns application and worker initialization. Constructors declare
schema only; asynchronous inspection, policy, and opening run through `open()`.
Version 2 remains frozen. Every future store, primary-key, or index change must
increment the schema version.

The internal [initialization coordinator](../db/src/initializeDatabase.ts) owns
version-policy dispatch inside the lock. It uses the native
[inspection primitives](../db/src/inspectDatabaseCompatibility.ts), the existing
[lock helper](../db/src/runExclusiveDatabaseInitialization.ts), and the internal
[migration method](../db/src/migrateDatabase.ts). `LocalDatabase` retains shared
readiness and cancellation ownership; `Uploader` implements no reset or
migration policy. The lock name is `m2c2kit:${databaseName}:initialization`, in
exclusive mode, including for custom database names.

| Existing storage                                     | Application startup behavior                                                                                                           |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Absent                                               | Creates the current version-2 schema.                                                                                                  |
| Version 1 (exact native version 10)                  | With Web Locks, deletes the entire named database and creates empty current storage. Without Web Locks, rejects and preserves storage. |
| Current version with supported layout                | Opens without rewriting stored rows or changing schema.                                                                                |
| Recognized older version greater than 1              | Calls the internal migration method. Currently rejects with `VersionError`: `No migration vX implemented.`                             |
| Current version with incompatible development layout | Rejects with `SchemaError` before Dexie can reconcile schema.                                                                          |
| Newer or unrecognized native version                 | Rejects with `VersionError`, preserving storage without downgrade.                                                                     |

Dexie library versions map to native IndexedDB versions multiplied by ten:
version 1 is native 10 and version 2 is native 20. Only exact released versions
and the current target are recognized; native versions such as 1, 9, 11, 19,
and 21 are never rounded into a supported schema. At target version 2 there is
no released older version greater than 1 to migrate. Future migrations must
explicitly preserve data and leave the complete target native version and
schema; the coordinator verifies these postconditions before application open.
Migration errors never fall back to deletion.

The fixed v1 exception needs no constructor option or confirmation. It discards
**every table and row** in the named database, including activity results,
key-value data, files and queue entries, with no backup or transfer. Other named
databases are untouched. A concise diagnostic identifies the intentional reset
without logging stored contents. Reset selection depends on version, not layout.

Inspection uses a temporary native connection without declaring a new schema,
and closes it before reset, migration, or opening. Missing-storage inspection
aborts creation without creating/deleting an empty database. Current-schema
validation compares table membership, primary keys, and index semantics;
equivalent index names and enumeration order are accepted. Inspection and other
operational failures never cause destructive fallback.

The exclusive per-database Web Lock surrounds inspection, decision, reset or
migration, verification, and application opening. A waiting cooperating caller
reinspects after acquiring it and sees the current database instead of resetting
again. Without Web Locks, absent/current storage still opens normally, but v1
reset rejects with `OpenFailedError` before deletion. Participating connections close on version-change
notifications. If another connection blocks deletion, initialization reports a
useful diagnostic and waits until the native deletion request settles, retaining
the lock and operation ownership. Close blocking tabs/connections to continue.

Deletion and creation are separate operations. Once deletion succeeds, neither
cancellation nor creation failure restores v1 data. `close()` rejects readiness
immediately, but a replacement attempt waits for the outstanding operation; it
cannot race a late deletion. Failed deletion rejects without creation. Failed
creation after deletion leaves absent storage for a later normal creation retry.
Uploader stop/timeout likewise does not cancel an issued native deletion.

These serialization and preservation guarantees require cooperating clients
that acquire the same initialization lock. Deployments must exclude older apps
or other clients that change schema or replace storage without this lock during
initialization. Native `deleteDatabase(name)` is unconditional: a noncooperating
client can upgrade after v1 inspection and before deletion, and its upgraded
database can then be deleted. Reinspection cannot eliminate this race. A focused
limitation test records this behavior; it is not a protected preservation case.

The inspection/export data utility deliberately uses a non-destructive
compatibility path: it rejects v1 and other unsupported storage without automatic
reset or migration. Current-schema compatibility does not make old upload
payloads compatible; upload still validates its persisted contracts.

### Frozen schema inventory

All primary keys below are inline `id`, unique and non-auto-increment. All
secondary indexes are non-multi-entry; only the indicated file index is unique.
The source declaration is `packages/db/src/localDatabaseSchema.ts`.

| Store           | Secondary index key paths                                                                                                                                         | Unique secondary indexes |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `records`       | `record_type`, `created_timestamp`                                                                                                                                | None                     |
| `keyValueStore` | `key`, `scope`                                                                                                                                                    | None                     |
| `durableQueue`  | `status`, `[status+available_after_timestamp]`, `[status+lock_expires_timestamp]`, `[status+queue_group+queue_key+available_after_timestamp]`, `source_record_id` | None                     |
| `recordFiles`   | `record_id`, `created_timestamp`, `[record_id+filename]`                                                                                                          | `[record_id+filename]`   |

Historical version-2 development layouts are rejected, not migrated. Version 1
uses the application reset exception (and remains rejected by the data utility):

- Version 1: `activityResults` primary key `document_uuid`, secondary indexes
  `timestamp`, `activity_publish_uuid`; `keyValueStore` primary key `key`,
  secondary indexes `timestamp`, `activity_publish_uuid`.
- Early version 2 (`af34d72`): `activityResults` primary key `id`, secondary indexes
  `document_uuid`, `data_type`, `created_timestamp`, `session_uuid`,
  `activity_publish_uuid`, `[session_uuid+data_type]`; `keyValueStore` primary key
  `id`, secondary indexes `key`, `scope`, `study_uuid`, `activity_publish_uuid`,
  `updated_timestamp`, `[scope+activity_publish_uuid]`,
  `[scope+study_uuid+activity_publish_uuid]`.
- Later version 2 (`80b8155`): replaces `activityResults` with the frozen
  `records` definition, retaining that extended `keyValueStore` index set.
- Two-table version 2 (`5f7d1b4`): frozen `records` and `keyValueStore` definitions,
  without `durableQueue` or `recordFiles`. Subsequent development layouts
  missing the file table or final queue indexes are also unsupported.

All historical primary keys above are unique and non-auto-increment; their
secondary indexes are nonunique and non-multi-entry. No historical schema is
registered as an upgrade path in normal startup.

Standalone Dexie fixtures verify preservation of records, local-only sources,
file metadata, every delivery status, ownership/lock fields, timestamps, saved
requests/retry settings, key-value entries, counts, schema and native version.
Tests also cover alternate index names/order, rejected layouts, old open
connections and a real blocked external version change. These are
Jest/fake-IndexedDB results. Exact File-byte preservation remains a real-browser
release condition in item 5; production receiver acceptance is separate.

## Ingestion Modes

`Uploader` has two explicit modes:

- Upload mode accepts exactly one of two exclusive destination forms:
  - `new Uploader({ db, endpoint, fileEndpoint?, headers?, credentials? })` configures one
    destination.
  - `new Uploader({ db, endpoints: [destinationA, destinationB, ...] })`
    configures at least two destinations, each with its own JSON endpoint, binary template, headers,
    and credentials.
- Local-only mode: `new Uploader({ db, upload: false })` persists the activity
  result record, optional manifest and files without creating queue work,
  requiring an endpoint, or starting the worker.

The singular and plural upload forms are validated and normalized during
construction into one caller-independent destination array. Canonical endpoint
strings replace mutable `URL` objects, and the destination array, destination
objects, headers, and retry options are copied before `autoStart` can start the
worker. Plural endpoints must be unique after canonicalization, even when
entries have different headers or credentials.

Endpoints must be absolute HTTP or HTTPS URLs, supplied as strings or `URL`
objects. Canonicalization parses them as WHATWG URLs, removes fragments because
they are not sent in HTTP requests, and serializes with `URL.toString()`.
This normalizes host casing, default ports, dot segments, and empty paths while
preserving meaningful path and query differences. Equivalent canonical URLs
cannot be configured as separate destinations.

Both `endpoint` and `endpoints` are rejected in local-only mode. Setting
`autoStart: true` is also rejected there because enqueue creates no queue work
for a worker to process; omitting `autoStart` or setting it to `false` is
allowed. Explicitly calling `start()` in local-only mode returns a rejected promise before creating
a worker or changing queue state. The other remote-only options (`headers`, `credentials`, `retry`,
`fileEndpoint`, `fileRetry`, `workerUrl`, `startupTimeoutMs`, `onError`, `batchSize`, `lockTimeoutMs`, and `deleteSucceededUploads`) are
rejected by presence.

## Result Identity and Content Capture

`ActivityResultsEvent.documentUuid` is now required. `Game` supplies the current
trial/scoring result's existing generated identity; `Survey` supplies the ID of
`newData`, which can differ from its cumulative `data` ID. Session forwards the
same event without reconstructing its identity. Normal SDK callers using these
producers need no changes. Custom activities and hand-built events/fixtures
must supply the field immediately; there is no legacy fallback or ID generation
inside the uploader.

The event field is camelCase; result JSON retains **`document_uuid`**. Enqueue
requires both fields to be nonblank strings and equal, sets `DbRecord.id` from
`event.documentUuid`, and preserves the ID exactly (including whitespace around
an otherwise nonblank opaque ID). Result IDs do not gain a UUID-format
restriction. Attachment IDs retain strict UUID validation. Trial/scoring
schemas, trial/static setters and bulk scoring setters reject user-defined
`document_uuid` before overwriting identity or partially modifying capture.

Before its first await, `enqueue()` validates identity, the finite parsed event
timestamp, result content, attachment identity/ownership/metadata, manifest and
destination requirements. It constructs a recursive independent snapshot of
`newData` and copies attachment-wrapper metadata and the ordered manifest.
Later synchronous listeners, nested mutation, or changes to the attachment
array/wrappers cannot change that capture. Immutable File references remain the
binary data; no extra whole-file buffers or JSON-embedded bytes are created.

| Result-content value                                                          | Capture behavior                                                                     |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Strings, booleans, null, finite numbers                                       | Copy unchanged.                                                                      |
| Plain objects (including null-prototype objects) and arrays                   | Copy recursively; shared subobjects are allowed.                                     |
| Undefined object property                                                     | Omit.                                                                                |
| Undefined array entry or array hole                                           | Normalize to null.                                                                   |
| Cycles, nonfinite numbers, BigInt, functions, symbols, enumerable symbol keys | Reject with a property-path error.                                                   |
| Date, Map, Set, custom object instances, File/Blob in content                 | Reject; producers supply explicit JSON values, and attachments belong in `newFiles`. |

Validation errors reject the `enqueue()` promise before any source/file/delivery
write, in both local-only and remote modes. Observe that rejection in application
code; Game/Survey event dispatch does not await asynchronous listeners. Application-level persistence tracking is deferred to item 4C.
A successful awaited enqueue means local persistence completed; it does not
mean network delivery completed. Database write failures still roll back the
whole transaction. Duplicate enqueue retains its existing write-once behavior
and does not reset saved delivery state or change resource keys.

Only new result content is stored as `DbRecord.content`, plus the existing
optional `context.files` manifest. No `content.new_data` wrapper or camelCase
identity field is added to that wire content. The full event, cumulative data,
schemas, configuration and metrics are not newly archived. Database version 2,
source/file envelope version 1, and request/payload/body versions are unchanged.

The worker validates stored activity-result sources before JSON serialization:
envelope version 1, `record_type: "activity_result"`, requested/source/content
identity agreement, finite creation timestamp, supported content and valid
manifest structure when present. Unknown/malformed sources become retained
`serialization` failures, nonretryable within the current session, with no
fetch. Absent sources keep `missing_record`. JSON source validation does not
read attachment rows, and binary deliveries do not load or require a source
record. Missing/corrupt attachments continue to affect only their own deliveries.
The generic internal JSON-body path keeps its own existing contract.

Producer/source identity, immediate snapshots, invalid-value/no-partial-write
behavior, synchronous-listener mutation, retained worker diagnostics and
independent resources have Jest coverage. These checks do not establish real
browser File-byte preservation or production receiver acceptance.

## Upload Mode Flow

1. `Uploader.enqueue()` validates the explicit event/content identity and JSON
   policy, takes an immediate independent content snapshot, and converts
   `event.newFiles` into source-owned file rows.
2. One JSON item and one item per attachment are constructed for every normalized destination: `(1 + N) * D` queue rows. Each item
   receives its own queue UUID and references the shared source record through
   both top-level `source_record_id` and body `record_id`.
3. The source record, all source-owned file rows, and the complete destination
   fan-out are written in one IndexedDB transaction. A file-row or queue-row
   collision, quota failure, or other write error rolls back the record, files,
   and every queue row, so a crash or failed write cannot leave a partial
   source or fan-out.
4. Each queue item snapshots its destination URL, headers, credentials mode,
   retry policy, timestamps, status, and attempt count.
5. Once worker/database readiness and queue preparation both succeed, the main
   thread posts `flush` after commits. Enqueue while starting is covered by the
   initial flush sent after both readiness conditions complete.
6. `UploaderWorkerRunner.flush()` claims due queue items and uploads each
   claimed batch in parallel. It continues with another pass whenever a full
   batch was claimed, and otherwise becomes idle after a partial or empty batch
   unless another flush request was coalesced while the pass was running.
7. Successful uploads are marked succeeded or deleted, depending on
   `deleteSucceededUploads`.
8. Failures retryable within the current upload session move the item back to
   `queued` with a future `available_after_timestamp`.
9. Failures with no remaining retry in the current upload session remain
   `failed` with the last error attached. A later upload session reactivates
   them.

Duplicate activity result record ids are treated as duplicate enqueue attempts.
They suppress the entire proposed fan-out: they do not overwrite the immutable
source record, add queue rows for old or newly configured destinations, reset
existing queue state, or request a worker flush.

In upload mode, `enqueue()` returns `Promise<string>` containing the source
record's `document_uuid`, which is also the JSON request `Idempotency-Key`. It does
not return a per-destination queue UUID.

After successful cleanup removes the source record and all its queue rows,
there is no local duplicate marker. Enqueuing the same `document_uuid` again
can create a new source record and new per-destination queue UUIDs, but each
request reuses its resource ID (`document_uuid` or `fileUuid`) as its `Idempotency-Key`. Each receiving
endpoint is responsible for deduplicating the repeated logical upload.

## Trial Files And Independent Requests

Core assigns `ActivityResultFile.fileUuid` with `Uuid.generate()` after attachment
validation, preserving it across current-trial snapshots, cumulative results,
and end/cancel events. Attaching the same File again creates another identity.

Ingestion reads `event.newFiles`, validates attachment UUIDs, ownership, unique case-sensitive
filenames, MIME types, and File metadata. Zero-byte files remain valid. Stored
file row IDs equal the attachment UUIDs, never newly generated enqueue IDs.
`add()` collisions abort the whole record/files/queue transaction. Duplicate
source IDs ignore the entire proposed fan-out without resetting existing work;
event and destination validation still run before the duplicate check.

The stored File row contains schema version 1, `id: fileUuid`, `record_id`,
`created_timestamp` (matching the source record), `filename`, `content_type`,
`size_bytes`, `last_modified_timestamp`, and `data: File`. The database's local
structural `RecordFileTableRow` is compatible with upload's
`StoredActivityResultFile` without a dependency on upload. Its schema is
`id,record_id,created_timestamp,&[record_id+filename]`: source ownership and
cleanup use `record_id`, and the unique compound index protects per-source
filename uniqueness.

The upload-specific `ActivityResultDbRecord.context.files` contains an ordered,
immutable manifest of `file_uuid`, `filename`, `content_type`, `size_bytes`, and
`last_modified_timestamp`. Fileless records omit it. Persistence validates that
manifest entries and stored-file metadata match. The event, trial schemas, and
`DbRecord.content` (still `event.newData`) receive no upload metadata.

Each destination gets a POST of the serialized full DbRecord and one PUT per
file. There are no multipart uploads or FormData bodies in the durable queue.
These are the actual HTTP bodies:

| Delivery       | Method | Body                                                         | Idempotency-Key |
| -------------- | ------ | ------------------------------------------------------------ | --------------- |
| Source record  | POST   | `JSON.stringify(record)`, including optional `context.files` | Document UUID   |
| One attachment | PUT    | That stored `File` directly as raw bytes                     | Attachment UUID |

The following are persisted queue descriptors, **not** HTTP JSON bodies:

```ts
type ActivityUploadBody =
  | {
      schema_version: 2;
      kind: "record";
      record_id: string;
      record_type?: string;
    }
  | { schema_version: 2; kind: "file"; record_id: string; file_id: string };
```

Neither descriptor contains bytes or `file_ids`. The worker resolves the
reference into its resource body before fetching. Schema versions are separate:

| Contract                               | Current version |
| -------------------------------------- | --------------- |
| IndexedDB schema                       | 2               |
| Durable queue row                      | 1               |
| Upload payload and request             | 2               |
| Record and file body descriptors       | 2               |
| Generic JSON body descriptor           | 1               |
| Source record and stored-file metadata | 1               |

Worker validation rejects old/unknown contracts before loading resources or
fetching, retaining failed rows and source data. No multipart compatibility or
automatic payload migration exists. The generic JSON descriptor path serializes
its own `value` and has no source ownership; it remains supported and unit-tested
but is not produced by `Uploader.enqueue()`. It is not a public binary API.

A JSON request reads only the source record. A binary request loads and validates
only its referenced file and returns that File directly as the fetch body. It
does not require a JSON delivery or load sibling files. Missing/corrupt local
data fails only the affected delivery. Binary bytes are never converted to
base64, FormData, JSON, or an extra whole-file buffer.

Every source-backed row, including files, carries indexed `source_record_id`
matching body `record_id`. Delivery IDs are fresh queue UUIDs; HTTP keys are
stable resource IDs: document UUID for JSON, attachment UUID for files. Both
are preserved after worker restart and re-enqueue following complete cleanup.

`endpoint` is the JSON route; `fileEndpoint` is an absolute HTTP(S) template with
exactly one `{documentUuid}` and `{fileUuid}`, both in the path. Unknown or missing
placeholders are invalid. Main-thread enqueue encodes substituted components
and persists canonical concrete URLs. A file-bearing event requires a valid
binary template at every destination before any persistence. Local-only and
fileless ingestion have no binary-route requirement. The existing canonical
JSON-destination uniqueness rule remains unchanged.

Each delivery snapshots headers, credentials, URL, and effective retry settings.
Caller Idempotency-Key variants are removed case-insensitively and replaced by
the resource key. JSON preserves configured Content-Type or defaults to
application/json. Binary requests replace inherited Content-Type with validated
stored MIME metadata. Credentials apply to explicitly configured routes;
fetch rejects redirects rather than following routes discovered by a response.

Cleanup uses validated source ownership for either resource kind. When deletion
is enabled, the successful row is removed, then all statuses and destinations
are checked through `source_record_id` in the same transaction. Only removal of
the final reference deletes the source and all files. One failed delivery can
retain every file for that source. Retained history and local-only sources
retain their files. There is no early per-file deletion.

## Resource Status

The public optional `UploaderOptions.onStatus` receives worker status messages
and post-commit queued events. Activity-result item events include `uploadId`,
`resourceKind` (`record` or `file`), `sourceRecordId`, optional `fileId`, and
`destinationId` (canonical JSON endpoint). The lifecycle types are `queued`,
`uploading`, `retry_scheduled`, `succeeded`, and `failed`; retry messages also
include attempt/error/timing information. Generic JSON items use resource kind
`json` and have no source/file identity. Queue-wide `claiming` events omit
resource fields. Status types are exported by the package. Observer exceptions
are logged without changing queue state. A duplicate enqueue emits no new queued
events, and local-only ingestion has no delivery events.

Succeeded means one destination delivery succeeded, not that a whole event has
completed. No durable aggregate completion/progress API is provided; deleted
successful rows cannot reconstruct aggregate history.

## Receiving Server Contract

Receivers must implement independent JSON/binary routes before using these
clients. Accept files before their parent JSON; neither acknowledgement waits
for siblings. Acknowledge only durable acceptance. Scope idempotency to tenant,
operation, and immutable resource, and atomically handle concurrent duplicates.
Equivalent completed retries succeed; conflicting content/ownership returns a
permanent conflict. In-progress duplicates need a supported retryable status
(e.g. 503 with Retry-After), never premature success. Do not classify identity
conflicts as ordinary retryable responses.

Use the manifest to recognize all expected attachments; no client finalization
request is needed. Retention for incomplete records, orphan files, and deduplication
state must allow delayed offline retries without duplicate resource creation.
CORS must allow both methods, credentials, Idempotency-Key, and binary MIME types.
Idempotency cannot avoid retransmission after an acknowledgement is lost.

## Local-Only Flow

1. `Uploader.enqueue()` converts an `ActivityResultsEvent` into a durable
   activity result record and source-owned file rows from `event.newFiles`.
2. The record, optional manifest and all file rows are inserted atomically if
   the record is absent.
3. No queue item, worker message, or endpoint request is created.
4. The returned id is the durable activity result record id.

Local-only mode is a permanent ingestion choice for each captured record.
Records created in this mode remain outside the uploader queue and cannot later
be promoted into it. They and their source-owned files remain on device unless
application code reads or transfers them through a workflow outside
`Uploader`. Such an application-defined workflow is not built-in binary export
support.

## Deferred Scope And Non-Goals

The following capabilities are deliberately not implemented by the current
upload architecture:

- Generic public byte, standalone file, or arbitrary multipart enqueue APIs,
  such as `enqueueBytes()`, `enqueueFile()`, or `enqueueMultipart()`. The public
  ingestion API accepts `ActivityResultsEvent` values and independently queues its resources.
- Binary database export, including ZIP/archive export, base64 JSON export, or
  another format that preserves `recordFiles.data`. `exportAllTables()` returns
  native rows in memory, but the current database data utility uses
  `JSON.stringify()` and its downloaded JSON does not preserve `File` bytes.
- Native embedding transport for trial files. The current embedding bridge in
  @m2c2kit/embedding is JSON-based, cannot transport `File` bytes, and does
  not base64-encode them.

Reading native `File` rows and transferring them in application-defined code
does not change these non-goals and must not be described as built-in binary
export or native embedding support.

## Upload Sessions

Application database opening and queue preparation complete before worker
creation/configuration. The worker then opens the resulting current database
through the same `LocalDatabase` policy. Preparation failures report the
`preparation` phase and create no worker. Stop/timeout prevents stale preparation
from creating a worker; the startup deadline covers both preparation and worker
readiness, including time spent waiting on database initialization.

`Uploader.stop()` cancels its startup operation without closing the supplied
application database. Pending database initialization and queue preparation may
still complete, but the stale continuation cannot create a worker or report
readiness. A retry on the same database shares an in-progress initialization;
if the application also calls `LocalDatabase.close()`, replacement initialization
waits for the cancelled database attempt to settle. Neither path abandons an
issued deletion. After a completed v1 reset the queue is empty; newly enqueued
results use the ordinary persistence and upload flow.

`start(): Promise<void>` resolves only after the worker has opened its database,
constructed its runner, and the main thread has completed queue preparation.
It does not wait for any delivery. Concurrent calls share the same startup
promise; an already-ready call does not renew budgets or begin another session.
No flush is sent before both readiness conditions succeed. Enqueues and lifecycle
triggers during startup remain durable and are included by the initial flush.

Startup setup, preparation, worker/database errors and timeout reject the
startup promise and report one public `onError({ phase, error })` event. Phases
are `startup`, `preparation` and `worker`; the underlying error is preserved when
available (worker messages transfer an error message). Later fatal worker errors,
including wake-timer claim failures, also report once and stop the worker.
Per-delivery HTTP/network failures remain `onStatus` events. Error-observer
exceptions are caught and cannot prevent cleanup or mask the startup rejection.

`startupTimeoutMs` defaults to 30,000 ms and must be a positive safe integer no
greater than `2 ** 31 - 1`. It bounds readiness, not network requests, and is
cleared on ready, failure or stop. It and `onError` are remote-only options.

`stop()` remains synchronous and immediate. It clears startup timers, removes
listeners, terminates the worker and leaves committed queue data intact. Pending
startup rejects with exported `UploaderStartupCancelledError`; intentional
cancellation does not notify `onError`. Stopping an already-ready uploader does
not undo successful readiness or local commits. There is no network drain API.
Unfinished delivery claims remain durable for later expiration/recovery.

Every fatal/cancellation path resets lifecycle state before user notification.
A subsequent `start()` creates a fresh operation. Worker listeners and preparation
continuations are scoped to that operation: old ready/error messages and late
preparation completion cannot resolve, flush or stop a replacement. An old
preparation transaction may finish but cannot signal the new session.
`autoStart` uses the same path and handles its rejection internally after error
reporting; explicit callers must await or handle the returned promise.

Applications should use one active uploader per durable database. This is an
application convention, not cross-tab leadership. Upload and Session remain
independent packages. Starting a new upload session renews queued/failed attempt
budgets; valid queued backoff and active unexpired claims remain intact.

Retry policies are validated at construction/enqueue and again on worker reads.
New deliveries persist all effective values, including HTTP classification:

| Setting                    | Current new-delivery and pinned payload-v2 default |
| -------------------------- | -------------------------------------------------- |
| `maxAttemptsPerSession`    | 5                                                  |
| `initialDelayMs`           | 2,000                                              |
| `multiplier`               | 2                                                  |
| `maxDelayMs`               | 60,000                                             |
| `jitterRatio`              | 0.4                                                |
| `respectRetryAfter`        | true                                               |
| `requestTimeoutMs`         | 30,000                                             |
| `retryableHttpStatusCodes` | 408, 429 and every status from 500 through 599     |

The normal policy is resolved first, then defined `fileRetry` fields override
it. Explicit undefined means omitted/inherit; an empty HTTP status array means
no HTTP retries. Arrays are copied for configuration, each policy and every
delivery. Network/timeout retry semantics are unchanged.

Existing payload-v2 rows with partial or absent policy fields remain readable
using the pinned defaults in `RetryOptions.ts`. Future new-enqueue defaults do
not govern old rows. The compatibility resolver does not rewrite stored policy,
timestamps, locks or attempt counts to fill defaults. Fully specified policies
continue using their saved values. Request timeouts must fit the active worker's
lock safety margin; saved timeouts are never silently shortened. Database,
queue and payload versions remain unchanged.

Malformed policies remain failed with a nonretryable serialization diagnostic
before fetch. Preparation does not reactivate malformed policies. It scans the
status index to recover invalid scheduling timestamps with valid policies;
valid existing queued backoff is preserved. Retry timestamps must be finite,
nonnegative and at most `Number.MAX_SAFE_INTEGER`.

## Application Persistence Completion

These milestones have different meanings:

| Operation                       | What completion means                                                               |
| ------------------------------- | ----------------------------------------------------------------------------------- |
| `await uploader.start()`        | Worker/database and queue preparation are ready.                                    |
| `await uploader.enqueue(event)` | New result/files/deliveries committed locally (or an existing source was retained). |
| Delivery `succeeded` status     | One receiver request was acknowledged.                                              |

Game/Survey/Session dispatch still does not await async result listeners.
Application-level persistence tracking and a host completion/error/retry flow
are **deferred to item 4C** at the maintainer's request. The earlier demo helper,
tracker tests and completion/retry UI have been removed.

The demo retains `LocalDatabase` and `Uploader`, calls enqueue directly from its
data callback, and logs rejected captures and fatal uploader errors to the
console. It has no SessionEnd persistence barrier or saved/error screen. It uses
the uploader's default success-cleanup policy. The retry-policy and awaitable
startup/error improvements from 4A/4B remain implemented.

Hosts that need to confirm local persistence before navigation must await their
enqueue promises and handle failures explicitly. Starting an async listener or
ending Session does not itself provide that barrier. Page-unload handlers are
not a reliable substitute. Local persistence remains independent of readiness
and network delivery. Browser/receiver acceptance remains item 5.

## Queue State Machine

Queue items use four states:

- `queued`: The item is waiting for upload. It may not be eligible yet if
  `available_after_timestamp` is in the future.
- `in_progress`: A worker has claimed the item by setting `lock_owner` and
  `lock_expires_timestamp`.
- `succeeded`: Upload completed and the item is retained for audit/history.
  This state is used only when successful uploads are not deleted.
- `failed`: No further retry is scheduled during the current upload session.
  The item and its source data remain durable and will be reactivated during a
  later upload session if its retry policy is valid.

When succeeded queue history is retained, the transition path is:

`queued -> in_progress -> succeeded`

With the default `deleteSucceededUploads: true`, successful completion deletes
the queue row instead:

`queued -> in_progress -> deleted`

Retries within an upload session use:

`queued -> in_progress -> queued`

No more attempts in the current upload session use:

`queued -> in_progress -> failed`

The beginning of a later upload session uses:

`failed -> queued`

## Locking

The queue can be touched by the main thread and worker, and a previous worker
may disappear while upload is in flight. Claims therefore use lock owner and
expiration time instead of assuming that an `in_progress` item is always active.

Before claiming new work, `UploadQueueStore.claimDurableQueueItems()` reclaims
expired `in_progress` items by moving them back to `queued`. This lets uploads
resume after browser shutdown, worker termination, or an unhandled runtime
failure. Reclaimed work receives a fresh upload-session attempt budget. Lock
expiration does not mutate the item by itself. After each online flush, the
worker includes the earliest unexpired lock in its next wake-time calculation
so another claim occurs when abandoned work becomes reclaimable.

Resetting reclaimed work means a lock that expires during the current upload
session also receives a fresh attempt budget. This delivery-favoring recovery
behavior is intentional. It should be uncommon because `lockTimeoutMs` must
exceed the request timeout.

All state transitions after claim check `lock_owner`. If a stale worker later
tries to mark an item as succeeded or failed after another worker has reclaimed
it, the write is ignored.

`lockTimeoutMs` must satisfy `lockTimeoutMs >= requestTimeoutMs * 1.5 + 5000`.
The facade validates this against both normal retry and effective `fileRetry`
request timeouts. Binary overrides inherit unspecified normal retry settings;
both default request timeouts remain 30 seconds, and the default lock lifetime
is 60 seconds. The worker validates that the lock is positive and finite at startup, then checks the
relationship against each queued item's saved request timeout before sending
it. This prevents another worker from reclaiming the lock while the request
is still running and leaves time to persist a timeout failure.

Normal and binary `requestTimeoutMs` values must also be at most
`2 ** 31 - 1` (2,147,483,647) milliseconds, the largest supported timer delay.
Timeouts use a single abort timer, so oversized settings are rejected at
construction/enqueue and when validating saved retry policies before fetching.
A malformed saved timeout becomes a diagnostic `serialization` failure. The
request helper defensively validates the same bound before arming its timer;
it does not silently shorten configured request timeouts. The existing lock
safety margin still applies, including at the maximum request timeout.

## Retry Behavior

Default normal retry settings are five attempts per session, a 2-second initial
delay, multiplier 2, maximum backoff 60 seconds, jitter ratio 0.4, Retry-After
support enabled, and a 30-second request timeout. Optional top-level `fileRetry`
overrides normal `retry` for binary requests; policies are copied into each
queue item's payload. There is no separate JSON/file concurrency limit; the
batch size defaults to five.

`maxDelayMs` bounds the final local backoff, including jitter and rounding.
The exponential base is capped first, jitter is applied, and the rounded result
is capped again at `maxDelayMs`. Positive jitter therefore cannot extend the
local delay beyond the configured maximum; negative jitter can still shorten
it. With a 1,000 ms base, a 1,000 ms maximum, and a 0.4 jitter ratio, local
backoff ranges from 600 to 1,000 ms. The default maximum remains 60 seconds
including jitter. A valid server `Retry-After` or an inherited endpoint cooldown
may delay a delivery beyond its local `maxDelayMs`; those policies retain their
existing precedence.

`maxAttemptsPerSession` is the normal per-item attempt budget during one upload
session. It is not a lifetime limit. When requests finish with retryable
failures and the budget is reached, the item is marked `failed` and receives no
more normally scheduled attempts during that session. A later upload session
reactivates the item with a fresh attempt budget.

Abandoned-lock recovery is an intentional exception to this budget. Reclaiming
an expired `in_progress` item resets its attempt count, even when the lock
expired during the current upload session. The item can therefore exceed
`maxAttemptsPerSession` requests in one session after one or more lock
recoveries. This favors eventual delivery when the uploader cannot determine
whether an abandoned request reached the server.

A failure's `retryableWithinSession` value determines whether another request
may be scheduled automatically during the current upload session. It does not
determine whether the durable item may be attempted in a future session. All
failed durable items are eligible for reactivation.

Network failures, timeouts, HTTP 408, HTTP 429, and HTTP 5xx responses are
retryable within a session by default. They are scheduled with exponential
backoff and jitter within the normal `maxAttemptsPerSession` budget.
`retryableHttpStatusCodes` overrides the default HTTP status classification
when provided.

Other HTTP 4xx responses, including HTTP 400, are not retried automatically
within a session by default. They are marked `failed` after the first request.
They remain durable and are attempted again during a later upload session
because server behavior or browser authentication cookies may have changed.
Refreshed cookies can help when the saved request's credentials mode permits
the browser to send them.

Each queued upload retains the destination URL, headers (including any
`Authorization` header), credentials mode, and retry policy captured at enqueue.
Starting a new session resets queue lifecycle state and attempt budgets but
does not refresh these saved request settings. Constructing a new uploader
with different options affects newly enqueued records only; duplicate enqueue
of an existing record does not update its queued requests or add destinations.
There is no built-in API to rebind existing queued requests to a new endpoint
or refresh their saved authorization headers. A new uploader's refreshed
`Authorization` header therefore does not repair an existing queued request
that still contains an expired token.

When `respectRetryAfter` is enabled and a response is retryable within the
session, a future `Retry-After` timestamp takes precedence over calculated
backoff.

The worker maintains one wake timer. Its timestamp is the earlier of:

- The next queued item's `available_after_timestamp`.
- The next in-progress item's `lock_expires_timestamp`.

This same timer handles both retry backoff and abandoned-lock recovery; there is
no separate polling loop. A new flush clears the timer and recomputes queue
state from IndexedDB.

Each wake timer arm is capped at `MAX_TIMER_DELAY_MS` (`2 ** 31 - 1` ms),
including timers for long `Retry-After` cooldowns, local backoff, and lock
expiration. This bounds the timer API argument without shortening the durable
`available_after_timestamp` or `lock_expires_timestamp`. If a capped timer wakes
before work is due, the flush claims nothing, rereads the unchanged durable due
time, and arms the remaining wait with the same cap. A 30-day delay therefore
uses multiple bounded timer arms and does not turn into immediate polling or
send the upload early.

Numeric and HTTP-date `Retry-After` values are accepted only when their resulting
timestamp is finite, nonnegative, and at most `Number.MAX_SAFE_INTEGER`, matching
the queue index's scheduling range. Invalid or overflowing headers are omitted
from failure metadata and fall back to local backoff. Valid long server delays
remain authoritative even when they exceed the timer API's single-arm limit.

The timer callback catches detached `flush()` rejections and forwards them to
the runner's optional synchronous `onError` reporter. `uploaderWorker.ts` wires
that reporter to the `{ type: "error", phase, message }` channel used for
configure/message-triggered failures. The facade reports public `onError` and
stops the current upload session; calling `start()` again begins a new session. Direct
`flush()` calls still reject to their caller. Without a reporter the runner
logs the original error; if the reporter throws, it logs the reporting error.
Reporting does not change durable queue state or retry policy.

The main thread requests a flush when the uploader starts, when a new item is
enqueued, when the browser fires the `online` event, and when a hidden document
becomes visible again. The online trigger allows work left queued by an offline
startup to resume even if no new upload is subsequently enqueued. The
visibility trigger lets work resume promptly after background timer or worker
activity was delayed. `Uploader.stop()` removes both lifecycle listeners.

## Batch Size Validation

`batchSize` must be a positive finite integer. An omitted or explicitly
`undefined` option uses the default of five. Zero, negative values, fractions,
`NaN`, infinities, and nonnumeric values (including `null`) are rejected.
`UploadBatchValidation.ts` provides the shared validator and default resolver.
The facade validates at construction, and the worker runner validates at its
configuration boundary, before any flush can begin. The queue store also
validates the required claim `limit` before opening the database or reclaiming
locks; invalid limits reject instead of returning an empty batch.

A valid positive batch size ensures an empty batch cannot satisfy the flush
loop's `claimedCount >= batchSize` continuation check. An empty online queue
reaches idle after one claim pass; an offline flush reaches idle after one pass
without claiming work.

## Queue Groups

Upload queue items use `queue_group: "upload_endpoint"`. JSON deliveries use
`queue_key` equal to their canonical JSON endpoint. File deliveries use `file:`
plus the canonical configured binary endpoint template. Unique concrete file
URLs therefore share one stable cooldown group, separate from the JSON group.
Canonical JSON URLs still define configured-destination uniqueness.

This is an endpoint-level cooldown mechanism. If one upload fails with an
endpoint-retryable failure and another retry is scheduled within the current
session, other queued uploads for the same endpoint are delayed to the same
next retry timestamp. Without this, later batches of queued records could
immediately send repeated requests to an endpoint that is already returning
network, timeout, or retryable HTTP failures.

When an in-flight delivery returns to `queued`, the failure transaction reads
its group's longest future cooldown and saves the maximum of that timestamp
and the delivery's proposed retry time. For endpoint-retryable failures, the
same transaction delays earlier queued siblings to that effective timestamp.
The lock-owner check, cooldown lookup, returning-item update, and sibling updates
commit together, so another worker cannot claim an item between these steps.
Parallel failures with different `Retry-After` values therefore preserve the
longest active cooldown regardless of completion order. This applies to JSON
endpoint groups and binary template groups. Permanent failures and exhausted
attempt budgets remain failed without establishing a new sibling cooldown.

`markDurableQueueItemFailed()` returns the committed row (or `undefined` after
loss of lock ownership). The worker emits `retry_scheduled` using that row's
`available_after_timestamp`, including any inherited cooldown, and does not
perform a separate sibling-delay transaction. A later failure can extend the
group cooldown further; scheduling always rereads durable state.

The cooldown does not protect uploads already claimed by the current parallel
batch. All claimed items begin concurrently, so same-endpoint requests in that
batch may already be in flight before the first failure establishes a
cooldown. With the default batch size of five, a single worker can therefore
send a burst of up to five requests to that endpoint, including up to four
requests beyond the one that first reveals the failure. The bound is the
configured batch size per active worker, not a global limit across multiple
uploader instances. After the active batch settles, the cooldown prevents the
worker from claiming affected queued items for subsequent batches.

When a source record and its destination rows are enqueued, each destination's
current cooldown is queried and applied inside the same transaction that writes
the fan-out. This prevents a worker from establishing a new cooldown between a
pre-transaction lookup and insertion, and prevents newly added work from
bypassing that cooldown. A cooling destination does not delay a different
cooldown key. File URLs sharing a template are intentionally in the same group;
JSON and binary routes have separate groups even within one destination.

## Success And Deletion

When `deleteSucceededUploads` is true, successful upload deletes the queue row.
If the item uploads either a stored record or one of its files, the source record is
deleted only when no other queue item references that same record.

Separate JSON/file deliveries and multiple destinations both create additional
references to a source record. Queue-row deletion, reference lookup, and possible source-record
deletion occur in one transaction. The completing row is deleted before the
lookup so it cannot keep its own source alive. The lookup uses the
`source_record_id` index rather than loading unrelated queue rows: an early
destination success retains the source, while deletion of the final indexed
reference removes it.

When `deleteSucceededUploads` is false, the queue item is retained and marked
`succeeded`; lock fields are cleared.

Local-only records are not queue-owned and are not deleted by upload success
cleanup.

## Failure Scenarios

- Worker startup failure: `start()` cleans up partial worker/listener resources,
  rejects its promise with the original error and reports `onError` once. A
  later `start()` creates a fresh operation.

- Database preparation failure, an uncaught worker error observed through
  `Worker.onerror`, or an error message reported by the worker during configure
  or flush (including timer-triggered flush rejections): the uploader reports
  `onError`, logs the error and stops the current upload session. Calling `start()` again can begin
  a new session.
  Queue state already committed before the failure remains durable. A later upload session
  resumes pending work through the normal failed-item reactivation and
  expired-lock recovery behavior.
- Browser exits after claim but before fetch: the item remains `in_progress`
  until its lock expires. A later upload session either reclaims it immediately
  or schedules its existing wake timer for the lock expiration. Reclaim resets
  its per-session attempt count.
- Browser exits while an item is queued for backoff: the item remains durable.
  A new upload session resets its attempt count but preserves the backoff
  timestamp.
- Browser exits after the server receives upload but before local success is
  recorded: the item can be retried. The endpoint must use the stable resource
  idempotency key to treat this as duplicate delivery.
- Network is offline: the worker does not claim new work while offline. Startup
  reactivates all failed items; if the browser is still offline, they remain
  durable without being locked. When the browser later fires the `online`
  event, the main thread requests another flush.
- HTTP 429 or 5xx: the item is retried with backoff by default within the normal
  `maxAttemptsPerSession` budget. After exhaustion, it remains failed until a
  later upload session unless abandoned-lock recovery grants a fresh budget. A
  valid future `Retry-After` header overrides local backoff.
- HTTP 400 or another non-retryable HTTP response: by default, the item is
  marked `failed` after one request in the current upload session, preserving
  error diagnostics. It is reactivated in a later upload session.
- Missing local data or another currently unrecoverable condition: the item is
  failed for the current session and preserves diagnostics. It is tried again
  during a later session in case application or local state has changed.
- Worker loses ownership: success/failure updates are ignored if the item no
  longer has the worker's `lock_owner`.

## Important Invariants

- Activity result records are treated as immutable once written.
- Every configured destination delivery has its own queue UUID.
- Every activity-result destination delivery references its immutable source record.
- Every source-backed record or file delivery exposes that reference as indexed
  top-level `source_record_id`, matching body `record_id`.
- In upload mode, the source record, its ordered source-owned files, and the
  complete configured fan-out are inserted atomically.
- Every activity-result JSON request uses `document_uuid`, and every file request
  uses `fileUuid`, as its `Idempotency-Key`;
  configured headers cannot override it.
- Duplicate source record ids suppress the complete fan-out and leave source
  and queue state untouched.
- In local-only mode, `enqueue()` atomically stores the source record and files
  but does not create queue rows or worker work.
- Attempt count is incremented before fetch starts, because an interrupted
  request may already have reached the server.
- `failed` never means permanently abandoned; it means no more attempts during
  the current upload session.
- Durable failed items are never deleted merely because an attempt budget was
  exhausted.
- Failed items with valid retry policies are eligible for reactivation in a later
  upload session. Malformed policies remain failed with diagnostics until repaired.
- `maxAttemptsPerSession` is the normal request budget within one upload
  session, not a lifetime limit. Abandoned-lock recovery resets the count and
  can allow an item to exceed that budget within the same session.
- Applications are expected to have at most one active uploader for a durable
  queue database.
- Store methods that complete or fail an item must verify `lock_owner`.
- Lock timeout must exceed request timeout by a margin.

## Development Compatibility And Verification

IndexedDB version 2 is frozen. Application startup resets version 1 only under
the initialization Web Lock, rejects newer/unrecognized versions, and validates
current layouts as described under Database Initialization. Future recognized
older versions greater than 1 dispatch to the internal migration method, which
currently rejects without writes. Old multipart payloads remain incompatible:
workers retain unsupported work rather than splitting or discarding it. Future
schema changes require a higher version and a tested preservation policy.

Automated tests cover independent transport/failure/retry, manifests, attachment
identity, atomic storage, ownership, unsupported contracts, and final-reference
cleanup. Real Chromium, IndexedDB binary persistence, worker delivery, receiver
idempotency and long-transfer verification remain a separate deferred scope,
as do other browsers/WebViews.

## Outstanding Issues And Release Verification

### Browser and receiver verification remain deferred

Database initialization also requires real-browser verification: reset a v1
database, hold deletion blocked in another tab and then close that connection,
start two cooperating tabs together and verify that results written after reset
survive the second opener, and confirm that a newer database remains untouched.
Record browser/version and observed results separately from fake-IndexedDB
coverage. Clients changing schema without the initialization lock remain subject
to the mixed-client race documented above.

Do not claim deployed receiver support or real File persistence from unit tests.
In a separate scope, verify real Chromium IndexedDB/worker/fetch through reload
and restart with known nonempty and zero-byte fixtures. Check attachment UUIDs,
manifest order, exact bytes/metadata, independent JSON/file/destination failures,
corrupt-file isolation, and final-reference cleanup in either completion order.
Exercise a transfer longer than 30 seconds using a configured binary timeout and
compatible lock; verify timeout and abandoned-lock recovery without claiming
resumability. Other browsers/WebViews remain unverified.

Verify the receiver's durable, concurrent idempotency with commit followed by a
lost acknowledgement, files arriving before JSON, identity conflicts, manifest
completion, retention and CORS. The receiver contract above is a deployment
requirement, not a server implementation or verified behavior in this client
package. Record browser/version, setup, commands and observed results before
marking end-to-end acceptance complete.

### Release integration and deferred enhancements

Re-run affected checks after code changes, build dependencies before consumers,
and perform broader session/survey builds and a full monorepo build for release
integration; the focused results above do not establish those broader builds.

Resumable chunks, status preflight, content deduplication, early per-file cleanup,
priority scheduling, per-kind concurrency, renewable locks, storage-provider URL
negotiation and aggregate client completion remain future enhancements, not
implemented features. Binary database export and native embedding File transport
also remain unsupported as described above.
