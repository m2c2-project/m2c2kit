// Gallery scenes for Label wrapping between targets, parent width, and maximum width.
// Actions exercise reflow and readiness, and invalid combinations show diagnostics.
import {
  Game,
  Label,
  M2Node,
  Plugin,
  Scene,
  Shape,
  Sprite,
  TextLine,
  WebColors,
} from "@m2c2kit/core";
import { Button, Grid } from "@m2c2kit/addons";
import { Physics, PhysicsBody } from "@m2c2kit/physics";
import type { LayoutFixture } from "./layout-gallery";

const scene = () =>
  new Scene({ name: "label-wrapping", backgroundColor: WebColors.White });
const box = (name: string, x: number, y: number, width = 20, height = 10) =>
  new Shape({
    name,
    position: { x, y },
    rect: { width, height },
    fillColor: WebColors.LightGray,
  });
function holdFont(game: Game) {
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
  return release;
}
class FixtureContainer extends M2Node {
  override duplicate(): FixtureContainer {
    throw new Error("Fixture-only container does not support duplication");
  }
  override initialize() {
    this.needsInitialization = false;
  }
}
const fixtures: LayoutFixture[] = [];
const add = (
  id: string,
  title: string,
  notes: string,
  create: LayoutFixture["create"],
  rejected = false,
) =>
  fixtures.push({
    id,
    title,
    notes,
    create,
    state: rejected ? "Unsupported" : "Baseline",
  });

add(
  "label-scaled-localization",
  "Localized paragraph between scaled cousins",
  "Spanish text uses the bundled font. Root scale 1.25, label parent scale 2, label scale 0.5. Its local interval is 120 wide initially and 80 after moving the right target. The image follows the measured height; large font retains its size and proportions.",
  () => {
    const s = scene();
    const lp = box("left-parent", 20, 0, 0, 0);
    lp.scale = 2;
    const rp = box("right-parent", 200, 0, 0, 0);
    rp.scale = 0.5;
    const parent = box("label-parent", 0, 0, 0, 0);
    parent.scale = 2;
    const left = box("left-target", 10, 60, 30, 20);
    left.anchorPoint = { x: 0, y: 0 };
    const right = box("right-target", 200, 240, 40, 80);
    right.anchorPoint = { x: 1, y: 0 };
    lp.addChild(left);
    rp.addChild(right);
    const label = new Label({
      name: "scaled-body",
      text: "BODY",
      fontName: "Roboto",
      fontSize: 18,
      scale: 0.5,
      anchorPoint: { x: 0, y: 0 },
      layout: {
        width: 0,
        marginStart: 10,
        marginEnd: 20,
        marginTop: 50,
        constraints: { startToEndOf: left, endToStartOf: right, topToTopOf: s },
      },
    });
    parent.addChild(label);
    const image = new Sprite({
      name: "scaled-image",
      imageName: "reference",
      position: { x: 180, y: 0 },
      layout: { marginTop: 12, constraints: { topToBottomOf: label } },
    });
    s.addChild(lp);
    s.addChild(rp);
    s.addChild(parent);
    s.addChild(image);
    return {
      scenes: [s],
      rootTransform: { x: 0, y: 0, scale: 1.25 },
      actions: [
        {
          label: "Narrow cousin interval",
          run: () => {
            right.position.x -= 80;
          },
        },
        {
          label: "Use large font",
          run: () => {
            label.fontSize = 24;
          },
        },
      ],
    };
  },
);

add(
  "label-zero-width-readiness",
  "Zero → positive pending → ready → zero",
  "Initially the exact interval is zero while its real font is held: no paragraph ink or hit area, but the blue follower uses known zero height. Open the interval: the follower waits until Release font. Return to zero removes text ink/hits again. Negative width reports an error even with a pending font. The independent Tap control remains usable.",
  (hit, game) => {
    const release = holdFont(game);
    const s = scene();
    const label = new Label({
      name: "zero-body",
      text: "Zero width keeps this authored paragraph for later wrapping. ".repeat(
        2,
      ),
      fontName: "Deferred Roboto",
      fontSize: 20,
      isUserInteractionEnabled: true,
      layout: {
        width: 0,
        marginStart: 200,
        marginEnd: 200,
        marginTop: 120,
        constraints: { startToStartOf: s, endToEndOf: s, topToTopOf: s },
      },
    });
    label.onTapDown(hit);
    const follower = box("zero-follower", 200, 0, 60, 20);
    follower.fillColor = WebColors.RoyalBlue;
    follower.layout = { marginTop: 12, constraints: { topToBottomOf: label } };
    const control = new Button({
      name: "independent-control",
      text: "Tap",
      fontName: "Roboto",
      position: { x: 320, y: 60 },
      size: { width: 80, height: 40 },
      isUserInteractionEnabled: true,
    });
    control.onTapDown(hit);
    s.addChild(label);
    s.addChild(follower);
    s.addChild(control);
    return {
      scenes: [s],
      actions: [
        {
          label: "Open interval",
          run: () => {
            label.layout.marginStart = 100;
            label.layout.marginEnd = 100;
          },
        },
        { label: "Release font", run: release },
        {
          label: "Return to zero",
          run: () => {
            label.layout.marginStart = 200;
            label.layout.marginEnd = 200;
          },
        },
        {
          label: "Make interval negative",
          run: () => {
            label.layout.marginStart = 201;
          },
        },
      ],
    };
  },
);

