# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## `@m2c2kit/core` [0.3.38] - 2026-12-04

### Added

- Relative layout constraints can reference nodes across containers in the same scene by object, UUID, or name. Each axis is resolved independently, using the nodes' anchors and scales. See the [relative layout guide](packages/core/LAYOUT.md).
- `Guideline` provides a horizontal or vertical target at an offset or percentage of its parent's bounds. `Barrier` provides a target at the outermost edge of a group of nodes.
- `baselineToBaselineOf` aligns the first lines of two `Label` nodes. `TextLine` measures its text for layout and hit testing when `width` is omitted.
- Recordings made with the new layout engine preserve changes to constraints and locale during a game.
- Optional `Plugin.validateLayout()` method for checking constraints and sizing before layout is applied.
- `Game.addTrialFile()` attaches a browser `File` to the current trial. Trial result events provide the current trial's attachments in `newFiles` and all trial attachments so far in `files`.

### Changed

- A breaking change is that `GameOptions.keyValueStore` and `IKeyValueStore` replace `dataStores` and `IDataStore`. Use `game.hasKeyValueStore()` to check whether a store is configured.
- Game store methods now take an options object, e.g., `game.storeGetItem({ key: "locale" })`. The default scope is `activity`. Use `global` to share a key across activities in the same study. `storeItemsKeys()` returns keys without their storage prefixes.
- Custom activities must now supply `documentUuid`, `newFiles`, and `files` on `ActivityResultsEvent`. The UUID matches `newData.document_uuid`. Games reserve `document_uuid` in trial and scoring data and schemas.
- Game end and cancel callbacks now receive result fields under `event.results`, e.g., use `event.results.data` in place of `event.data`.
- For a `Label`, `layout.width: Dimensions.MatchConstraint` now wraps text between two required horizontal constraints. Use `preferredMaxLayoutWidth: 0` to wrap to the parent width minus margins. Unsupported `layout.width` and `layout.height` values now throw.
- Layout is resolved after node updates and again after `afterUpdate` plugins. Nodes wait for required geometry or assets before drawing or receiving pointer input.
- Layout now reports ambiguous targets and dependency cycles. Draggable nodes can serve as targets but cannot have positional constraints of their own. External constraints can target a composite only by its outer bounds.
- `duplicate()` now throws if the node or any descendant has positional constraints or is a `Barrier`.
- `Uuid.generate()` requires Web Crypto. It uses `crypto.getRandomValues()` when `crypto.randomUUID()` is unavailable.
- The game now loads `canvaskit-0.42.0.wasm`.
- Requires Node.js 26 or later.

### Fixed

- Switching locales refreshes text and images even if an image from the previous locale finishes loading later.
- `Sprite.warmup()` can warm an image before the first update and still warms drawable children when the sprite's own image is deferred.
- Inherited opacity now preserves the alpha values set on fills, strokes, text, and backgrounds.
- Circles with an off-center anchor now draw at the same position used for layout and hit testing. A circle with a zero radius allows taps to pass through.

## `@m2c2kit/addons` [0.3.37] - 2026-12-04

### Added

- `Button` supports an image with or without text. Set `imageName` to a registered image and use `textLayout` and `imageLayout` to position the two parts.
- `Button.strokeColor` and `Button.lineWidth` draw an optional outline.

### Fixed

- Resizing a `Button` keeps its background and tap area in sync. Replacing an image under the same name refreshes the button image and its position.
- `Grid.duplicate()` preserves cell contents and their row and column assignments.

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/session` [0.3.20] - 2026-12-04

### Changed

- A breaking change is that `SessionOptions.dataStores` and `Session.dataStores` have been removed. Configure the key-value store on each game with `GameOptions.keyValueStore`.
- `Session.onActivityData()` receives the document UUID and file attachments from the activity. Game end and cancel callbacks expose the complete results in `event.results`.
- Requires Node.js 26 or later and `@m2c2kit/core` `^0.3.38`.

## `@m2c2kit/physics` [0.1.25] - 2026-12-04

### Changed

- Relative layout can be used for a score display or other nodes independent of physics bodies. Constraints involving a body or a node below it, and constraints that position an ancestor of a body, now throw.
- A `Label` sized to its parent or opposing constraints, or a `TextLine` with automatic width, cannot be a physics body or an ancestor of one.
- Requires Node.js 26 or later and `@m2c2kit/core` `^0.3.38`.

### Fixed

- A physics body can be removed or replaced before its first update.

## `@m2c2kit/data-calc` [0.8.9] - 2026-12-04

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/cli` [0.3.37] - 2026-12-04

### Changed

- Requires Node.js 26 or later.

### Fixed

- CLI flags such as `--interactive=false` now honor explicit boolean values.
- The CLI loads the schematics workflow through an exported Angular DevKit entry point, fixing `ERR_PACKAGE_PATH_NOT_EXPORTED` on startup.

## `@m2c2kit/schematics` [0.1.37] - 2026-12-04

### Changed

- The `new` and `zip` schematics use Web Crypto to generate UUIDs.
- Requires Node.js 26 or later.

### Fixed

- The `add`, `install`, and `new` schematics load with Angular DevKit's package exports.
- The `static-site` schematic sends an authorization header for registry metadata and tarball downloads only when a nonblank token is available. This allows anonymous downloads from Verdaccio 7.

## `@m2c2kit/embedding` [1.0.31] - 2026-12-04

### Changed

- Raised the minimum compatible versions of `@m2c2kit/core` to 0.3.38 and `@m2c2kit/session` to 0.3.20.
- Requires Node.js 26 or later.

## `@m2c2kit/build-helpers` [0.3.34] - 2026-12-04

### Added

- `copyAssets()` copies `uploaderWorker.js` and `uploaderWorker.min.js` to the output folder when `@m2c2kit/upload` is included in the packages to copy.

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/db` [0.3.32] - 2026-12-04

### Added

- `LocalDatabase` accepts a `databaseName` option. The default is `m2c2db`.

### Changed

- A breaking change is that opening a version 1 database with `LocalDatabase` deletes all stored data and creates a version 2 database. If Web Locks are unavailable, opening fails and preserves the version 1 data. Unsupported versions and incompatible version 2 schemas also fail to open and preserve their data.
- `records`, `recordFiles`, and `durableQueue` replace the `activityResults` table and its result-specific methods. Use `Uploader.enqueue()` from `@m2c2kit/upload` in place of `LocalDatabase.saveActivityResults()`. Set `upload: false` to keep results locally.
- `LocalDatabase` implements `IKeyValueStore`. `setItem()` accepts an options object, and `itemKeysByScope()` and `clearItemsByScope()` list and clear keys within a scope.
- `data.html` shows counts and provides a delete button for each table. Its JSON export includes rows from every table and omits binary file contents. Opening the page preserves legacy data.
- Requires Node.js 26 or later and `@m2c2kit/core` `^0.3.38`.

## `@m2c2kit/upload` [0.1.1] - 2026-12-04

### Added

- This is a new package for saving activity results and their file attachments in IndexedDB. `Uploader.enqueue()` saves a result and its files together. Set `upload: false` for local storage only.
- A Web Worker sends result JSON by POST and each file by PUT, independently for each configured destination. Set `fileEndpoint` on each destination to upload attachments. Queued uploads survive reloads and retry interrupted requests with the same idempotency key.
- `retry` and `fileRetry` configure retries and request timeouts. `onStatus` reports individual deliveries and `onError` reports uploader failures.
- Successfully uploaded results and files are deleted locally once all their deliveries succeed. Set `deleteSucceededUploads: false` to retain them.
- Requires Node.js 26 or later, `@m2c2kit/core` `^0.3.38`, and `@m2c2kit/db` `^0.3.32`.

## `@m2c2kit/survey` [0.3.33] - 2026-12-04

### Changed

- Survey result events now include `documentUuid`, matching `newData.document_uuid`, and empty `newFiles` and `files` arrays.
- Requires Node.js 26 or later.

## `@m2c2kit/schema-util` [0.1.28] - 2026-12-04

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/assessments-registry` [0.1.17] - 2026-12-04

