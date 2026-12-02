# Core browser layout checks

| Goal                                                                 | Command from `packages/core`                            |
| -------------------------------------------------------------------- | ------------------------------------------------------- |
| [Run browser regression tests](#browser-tests)                       | `npm run browser-test`                                  |
| [Explore layout fixtures interactively](#layout-gallery)             | `npm run serve-layout`                                  |
| [Check gallery layouts and save captures](#automated-gallery-checks) | `npm run review-layout` with the gallery server running |
| [Run both automated checks in CI or locally](#ci)                    | `npm run check-layout`                                  |

## Setup

Use the repository's Node.js and npm versions. Run `npm ci` from the repository
root, then run the commands below from `packages/core` unless noted otherwise.

Core's development dependencies install Playwright and its matching Chromium
build. On Linux, if Playwright reports missing system libraries, install them
with `npm exec -- playwright install-deps chromium`.

The gallery uses port 3100 and Symbol Search uses port 3102. Set
`LAYOUT_GALLERY_PORT` or `SYMBOL_SEARCH_PORT` to override the corresponding
port.

## Browser tests

`npm run browser-test` builds the required workspace packages and type-checks
the gallery. Playwright starts the gallery and Symbol Search servers. The
specs use gallery fixtures to exercise layout in Chromium with the real
Session, CanvasKit, fonts, and pointer input. They also exercise the short and
long instructions in Symbol Search's browser runner.

To run a subset while working on a change, pass a spec filename or a Playwright
filter.

```sh
npm run browser-test -- label-baselines
```

Test screenshots and attachments are saved in `build/layout-test-results`.

## Layout gallery

Run `npm run serve-layout` and open the [layout gallery](http://localhost:3100/).

Choose a fixture to see its purpose and controls. Each fixture has a shareable
`?case=` URL. [Cross-parent cousin alignment](http://localhost:3100/?case=cross-parent-cousin-alignment).

**Reset fixture** restores its initial state. Green dashed guides mark
independently calculated bounds. The panel reports the viewport and scene
scale, observed node geometry, and the hashes of the built core and gallery
sources. Fixtures marked **Unsupported** show the diagnostic for the
relationship they exercise.

Reload the page after Rolldown rebuilds a changed fixture. Restart
`npm run serve-layout` after editing a workspace dependency such as core.

## Automated gallery checks

Start `npm run serve-layout`, then run `npm run review-layout` in a second
terminal from `packages/core`. If you set `LAYOUT_GALLERY_PORT` for the gallery,
use the same value for the review.

The review uses headless Chromium to capture every fixture's initial state and
scripted interactions. It checks observed geometry, CanvasKit pixels, and font
measurements against independently calculated expectations and exits with an
error if a capture or comparison fails.

For a new regression fixture, add an explicit geometry, pixel or diagnostic
assertion using its descriptive fixture ID. Put the assertion in a Playwright
spec or the review calculations.
[Playwright specs](specs) · [Review calculations](scripts/review-calculations.mjs)

Screenshots, contact sheets, `observed.json`, and `pixel-calculations.json` go
to `build/layout-review`. Set `LAYOUT_REVIEW_DIR` to choose another output
directory. The review uses two pages in one Chromium instance by default. Set
`LAYOUT_REVIEW_PAGES=1` to capture fixtures sequentially.

## CI

After installing dependencies, run the combined check from the repository root.

```sh
npm run check-layout -w @m2c2kit/core
```

Playwright starts both servers, runs the browser suite, then calls
`review-layout` before shutting down the servers. A failure in either check
makes the command fail.

## Profile ordinary scenes

The benchmark runs in headless Chromium with two scenes, one with 8 rectangles
and one with 128. Each scene has horizontal constraints between some rectangles,
one `Label`, and one `TextLine`.

- Each `update` sample measures **milliseconds spent in one frame's update
  step**. The timer covers one call to `Game.update()`, including node updates
  and layout reconciliation, and stops when the call returns. In the game loop,
  drawing happens after this step. Each `geometry` sample measures
  **milliseconds spent in one layout pass** by timing one call to
  `resolveSceneLayout()`.

  For each scene size, the benchmark runs five trials with fixed positions and
  five with the first rectangle's x-coordinate alternating before each call.
  In each trial, it makes 150 warmup calls per operation, then times the next 600
  calls individually. The median and 95th percentile (p95) summarize those
  per-call times for each operation.

- The `--counts` run instruments a temporary copy of the core bundle and counts
  calls during one `Game.update()` after initialization, with a repeating action
  on each rectangle. The counters cover layout compilation, evaluation, and
  resolution, along with eligibility checks, guideline and barrier calls,
  reference and parent lookups, node updates and initialization, action
  evaluations and callbacks, and text measurement work such as paragraph builds
  and glyph width reads.

Both modes report the layout graph's node, task, and dependency counts and how
many tasks were evaluated, including counts for tasks with guideline or barrier
dependencies.

From `packages/core`, run `npm run build-layout` to prepare the default core
bundle at `dist/index.js`. The first argument to the script is a label you
choose. The script writes `build/layout-performance/<label>.json` and replaces
that file if you reuse the label.

```sh
# Record timings in current.json
node src/__tests__/browser/scripts/benchmark-helpers.mjs current
# Record call counts in current-counts.json
node src/__tests__/browser/scripts/benchmark-helpers.mjs current-counts --counts
```

Pass an optional core bundle path immediately after the label to profile a
different build. Add `--counts` after the label and any bundle path to select
call counting. With no arguments, the script times the default bundle and uses
`current` as the label.

Run timed comparisons separately from the browser tests.
