# Relative Layout Usage and Architecture

## Usage

Set `layout.constraints` on a follower at construction or during the game.
Attach the follower and its targets to the same scene before the first pass
that evaluates the relationship. An ordinary node uses `position` relative to
its parent on unconstrained axes. Constraints own the other axes, so move
actions affect placement on unconstrained axes. Removing the last relationship
on an axis restores parent-relative placement on the next valid pass.

The examples use a `scene` added to an initialized Game. Read
`absolutePosition` after layout to get the resolved coordinates.

```ts
import { Shape } from "@m2c2kit/core";

const panel = new Shape({
  name: "panel",
  rect: { width: 160, height: 80 },
  position: { x: 100, y: 200 },
});
const badge = new Shape({
  rect: { width: 20, height: 10 },
  position: { x: 0, y: 40 },
  layout: { marginStart: 8, constraints: { startToEndOf: panel } },
});
scene.addChild(panel);
scene.addChild(badge);
// After layout in a unit-scale scene at the origin, badge.absolutePosition
// is { x: 198, y: 40 }. badge.position is still { x: 0, y: 40 }.
```

Eligible references can cross ordinary containers, including cousins and
ancestors. A descendant target works only when the actual geometry dependencies
are acyclic. Use objects or UUIDs across parents. Strings resolve by UUID first,
then an unambiguous parent/sibling name, then an unambiguous scene-wide name.
A scene root participates in positional constraints as a target only. Nodes
added with `game.addFreeNode()` share a separate layout scope from the presented
scene. Duplicate names in separate containers are allowed. Ambiguous references
throw with the candidate identities. Detached and cross-scene targets also
throw.

```ts
// leftPanel and rightPanel are ordinary containers in this scene.
scene.removeChild(panel);
scene.removeChild(badge);
leftPanel.addChild(panel);
rightPanel.addChild(badge);
badge.layout = { constraints: { startToEndOf: panel } };
// Cousin bounds align in scene coordinates despite different parent positions/scales.
```

Constraints describe **unrotated rectangles** using each drawable's anchor and
absolute scale. Scenes use a top-left origin, and non-drawable containers use
centered anchors. Participating nodes and their transform ancestors require
positive, finite scales. Rotation still affects rendering. Alignment of visible
rotated edges and flipped or negative-scale layout are unsupported.

Set `marginStart`, `marginEnd`, `marginTop` and `marginBottom` on `layout`.
Margins default to `0` and accept finite numbers, including negative values,
in the follower's parent units. Start/end mean physical left/right. Set
`horizontalBias` and `verticalBias` in `layout.constraints` to position a node
with opposing edges. Both default to `0.5`. Bias runs from start/top (0) to
end/bottom (1) and positions the node at its existing size, including during
overflow. Multiple relationships on one focal edge, unknown keys and biases
outside the finite range `[0, 1]` throw. [Constraint keys](src/Constraints.ts)

### Text and helpers

A Label with `preferredMaxLayoutWidth` omitted wraps at the logical canvas
width. A finite positive value sets a wrapping maximum in local units and lets
the paragraph shrink to its content. `preferredMaxLayoutWidth: 0` uses the
exact parent width after horizontal margins and scale conversion. It works
with or without horizontal constraints.

`layout.width: Dimensions.MatchConstraint` (0) takes precedence. It requires
both horizontal edges and uses the exact interval between their targets after
margins and scale conversion. The paragraph reflows as that interval changes,
preserving font size and glyph proportions. A zero available width produces
zero geometry with no drawable or hit area. A negative available width throws.

Configure a font named `Roboto` in `GameOptions.fonts` to run this example.

```ts
import { Dimensions, Label } from "@m2c2kit/core";

const body = new Label({
  text: "This paragraph wraps between the scene's horizontal margins.",
  fontName: "Roboto",
  layout: {
    width: Dimensions.MatchConstraint,
    marginStart: 16,
    marginEnd: 16,
    marginTop: 16,
    constraints: {
      startToStartOf: scene,
      endToEndOf: scene,
      topToTopOf: scene,
    },
  },
});
scene.addChild(body);
```

Only Label supports `layout.width: 0`. Any other defined `layout.width` and
every defined `layout.height` throw. Shapes, Sprites, composites, generic
containers and Scenes use their normal authored or viewport dimensions.
General stretching, image fit/crop, parent wrap-content feedback and composite
reflow on resize are unsupported.