### Fixed

- Workspace builds now fetch current npm registry metadata even when assessment source files have not changed.

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/assessment-symbol-search` [0.8.36] - 2026-12-04

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/assessment-grid-memory` [0.8.36] - 2026-12-04

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/assessment-color-shapes` [0.8.36] - 2026-12-04

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/assessment-color-dots` [0.8.36] - 2026-12-04

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/assessments-demo` [0.8.33] - 2026-12-04

### Changed

- The browser demo saves activity results with `Uploader.enqueue()` and uploads them to a mock endpoint.
- Requires Node.js 26 or later.

### Fixed

- The WebView build uses the native embedding entry point and cleans only its own output directory.

## `@m2c2kit/assessment-cli-starter` [0.8.34] - 2026-12-04

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/test-helpers` [0.1.0] - 2026-12-04

### Changed

- Requires Node.js 26 or later.

## `@m2c2kit/core` [0.3.37] - 2026-06-11

### Added

- `GameOptions.dynamicSizing` to control whether games resize when the viewport or device pixel ratio changes. The default is `true`. This can also be set with the `dynamic_sizing` parameter.
- `M2c2KitHelpers.flat()` and `M2c2KitHelpers.flatMap()` helper methods to enable targeting older ES versions.

### Changed

- A breaking change is that `M2NodeOptions.suppressEvents` is renamed to `M2NodeOptions.isPartOfComposite`, but this is only used internally.
- Updated dependencies.

### Fixed

- Shape stroke widths and fallback localization image borders scale correctly.
- Cleanup of game resources when a game is stopped.

## `@m2c2kit/addons` [0.3.36] - 2026-06-11

### Fixed

- `Grid` preserves descendants of grid children when it is reinitialized.

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.19] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.24] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/data-calc` [0.8.8] - 2026-06-11

### Added

- `DataCalc.pullScalar()` and `DataCalc.pullArray()` methods for explicit scalar and array extraction.

### Fixed

- Memory growth in chained summarize expressions.

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.36] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.36] - 2026-06-11

### Changed

- Scaffolded app and module projects now use Rolldown-based build and serve configuration.
- Updated dependencies.

## `@m2c2kit/embedding` [1.0.30] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.33] - 2026-06-11

### Removed

- `restoreImportMeta` helper since it is no longer needed in Rolldown-based build.

### Fixed

- Service worker generation and cache entries.
- `copyAssets()` copies `data.html` from package assets.
- Asset hashing no longer hashes `.htm` files.

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.31] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.32] - 2026-06-11

### Fixed

- Missing-locale fallback text in skip confirmation dialogs now includes the actual locale.

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.27] - 2026-06-11

### Fixed

- Automatic schema extraction now works when bundled code emits `Game` or `DataManager` as class expressions.

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.16] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.35] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.35] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.35] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.35] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.32] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.33] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/test-helpers` [0.1.0] - 2026-06-11

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.36] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.35] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.18] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.23] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/data-calc` [0.8.7] - 2026-03-10

### Added

- Allow chaining and lazy evaluation to summary operations to improve ergonomics.

### Changed

- When there are no observations meeting a filter, it is common that a pull method returns no observations. This is not necessarily an error. Now the warning for this will be printed only if the `warnings` option in `DataCalcOptions` is set to true.
- Updated dependencies.

## `@m2c2kit/cli` [0.3.35] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.35] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.29] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.32] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.30] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.31] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.26] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.15] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.34] - 2026-03-10

### Added

- Scoring code tests to compare with python outputs.

### Changed

- Added scores to replicate the python scoring.
- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.34] - 2026-03-10

### Added

- Scoring code tests to compare with python outputs.

### Changed

- Added scores to replicate the python scoring.
- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.34] - 2026-03-10

### Added

- Scoring code tests to compare with python outputs.

### Changed

- Added scores to replicate the python scoring.
- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.34] - 2026-03-10

### Added

- Scoring code tests to compare with python outputs.

### Changed

- Added scores to replicate the python scoring.
- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.31] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.32] - 2026-03-10

### Changed

- Updated dependencies.

## `@m2c2kit/test-helpers` [0.1.0] - 2026-03-10

### Added

- This is a new package with helper methods for testing scoring code. This is for internal use only.

## `@m2c2kit/core` [0.3.35] - 2026-01-28

### Added

- To prevent infinite/long-running loops in `RandomDraws.fromGridWithoutReplacement()`, it warns after 1000ms of execution, and throws after 5000ms. These thresholds are configurable.

### Changed

- Remove some use of `Array.from()`, because one of our execution environments uses a library that uses a broken implementation that fails for Sets and other iterables. This will not result in any changed behavior.
- Move declaration of an ambient global variable into separate `global-augmentation.d.ts` file. This avoids a problem with rollup and rollup-plugin-dts. This is a change only to the type space, and will not result in changed runtime behavior.
- Updated dependencies.

## `@m2c2kit/addons` [0.3.34] - 2026-01-28

### Changed

- Move declaration of an ambient global variable into separate `global-augmentation.d.ts` file. This avoids a problem with rollup and rollup-plugin-dts. This is a change only to the type space, and will not result in changed runtime behavior.
- Updated dependencies.

## `@m2c2kit/session` [0.3.17] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.22] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/data-calc` [0.8.6] - 2026-01-28

### Added

- Summarize operations support chained arithmetic operations with scalar values. Operator precedence is observed. Grouping expressions with `parens()` is supported.

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.34] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.34] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.28] - 2026-01-28

### Changed

- Move declaration of an ambient global variable into separate `global-augmentation.d.ts` file. This avoids a problem with rollup and rollup-plugin-dts. This is a change only to the type space, and will not result in changed runtime behavior.
- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.31] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.29] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.30] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.25] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.14] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.33] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.33] - 2026-01-28

### Fixed

- Error in the scoring schema: `percent_exact_targets` could be null if assessment is canceled.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.33] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.33] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.30] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.31] - 2026-01-28

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.34] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.33] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.16] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.21] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/data-calc` [0.8.5] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.33] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.33] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.27] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.30] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.28] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.29] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.24] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.13] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.32] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.32] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.32] - 2025-10-30

### Added

- Scoring that has a basic `participant_score`.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.32] - 2025-10-30

### Added

- Scoring that has a basic `participant_score`.

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.29] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.30] - 2025-10-30

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.33] - 2025-10-09

### Added

- Seeded pseudo-random number generator.

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.32] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.15] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.20] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/data-calc` [0.8.4] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.32] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.32] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.26] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.29] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.27] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.28] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.23] - 2025-10-09

### Changed

- Updated dependencies.

### Fixed

