// Gallery scenes for layout eligibility, physics, dragging, and deferred resources.
// They let you inspect current geometry and input while fonts or image pixels load.
import {
  Action,
  Game,
  Label,
  Plugin,
  Scene,
  Shape,
  Sprite,
  TextLine,
  WebColors,
} from "@m2c2kit/core";
import { Button, Grid, Slider } from "@m2c2kit/addons";
import { Physics, PhysicsBody } from "@m2c2kit/physics";
import type { LayoutFixture } from "./layout-gallery";

const scene = () =>
  new Scene({ name: "layout-eligibility", backgroundColor: WebColors.White });
const box = (name: string, x: number, y: number, width = 20, height = 10) =>
  new Shape({
    name,
    position: { x, y },
    rect: { width, height },
    fillColor: WebColors.RoyalBlue,
  });
function independent(s: Scene, hit: () => void) {
  const control = new Button({
    name: "independent-control",
    text: "Tap",
    fontName: "Roboto",
    size: { width: 80, height: 40 },
    position: { x: 320, y: 60 },
    isUserInteractionEnabled: true,
  });
  control.onTapDown(hit);
  s.addChild(control);
}

/** Hold the real bundled-resource request; release still uses the real manager. */
function holdResource(game: Game, kind: "font" | "image") {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  if (kind === "font") {
    const manager = game.fontManager;
    const load = manager.prepareDeferredFont.bind(manager);
    manager.prepareDeferredFont = async (font) => {
      font.status = "Loading";
      await gate;
      await load(font);
    };
  } else {
    const manager = game.imageManager;
    const load = manager.prepareDeferredImage.bind(manager);
    manager.prepareDeferredImage = async (image) => {
      image.status = "Loading";
      await gate;
      await load(image);
    };
  }
  return release;
}

const fixtures: LayoutFixture[] = [];
function fixture(
  id: string,
  title: string,
  notes: string,
  create: LayoutFixture["create"],
  rejected = false,
) {
  fixtures.push({
    id,
    title,
    notes,
    create,
    state: rejected ? "Unsupported" : "Baseline",
  });
}

fixture(
  "physics-body-and-hud",
  "Physics and independent HUD",
  "The body and HUD coexist on independent branches. Move the real physics body; its drawn bounds and hit region follow the current simulation step. The HUD remains tappable.",
  (hit) => {
    const physics = new Physics({ gravity: { dx: 0, dy: 0 } });
    const s = scene();
    const body = box("physics-body", 100, 200, 60, 40);
    body.physicsBody = new PhysicsBody({ rect: body.size });
    body.isUserInteractionEnabled = true;
    body.onTapDown(hit);
    s.addChild(body);
    independent(s, hit);
    return {
      scenes: [s],
      plugins: [physics],
      actions: [
        {
          label: "Move physics body",
          run: () => {
            if (!body.physicsBody) throw new Error("Missing physics body");
            body.physicsBody.velocity = { dx: 0, dy: 2 };
          },
        },
      ],
    };
  },
);

for (const [id, title, notes] of [
  [
    "physics-focal",
    "Physics body on the constrained node",
    "The node positioned by startToEndOf has a physics body.",
  ],
  [
    "physics-target-object",
    "Physics body as an object target",
    "An object reference points directly to a target with a physics body.",
  ],
  [
    "physics-target-name",
    "Physics body as a named target",
    "The constraint resolves the physics target through its name.",
  ],
  [
    "physics-target-uuid",
    "Physics body as a UUID target",
    "The constraint resolves the physics target through its UUID.",
  ],
  [
    "physics-target-ancestor",
    "Physics body above the target",
    "The constraint target is a child of a node with a physics body.",
  ],
  [
    "physics-focal-descendant",
    "Physics body below the constrained node",
    "The constrained node has a descendant with a physics body.",
  ],
] as const) {
  fixture(
    id,
    title,
    `${notes} The plugin rejects the relationship while simulation is disabled.`,
    () => {
      const physics = new Physics();
      const plugin: Plugin = physics;
      plugin.disabled = true;
      const s = scene();
      const target = box("physics-target", 100, 200);
      const focal = box("focal", 0, 0);
      s.addChild(target);
      s.addChild(focal);
      let body = target;
      if (id === "physics-focal") body = focal;
      if (id === "physics-target-ancestor") {
        body = box("physics-ancestor", 0, 0);
        s.addChild(body);
        s.removeChild(target);
        body.addChild(target);
      }
      if (id === "physics-focal-descendant") {
        body = box("physics-descendant", 0, 0);
        focal.addChild(body);
      }
      body.physicsBody = new PhysicsBody({ rect: body.size });
      focal.layout = {
        constraints: {
          startToEndOf:
            id === "physics-target-name"
              ? target.name
              : id === "physics-target-uuid"
                ? target.uuid
                : target,
        },
      };
      return { scenes: [s], plugins: [plugin] };
    },
    true,
  );
}

