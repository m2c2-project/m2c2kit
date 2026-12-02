// Gallery scenes for guideline placement, resizing, replay, and pending parent geometry.
// The visible follower makes the position of the invisible guideline observable.
import {
  Composite,
  EventStoreMode,
  Guideline,
  Label,
  Scene,
  Shape,
  WebColors,
} from "@m2c2kit/core";
import { Physics, PhysicsBody } from "@m2c2kit/physics";
import type { LayoutFixture, FixtureContent } from "./layout-gallery";
const scene = (name: string) =>
  new Scene({ name, backgroundColor: WebColors.White });
const box = (name: string) =>
  new Shape({
    name,
    rect: { width: 20, height: 20 },
    fillColor: WebColors.RoyalBlue,
  });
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
const vertical = () =>
  new Guideline({
    name: "vertical-guide",
    orientation: "vertical",
    placement: { percent: 0.25 },
  });
function follow(s: Scene, n: Guideline) {
  const f = box("guide-follower");
  f.position.y = 200;
  f.layout = { constraints: { startToEndOf: n } };
  s.addChild(f);
  return f;
}
class PrivateContainer extends Composite {
  readonly compositeType = "PrivateContainer";
  override initialize() {
    this.needsInitialization = false;
  }
  override warmup() {}
  override duplicate(): PrivateContainer {
    throw Error("unused");
  }
}
export const guidelineFixtures: LayoutFixture[] = [
  fixture(
    "guideline-placement-modes",
    "Guideline placement modes",
    "Blue follower's left edge starts on x=100 (25%). Switch to 75% (x=300), begin 40 or end 40. Green reference lines at 100 and 300 are independently authored; the guideline itself draws nothing.",
    () => {
      const s = scene("guideline-modes"),
        n = vertical();
      s.addChild(n);
      follow(s, n);
      return {
        scenes: [s],
        guides: [
          { x: 100, y: 100, width: 0, height: 300 },
          { x: 300, y: 100, width: 0, height: 300 },
        ],
        actions: [
          {
            label: "Use 75 percent",
            run: () => {
              n.placement = { percent: 0.75 };
            },
          },
          {
            label: "Use begin 40",
            run: () => {
              n.placement = { begin: 40 };
            },
          },
          {
            label: "Use end 40",
            run: () => {
              n.placement = { end: 40 };
            },
          },
        ],
      };
    },
  ),
  fixture(
    "guideline-parent-resize",
    "Nested scaled parent and resizing",
    "Parent is at (60,200), size 120×80, scale 2, anchor (0,0.5). Vertical 25% is x=120; horizontal end 0 is y=280. Blue top-left is (120,280). Resize width to 160 moves its left edge to x=140. Own helper scale remains 1.",
    () => {
      const s = scene("nested-guideline"),
        p = new Shape({
          name: "guide-parent",
          rect: { width: 120, height: 80 },
          position: { x: 60, y: 200 },
          scale: 2,
          anchorPoint: { x: 0, y: 0.5 },
          fillColor: WebColors.LightGray,
        });
      s.addChild(p);
      const v = vertical(),
        h = new Guideline({
          name: "horizontal-guide",
          orientation: "horizontal",
          placement: { end: 0 },
        });
      p.addChild(v);
      p.addChild(h);
      const f = box("nested-follower");
      f.layout = { constraints: { startToEndOf: v, topToBottomOf: h } };
      s.addChild(f);
      return {
        scenes: [s],
        guides: [
          { x: 120, y: 120, width: 0, height: 180 },
          { x: 140, y: 120, width: 0, height: 180 },
          { x: 60, y: 280, width: 320, height: 0 },
        ],
        actions: [
          {
            label: "Resize parent to 160",
            run: () => {
              p.size.width = 160;
            },
          },
        ],
      };
    },
  ),
  fixture(
    "guideline-replay-and-copy",
    "Guideline replay and independent copies",
    "Edit the live guideline to 75%, then replay: follower stays at x=310. The independent copy retains its own begin 40 mode, with blue follower at x=50. The copy was made before adding positional followers.",
    (_hit, game) => {
      game.eventStore.record();
      game.eventStore.clearEvents();
      const live = scene("guideline-live");
      game.addScene(live);
      const n = vertical();
      live.addChild(n);
      const copy = n.duplicate("copy-guide"),
        copiedScene = scene("guideline-copy");
      copiedScene.addChild(copy);
      copy.placement = { begin: 40 };
      follow(copiedScene, copy);
      game.addScene(copiedScene);
      follow(live, n);
      let previous: Scene | undefined;
      const content: FixtureContent = {
        scenes: [live, copiedScene],
        actions: [
          {
            label: "Use 75 percent",
            run: () => {
              n.placement = { percent: 0.75 };
            },
          },
          {
            label: "Replay guideline edits",
            run: () => {
              const ids = new Set(
                [live, ...live.descendants].map((n) => n.uuid),
              );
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
              previous.name = "guideline-replay";
              game.eventStore.mode = EventStoreMode.Disabled;
              game.presentScene(previous);
            },
          },
          {
            label: "Show independent copy",
            run: () => game.presentScene(copiedScene),
          },
        ],
      };
      game.removeScene(live);
      game.removeScene(copiedScene);
      return content;
    },
  ),
  fixture(
    "guideline-pending-parent",
    "Guideline waits for measured parent geometry",
    "The parent is a real Label. Hold its deferred font: the label and blue follower disappear while the parent width is unknown. Release the font: the current parent measurement and follower return automatically.",
    (_hit, game) => {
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
      const s = scene("pending-guideline"),
        parent = new Label({
          name: "measured-parent",
          text: "Measured parent",
          fontName: "Roboto",
          fontSize: 24,
          position: { x: 200, y: 150 },
          preferredMaxLayoutWidth: 250,
        });
      s.addChild(parent);
      const n = vertical();
      parent.addChild(n);
      const f = follow(s, n);
      f.position.y = 400;
      return {
        scenes: [s],
        actions: [
          {
            label: "Hold parent font",
            run: () => {
              parent.fontName = "Deferred Roboto";
            },
          },
          { label: "Release parent font", run: release },
        ],
      };
    },
  ),
  fixture(
    "guideline-private-target",
    "Private composite guidelines remain private",
    "An external follower cannot target a guideline inside a composite. The error identifies the private owner and relationship.",
    () => {
      const s = scene("private-guideline"),
        p = new PrivateContainer({ name: "private-owner" });
      s.addChild(p);
      const n = vertical();
      p.addChild(n);
      follow(s, n);
      return { scenes: [s] };
    },
    true,
  ),
  fixture(
    "guideline-physics-parent",
    "Implicit guideline placement excludes physics ancestors",
    "No follower is needed: the guideline's implicit parent placement is validated. The physics parent is rejected even with simulation disabled.",
    () => {
      const physics = new Physics(),
        s = scene("physics-guideline"),
        p = box("physics-parent");
      (physics as Physics & { disabled: boolean }).disabled = true;
      p.physicsBody = new PhysicsBody({ rect: { width: 20, height: 20 } });
      s.addChild(p);
      p.addChild(vertical());
      return { scenes: [s], plugins: [physics] };
    },
    true,
  ),
  fixture(
    "guideline-parent-cycle",
    "Implicit guideline dependencies diagnose cycles",
    "The parent's X follows its own guideline, which needs the parent's X. This is a genuine cycle with a guideline dependency in the diagnostic.",
    () => {
      const s = scene("cyclic-guideline"),
        p = box("cyclic-parent");
      s.addChild(p);
      const n = vertical();
      p.addChild(n);
      p.layout = { constraints: { startToEndOf: n } };
      return { scenes: [s] };
    },
    true,
  ),
  fixture(
    "guideline-invalid-offset",
    "Negative guideline offsets are rejected",
    "Begin/end offsets must be finite and nonnegative; percent must be within [0,1]. Multiple modes are rejected.",
    () => {
      const s = scene("invalid-guideline");
      s.addChild(
        new Guideline({
          name: "negative-guide",
          orientation: "vertical",
          placement: { begin: -1 },
        }),
      );
      return { scenes: [s] };
    },
    true,
  ),
];