- Potential path traversal vulnerabilities and use of `eval()`.

## `@m2c2kit/assessments-registry` [0.1.12] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.31] - 2025-10-09

### Added

- Parameter for randomization seed.
- `participant_score` in scoring data

### Changed

- Updated dependencies.
- Default number of trials is now 20.

## `@m2c2kit/assessment-grid-memory` [0.8.31] - 2025-10-09

### Added

- Parameter for randomization seed.
- `percent_exact_targets` in scoring data

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.31] - 2025-10-09

### Added

- Parameter for randomization seed.

### Changed

- Updated dependencies.
- Default number of trials is now 12.

## `@m2c2kit/assessment-color-dots` [0.8.31] - 2025-10-09

### Added

- Parameter for randomization seed.

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.28] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.29] - 2025-10-09

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.32] - 2025-07-16

### Changed

- The `Game` class had a large refactor to improve maintainability. There are no API changes.
- Updated dependencies.

## `@m2c2kit/addons` [0.3.31] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.14] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.19] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/data-calc` [0.8.3] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.31] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.31] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.25] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.28] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.26] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.27] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.22] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.11] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.30] - 2025-07-16

### Fixed

- Translate "or" as "o" and fix instruction images.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.30] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.30] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.30] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.27] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.28] - 2025-07-16

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.31] - 2025-06-14

### Fixed

- Bug checking for missing parameters in `Game.takeScreenshot()`.

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.30] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.13] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.18] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/data-calc` [0.8.2] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.30] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.30] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.24] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.27] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.25] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.26] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.21] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.10] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.29] - 2025-06-14

### Added

- Italian translation.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.29] - 2025-06-14

### Added

- Italian translation.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.29] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.29] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.26] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.27] - 2025-06-14

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.30] - 2025-05-22

### Added

- Strikethrough and overline decoration support in label text. Tags for this are `s` and `o`
- In localization, the label text can contain keys for translation, which are specified within opening `[[` and closing `]]`. The keys will be replaced with translated text, as specified in the game's translation object for the current locale.
- A game can calculate its own scores from assessment data. To do this, implement the `ScoringProvider` interface, which is the `calculateScores()` method. In addition, scoring schema must be specified in the game options; `calculateScores()` simply generates the scores. To propagate them back to the host session, `addScoringData()` adds them to the game, and `scoringComplete()` marks the scoring as complete and triggers a callback to send the scoring data to the session.
- When errors are thrown within the m2c2kit framework, throw an error of type `M2Error`, rather than `Error`, so we can identify it as coming from the m2c2kit framework. `M2Error` extends the standard `Error` class, so it behaves the same as `Error`, and the only difference is that its name property is `M2Error`.

### Fixed

- Previously, underlining within label text was done by manually drawing a line beneath the text segment. This caused some visual inconsistencies. Now, the underline decoration native to canvaskit is used.

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.29] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.12] - 2025-05-22

### Added

- To track uncaught exceptions, a `DiagnosticsReporter` adds global error handlers. These errors can be acted upon (e.g., logged) by providing code to the new `onData()` method on `Session` and checking if the event has `dataType` equal to `Diagnostics`. Currently, this diagnostics reporter will be activated only if the diagnostics option in `SessionOptions` or the `diagnostics` url parameter is set to true. Diagnostics reporting is experimental and will change in the future.

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.17] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/data-calc` [0.8.1] - 2025-05-22

### Added

- Summarize operations can also accept arguments for values and arrays of values, not just a variable name in the current `DataCalc` object.
- The `slice` method now supports negative indexes.

### Changed

- Option `coerceBooleans` defaults to true.
- When passing only the start argument to the `slice` method, it returns a single observation at the 0-based start index.
- Passing into the `pull` method a variable name that is not present in the `DataCalc` object now returns null, rather than throwing an error.
- Updated dependencies.

## `@m2c2kit/cli` [0.3.29] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.29] - 2025-05-22

### Added

- Option in `StaticSiteConfig` so that a demo endpoint is created for running assessments.

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.23] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.26] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.24] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.25] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.20] - 2025-05-22

### Added

- Output `ScoringSchema`, if present.

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.9] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.28] - 2025-05-22

### Added

- Once a participant completes all trials, game generates scores that summarize the trials. Scores are generated only if the game parameter `scoring` is set to true.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.28] - 2025-05-22

### Added

- Once a participant completes all trials, game generates scores that summarize the trials. Scores are generated only if the game parameter `scoring` is set to true. Scoring for this assessment is not completely implemented yet.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.28] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.28] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.25] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.26] - 2025-05-22

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.29] - 2025-03-27

### Added

- A warning will show in the console when a scene is added to the game more than once (doing this will cause unpredictable behavior). In the future, the warning will become an error.
- `Label` text supports tags to make the text appear bold, italic, and/or underlined. Tags can be nested, e.g., `<b><i>bold italic</i></b>`.

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/addons` [0.3.28] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/session` [0.3.11] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/physics` [0.1.16] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/data-calc` [0.8.0] - 2025-03-27

### Added

- This is a new package for transformation and calculation of m2c2kit data. The purpose is to provide a simple and intuitive interface for assessments to score and summarize their own data. It is not meant for data analysis or statistical modeling. The idiomatic approach is based on the dplyr R package.

## `@m2c2kit/cli` [0.3.28] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/schematics` [0.1.28] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/embedding` [1.0.22] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/build-helpers` [0.3.25] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/db` [0.3.23] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/survey` [0.3.24] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/schema-util` [0.1.19] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/assessments-registry` [0.1.8] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/assessment-symbol-search` [0.8.27] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/assessment-grid-memory` [0.8.27] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/assessment-color-shapes` [0.8.27] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/assessment-color-dots` [0.8.27] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/assessments-demo` [0.8.24] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/assessment-cli-starter` [0.8.25] - 2025-03-27

### Changed

- Updated dependencies.
- License changed to Apache-2.0.

## `@m2c2kit/core` [0.3.28] - 2025-02-11

### Added

- A `Scene` now has event handlers for KeyDown and KeyUp events fired by the device's built-in keyboard (the hardware keyboard on a laptop/desktop or the soft keyboard for tablet/phone).

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.27] - 2025-02-11

### Added

- Experimental support for `Slider`.

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.10] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.15] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.27] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.27] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.21] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.24] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.22] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.23] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.18] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.7] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.26] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.26] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.26] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.26] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.23] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.24] - 2025-02-11

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.21] - 2025-02-11

### Removed

- This package is deprecated and has been removed.

## `@m2c2kit/survey` [0.3.22] - 2024-12-09

### Added

- The `nouislider-m2c2` widget now supports `start` and `tooltips` options. By default, `tooltips` is `true`; set it to `false` to hide the tooltips and preserve previous behavior.

## `@m2c2kit/assessments-demo` [0.8.22] - 2024-12-09

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.27] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.26] - 2024-12-04

### Added

- The `SoundRecorder` methods `queryPermission()` and `requestPermission()` allow the microphone permissions to be checked and requested before recording audio.

### Fixed

- If a `SoundRecorder` was used multiple times, the data from prior recordings were not cleared.

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.9] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.14] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.26] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.26] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.20] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.23] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.21] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.21] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.17] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.6] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.25] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.25] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.25] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.25] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.21] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.23] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.21] - 2024-12-04

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.26] - 2024-11-18

### Changed

