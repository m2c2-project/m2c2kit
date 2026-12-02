// Gallery scenes for first-line Label baseline alignment across fonts, sizes, and scales.
// They cover edits, replay, pending fonts, and relationships that cannot supply a baseline.
import {
  Composite,
  EventStoreMode,
  Label,
  Scene,
  Shape,
  TextLine,
  WebColors,
} from "@m2c2kit/core";
import { Physics, PhysicsBody } from "@m2c2kit/physics";
import type { LayoutFixture } from "./layout-gallery";

const fixture = (
  id: string,
  title: string,
  notes: string,
  create: LayoutFixture["create"],
  rejected = false,
): LayoutFixture => ({
  id,
  title,
  notes,
  create,
  state: rejected ? "Unsupported" : "Baseline",
});
function labels() {
  const s = new Scene({
    name: "baseline-live",
    backgroundColor: WebColors.White,
  });
  const target = new Label({
    name: "baseline-target",
    text: "Baseline",
    fontName: "Roboto",
    fontSize: 20,
    preferredMaxLayoutWidth: 100,
    anchorPoint: { x: 0, y: 0 },
    position: { x: 20, y: 200 },
  });
  const focal = new Label({
    name: "baseline-focal",
    text: "Multiple lines of text",
    fontName: "Roboto",
    fontSize: 40,
    preferredMaxLayoutWidth: 120,
    anchorPoint: { x: 0, y: 0 },
    position: { x: 135, y: 0 },
    fontColor: WebColors.RoyalBlue,
    isUserInteractionEnabled: true,
    layout: { constraints: { baselineToBaselineOf: target } },
  });
  s.addChild(target);
  s.addChild(focal);
  return { s, target, focal };
}
class PrivateContainer extends Composite {
  readonly compositeType = "BaselinePrivateContainer";
  override initialize() {
    this.needsInitialization = false;
  }
  override warmup() {}
  override duplicate(): PrivateContainer {
    throw Error("unused");
  }
}
const noBaseline =
  (kind: "empty" | "formatting" | "zero"): LayoutFixture["create"] =>
  () => {
    const { s, target } = labels();
    if (kind === "zero")
      target.layout = {
        width: 0,
        constraints: { startToStartOf: s, endToStartOf: s },
      };
    else target.text = kind === "empty" ? "" : "<b><i></i></b>";
    return { scenes: [s] };
  };