fixture(
  "physics-runtime-attachment",
  "Runtime physics attachment",
  "The initial layout works. Attach a body to the target to demonstrate rejection on the next geometry pass. Reload to restore the legal layout.",
  () => {
    const physics = new Physics({ gravity: { dx: 0, dy: 0 } });
    const s = scene();
    const target = box("runtime-target", 100, 200);
    const focal = box("runtime-follower", 0, 0);
    focal.layout = {
      constraints: { startToEndOf: target, topToBottomOf: target },
    };
    s.addChild(target);
    s.addChild(focal);
    return {
      scenes: [s],
      plugins: [physics],
      actions: [
        {
          label: "Attach physics body",
          run: () => {
            target.physicsBody = new PhysicsBody({ rect: target.size });
          },
        },
      ],
    };
  },
);

fixture(
  "composite-public-bounds",
  "Public Button and Grid bounds",
  "External followers may target Button and Grid outer geometry. Their descendants remain private. Both composites retain normal rendering and interaction.",
  (hit) => {
    const s = scene();
    const button = new Button({
      name: "public-button",
      text: "Public",
      fontName: "Roboto",
      size: { width: 120, height: 50 },
      position: { x: 100, y: 180 },
      isUserInteractionEnabled: true,
    });
    button.onTapDown(hit);
    s.addChild(button);
    const grid = new Grid({
      name: "public-grid",
      rows: 1,
      columns: 1,
      size: { width: 100, height: 80 },
      position: { x: 200, y: 350 },
    });
    grid.addAtCell(box("user-content", 0, 0, 60, 40), 0, 0);
    s.addChild(grid);
    for (const target of [button, grid]) {
      const f = box(`follower-${target.name}`, 0, 0);
      f.layout = {
        constraints: { startToEndOf: target, topToBottomOf: target },
      };
      s.addChild(f);
    }
    return {
      scenes: [s],
      guides: [
        { x: 160, y: 205, width: 20, height: 10 },
        { x: 250, y: 390, width: 20, height: 10 },
      ],
    };
  },
);

for (const [id, title, notes] of [
  [
    "composite-private-button-child",
    "Private Button child",
    "An external follower targets a generated Button child by UUID after initialization.",
  ],
  [
    "composite-private-grid-content",
    "Private Grid cell content",
    "An external follower targets the user-authored Shape in a Grid cell by UUID.",
  ],
  [
    "composite-private-nested-button",
    "Private Button inside a Grid",
    "An external follower targets a Button by UUID while it is a child of the Grid.",
  ],
] as const) {
  fixture(
    id,
    title,
    `${notes} The diagnostic reports the private composite relationship.`,
    () => {
      const s = scene();
      if (id === "composite-private-button-child") {
        const button = new Button({
          name: "private-button",
          text: "Private",
          fontName: "Roboto",
        });
        s.addChild(button);
        // Resolve the generated target after the normal lifecycle creates it.
        const focal = box("external-follower", 0, 0);
        s.addChild(focal);
        button.run(
          Action.custom({
            callback: () => {
              focal.layout = {
                constraints: { startToEndOf: button.children[0].uuid },
              };
            },
          }),
        );
        return { scenes: [s] };
      }
      const grid = new Grid({
        name: "private-grid",
        rows: 1,
        columns: 1,
        size: { width: 200, height: 100 },
      });
      const target =
        id === "composite-private-nested-button"
          ? new Button({
              name: "nested-button",
              text: "Private",
              fontName: "Roboto",
            })
          : box("stable-user-content", 0, 0);
      target.isPartOfComposite = false;
      grid.addAtCell(target, 0, 0);
      s.addChild(grid);
      const focal = box("external-follower", 0, 0);
      focal.layout = { constraints: { startToEndOf: target.uuid } };
      s.addChild(focal);
      return { scenes: [s] };
    },
    true,
  );
}