- Previously, if the user was actively dragging a node, the DOM pointer move and pointer up events would be processed by the node's dragging logic, but then marked as handled so that these DOM events would not propagate to other nodes. This no longer the case: now, DOM events on dragging nodes will be passed on and processed by other nodes.
- Updated dependencies.

### Fixed

- When a running Play action was removed from a `SoundPlayer` node, it did not stop the audio playback. This is now fixed.
- DOM pointer events (pointer up, move, leave, down) are processed on child nodes according to `zPosition`. However, if two overlapping child nodes had the same `zPosition`, the earlier child in the array (which would have been drawn "under" the later child in the array) would incorrectly receive the pointer event first. This is now fixed so that among child nodes with the same `zPosition`, the child that is visually "on top" (the one with the later position in the child array) receives the pointer event first.

## `@m2c2kit/addons` [0.3.25] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.8] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.13] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.25] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.25] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.19] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.22] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.20] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.20] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.16] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.5] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.24] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.24] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.24] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.24] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.20] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.22] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.20] - 2024-11-18

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.25] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.24] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.7] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.12] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.24] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.24] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.18] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.21] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.19] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.19] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.15] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.4] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.23] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.23] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.23] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.23] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.19] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.21] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.19] - 2024-11-08

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.24] - 2024-10-24

### Added

- `dataType` property to `ActivityResults` and new `ScoringSchema` interface to support assessments creating their own scored data.
- In internationalization, a specific translation key can optionally specify a font size to use only for that locale's translated text of the key. See the `TextWithFontCustomization` interface.

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.23] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.6] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.11] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.23] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.23] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.17] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.20] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.18] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.18] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.14] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.3] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.22] - 2024-10-24

### Added

- `locales` array to `m2c2kit` property in `package.json`.

### Fixed

- `schema-util` was not being called properly in the `package.json` script.

### Changed

- Updated dependencies.
- Updated jp-JP localization based on feedback.
- In `GameParameters`, `show_quit_button` now defaults to `false`.

## `@m2c2kit/assessment-grid-memory` [0.8.22] - 2024-10-24

### Added

- `locales` array to `m2c2kit` property in `package.json`.

### Fixed

- `schema-util` was not being called properly in the `package.json` script.

### Changed

- Updated dependencies.
- In `GameParameters`, `show_quit_button` now defaults to `false`.

## `@m2c2kit/assessment-color-shapes` [0.8.22] - 2024-10-24

### Added

- `locales` array to `m2c2kit` property in `package.json`.

### Fixed

- `schema-util` was not being called properly in the `package.json` script.

### Changed

- Updated dependencies.
- In `GameParameters`, `show_quit_button` now defaults to `false`.

## `@m2c2kit/assessment-color-dots` [0.8.22] - 2024-10-24

### Added

- `locales` array to `m2c2kit` property in `package.json`.

### Fixed

- `schema-util` was not being called properly in the `package.json` script.

### Changed

- Updated dependencies.
- In `GameParameters`, `show_quit_button` now defaults to `false`.

## `@m2c2kit/assessments-demo` [0.8.18] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.20] - 2024-10-24

### Fixed

- `schema-util` was not being called properly in the `package.json` script.

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.18] - 2024-10-24

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.23] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.22] - 2024-10-03

### Fixed

- Corrected spacing of selection indicators (double angle quotes) for LocalePicker when using a LocaleSvg.

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.5] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.10] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.22] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.22] - 2024-10-03

### Added

- Added `assessmentDependenciesRegistryUrl` property in static-site configuration file to optionally specify the registry to use for downloading m2c2kit library dependencies.

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.16] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.19] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.17] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.17] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.13] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.2] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.21] - 2024-10-03

### Added

- Support for jp-JP locale.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.21] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.21] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.21] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.17] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.19] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.17] - 2024-10-03

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.22] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.21] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.4] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.9] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.21] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.21] - 2024-09-05

### Added

- In the static-site configuration file, `minified` option determines whether to use the minified versions of m2c2kit packages. Default is true.
- In the static-site configuration file, `includeSchemasJson` option will include an assessment's `schemas.json` in the static site, alongside the assessment's `index.html`. Default is false.

### Fixed

- When using static-site schematic, import maps for each assessment's index.html had some extra, unused import maps. This had no impact on behavior.

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.15] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.18] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.16] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.16] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.12] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.1] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.20] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.20] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.20] - 2024-09-05

### Fixed

- In a change trial, the number of shapes changing color is a parameter (`number_of_shapes_changing_color`), whose default is 2, because by default the `number_of_shapes_shown` parameter is 3. This is the correct behavior for this assessment.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.20] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.16] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.18] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.16] - 2024-09-05

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.20] - 2024-08-20

### Changed

- Updated dependencies.
- Removed "Nothing to be done" message if file system is not changed.

## `@m2c2kit/schematics` [0.1.20] - 2024-08-20

### Added

- `static-site` schematic `--list` option to display current m2c2kit assessments on NPM.

### Changed

- In generated `site-config.mjs`, default for `outDir` is now `./dist`.

## `@m2c2kit/cli` [0.3.19] - 2024-08-16

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.19] - 2024-08-16

### Fixed

- A bug copying `es-module-shims` happened when more than one assessment was included.

## `@m2c2kit/assessments-registry` [0.1.1] - 2024-08-16

### Changed

- Updated build script and added types (jsdoc-style) to built files.

## `@m2c2kit/core` [0.3.21] - 2024-08-16

### Changed

- The free nodes scene will handle DOM pointer events before the current scene.
- `Game.setParameters()` will try to convert a value to the target type, and it throws an error if the conversion fails. For object and array targets, the string value can be the stringified JSON representation of the object or array or a uri-encoded string of the JSON representation.

## `@m2c2kit/addons` [0.3.20] - 2024-08-16

### Fixed

- When active, `LocalePicker` handles pointer events and does not allow them to pass through to the current scene.

### Added

- `InstructionsOptions` now have `textInterpolation`, `titleInterpolation`, `nextButtonTextInterpolation`, and `backButtonTextInterpolation` to aid i18n.

## `@m2c2kit/physics` [0.1.8] - 2024-08-16

### Changed

- Version of 0.20.0 of matter-js now warns if delta is > `16.666666666666668`. We now set the delta to `16.666666666666667` (it was `16.66666667`).

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.18] - 2024-08-16

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.18] - 2024-08-16

### Added

- Option for `TarballAssessment` in static site configuration.
- Option to include `es-module-shims` in static site configuration. Default is `true`.
- Option for `dependencies` in static site configuration to download additional dependencies. Only ESM dependencies are supported.

### Changed

- Updated dependencies.
- Creating a Dockerfile for the static site is now cli option `--dockerfile`.

## `@m2c2kit/embedding` [1.0.14] - 2024-08-16

### Added

- Experimental support for `CatalystWebView` and `CatalystCognitiveTask` hosts