TextLine without an authored `width` measures localized glyph advances,
including spaces. Read `size.width` for the resulting width. Assigning
`size.width` selects an explicit width, as does setting `width` to a finite
nonnegative value. Explicit widths set layout and hit bounds without wrapping
or clipping the text. A width of zero can still draw glyphs and provides no
hit area. Set `width = undefined` to restore automatic measurement. Horizontal
anchors apply to both glyph placement and pointer bounds.

A Label may use `baselineToBaselineOf` another Label to align actual first-line
alphabetic baselines across scales and parents. Top/bottom constraints conflict
with baseline alignment on the follower. The target can still use its own
top/bottom constraints. Ready empty or formatting-only paragraphs and zero
wrapping intervals have no usable first-line baseline and throw when used for
baseline alignment, even if the other endpoint is waiting for its font.
TextLine baseline alignment is unsupported.

`Guideline` supplies a vertical or horizontal line within its parent's bounds.
Choose exactly one `placement` mode. `begin` and `end` take finite nonnegative
offsets in parent units, and `percent` accepts a number from `0` to `1`.

```ts
import { Guideline } from "@m2c2kit/core";

const midline = new Guideline({
  orientation: "vertical",
  placement: { percent: 0.5 },
});
scene.addChild(midline);
badge.layout = { constraints: { startToStartOf: midline } };
```

`Barrier` supplies the minimum start/top edge or maximum end/bottom edge of
its members. Set `references` to a nonempty list of eligible nodes, names or
UUIDs. Hidden members still contribute. The signed `offset` uses the barrier
parent's units. A positive offset moves the barrier right or down.

```ts
import { Barrier } from "@m2c2kit/core";

const panelEdge = new Barrier({
  edge: "end",
  references: [panel],
  offset: 8,
});
scene.addChild(panelEdge);
badge.layout = { constraints: { startToEndOf: panelEdge } };
```