fixture(
  "draggable-target-and-slider",
  "Draggable target, follower and constrained Slider",
  "Drag the blue target: its follower moves at the next geometry pass. Tap the follower to count a hit. The constrained Slider keeps its own unconstrained draggable thumb.",
  (hit) => {
    const s = scene();
    const target = box("drag-target", 100, 200, 40, 30);
    target.draggable = true;
    target.isUserInteractionEnabled = true;
    const follower = box("follower", 0, 0);
    follower.layout = {
      constraints: { startToEndOf: target, topToBottomOf: target },
    };
    follower.isUserInteractionEnabled = true;
    follower.onTapDown(hit);
    const slider = new Slider({ name: "slider" });
    slider.layout = {
      marginTop: 400,
      constraints: { topToTopOf: s, startToStartOf: s, endToEndOf: s },
    };
    s.addChild(target);
    s.addChild(follower);
    s.addChild(slider);
    return { scenes: [s] };
  },
);
for (const [id, axes] of [
  ["draggable-focal-one-axis", "the vertical axis"],
  ["draggable-focal-both-axes", "both axes"],
] as const)
  fixture(
    id,
    `Draggable node constrained on ${axes}`,
    `The node is constrained on ${axes}. Built-in dragging writes both coordinates, so the layout pass rejects the combination.`,
    () => {
      const s = scene();
      const focal = box("draggable-focal", 100, 200);
      focal.draggable = true;
      focal.layout = {
        constraints: {
          topToTopOf: s,
          ...(id === "draggable-focal-both-axes" ? { startToStartOf: s } : {}),
        },
      };
      s.addChild(focal);
      return { scenes: [s] };
    },
    true,
  );

fixture(
  "resource-pending-font-chain",
  "Pending font → image → button",
  "Bundled font loading is held until Release font. The label/image/button chain waits for measurement; the independent Tap control remains visible and active. Release loads the real font and resolves the chain automatically.",
  (hit, game) => {
    const release = holdResource(game, "font");
    const s = scene();
    const label = new Label({
      name: "pending-label",
      text: "A delayed font determines the height of this paragraph. The image and button follow the measured text, while the independent control remains available.",
      fontName: "Deferred Roboto",
      fontSize: 20,
      preferredMaxLayoutWidth: 0,
      layout: {
        marginTop: 100,
        marginStart: 48,
        marginEnd: 48,
        constraints: { topToTopOf: s, startToStartOf: s, endToEndOf: s },
      },
    });
    const image = new Sprite({
      name: "dependent-image",
      imageName: "reference",
      layout: {
        marginTop: 12,
        constraints: { topToBottomOf: label, startToStartOf: s, endToEndOf: s },
      },
    });
    const button = new Button({
      name: "dependent-button",
      text: "Ready",
      fontName: "Roboto",
      size: { width: 120, height: 50 },
      isUserInteractionEnabled: true,
      layout: {
        marginTop: 16,
        constraints: { topToBottomOf: image, startToStartOf: s, endToEndOf: s },
      },
    });
    button.onTapDown(hit);
    s.addChild(label);
    s.addChild(image);
    s.addChild(button);
    independent(s, hit);
    return { scenes: [s], actions: [{ label: "Release font", run: release }] };
  },
);

fixture(
  "resource-pending-image-pixels",
  "Known image bounds, pending pixels",
  "The image's declared 60 × 30 bounds are usable immediately. The follower and the image's ready child render and receive input before the image pixels arrive. Release image pixels to make the target itself visible and interactive.",
  (hit, game) => {
    const release = holdResource(game, "image");
    const s = scene();
    const target = new Sprite({
      name: "pending-image",
      imageName: "deferred-reference",
      position: { x: 100, y: 200 },
      isUserInteractionEnabled: true,
    });
    target.onTapDown(hit);
    const follower = box("follower", 0, 0);
    follower.layout = {
      constraints: { startToEndOf: target, topToBottomOf: target },
    };
    follower.isUserInteractionEnabled = true;
    follower.onTapDown(hit);
    const child = box("ready-child", 0, 50);
    child.isUserInteractionEnabled = true;
    child.onTapDown(hit);
    target.addChild(child);
    s.addChild(target);
    s.addChild(follower);
    independent(s, hit);
    return {
      scenes: [s],
      guides: [
        { x: 130, y: 215, width: 20, height: 10 },
        { x: 90, y: 245, width: 20, height: 10 },
      ],
      actions: [{ label: "Release image pixels", run: release }],
    };
  },
);