## `@m2c2kit/schema-util` [0.1.11] - 2024-08-16

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-registry` [0.1.0] - 2024-08-16

### Added

- This is a new package to provide a registry of assessments.

## `@m2c2kit/assessment-symbol-search` [0.8.19] - 2024-08-16

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.19] - 2024-08-16

### Added

- Spanish and German translations.

## `@m2c2kit/assessment-color-shapes` [0.8.19] - 2024-08-16

### Added

- Spanish and German translations.

## `@m2c2kit/assessment-color-dots` [0.8.19] - 2024-08-16

### Added

- Spanish translation.

## `@m2c2kit/core` [0.3.20] - 2024-08-07

### Fixed

- Minor bug of the `Game` property `additionalParameters` not being set correctly. This did not affect library users.

### Added

- Support for debugging tools to help with mobile browsers and web views.

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.19] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.3] - 2024-08-07

### Added

- Support for debugging tools to help with mobile browsers and web views.

### Changed

- Some code in the `Session` constructor has been moved to the `initialize()` method. This should not affect library users.
- Updated dependencies.

## `@m2c2kit/physics` [0.1.7] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.17] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.17] - 2024-08-07

### Added

- The static-site schematic generates a static website with the specified m2c2kit assessments and configuration.
- In new scaffolded modules, `schema-util` will be run as part of the build.

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.13] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.17] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.15] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.15] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.10] - 2024-08-07

### Added

- More comprehensive documentation to the `README.md`

### Changed

- This is now published to npm registry.
- It now can get the `automaticTrialSchema` from the core bundle.
- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.18] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.18] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.18] - 2024-08-07

### Added

- Internationalization text for German.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.18] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.15] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.17] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.15] - 2024-08-07

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.18] - 2024-07-19

### Fixed

- `CountdownTimer` works in event replay and correctly handles property changes.

### Added

- `CountdownTimer` now has a `reset()` method to reset the timer to its initial state so it can be started again.

## `@m2c2kit/addons` [0.3.17] - 2024-07-18

### Fixed

- `Grid` handles nesting properly again.

### Added

- `CountdownTimer` is a `Composite` that counts down to zero.

### Changed

- To align `CountdownSceneOptions` with `CountdownTimerOptions`, `timerShape.verticalBias` property in `CountdownSceneOptions` has been moved to `CountdownSceneOptions.shapeVerticalBias`. `CountdownSceneOptions.timerZeroString` is renamed to `CountdownSceneOptions.zeroString`.

## `@m2c2kit/core` [0.3.19] - 2024-07-18

### Changed

- Updated dependencies.
- in `SlideTransitionOptions`, the `easing` parameter now also accepts a string identifier of the easing function, in addition to an easing function.
- The global variables object is now named `m2c2Globals`, instead of `Globals`, to avoid potential naming conflicts. `M2Event` interface now has `timestamp`, `iso8601Timestamp` and `sequence` properties. The global object `m2c2Globals` has an `eventSequence` property that returns an auto-incrementing number (for internal use in event replay).
- `Game.presentScene()` now also accepts the scene UUID (for internal use in event replay).

### Added

- Begin to implement event recording and replay. This involves many internal changes, but they should not affect library users. These new classes include `EventStore`, `EventMaterializer`, and `M2NodeFactory`. `M2c2KitHelpers.registerM2NodeClass()` registers nodes so they can be instantiated from events. Nodes have been modified so that they now emit events for instantiation and property changes. Other game events are also emitted, e.g., scene present, i18n configuration, and image data being ready.
- `GameOptions` now has options for showing controls for replaying events from the event store and recording events to the event store. Default is `false` on both.
- For better checking of equality for property change events, a new `Equal` class was created, which has methods that check for deep equality. The `Equals` class is now marked as deprecated.

## `@m2c2kit/addons` [0.3.16] - 2024-07-18

### Changed

- Updated dependencies.
- A breaking change is that to remove a grid child or all grid children, new `Grid.removeGridChild()` and `Grid.removeAllGridChildren()` must now be used. A warning will go to the log if any of the base (`M2Node`) child methods are used on the `Grid`, since these are likely mistakes.
- A breaking change is that a `Grid` cannot be nested in another `Grid`. This will be fixed in a future release.
- A breaking change is that you can no longer add a grid child outside the bounds of the `Grid`, e.g., on a 2 x 2 grid, you cannot add a child at (4, 3). This was allowed in the past, but it is now an error.
- Composites become much more complicated in order to support the event store. These will be internal changes that are not exposed to the library user, but are necessary for the event store to work correctly. Specifically, if a composite has internal state that can be changed, these changes need to be serialized into events that the composite must now emit and ingest. This has been completed for `VirtualKeyboard` and `Grid`, but other composites will need to be updated to work with event replay.

### Added

- a `VirtualKeyboardOnKeyLeave` event to handle when a user press down on a key, but then moves the pointer outside the key bounds.
- For a `Composite` to support event replay, it must register itself with `M2c2KitHelpers.registerM2NodeClass()`.

## `@m2c2kit/session` [0.3.2] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.6] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.16] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.16] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.12] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.16] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.14] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.14] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.9] - 2024-07-18

### Changed

- Updated dependencies.

### Added

- For output format `json-schema`, the `schema-util` can now output all schemas (`GameParameters` and `TrialSchema`) into a single JSON Schema with option `--schema=all`

## `@m2c2kit/assessment-symbol-search` [0.8.17] - 2024-07-18

### Changed

- Updated dependencies.
- Updated de-DE instruction images and translation.

### Added

- `instructions` game parameter to allow for custom instructions.
- Build script will extract all game schemas and place them in `schemas.json`.

## `@m2c2kit/assessment-grid-memory` [0.8.17] - 2024-07-18

### Changed

- Updated dependencies.

### Added

- `instructions` game parameter to allow for custom instructions.
- Build script will extract all game schemas and place them in `schemas.json`.

## `@m2c2kit/assessment-color-shapes` [0.8.17] - 2024-07-18

### Changed

- Updated dependencies.

### Added

- `instructions` game parameter to allow for custom instructions.
- Build script will extract all game schemas and place them in `schemas.json`.

## `@m2c2kit/assessment-color-dots` [0.8.17] - 2024-07-18

### Changed

- Updated dependencies.

### Added

- `instructions` game parameter to allow for custom instructions.
- Build script will extract all game schemas and place them in `schemas.json`.

## `@m2c2kit/assessments-demo` [0.8.14] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.16] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.14] - 2024-07-18

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.18] - 2024-06-18

### Added

- `SoundPlayer` node for playing sounds.
- `PlayAction` to play sounds.
- `SoundRecorder` node for recording sounds.
- `SoundManager` class to manage sounds.
- `Repeat` and `RepeatForever` actions.
- `sounds` property in `GameOptions` to specify sounds.
- `publishUuid` property in `GameOptions` is now required.
- `locale`, `study_id`, `study_uuid`, and `activity_publish_uuid` are now part of automatic trial schema that will be automatically saved.
- Internationalization supports different fonts.
- Internationalization supports images.
- Internationalization supports string interpolation.
- Internationalization saves locale preferences, if an `IDataStore` is configured for the session.
- When saving key-value pairs in `IDataStore`, the key is prefixed with additional study and activity information.

### Changed

- Internationalization configuration in the `Translation` interface has changed
- Updated dependencies.

## `@m2c2kit/addons` [0.3.15] - 2024-06-18

### Fixed

- `VirtualKeyboard` respects `isUserInteractionEnabled` property.
- `Button` text supports internationalization.

### Added

- `LocalePicker` to switch locales.

### Changed

- Updated dependencies.

## `@m2c2kit/session` [0.3.1] - 2024-06-18

### Added

- Optional `studyId` and `studyUuid` properties in `SessionOptions`.

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.5] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.15] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.15] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.11] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.15] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.13] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.13] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.8] - 2024-06-18

### Changed

- Will now be published to npm.
- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.16] - 2024-06-18

### Added

- Internationalization text and images for Spanish, French, and German.
- `show_locale_picker` parameter, which currently defaults to `false`.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.16] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.16] - 2024-06-18

### Fixed

- Wording in instructions.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.16] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.13] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.15] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.13] - 2024-06-18

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.14] - 2024-03-20

### Fixed

- Filename casing typo.

### Changed

- Change templates to work with changed `copyAssets` rollup plugin.

## `@m2c2kit/build-helpers` [0.3.14] - 2024-03-20

### Fixed

- Errors in `copyAssets` rollup plugin.

### Changed

- `CopyAssetsOptions` has `id` property to specify the id of local assessments.

## `@m2c2kit/assessment-symbol-search` [0.8.15] - 2024-03-20

### Added

- Added `m2c2kit.assessmentId` to `package.json`.

## `@m2c2kit/assessment-grid-memory` [0.8.15] - 2024-03-20

### Added

- Added `m2c2kit.assessmentId` to `package.json`.

## `@m2c2kit/assessment-color-shapes` [0.8.15] - 2024-03-20

### Added

- Added `m2c2kit.assessmentId` to `package.json`.

## `@m2c2kit/assessment-color-dots` [0.8.15] - 2024-03-20

### Added

- Added `m2c2kit.assessmentId` to `package.json`.

## `@m2c2kit/assessments-demo` [0.8.12] - 2024-03-20

### Changed

- Updated dependencies on assessment packages.

## `@m2c2kit/assessment-cli-starter` [0.8.14] - 2024-03-20

### Added

- Added `m2c2kit.assessmentId` to `package.json`.

## `@m2c2kit/core` [0.3.17] - 2024-03-17

### Added

- Images can be lazy loaded. Set `lazy` to `true` when defining a `BrowserImage` in `GameOptions`. Default is `lazy: false`.
- Images can be loaded on demand with a call to `ImageManager.loadImages()`.
- Fonts can be lazy loaded. Set `lazy` to `true` when defining a `FontAsset` in `GameOptions`. Default is `lazy: false`.
- Embed module metadata in code to support importing as ES module.
- Game code will use `manifest.json` to load hashed filenames for assets, if applicable.
- `PluginEvent` to support plugins that raise events.

### Changed

- In `Timer` class, `startNew()` should be used in most places wherever `start()` was previously used to start a new timer. `LegacyTimer` class can be used if the old behavior is required.
- `Entity` class is renamed to `M2Node`. m2c2kit has an object-oriented structure, not an entity component system (ECS). Related classes are also renamed (e.g., `EntityEvent` to `M2NodeEvent`).
- A `Scene` will now raise events the same way other nodes do.
- `Session` class and functionality is now in `@m2c2kit/session` package.
- `FontManager` and `ImageManager` are now called from the `Game` class.
- The wasm binary for canvaskit is now loaded by `Game`, which allows each game to have its own wasm binary version.
- The wasm binary for canvaskit has its version embedded in the filename.
- Rename `EventBase` to `M2Event`.
- Use generics with event-related classes, methods, and interfaces.
- `DomHelpers` class is now in `@m2c2kit/session` package.
- `canvasKitWasmUrl` is no longer required in `GameOptions` or `SessionOptions`.
- Updated dependencies.

## `@m2c2kit/addons` [0.3.14] - 2024-03-17

### Added

- `CountdownScene` to display a countdown timer.

### Changed

- Updated dependencies.

### Deprecated

- `Instructions.Create()` is deprecated. Use `Instructions.create()` instead.

## `@m2c2kit/session` [0.3.0] - 2024-03-17

### Added

- This is a new package to separate the `Session` class, which is the session runner, from core functionality in `@m2c2kit/core`.
- To reduce bandwidth, the session will, by default, share common canvaskit wasm binaries, fonts, and images across games, if the filenames are identical. A game can override this behavior by setting `shareAssets: false` in `GameOptions`.
- The `index.html` file now requires a single element with the id `m2c2kit`. This is where the session's activities will be rendered. If a different element for rendering is required, the `rootElementId` property in `SessionOptions` can be set to the id of the element.
- The `Session` class will automatically generate CSS for that was previously in `m2c2kit.css`. If custom CSS is required, it can be added to the `styleSheet` property in `SessionOptions`.

## `@m2c2kit/physics` [0.1.4] - 2024-03-17

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.14] - 2024-03-17

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.13] - 2024-03-17

### Added

- When creating a m2c2kit project with the new CLI command, the option `--module` will scaffold it to be a reusable assessment module, rather than a standalone assessment (default).
- When creating a m2c2kit module project, the scaffolded module is a simple even-odd assessment.
- When creating a m2c2kit module project, add the assessment id as `m2c2kit.assessmentId` in generated `package.json`.
- When creating a m2c2kit project with the new CLI command, it will, by default, create a git repo with an initial commit unless the option `--skipGit` is added.
- When creating a m2c2kit project with the new CLI command, `esbuild` will be used to build the project. TypeScript will be run concurrently with the build process to check for type errors.
- `zip` CLI command to create a zip file of the module.

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.10] - 2024-03-17

### Changed

- The assumed m2c2kit session on `window` is now the more specific `m2c2kitSession`, instead of `session`, to avoid name conflicts.
- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.13] - 2024-03-17

### Added

- `copyAssets` rollup plugin to copy assets to appropriate output folder in during build. These include images, fonts, and wasm files, as well as CSS and optionally other files (HTML).

### Changed

- When building with hashed assets, a `manifest.json` file is created to map original asset names to hashed asset names (instead of parsing the JavaScript bundle and replacing asset names in the bundle).
- Updated dependencies.

## `@m2c2kit/db` [0.3.12] - 2024-03-17

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.12] - 2024-03-17

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.7] - 2024-03-17

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.14] - 2024-03-17

### Changed

- Use `CountdownScene` from `@m2c2kit/addons`.
- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.14] - 2024-03-17

### Changed

- Use `CountdownScene` from `@m2c2kit/addons`.
- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.14] - 2024-03-17

### Changed

- Use `CountdownScene` from `@m2c2kit/addons`.
- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.14] - 2024-03-17

### Changed

- Use `CountdownScene` from `@m2c2kit/addons`.
- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.11] - 2024-03-17

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.13] - 2024-03-17

### Changed

- Use `CountdownScene` from `@m2c2kit/addons`.
- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.12] - 2024-03-17

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.16] - 2024-01-07

### Added

- Plugin system.

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.13] - 2024-01-07

### Fixed

- `DrawPad` no longer draws incomplete lines when pointer is moved quickly.
- `Button` text changes after button is created are respected.

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.3] - 2024-01-07

### Fixed

- `EdgeLoop` rectangles overlap to avoid tunneling.
- Rotation and scale in physics engine are linked to `zRotation` and `scale` of m2c2kit `Entity`.

### Added

- Bodies can rotate.
- Bodies have additional properties for mass, density, speed, angular velocity.
- Bodies have `applyForce()` method.
- `Physics` class has `onContactBegin()` and `onContactEnd()` methods to attach handlers for contact events.

### Changed

- Updated dependencies.
- Physics engine uses fixed time step to ensure consistent simulation across different frame rates.
- `Physics` class is not a singleton.
- Physics engine uses plugin system and must be added to the game with the asynchronous `registerPlugin()` method.

## `@m2c2kit/cli` [0.3.13] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.12] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.9] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.12] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.11] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.11] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.6] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.13] - 2024-01-07

### Added

- `lure_position_on_card` parameter to control lure symbol positioning on card.

### Changed

- Updated dependencies.
- By default, lure symbol will appear randomly on top or bottom card position, if a lure trial.

## `@m2c2kit/assessment-grid-memory` [0.8.13] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.13] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.13] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.10] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.12] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.11] - 2024-01-07

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.15] - 2023-12-12

### Fixed

- Pointer/tap event position on entity was incorrect in raised event if entity was rotated.

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.12] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.2] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.12] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.11] - 2023-12-12

### Changed

- Updated dependencies.
- Updated templates.

## `@m2c2kit/embedding` [1.0.8] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.11] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.10] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.10] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.5] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.12] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.12] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.12] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.12] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.9] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.11] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.10] - 2023-12-12

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.14] - 2023-12-05

### Added

- zRotation property for entities.
- Rotate Action.
- Path shape can be multi-colored if path is `M2ColorfulPath`.
- `ColorfulMutablePath` class for creating multi-colored paths that satisfy `M2ColorfulPath` interface.

### Changed

- Updated dependencies.
- For path shapes defined by a `SvgStringPath`, the `svgPathString` property is deprecated. Use `pathString` now.
- Unless it is a `M2ColorfulPath` or `M2Path`, specifying the `size` on other types of shapes will now throw an error. This is to avoid the expectation that setting `size` on these types of shapes will change their size.

## `@m2c2kit/addons` [0.3.11] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.1] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.11] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.10] - 2023-12-05

### Changed

- Updated dependencies.
- Updated templates.

## `@m2c2kit/embedding` [1.0.7] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.10] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.9] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.9] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.4] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.11] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.11] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.11] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.11] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.8] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.10] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.9] - 2023-12-05

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.13] - 2023-10-31

### Added

- Alpha property for entities.
- FadeAlpha Action.

## `@m2c2kit/schematics` [0.1.9] - 2023-10-31

### Changed

- Updated templates.

## `@m2c2kit/core` [0.3.12] - 2023-10-23

### Added

- Path shapes can be created from points.
- `PointerLeave` event added for entities.

### Fixed

- Scale action for path shapes is now correct.
- Pointer events for scaled circles is now correct.

## `@m2c2kit/addons` [0.3.10] - 2023-10-23

### Added

- `DrawPad` composite.

## `@m2c2kit/schematics` [0.1.8] - 2023-10-23

### Changed

- Updated templates.

## `@m2c2kit/embedding` [1.0.6] - 2023-08-02

### Fixed

- Could not stringify event in console warning message.

## `@m2c2kit/schematics` [0.1.7] - 2023-08-01

### Changed

- Updated templates.

## `@m2c2kit/addons` [0.3.9] - 2023-08-01

### Fixed

- Bug in `Grid` remove children methods.

## `@m2c2kit/core` [0.3.11] - 2023-06-29

### Added

- `onFrameDidSimulatePhysics` handler added to `Game` class.
- `dataStores` is option in `SessionOptions`

### Changed

- Rule that child entity can have only one parent entity more strictly enforced.
- On `Session` class, `dataStore` is now `dataStores`.
- Updated dependencies.

## `@m2c2kit/addons` [0.3.8] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/physics` [0.1.0] - 2023-06-29

