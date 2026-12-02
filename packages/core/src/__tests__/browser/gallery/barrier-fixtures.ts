// Gallery scenes for barriers driven by measured and scaled member edges.
// A follower shows how updates, offsets, or pending members affect the barrier.
import {
  Barrier,
  Composite,
  EventStoreMode,
  Label,
  Scene,
  Shape,
  WebColors,
} from "@m2c2kit/core";
import { Button } from "@m2c2kit/addons";
import { Physics, PhysicsBody } from "@m2c2kit/physics";
import type { LayoutFixture, FixtureContent } from "./layout-gallery";

const scene = (name: string) =>
  new Scene({ name, backgroundColor: WebColors.White });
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
function paragraphs(
  mode: "live" | "empty" | "pending",
): LayoutFixture["create"] {
  return (onHit, game) => {
    if (mode === "live") {
      game.eventStore.record();
      game.eventStore.clearEvents();
    }
    const s = scene("barrier-live");
    const a = new Label({
      name: "member-a",
      text: "Short first label",
      fontName: "Roboto",
      fontSize: 20,
      preferredMaxLayoutWidth: 120,
      position: { x: 100, y: 230 },
    });
    const b = new Label({
      name: "member-b",
      text: "Second label wraps onto several lines.",
      fontName: "Roboto",
      fontSize: 24,
      preferredMaxLayoutWidth: 140,
      position: { x: 290, y: 300 },
    });
    s.addChild(a);
    s.addChild(b);
    const n = new Barrier({
      name: "barrier",
      edge: "bottom",
      references: [a, b, b],
    });
    s.addChild(n);
    const button = new Button({
      name: "barrier-button",
      text: "Follow",
      fontName: "Roboto",
      fontSize: 18,
      size: { width: 100, height: 40 },
      backgroundColor: WebColors.RoyalBlue,
      isUserInteractionEnabled: true,
      position: { x: 200, y: 0 },
      layout: { constraints: { topToBottomOf: n }, marginTop: 12 },
    });
    button.onTapDown(onHit);
    s.addChild(button);
    const content: FixtureContent = { scenes: [s], actions: [] };
    if (mode === "live") {
      let previous: Scene | undefined;
      content.actions = [
        {
          label: "Lengthen first label",
          run: () => {
            a.text = "First label now wraps into more lines. ".repeat(4);
          },
        },
        {
          label: "Lengthen second label",
          run: () => {
            b.text = "Second label becomes the lowest. ".repeat(6);
          },
        },
        {
          label: "Offset minus 20",
          run: () => {
            n.offset = -20;
          },
        },
        {
          label: "Use first member only",
          run: () => {
            n.references = [a.uuid];
          },
        },
        {
          label: "Use both members",
          run: () => {
            n.references = [a.name, b.uuid, b];
          },
        },
        {
          label: "Replay barrier edits",
          run: () => {
            const ids = new Set([s, ...s.descendants].map((node) => node.uuid));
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
            previous.name = "barrier-replay";
            game.eventStore.mode = EventStoreMode.Disabled;
            game.presentScene(previous);
          },
        },
      ];
    } else if (mode === "empty") {
      content.actions = [
        {
          label: "Empty first label",
          run: () => {
            a.text = "";
          },
        },
        {
          label: "Formatting only second label",
          run: () => {
            b.text = "<b></b>";
          },
        },
        {
          label: "Restore hidden second label",
          run: () => {
            b.hidden = true;
            b.text = "Hidden member retains known geometry. ".repeat(3);
          },
        },
        {
          label: "Restore both labels",
          run: () => {
            a.text = "Short first label";
            b.hidden = false;
            b.text = "Second label wraps onto several lines.";
          },
        },
      ];
    } else {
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
      content.actions = [
        {
          label: "Hold member font",
          run: () => {
            b.fontName = "Deferred Roboto";
          },
        },
        { label: "Release member font", run: release },
      ];
    }
    return content;
  };
}
class PrivateContainer extends Composite {
  readonly compositeType = "BarrierPrivateContainer";
  override initialize() {
    this.needsInitialization = false;
  }
  override warmup() {}
  override duplicate(): PrivateContainer {
    throw Error("unused");
  }
}
const member = (name: string, x = 100) =>
  new Shape({
    name,
    rect: { width: 40, height: 20 },
    position: { x, y: 200 },
    fillColor: WebColors.LightGray,
  });