add(
  "label-wrapping-modes",
  "Preferred maximum versus exact interval",
  "The first short paragraph shrinks inside a positive maximum of 200. The second keeps an exact 200-wide box despite the same short text. The third uses the parent-width alias with no horizontal relationships. Other nodes retain authored sizes.",
  () => {
    const s = scene();
    s.addChild(
      new Label({
        name: "maximum-body",
        text: "Short text",
        fontName: "Roboto",
        fontSize: 20,
        preferredMaxLayoutWidth: 200,
        position: { x: 200, y: 100 },
      }),
    );
    s.addChild(
      new Label({
        name: "exact-body",
        text: "Short text",
        fontName: "Roboto",
        fontSize: 20,
        preferredMaxLayoutWidth: 50,
        backgroundColor: [230, 240, 255, 1],
        layout: {
          width: 0,
          marginStart: 100,
          marginEnd: 100,
          marginTop: 200,
          constraints: { startToStartOf: s, endToEndOf: s, topToTopOf: s },
        },
      }),
    );
    s.addChild(
      new Label({
        name: "alias-body",
        text: "Parent-width wrapping without opposing horizontal relationships. ".repeat(
          2,
        ),
        fontName: "Roboto",
        fontSize: 20,
        preferredMaxLayoutWidth: 0,
        position: { x: 200, y: 400 },
        layout: { marginStart: 50, marginEnd: 50 },
      }),
    );
    return { scenes: [s] };
  },
);

add(
  "label-negative-width",
  "Negative width with a pending font",
  "The interval is -1. It fails with Label identity and width inputs before requesting font metrics; it is never clamped to zero.",
  (_hit, game) => {
    holdFont(game);
    const s = scene();
    s.addChild(
      new Label({
        name: "negative-width",
        text: "Pending font does not hide negative width",
        fontName: "Deferred Roboto",
        layout: {
          width: 0,
          marginStart: 401,
          constraints: { startToStartOf: s, endToEndOf: s },
        },
      }),
    );
    return { scenes: [s] };
  },
  true,
);

for (const [id, mode, title, notes] of [
  [
    "physics-label-interval",
    "interval",
    "Physics Label with target-interval wrapping",
    "A Label with a physics body requests layout.width: 0 between scene edges. Physics rejects layout-owned wrapping even with simulation disabled.",
  ],
  [
    "physics-label-parent-width",
    "alias",
    "Physics Label with parent-width wrapping",
    "A Label with a physics body uses preferredMaxLayoutWidth: 0. Physics rejects the parent-width shorthand even without positional relationships.",
  ],
  [
    "physics-label-descendant-body",
    "descendant",
    "Parent-width wrapping above a physics body",
    "A Label uses parent-width wrapping and has a child with a physics body. Physics rejects layout-owned wrapping on the ancestor.",
  ],
] as const) {
  add(
    id,
    title,
    notes,
    () => {
      const s = scene();
      const physics: Plugin = new Physics();
      physics.disabled = true;
      const label = new Label({
        name: "physics-wrapping",
        text: "Physics cannot own this wrapping request",
        fontName: "Roboto",
        ...(mode === "interval"
          ? {
              layout: {
                width: 0,
                constraints: { startToStartOf: s, endToEndOf: s },
              },
            }
          : { preferredMaxLayoutWidth: 0 }),
      });
      if (mode === "descendant") {
        const child = box("physics-child", 0, 0);
        child.physicsBody = new PhysicsBody({ rect: child.size });
        label.addChild(child);
      } else
        label.physicsBody = new PhysicsBody({
          rect: { width: 20, height: 10 },
        });
      s.addChild(label);
      return { scenes: [s], plugins: [physics] };
    },
    true,
  );
}
for (const kind of [
  "Label-width",
  "Label-height",
  "Shape",
  "Sprite",
  "Button",
  "Grid",
  "Container",
  "Scene",
  "TextLine",
]) {
  add(
    `unsupported-dimension-${kind.toLowerCase()}`,
    `Unsupported dimension: ${kind}`,
    kind === "Label-height"
      ? "A Label requests layout.height: 0. The diagnostic identifies the unsupported layout height."
      : kind === "Label-width"
        ? "A Label requests layout.width: 200. For Label wrapping, layout.width only accepts zero with opposing targets. A wrapping maximum belongs in preferredMaxLayoutWidth."
        : `A ${kind} requests layout.width: 0 without positional relationships. The diagnostic identifies the unsupported layout width.`,
    () => {
      const s = scene();
      const node: M2Node = kind.startsWith("Label")
        ? new Label({ text: "Unsupported dimension", fontName: "Roboto" })
        : kind === "Sprite"
          ? new Sprite({ imageName: "reference" })
          : kind === "Button"
            ? new Button({ text: "Public", fontName: "Roboto" })
            : kind === "Grid"
              ? new Grid({
                  rows: 1,
                  columns: 1,
                  size: { width: 100, height: 100 },
                })
              : kind === "Scene"
                ? s
                : kind === "TextLine"
                  ? new TextLine({ text: "Width", fontName: "Roboto" })
                  : kind === "Container"
                    ? new FixtureContainer()
                    : box("shape", 100, 200);
      node.name = kind;
      node.layout =
        kind === "Label-height"
          ? { height: 0 }
          : { width: kind === "Label-width" ? 200 : 0 };
      if (node !== s) s.addChild(node);
      return { scenes: [s] };
    },
    true,
  );
}
export const labelWrappingFixtures = fixtures;