### Added

- This is a new package to enable physics motion in games.

## `@m2c2kit/cli` [0.3.10] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.6] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.5] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.9] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.8] - 2023-06-29

### Changed

- Use esbuild.
- Updated dependencies.

## `@m2c2kit/survey` [0.3.8] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.3] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.10] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.10] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.10] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.10] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.7] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.9] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.8] - 2023-06-29

### Changed

- Updated dependencies.

## `@m2c2kit/core` [0.3.10] - 2023-06-20

### Changed

- `svgString` is now `svgPathString` to specify a shape from a SVG path.
- Updated dependencies.

## `@m2c2kit/addons` [0.3.7] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.9] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.5] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.4] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.8] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.7] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.7] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.2] - 2023-06-20

### Added

- JSON schema output option.
- For `TrialSchema`, automatic properties are now included.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.9] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.9] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.9] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.9] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.6] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.8] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.7] - 2023-06-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.8] - 2023-06-07

### Added

- `trial_end_iso8601_timestamp` added to trial schema.

## `@m2c2kit/assessment-grid-memory` [0.8.8] - 2023-06-07

### Added

- `trial_end_iso8601_timestamp` added to trial schema.

## `@m2c2kit/assessment-color-shapes` [0.8.8] - 2023-06-07

### Added

- `trial_end_iso8601_timestamp` added to trial schema.