export const barrierFixtures: LayoutFixture[] = [
  fixture(
    "barrier-paragraphs",
    "Barrier follows two measured paragraphs",
    "Two paragraphs with different wrapping widths and font sizes drive a bottom barrier and blue Follow button. Lengthen either label: the button follows the greatest bottom edge, with 12 units of follower margin. Offset -20 moves the barrier/button up 20. Membership edits and replay retain current geometry; the helper draws nothing.",
    paragraphs("live"),
  ),
  fixture(
    "barrier-empty-and-hidden-members",
    "Empty, formatting-only and invisible members",
    "Empty both paragraphs: zero intrinsic widths remain valid; paragraph line heights still contribute. Restore hidden second label: its known bounds move the blue button despite invisible glyphs. Restore both returns the initial layout.",
    paragraphs("empty"),
  ),
  fixture(
    "barrier-pending-member",
    "Barrier waits for required member geometry",
    "Hold the second label's font: the label and Follow button disappear, including the button hit region. First label stays visible. Release the font: current geometry restores the button automatically.",
    paragraphs("pending"),
  ),
  fixture(
    "barrier-scaled-members",
    "Nested scaled members and signed offsets",
    "Gray first member's world right is 200; second is 250. Barrier under a scale-2 parent uses offset -10, so its X is 230. Blue button's left is 240 (10 follower margin), top 230. Green bounds are independently authored. Membership repeats a node by object/name/UUID.",
    () => {
      const s = scene("nested-barrier"),
        p = new Shape({
          name: "parent",
          rect: { width: 100, height: 100 },
          position: { x: 100, y: 200 },
          scale: 2,
          fillColor: WebColors.White,
        });
      s.addChild(p);
      const a = member("member-a", 30);
      a.position.y = 0;
      a.anchorPoint.x = 0;
      a.scale = 0.5;
      p.addChild(a);
      const b = member("member-b", 230);
      s.addChild(b);
      const n = new Barrier({
        name: "barrier",
        edge: "end",
        references: [a, b.name, b.uuid],
        offset: -10,
      });
      p.addChild(n);
      const f = new Button({
        name: "barrier-button",
        text: "Follow",
        fontName: "Roboto",
        size: { width: 100, height: 40 },
        backgroundColor: WebColors.RoyalBlue,
        position: { x: 0, y: 250 },
        layout: { constraints: { startToEndOf: n }, marginStart: 10 },
      });
      s.addChild(f);
      return {
        scenes: [s],
        guides: [
          { x: 230, y: 100, width: 0, height: 300 },
          { x: 240, y: 230, width: 100, height: 40 },
        ],
      };
    },
  ),
  fixture(
    "barrier-membership-cycle",
    "Barrier membership cycle",
    "The member follows the barrier which consumes that member's edge. A closed graph cycle is rejected before publication.",
    () => {
      const s = scene("barrier-cycle"),
        a = member("member");
      s.addChild(a);
      const n = new Barrier({ name: "barrier", edge: "end", references: [a] });
      s.addChild(n);
      a.layout = { constraints: { startToEndOf: n } };
      return { scenes: [s] };
    },
    true,
  ),
  fixture(
    "barrier-private-member",
    "Barrier cannot expose private composite content",
    "An external barrier references a private composite child by UUID; shared eligibility rejects the membership even without a follower.",
    () => {
      const s = scene("barrier-private"),
        c = new PrivateContainer({ name: "private-owner" }),
        a = member("private-member");
      s.addChild(c);
      c.addChild(a);
      s.addChild(
        new Barrier({ name: "barrier", edge: "end", references: [a.uuid] }),
      );
      return { scenes: [s] };
    },
    true,
  ),
  fixture(
    "barrier-physics-member",
    "Barrier cannot proxy physics geometry",
    "A member with a static physics body is rejected with simulation disabled, before geometry publication. Membership is a validated barrier relationship.",
    () => {
      const s = scene("barrier-physics"),
        a = member("physics-member"),
        physics = new Physics();
      (physics as Physics & { disabled: boolean }).disabled = true;
      a.physicsBody = new PhysicsBody({
        rect: { width: 40, height: 20 },
        isDynamic: false,
      });
      s.addChild(a);
      s.addChild(
        new Barrier({ name: "barrier", edge: "end", references: [a] }),
      );
      return { scenes: [s], plugins: [physics] };
    },
    true,
  ),
  fixture(
    "barrier-empty-membership",
    "Barrier requires nonempty membership",
    "An empty membership list fails explicitly rather than producing an infinite or fabricated coordinate.",
    () => {
      new Barrier({ name: "barrier", edge: "end", references: [] });
      return { scenes: [] };
    },
    true,
  ),
  fixture(
    "barrier-duplication-rejected",
    "Reference-bearing barrier copying remains unsupported",
    "Duplicating a scene containing a barrier fails before creating copies. No reference remapping is introduced.",
    () => {
      const s = scene("barrier-copy"),
        a = member("member");
      s.addChild(a);
      s.addChild(
        new Barrier({ name: "barrier", edge: "end", references: [a] }),
      );
      s.duplicate();
      return { scenes: [s] };
    },
    true,
  ),
];