Both helpers are non-drawing, non-interactive targets with the same cycle,
privacy, physics and readiness rules. See the
[gallery fixtures](src/__tests__/browser/README.md#layout-gallery).

### Lifecycle, readiness and eligibility

A Game frame runs `beforeUpdate` plugins, then initialization, actions and
reverse-insertion child traversal for each active scene and the free-node
scene. Each scene runs an initial geometry pass after its traversal.
`afterUpdate` plugins can read that result. Final reconciliation validates
and resolves geometry again before drawing. The frame traverses node
lifecycle once.

Position and constraint edits with ready inputs can reach drawing and hit
testing in the same frame. Late text, font or paint edits that need preparation
can wait until the next lifecycle traversal. In a descendant's `update()`,
code after `super.update()` runs before scene layout. A `Scene` subclass can
read the initial layout result after `super.update()`. Children added after
a parent's traversal snapshot wait until the next lifecycle traversal.

Geometry is evaluated in temporary storage and published only after successful
validation and evaluation. Invalid references and dependency cycles throw on
the layout pass, including when resources are pending. Actions and simulation
already executed still take effect. Reciprocal chains, simultaneous constraint
solving and automatic pagination or scrolling are unsupported.

Unknown required geometry propagates pending state to dependents. Pending
nodes skip drawing and hit testing while initialization, asset loading and
actions continue. Independent content stays ready. Reliable declared Sprite
bounds can position a follower before image pixels load. Font-dependent Label
measurements and nonempty automatic TextLine widths wait for the current font.
An explicit TextLine width or a prepared empty draw string can supply horizontal
geometry while the TextLine's font loads. A ready size can be zero.

Later input changes suppress stale geometry. When required inputs are ready,
the next pass restores layout eligibility. Normal visibility rules apply, and
pointer hits also require `isUserInteractionEnabled`. Load failures produce
errors.

External constraints may target a composite's outer geometry. Its descendants,
including user-supplied Grid content, are private to its internal layout.
Draggable nodes may be targets. Built-in dragging writes both axes, so a
draggable node cannot own any positional relationship. A constrained Slider
may still contain its own unconstrained draggable thumb.

```ts
const target = new Shape({
  rect: { width: 40, height: 40 },
  draggable: true,
  isUserInteractionEnabled: true,
});
scene.addChild(target);
badge.layout = { constraints: { startToEndOf: target } }; // Legal follower.
// The following edits would throw on the next layout pass.
// target.layout = { constraints: { topToTopOf: scene } }; // Draggable focal node.
// badge.layout = { constraints: { startToEndOf: button.children[0] } };
// The Button's descendant is private.
```

Core has **no dependency on physics**. Plugins may implement the optional
synchronous `validateLayout(context)` hook to inspect live scene nodes, resolved
relationships and effective sizing requests. Read a node's parent for the pass
with `context.parents.get(node)`. The hook runs before each geometry publication,
even for disabled plugins. Return `undefined` on success or throw `M2Error` to
reject the pass. Treat the nodes and geometry as read-only during validation.
Run simulation in the update callbacks.

The physics plugin rejects bodies as positional focal nodes/targets, endpoints
under a physics ancestor, and constraint-positioned ancestors containing bodies.
Physics also rejects a Label's `layout.width: 0` and
`preferredMaxLayoutWidth: 0` modes and automatic TextLine width on a body or
any of its ancestors. Normal viewport sizing remains supported. Collider
synchronization and layout/physics feedback are unsupported.

```ts
// With Physics registered, ball has a physicsBody and hud is an independent branch.
scene.addChild(ball);
scene.addChild(hud);
hud.layout = { constraints: { topToTopOf: scene } }; // Legal, even with ball in scene.
// The following edits would throw on the next layout pass.
// hud.layout = { constraints: { topToBottomOf: ball } }; // Physics target.
// ball.layout = { constraints: { topToTopOf: scene } }; // Physics focal node.
```

Layout replacement and nested edits are observed/coalesced at geometry boundaries
for recording and replay. Derived geometry emits no authored position or size
events. Object, name and UUID relationships survive recording. Use recordings
captured with the current layout engine for replay.

Supported copies get fresh UUIDs and independent layout options, preserving
TextLine's authored width mode. `duplicate()` rejects any subtree containing
a positional `layout.constraints` relationship or a Barrier, including in
generated composite content. A Guideline can be copied if the subtree
otherwise qualifies. Reference remapping is deferred.

RTL mirroring and responsive Instructions composition are deferred.
Instructions positions the title and navigation independently of the body
content, so long translations or large images can overlap those regions or
extend offscreen.

From `packages/core`, run `npm run browser-test` for the Playwright suite or
`npm run serve-layout` to explore the gallery. Setup and inspection commands
are in the [browser tests README](src/__tests__/browser/README.md).

## Architecture

### Design Philosophy & Mental Model

The scene tree owns nodes and defines lifecycle, transform inheritance, draw
order and input traversal. A scene-wide dependency graph orders geometry
calculations. Its vertices are individual tasks, so one node can follow a
second on X while the second follows the first on Y. Constraints can cross
ordinary containers while each branch keeps its usual traversal order. The
graph must be acyclic.

The edge vocabulary, margins, opposing-edge bias, guidelines and barriers follow
Android's ConstraintLayout idioms. Android's `View.measure()` and `View.layout()`
separate the work of finding a size and assigning bounds. A parent supplies
a `MeasureSpec` for each axis and places its children in a separate tree
traversal. m2c2kit schedules measurement and placement in dependency order
within a single scene pass. A target's resolved edges can set a Label's wrap
width, and the resulting paragraph height can place a third node. This lets a
game combine parent-relative positioning and relative layout in the same tree.
[Android drawing lifecycle](https://developer.android.com/guide/topics/ui/how-android-draws)

Layout uses a shared, unrotated coordinate space with X increasing rightward and
Y increasing downward. `position` is authored in parent units. On an
unconstrained child axis, the resolved coordinate is the parent's absolute
coordinate plus the local position multiplied by the parent's absolute scale.
The root uses its own scale for its authored position. `absoluteScale` is the
product of the node's scale and its ancestors' scales. Scene initialization
uses the Game's logical canvas dimensions and `m2c2Globals.rootScale`. Device
pixel density is handled at the CanvasKit measurement and drawing boundaries.
Rotation stays in the drawing and input paths.

For a resolved anchor coordinate `p`, an anchor fraction `a` and a local size
`d`, the extent `e` is `d * absoluteScale` and the edges are `p - a * e` and
`p + (1 - a) * e`. `layoutAnchor()` uses the drawable's `anchorPoint`, with
a top-left Scene layout anchor and a centered non-drawable anchor. A positional
relationship converts the focal edge into an absolute anchor candidate using the
target's extent, the focal extent and the margin scaled by the focal parent's
absolute scale. Start/end are physical left/right. A positive margin adds
to a start or top edge and subtracts from an end or bottom edge. Actions
continue to write authored `position` in parent coordinates.
[LayoutGeometry.ts](src/LayoutGeometry.ts)

### Core Components & Layout Lifecycle

```text
Game frame
  -> beforeUpdate plugins
  -> SceneManager.updateScenes()
       each active scene and the free-node scene
       Scene.update() -> node lifecycle -> resolveSceneLayout()
  -> afterUpdate plugins
  -> SceneManager.reconcileLayout() -> resolveSceneLayout() for each scene
  -> draw

resolveSceneLayout()
  -> observe authored edits and read current size inputs
  -> compileLayout() -> snapshot, resolve, validate, order tasks
  -> evaluateLayout() -> stage results, then publish
  -> clear ineligible pointer state
```

`M2Node.update()` handles initialization, inherited opacity and actions. It
snapshots a parent's children after that parent's own work, then visits them in
reverse insertion order. `NodeLifecycle.ts` shares a visited set across active
scenes and the free-node scene, so a reparented node receives at most one
lifecycle update in that traversal. A child added after its parent's snapshot
waits for lifecycle, while the geometry pass reads the current attached tree.
A descendant's `update()` code after `super.update()` still runs before layout.
`afterUpdate` plugins can inspect the initial publication. The final pass
validates and recomputes geometry using their edits. Drawing uses that final
publication. Each scene has its own pass and reference scope.
[M2Node.ts](src/M2Node.ts) · [SceneManager.ts](src/SceneManager.ts)

`resolveSceneLayout()` observes `layout` edits and collects size inputs through
`LayoutReadiness.ts`. `compileLayout()` snapshots attached nodes and parent
links, checks identity and attachment consistency, and uses `LayoutResolver`
to validate authored inputs and resolve references into
`ResolvedLayoutConstraint` records. Those records identify the focal node,
target, axis and edges. The same endpoints drive task construction, core
eligibility checks and the plugin validation context. Effective sizing
requests and implicit helper relationships also enter validation.
[SceneLayout.ts](src/SceneLayout.ts) · [LayoutResolver.ts](src/LayoutResolver.ts)

`LayoutProgram` contains tasks keyed by node UUID and kind. Each node has
`scale`, `width`, `height`, `x` and `y` tasks. Labels add `wrapWidth` and
`paragraph`, and helpers supply their own dimensions and positions. Each
task names its prerequisites and their reasons. `orderLayoutTasks()` uses
stable Kahn ordering and counts each distinct prerequisite once per dependent.
If the sort cannot complete, an iterative walk reports a closed cycle with
node identities, task kinds and dependency reasons, excluding dependents
blocked by the cycle. This check runs before evaluation, including on passes
with pending inputs.
[LayoutTask.ts](src/LayoutTask.ts) · [LayoutTaskGraph.ts](src/LayoutTaskGraph.ts)

`evaluateLayout()` calculates into temporary storage. A pending prerequisite
defers its dependents, and independent tasks can still finish. The evaluator
publishes ready and pending `LayoutValue` markers together after all tasks
succeed. `getLayoutGeometry()` reads the five published statuses and values
from a weak map keyed by node. Ready positions and scales are written directly
to `absolutePosition` and `absoluteScale`. Text and helper dimensions use their
own publication paths. If validation or evaluation throws, the last successful
publication for that scene survives, which can be the initial pass of the
same frame. The evaluator discards staged measurements on failure. Earlier
lifecycle and simulation side effects persist.
[LayoutEngine.ts](src/LayoutEngine.ts) · [LayoutMeasurement.ts](src/LayoutMeasurement.ts)

`needsInitialization` schedules resource or node preparation. Text, font and
paint changes can set it locally. Locale changes invalidate text and refresh
localized images, image completion schedules affected Sprites, and viewport
changes schedule the scene trees. The default size provider reports pending
while initialization is due. `registerLayoutReadiness()` lets a node supply known
bounds during that wait and check its resources separately. An edit requiring
new preparation can leave geometry pending until the next lifecycle traversal.
Every pass rebuilds its reference indexes and task graph from live inputs, so
names, attachment, positions and constraints take effect at the next geometry
boundary. Pending results propagate along task dependencies. Layout snapshot
equality controls event emission only.
[LayoutReadiness.ts](src/LayoutReadiness.ts) · [I18n.ts](src/I18n.ts) · [Game.ts](src/Game.ts)

### Key Decisions & Invariants

- **An axis has one source of position.** Removing its last positional
  relationship restores parent-relative placement at the next pass. An
  edge-constrained axis needs its focal and target extents and scales, the
  target coordinate and the focal parent's scale. It can resolve independently
  of the parent's coordinate on that axis. This allows a node to follow a
  descendant whose coordinate is independently constrained. Inheriting the
  follower's coordinate on that axis would close a cycle. Opposing candidates
  keep their edge identity. `start + bias * (end - start)` preserves the meaning
  of bias when overflow reverses the candidates. A lone candidate sets the
  axis directly.
  [LayoutEngine.ts](src/LayoutEngine.ts) · [LayoutGeometry.ts](src/LayoutGeometry.ts)
- **Reference resolution and eligibility use the same attached identities.**
  The resolver includes the root and indexes UUIDs and names for the pass.
  Local name lookup skips the focal node. A matching parent and a distinct
  matching sibling remain ambiguous. Scene-wide lookup can still find a
  self-reference, so an ordinary self-constraint reaches cycle detection.
  The lazily indexed replay registry participates in UUID lookup and can
  supply a name when attached lookup finds none. Its results pass the same
  attachment, scene and object identity checks. `validateLayoutEligibility()`
  checks every strict composite ancestor of a target. The focal node must be
  that composite or inside it, even for user-supplied or nested content.
  Draggable targets can supply geometry. A draggable focal node is rejected
  because dragging writes both authored axes.
  [LayoutResolver.ts](src/LayoutResolver.ts) · [LayoutEligibility.ts](src/LayoutEligibility.ts)
- **Readiness belongs to each value.** A ready zero can position a follower.
  Old numeric fields may survive while a task is pending, so layout consumers
  use the published statuses. `isLayoutDrawable()` requires all five values
  to be ready, along with the node's own preparation and resources.
  Hit testing adds its own eligibility checks. Authored visibility is separate.
  A drawable parent waiting for pixels can still have ready children, provided
  their inherited coordinates and other inputs are known. A missing reference,
  invalid value or terminal resource failure throws as an error.
  [LayoutReadiness.ts](src/LayoutReadiness.ts)
- **Input eligibility can change during dispatch.** After publication and
  before pointer dispatch, loss of layout hit eligibility silently clears
  press, drag and hover state. The pre-dispatch sweep reaches nodes whose
  events would otherwise be intercepted by an overlay. Handlers recheck
  eligibility when a callback can invalidate a later bounds check. A recovered
  node starts a new gesture on the next pointer-down.
  [SceneLayout.ts](src/SceneLayout.ts) · [InputManager.ts](src/InputManager.ts)
- **Shape bounds can stay ready during a paint rebuild.** A rectangle reports
  current `size`, and a circle with a defined radius reports its live diameter
  even while initialization is due. Circle drawing and hit testing use the
  same anchor-adjusted box and scaled radius. A zero-radius circle supplies a
  point to layout and loses hit eligibility. Local pointer coordinate conversion
  also skips a circle that a listener collapses to zero during dispatch.
  Clearing the radius makes the layout provider fall back to stored dimensions
  after initialization. An SVG can reuse measured bounds during a repaint if
  its path still matches the measured string. A replacement waits for
  measurement, and an in-place edit is checked against that string when
  reinitialization is due.
  [Shape.ts](src/Shape.ts) · [M2c2KitHelpers.ts](src/M2c2KitHelpers.ts)
- **Sprite bounds and pixels have distinct lifetimes.** The size provider
  reads live `size` after initialization for the current image record. A new
  record or queued reinitialization uses the selected record's declared
  dimensions. Initialization copies those dimensions back into `size`, including
  after a same-name refresh. Authored hit and constraint bounds can therefore
  differ from the bitmap extent. A locale switch supersedes the previous load.
  `ImageManager` reuses cached bytes only for their source URL and checks the
  current record and load generation before an asynchronous result can publish
  pixels, status or recording data. `BrowserImageDataReady` records the source
  handed to the browser, before CanvasKit decoding finishes. Request, conversion
  and decode errors reach deferred fallback handling, which sets an error status
  when attempts fail.
  [Sprite.ts](src/Sprite.ts) · [ImageManager.ts](src/ImageManager.ts)
- **Rendering applies current opacity when resources become usable.**
  `absoluteAlpha` is the product of the node's and its ancestors' opacities.
  `applyPaintOpacity()` multiplies authored paint alpha by that value at draw
  time. The cache preserves the authored base for each paint and skips
  redundant writes, so a recovered node or replacement paint uses the current
  opacity on its first draw. Label applies the same multiplication to its
  paragraph colors, including background and decoration, during preparation.
  [PaintOpacity.ts](src/PaintOpacity.ts) · [Label.ts](src/Label.ts)
- **Label separates wrap width from paragraph measurement.** Exact wrapping
  gets local width by subtracting scaled margins from the target interval or
  the parent's scaled width, then dividing by the Label's absolute scale.
  `layout.width: 0` takes precedence over `preferredMaxLayoutWidth`. The width
  task can finish before the paragraph task, so an exact-width horizontal
  dependent can resolve while height waits for fonts. In intrinsic mode the
  paragraph wraps at the preferred or canvas maximum and can shrink to its
  longest line. At a positive maximum, empty prepared text shrinks to zero
  width and keeps its line height. An exact zero wrap width yields ready zero
  dimensions and bypasses CanvasKit paragraph layout. Label can reuse a
  published paragraph at the same width and sizing mode until preparation
  invalidates it. A fresh paragraph stays staged until the pass succeeds.
  [LayoutEngine.ts](src/LayoutEngine.ts) · [Label.ts](src/Label.ts)
- **Intrinsic Label insets resolve during positioning.** The compiler uses
  `getIntrinsicLabelInsetProvider()` for intrinsic-width Labels with horizontal
  constraints. The X task passes the pure callback the measured local width and
  adds the returned insets to the authored margins in parent units. Button uses
  this to center overlapping text and image bounds within the same layout pass.
  [LabelMeasurement.ts](src/LabelMeasurement.ts) · [LayoutEngine.ts](src/LayoutEngine.ts)
- **Baseline validation is per measured endpoint.** The paragraph task
  reads `getLineMetricsAt(0)` only for Labels in baseline relationships and
  converts the baseline to local logical units. CanvasKit's
  `getAlphabeticBaseline()` can return a positive value for an empty paragraph,
  so alignment requires the metric of an actual line. Its offset from the
  resolved Y anchor is the difference between the local baseline and the
  anchor's share of local height, multiplied by absolute scale. The focal Y is
  the target Y plus the target offset minus the focal offset. A measured
  endpoint with an absent or nonfinite baseline fails immediately, even while
  its partner is pending. This includes a zero wrapping interval and empty or
  formatting-only paragraphs that have no first line.
  [LayoutEngine.ts](src/LayoutEngine.ts) · [Label.ts](src/Label.ts) ·
  [Baseline browser test](src/__tests__/browser/specs/label-baselines.spec.mjs)
- **TextLine keeps width intent separate from measured bounds.** An explicit
  `width`, including zero, supplies horizontal geometry. A write to
  `size.width` selects explicit mode even when the value equals the last
  measurement. In automatic mode the width task sums CanvasKit glyph advances
  for the prepared localized draw string and divides by the scale used to create
  the font. An unprepared `textForDraw` defers measurement. A prepared empty
  string can supply zero width while the font and height are pending. Text and
  font edits clear preparation, and the readiness check catches late changes
  to the effective localization. An explicit zero-width bound can still draw
  glyphs once resources are ready and has no hit area.
  [TextLine.ts](src/TextLine.ts)
- **Helpers use the ordinary dependency and eligibility rules.** Guidelines
  take their position from the parent's anchored bounds. Barriers reduce
  the relevant member edges in shared coordinates, then add the signed offset
  scaled by the barrier parent's scale. Hidden members still contribute when
  their required geometry is ready. Both helpers have a local scale of one,
  zero thickness and the parent's span on the perpendicular axis. A barrier's
  reduction waits for member inputs on its own axis. The implicit
  helper-to-parent and barrier-to-member relationships enter validation even
  when nothing follows the helper.
  [GuidelineLayout.ts](src/GuidelineLayout.ts) · [BarrierLayout.ts](src/BarrierLayout.ts)
- **Plugins can veto a pass through a read-only context.** `LayoutValidationContext`
  contains frozen lists and records, and exposes ancestry through a frozen
  `parents.get(node)` lookup. The actual node instances are available for
  read-only inspection. `Plugin.validateLayout(context)` runs during compilation,
  including final reconciliation and for disabled plugins. It returns
  `undefined` on success or throws `M2Error` to reject the pass. Game rejects
  every non-`undefined` return, including a Promise. Inherited transform edges
  stay internal to the task graph.
  [Plugin.ts](src/Plugin.ts) · [Game.ts](src/Game.ts)
- **Physics owns body policy and simulation.** The hook lets physics protect
  ownership of simulation transforms and collider sizes while keeping core
  independent of Matter. `Physics.validateLayout()` reads `physicsBody`
  attachment from the live nodes and summarizes body ancestry for that pass.
  Attaching or removing a body takes effect at the next validation. Body
  presence is decisive before Matter initialization and for static or sleeping
  bodies. A body at or above either endpoint, or below the focal node, rejects
  the relationship. A body at or below a layout-owned sizing node rejects the
  request even with an empty relationship list. This covers target-interval
  and parent-width Label wrapping and automatic TextLine width. A scene can
  still supply its edges to a HUD with physics on an independent branch.
  `Physics.afterUpdate()` owns simulation and writes authored position and
  rotation. Reconciliation reads the new position on ordinary axes.
  [Physics.ts](../physics/src/Physics.ts) · [Physics layout tests](../physics/src/__tests__/layout-validation.test.ts)
- **Record authored inputs and resolve them against the live tree.**
  `M2Node.observeLayout()` compares live fields against the last snapshot before
  copying. Node targets compare and record as UUIDs, while authored strings
  keep their value. Construction events keep a detached snapshot, and edits
  since the last observation coalesce. Observation precedes validation so
  malformed JSON constraint values can produce the same error on replay.
  Malformed JSON arrays are copied and compared by content, so retrying the
  same rejected input does not record another edit. `EventMaterializer` copies
  event layouts before assigning them. The normal scene pass resolves
  references after structural events attach the nodes. Measurements and
  absolute coordinates publish without authored events.
  [LayoutSnapshot.ts](src/LayoutSnapshot.ts) · [EventStore.ts](src/EventStore.ts) · [EventMaterializer.ts](src/EventMaterializer.ts)
- **Duplication preserves inputs and assigns new identities.** The subtree
  check includes logical composite children. Any positional constraint or
  reference-bearing Barrier rejects the copy up front. A Guideline can be
  copied and derives geometry from its new parent. Ordinary copies own their
  layout options and anchor coordinates. Text copies preserve localization
  settings and copy the interpolation map, Labels copy their font list, and
  TextLines preserve authored width intent.
  [M2Node.ts](src/M2Node.ts) · [Guideline.ts](src/Guideline.ts) · [TextLine.ts](src/TextLine.ts)

### Supported Scope, Limitations & Future Extensions

The evaluator supports acyclic placement within an attached scene using authored
or intrinsic dimensions, the two exact Label wrapping modes, automatic TextLine
width, Label baselines and the two line helpers. The root Scene provides bounds
as a target and gets its size from the viewport. Root positional constraints,
general dimension overrides, image fit or stretching, composite reflow and
parent wrap-content feedback are outside this contract. Relationship endpoints,
nodes with effective sizing requests, and their transform ancestors require
positive finite local and accumulated scales. Layout of visibly rotated or
flipped edges would require a different transform model.

The task compiler and measurement adapters are internal extension points for
new acyclic geometry. A helper can add tasks and expose its implicit
relationships to validation. A measurement can stage dimensions and resource
replacements through `LayoutMeasurement`. A new sizing mode needs explicit
units, readiness and publication rules, and a decision about what it reports
as a `LayoutSizingRequest`.

Reciprocal chains and other simultaneous constraints need a separate solving
model. Layout-aware duplication needs a contract for remapping references
within and outside the copy. References to regenerated composite content
would need their own identity policy. Collider synchronization and animation
or drag offsets on constrained axes would need explicit ownership rules.

RTL direction and responsive Instructions composition are deferred. An explicit
layout direction setting would default to current LTR behavior. It could
normalize logical edges, margins, bias and helper placement at the resolution
boundary while keeping physical scene coordinates. An opt-in Instructions mode
could use the evaluator from the addon layer to arrange measured content in a
reserved area, report overflow and preserve page navigation. Existing overflow
uses ordinary placement with no automatic shrinking, pagination or scrolling.

Graph reuse would need to distinguish structural changes such as reparenting,
renaming or retargeting from geometry inputs such as motion, measured sizes
and asset readiness. Reused tasks would need to read current inputs, and
eligibility would still be checked at each boundary.