## `@m2c2kit/assessment-color-dots` [0.8.8] - 2023-06-07

### Added

- `trial_end_iso8601_timestamp` added to trial schema.

## `@m2c2kit/core` [0.3.9] - 2023-06-06

### Added

- `SessionOptions` has `autoStartAfterInit`, `autoGoToNextActivity`, and `autoEndAfterLastActivity` to automatically handle game and session lifecycle.
- `Session` can set handler for session events using `onInitialize`, `onStart()`, `onCancel()`, and `onEnd()` and all activity data events using `onActivityData()`.
- `Activity` can set handler for activity events using `onStart()`, `onCancel()`, `onEnd()`, and `onData()`.
- Check for session initialization before starting session.

### Changed

- Adding another callback for the same event on an entity no longer replaces the existing callback by default; `CallbackOptions` specifies this behavior.
- `Session.init()` is now `Session.initialize()`. Calling `Session.init()` will generate warning.
- `Activity.init()` is now `Activity.initialize()`. Calling `Session.init()` will generate warning.
- Updated dependencies.

## `@m2c2kit/addons` [0.3.6] - 2023-06-06

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.8] - 2023-06-06

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.4] - 2023-06-06

### Changed

- Updated templates.
- Updated dependencies.

## `@m2c2kit/embedding` [1.0.3] - 2023-06-06

### Added

- `Embedding.initialize()` configures the m2c2kit session to be hosted.

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.7] - 2023-06-06

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.6] - 2023-06-06

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.6] - 2023-06-06

### Changed

- Updated dependencies.

## `@m2c2kit/schema-util` [0.1.1] - 2023-06-06

### Added

- JSON output.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.7] - 2023-06-06

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.7] - 2023-06-06

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.7] - 2023-06-06

### Fixed

- Bug in shape positioning that was introduced when grid allowed children to be positioned.

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.7] - 2023-06-06

### Fixed

- Bug with event handler added multiple times.

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.5] - 2023-06-06

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.7] - 2023-06-06

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.6] - 2023-06-06

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.3] - 2023-05-30

### Changed

- Updated templates.

## `@m2c2kit/build-helpers` [0.3.6] - 2023-05-30

### Fixed

- Asset hashing.

### Added

- Tests.

### Changed

- Use esbuild.
- Updated dependencies.

## `@m2c2kit/schematics` [0.1.2] - 2023-05-25

### Fixed

- Generated README missing schematics version.
- `launch.json` not copied.

## `@m2c2kit/embedding` [1.0.2] - 2023-05-25

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.7] - 2023-05-24

### Changed

- Using Angular Schematics as underlying engine.
- Updated dependencies.