export const labelBaselineFixtures: LayoutFixture[] = [
  fixture(
    "baseline-mixed-fonts",
    "Different fonts and sizes share their first baseline",
    "Roboto 20, multiline Roboto 40 and Noto Sans JP 28 align their actual first-line baselines. The green line is independently measured Y=218.1171875 for the initial target. Font/wrapping edits and replay preserve alignment; the guide retains initial inputs. No Label baseline option or getter is needed.",
    (onHit, game) => {
      game.eventStore.record();
      game.eventStore.clearEvents();
      const { s, target, focal } = labels();
      focal.onTapDown(onHit);
      const other = new Label({
        name: "baseline-other",
        text: "Different font",
        fontName: "Noto Sans JP",
        fontSize: 28,
        preferredMaxLayoutWidth: 110,
        anchorPoint: { x: 0, y: 0 },
        position: { x: 275, y: 0 },
        layout: { constraints: { baselineToBaselineOf: target.name } },
      });
      s.addChild(other);
      let previous: Scene | undefined;
      return {
        scenes: [s],
        guides: [{ x: 15, y: 218.1171875, width: 370, height: 0 }],
        actions: [
          {
            label: "Increase target font",
            run: () => {
              target.fontSize = 40;
            },
          },
          {
            label: "Change multiline wrapping",
            run: () => {
              focal.fontSize = 28;
              focal.preferredMaxLayoutWidth = 90;
              focal.text =
                "Different wrapping with the same first-line alignment.";
            },
          },
          {
            label: "Replay baseline edits",
            run: () => {
              const ids = new Set([s, ...s.descendants].map((n) => n.uuid));
              const events = JSON.parse(
                JSON.stringify(game.eventStore.getEvents()),
              ).filter((e: { type: string; target: string; uuid?: string }) =>
                e.type === "NodeNew"
                  ? ids.has(e.target)
                  : [
                      "NodeAddChild",
                      "NodeRemoveChild",
                      "NodePropertyChange",
                    ].includes(e.type) &&
                    typeof e.uuid === "string" &&
                    ids.has(e.uuid),
              );
              game.eventStore.mode = EventStoreMode.Replay;
              if (previous) {
                game.removeScene(previous);
                previous.dispose();
              }
              game.materializedNodes.length = 0;
              game.eventMaterializer.materialize(events);
              previous = game.scenes[game.scenes.length - 1];
              previous.name = "baseline-replay";
              game.eventStore.mode = EventStoreMode.Disabled;
              game.presentScene(previous);
            },
          },
        ],
      };
    },
  ),
  fixture(
    "baseline-scaled-parents",
    "Cross-parent baselines with anchors and independent scales",
    "The target's parent scale is 1.5, target scale .5 and Y anchor .25. The follower's parent scale is .5, follower scale 2 and Y anchor .75. The initial green line is Y=239.275390625, independent of either box center. Moving/scaling the target parent moves the follower's first baseline; guides retain initial inputs.",
    () => {
      const { s, target, focal } = labels();
      const left = new Shape({
        name: "left-parent",
        rect: { width: 100, height: 100 },
        fillColor: WebColors.White,
        position: { x: 70, y: 200 },
        scale: 1.5,
      });
      const right = new Shape({
        name: "right-parent",
        rect: { width: 100, height: 100 },
        fillColor: WebColors.White,
        position: { x: 250, y: 100 },
        scale: 0.5,
      });
      s.addChild(left);
      s.addChild(right);
      s.removeChild(target);
      s.removeChild(focal);
      left.addChild(target);
      right.addChild(focal);
      target.position = { x: 10, y: 20 };
      target.scale = 0.5;
      target.anchorPoint.y = 0.25;
      focal.position.x = 20;
      focal.scale = 2;
      focal.anchorPoint.y = 0.75;
      return {
        scenes: [s],
        guides: [{ x: 20, y: 239.275390625, width: 360, height: 0 }],
        actions: [
          {
            label: "Move and scale target parent",
            run: () => {
              left.position.y = 260;
              left.scale = 1.25;
            },
          },
        ],
      };
    },
  ),
  fixture(
    "baseline-pending-font",
    "Baseline placement waits for font measurement",
    "Hold the real target font: target and blue follower pixels disappear and the follower cannot be tapped. Independent gray content remains. Release restores current baseline placement and hit bounds automatically.",
    (onHit, game) => {
      const { s, target, focal } = labels();
      focal.onTapDown(onHit);
      s.addChild(
        new Shape({
          name: "independent",
          rect: { width: 80, height: 30 },
          position: { x: 200, y: 500 },
          fillColor: WebColors.LightGray,
        }),
      );
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const load = game.fontManager.prepareDeferredFont.bind(game.fontManager);
      game.fontManager.prepareDeferredFont = async (font) => {
        font.status = "Loading";
        await gate;
        await load(font);
      };
      return {
        scenes: [s],
        guides: [{ x: 15, y: 218.1171875, width: 370, height: 0 }],
        actions: [
          {
            label: "Hold target font",
            run: () => {
              target.fontName = "Deferred Roboto";
            },
          },
          { label: "Release target font", run: release },
        ],
      };
    },
  ),
  ...(
    [
      [
        "baseline-empty-label",
        "empty",
        "An empty Label has no first line to align.",
      ],
      [
        "baseline-formatting-only-label",
        "formatting",
        "A Label containing only formatting has no first line to align.",
      ],
      [
        "baseline-zero-width-label",
        "zero",
        "A zero wrapping interval leaves the Label without a paragraph or baseline.",
      ],
    ] as const
  ).map(([id, kind, notes]) =>
    fixture(
      id,
      `No first-line baseline: ${kind}`,
      `${notes} The baseline constraint reports the missing first-line metric.`,
      noBaseline(kind),
      true,
    ),
  ),
  fixture(
    "baseline-private-target",
    "Baseline cannot expose private composite content",
    "The target Label is private to its composite. The external baseline relationship fails through ordinary eligibility validation.",
    () => {
      const { s, target } = labels(),
        c = new PrivateContainer({ name: "private-owner" });
      s.addChild(c);
      s.removeChild(target);
      c.addChild(target);
      return { scenes: [s] };
    },
    true,
  ),
  fixture(
    "baseline-physics-target",
    "Baseline cannot follow a physics Label",
    "A static physics body on the target is rejected with simulation disabled before baseline publication.",
    () => {
      const { s, target } = labels(),
        physics = new Physics();
      (physics as Physics & { disabled: boolean }).disabled = true;
      target.physicsBody = new PhysicsBody({
        rect: { width: 80, height: 24 },
        isDynamic: false,
      });
      return { scenes: [s], plugins: [physics] };
    },
    true,
  ),
  fixture(
    "baseline-draggable-focal",
    "Draggable Labels cannot own baseline placement",
    "Built-in dragging owns both authored coordinates and cannot be combined with a positional baseline constraint.",
    () => {
      const { s, focal } = labels();
      focal.draggable = true;
      return { scenes: [s] };
    },
    true,
  ),
  fixture(
    "baseline-conflicting-constraints",
    "Baseline and top/bottom positioning conflict",
    "A baseline relationship combined with topToTopOf on the same focal Label is rejected with both relationship keys.",
    () => {
      const { s, focal } = labels();
      if (!focal.layout.constraints) throw new Error("Missing constraints");
      focal.layout.constraints.topToTopOf = s;
      return { scenes: [s] };
    },
    true,
  ),
  fixture(
    "baseline-textline-target",
    "TextLine is outside baseline support",
    "A Label tries to align its first-line baseline to a TextLine. The target provides glyph advances and cannot supply the required paragraph baseline.",
    () => {
      const { s, focal } = labels();
      const t = new TextLine({
        name: "line",
        text: "TextLine",
        fontName: "Roboto",
      });
      s.addChild(t);
      if (!focal.layout.constraints) throw new Error("Missing constraints");
      focal.layout.constraints.baselineToBaselineOf = t;
      return { scenes: [s] };
    },
    true,
  ),
  fixture(
    "baseline-cycle",
    "Baseline cycles reject before geometry publication",
    "Two Labels reciprocally follow each other's baseline, creating a genuine vertical dependency cycle.",
    () => {
      const { s, target, focal } = labels();
      target.layout = { constraints: { baselineToBaselineOf: focal } };
      return { scenes: [s] };
    },
    true,
  ),
  fixture(
    "baseline-duplication-rejected",
    "Baseline-constrained subtrees cannot be duplicated",
    "The narrow duplication contract rejects a subtree containing baselineToBaselineOf before creating copies.",
    () => {
      const { s } = labels();
      s.duplicate();
      return { scenes: [s] };
    },
    true,
  ),
];