fixture(
  "resource-font-change",
  "Ready → pending → ready",
  "Change to the held font after the initial ready frame. Stale text and follower pixels/hit bounds disappear while lifecycle work continues. Release font loads the actual bundled font and resolves the longer text.",
  (hit, game) => {
    const release = holdResource(game, "font");
    const s = scene();
    const label = new Label({
      name: "changing-label",
      text: "Initially ready",
      fontName: "Roboto",
      fontSize: 20,
      preferredMaxLayoutWidth: 0,
      layout: {
        marginTop: 120,
        marginStart: 48,
        marginEnd: 48,
        constraints: { topToTopOf: s, startToStartOf: s, endToEndOf: s },
      },
    });
    const follower = box("stale-follower", 200, 0, 80, 30);
    follower.layout = { marginTop: 12, constraints: { topToBottomOf: label } };
    follower.isUserInteractionEnabled = true;
    follower.onTapDown(hit);
    s.addChild(label);
    s.addChild(follower);
    independent(s, hit);
    return {
      scenes: [s],
      actions: [
        {
          label: "Change to pending font",
          run: () => {
            label.text =
              "Changed text spans several lines and must be measured using the newly requested font. Old bounds must stay unavailable while this font loads.";
            label.fontName = "Deferred Roboto";
          },
        },
        { label: "Release font", run: release },
      ],
    };
  },
);

fixture(
  "textline-automatic-width-vertical",
  "Automatic TextLine width and vertical layout",
  "Omitted width now measures glyph advances after the font is ready. Vertical placement stays unchanged, and positive measured bounds can receive pointer input.",
  () => {
    const s = scene();
    const text = new TextLine({
      name: "widthless-text",
      text: "Widthless TextLine remains visible",
      fontName: "Roboto",
      fontSize: 20,
      position: { x: 60, y: 140 },
    });
    const follower = box("vertical-follower", 200, 0);
    follower.layout = { constraints: { topToBottomOf: text } };
    s.addChild(text);
    s.addChild(follower);
    return { scenes: [s] };
  },
);
fixture(
  "textline-automatic-width-horizontal",
  "Automatic TextLine horizontal layout",
  "Horizontal participation now waits for the actual font-dependent advance width, then places the automatic TextLine at the scene start. Malformed explicit widths have a separate rejection fixture.",
  () => {
    const s = scene();
    const text = new TextLine({
      name: "widthless-text",
      text: "Automatic width",
      fontName: "Roboto",
      layout: { constraints: { startToStartOf: s } },
    });
    s.addChild(text);
    return { scenes: [s] };
  },
);

fixture(
  "resource-font-load-error",
  "Failed local font",
  "A deliberately missing local font must produce an asset error, rather than leaving the label indefinitely pending.",
  (_hit, game) => {
    const s = scene();
    game.fontManager.fonts["Deferred Roboto"].url =
      "assets/layout-gallery/fonts/intentionally-missing.ttf";
    s.addChild(
      new Label({
        name: "failed-font",
        text: "A failed font is an error",
        fontName: "Deferred Roboto",
      }),
    );
    return { scenes: [s] };
  },
  true,
);
fixture(
  "resource-image-load-error",
  "Failed local image",
  "A deliberately missing local image must produce an asset error. Its declared bounds remain separate from failure of its pixels.",
  (_hit, game) => {
    const s = scene();
    const image = game.imageManager.getImage("deferred-reference");
    image.url = "assets/layout-gallery/images/intentionally-missing.svg";
    s.addChild(
      new Sprite({ name: "failed-image", imageName: "deferred-reference" }),
    );
    return { scenes: [s] };
  },
  true,
);
fixture(
  "resource-pending-font-cycle",
  "Cycle while a font is pending",
  "The real font request is held, but the graph is still validated. A genuine vertical dependency cycle must fail immediately.",
  (_hit, game) => {
    holdResource(game, "font");
    const s = scene();
    const label = new Label({
      name: "pending-cycle-label",
      text: "Pending font",
      fontName: "Deferred Roboto",
    });
    const follower = box("cycle-follower", 0, 0);
    label.layout = { constraints: { topToBottomOf: follower } };
    follower.layout = { constraints: { topToBottomOf: label } };
    s.addChild(label);
    s.addChild(follower);
    return { scenes: [s] };
  },
  true,
);

export const eligibilityAndReadinessFixtures = fixtures;