## `@m2c2kit/core` [0.3.8] - 2023-05-24

### Added

### Changed

- Updated dependencies.

## `@m2c2kit/schematics` [0.1.1] - 2023-05-24

### Added

- Made to work with `@m2c2kit/cli`

### Changed

- Updated dependencies.

## `@m2c2kit/embedding` [1.0.1] - 2023-05-24

### Changed

- Updated dependencies.

## `@m2c2kit/addons` [0.3.5] - 2023-05-24

### Fixed

- In Grid, grid children position is now respected.

### Added

- `VirtualKeyboardEvent` has `keyTapMetadata` property.

### Changed

- `KeyConfiguration` takes `keyIconShapeOptions` instead of `keyIconShape`.
- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.6] - 2023-05-24

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.6] - 2023-05-24

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.6] - 2023-05-24

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.6] - 2023-05-24

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.6] - 2023-05-24

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.5] - 2023-05-24

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.5] - 2023-05-24

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.5] - 2023-05-24

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.5] - 2023-05-24

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.6] - 2023-05-17

### Changed

- Updated dependencies.
- Updated templates.

## `@m2c2kit/core` [0.3.7] - 2023-05-17

### Added

- `addTrialSchema` adds Custom trial schema.
- `addStaticTrialData` adds static (shared across all trials) trial data.
- `GameOptions` has property `assetsUrl` to specify location of game assets.
- `SessionOptions` has property `assetsUrl` to specify location of session-wide assets.
- `Label` `fontNames` property allows use of multiple fonts.

### Changed

- `GameOptions` `fontUrls` property is now fonts with new different structure.
- Updated dependencies.

## `@m2c2kit/schematics` [0.1.0] - 2023-05-17

### Added

- This is a new package to help with templating and modifying code.

## `@m2c2kit/embedding` [1.0.0] - 2023-05-17

### Added

- This is a new package to help with embedding m2c2kit into different types of deployments (e.g., native mobile webview).

## `@m2c2kit/addons` [0.3.4] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.5] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.5] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.5] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.5] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.5] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.4] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.4] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.4] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.4] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.4] - 2023-05-17

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.5] - 2023-04-20

### Changed

- Updated dependencies.
- Updated templates.

## `@m2c2kit/core` [0.3.6] - 2023-04-20

### Changed

- Updated dependencies.

### Fixed

- Fixed bug where image loading may crash on mobile devices.

## `@m2c2kit/addons` [0.3.3] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-cli-starter` [0.8.4] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-grid-memory` [0.8.4] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-symbol-search` [0.8.4] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-dots` [0.8.4] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessment-color-shapes` [0.8.4] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/assessments-demo` [0.8.3] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/build-helpers` [0.3.3] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/db` [0.3.3] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.3] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/survey` [0.3.3] - 2023-04-20

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.4] - 2023-04-19

### Changed

- Updated templates.

### Fixed

- Added `sourcemapExcludeSources: true` to rollup config to prevent debugger from crashing.

## `@m2c2kit/core` [0.3.5] - 2023-04-18

### Added

- Go go to any activity with `Session.goToActivity()`.
- Entities can be dragged; events fired are `Drag`, `DragStart`, `DragEnd`.
- `Activity.additionalParameters` returns parameters that were set.

### Changed

- `Session.start()` is now async.
- `Activity.start()` is now async.
- Updated dependencies.
- Use esbuild.

### Deprecated

- `Session.advanceToNextActivity()` is deprecated; use `Session.goToNextActivity()` instead.

## `@m2c2kit/addons` [0.3.2] - 2023-04-18

### Changed

- Updated dependencies.
- Use esbuild.

## `@m2c2kit/survey` [0.3.2] - 2023-04-18

### Added

- `Survey.additionalParameters` returns parameters that were set.
- Added internationalization for text shown when confirming skipped questions.

### Changed

- `Survey.start()` is now async.
- Updated dependencies.
- Use esbuild.

## `@m2c2kit/assessment-color-dots` [0.8.3] - 2023-04-18

### Added

- Drag/drop dot in placement phase.

### Changed

- Updated dependencies.
- Use esbuild.

## `@m2c2kit/assessment-cli-starter` [0.8.3] - 2023-04-18

### Changed

- Updated dependencies.
- Use esbuild.

## `@m2c2kit/assessment-color-shapes` [0.8.3] - 2023-04-18

### Changed

- Updated dependencies.
- Use esbuild.

## `@m2c2kit/assessment-grid-memory` [0.8.3] - 2023-04-18

### Changed

- Updated dependencies.
- Use esbuild.

## `@m2c2kit/assessment-symbol-search` [0.8.3] - 2023-04-18

### Changed

- Updated dependencies.
- Use esbuild.

## `@m2c2kit/assessments-demo` [0.8.2] - 2023-04-18

### Changed

- Changed code to work with most recent library changes.
- Updated dependencies.
- Use esbuild.

## `@m2c2kit/build-helpers` [0.3.2] - 2023-04-18

### Changed

- Updated dependencies.

## `@m2c2kit/sage-research` [0.3.2] - 2023-04-18

### Changed

- Updated dependencies.

## `@m2c2kit/cli` [0.3.3] - 2023-04-18

### Changed

- Updated templates.
- Updated dependencies.

### Deprecated

- Upload to demo server removed.

## `@m2c2kit/db` [0.3.2] - 2023-04-18

### Changed

- Updated dependencies.

## `@m2c2kit/playground` [0.5.0] - 2023-04-18

### Deprecated

- Entire package is deprecated and removed. Functionality will be moved to docs website.

## `@m2c2kit/core` [0.3.4] - 2023-01-17

### Added

- Get version string from `package.json` file.
- `document_uuid` is an automatic trial schema

### Changed

- Use `canvaskit-wasm` 0.38.0.
- `Game.init()` is now async.

### Fixed

- runDuringTransition option is now being respected.

## `@m2c2kit/addons` [0.3.1] - 2023-01-17

### Added

- Virtual keyboard composite.

## `@m2c2kit/build-helpers` [0.3.1] - 2023-01-17

### Added

- Create manifest of hashed assets.
- Option to create a service worker.

## `@m2c2kit/db` [0.3.1] - 2023-01-17

### Added

- Initial package for storing data locally on device.

## `website` [0.1.0] - 2023-01-17

### Added

- Initial Docusaurus website.

## `@m2c2kit/assessment-color-shapes` [0.8.2] - 2023-01-17

### Fixed

- Made rule so that all shapes cannot appear in one line or diagonal.

## `@m2c2kit/assessment-color-shapes` [0.8.1] - 2022-11-03

### Added

- Initial development of assessment.

## `@m2c2kit/core` [0.3.3] - 2022-11-03

### Added

- Path shapes can be created from SVG string.

### Removed

- Path shapes can no longer be created from points.

## `@m2c2kit/core` [0.3.2] - 2022-10-26

### Added

- Get version string from `package.json` file.

### Fixed

- Tests.

## `@m2c2kit/core` [0.3.1] - 2022-10-25

### Added

- `isAntialiased` property to `ShapeOptions`.
- `logWebGl` property to `GameOptions`.
- More comprehensive shader warmup.

### Changed

- Spinner/loader elements added to DOM and controlled automatically
  - `index.html` and CSS changed to support this.

## `@m2c2kit/cli` [0.3.1] - 2022-10-25

### Changed

- Templates and CSS updated.
