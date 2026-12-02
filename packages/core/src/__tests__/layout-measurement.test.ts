import {
  Action,
  I18n,
  Label,
  M2Node,
  Scene,
  Shape,
  Sprite,
  TextLine,
  Transition,
} from "..";
import { Button, CountdownScene, Grid } from "@m2c2kit/addons";
import { InputManager } from "../InputManager";
import { getLayoutGeometry } from "../LayoutEngine";
import {
  isLayoutDrawable,
  isLayoutHitTarget,
  registerLayoutReadiness,
  pendingLayoutValue,
  readyLayoutValue,
} from "../LayoutReadiness";
import { M2FontStatus } from "../M2Font";
import { M2ImageStatus } from "../M2Image";
import {
  LayoutNode,
  installParagraphDouble,
  useLayoutTestLifecycle,
} from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();
async function setup() {
  const game = fixtures.game({ recordEvents: true });
  await game.initialize();
  game.canvasCssWidth = 400;
  game.canvasCssHeight = 800;
  const calls = installParagraphDouble(game);
  const scene = new Scene({ name: "measurement-scene" });
  game.addScene(scene);
  scene._active = true;
  game.sceneManager.currentScene = scene;
  const label = new Label({
    name: "wrapping-label",
    text: "x".repeat(60),
    fontName: "test",
    fontSize: 20,
    layout: {
      width: 0,
      constraints: {
        startToStartOf: scene,
        endToEndOf: scene,
        topToTopOf: scene,
      },
    },
    isUserInteractionEnabled: true,
  });
  const follower = new Shape({
    name: "follower",
    rect: { width: 20, height: 10 },
    layout: { constraints: { topToBottomOf: label } },
  });
  scene.addChild(follower);
  scene.addChild(label);
  return { game, scene, label, follower, calls };
}

describe("Label wrapping", () => {
  describe.each(["default", "maximum", "interval", "parent-width"])(
    "empty text with %s wrapping",
    (mode) => {
      test.each(["", "<b></b>", "<b><i><u></u></i></b>"])(
        "measures %j with a line height and reuses its paragraph",
        async (text) => {
          const { scene, label, follower, calls } = await setup();
          label.text = text;
          if (mode !== "interval") delete label.layout.width;
          if (mode === "maximum") label.preferredMaxLayoutWidth = 200;
          if (mode === "parent-width") label.preferredMaxLayoutWidth = 0;
          scene.update();
          expect(label.size).toEqual({
            width: mode === "interval" || mode === "parent-width" ? 400 : 0,
            height: 20,
          });
          expect(follower.absolutePosition.y).toBe(25);
          expect(
            calls.every((c) => Number.isFinite(c.width) && c.width >= 0),
          ).toBe(true);
          const size = { ...label.size },
            count = calls.length;
          scene.update();
          expect(label.size).toEqual(size);
          expect(calls).toHaveLength(count);
        },
      );
    },
  );

  test.each(["", "<b></b>"])(
    "localized effective empty text %j uses the prepared text",
    async (text) => {
      const { scene, label, follower, game } = await setup();
      game.i18n = new I18n(game, {
        locale: "es",
        translation: {
          configuration: { baseLocale: "es" },
          es: { BODY: text },
        },
      });
      await game.i18n.initialize();
      label.text = "BODY";
      delete label.layout.width;
      scene.update();
      expect(label.text).toBe("BODY");
      expect(label.size).toEqual({ width: 0, height: 20 });
      expect(follower.absolutePosition.y).toBe(25);
    },
  );

  test("nonempty → empty → formatted empty → nonempty updates bounds and followers", async () => {
    const { scene, label, follower } = await setup();
    delete label.layout.width;
    for (const text of ["short", "", "<b></b>", "short"]) {
      label.text = text;
      scene.update();
      expect(label.size).toEqual({
        width: text === "short" ? 50 : 0,
        height: 20,
      });
      expect(follower.absolutePosition.y).toBe(25);
      expect(isLayoutHitTarget(label)).toBe(text === "short");
    }
  });

  test.each(["", "<b></b>"])("warmup safely measures %j", async (text) => {
    const { game, scene, label } = await setup();
    label.layout = {};
    label.text = text;
    const canvas = game.canvasKit.MakeWebGLCanvasSurface("m2c2kit-canvas")?.getCanvas();
    if (!canvas) throw new Error("Could not create the test surface");
    canvas.drawParagraph = jest.fn();
    label.warmup(canvas);
    expect(label.size).toEqual({ width: 0, height: 20 });
    scene.update();
    expect(label.size).toEqual({ width: 0, height: 20 });
  });

  test("warmup rejects an invalid wrapping maximum before measuring", async () => {
    const { game, label, calls } = await setup();
    label.layout = {};
    label.preferredMaxLayoutWidth = -1;
    const canvas = game.canvasKit
      .MakeCanvasSurface("m2c2kit-canvas")
      ?.getCanvas();
    if (!canvas) throw new Error("Could not create the warmup canvas");
    const drawParagraph = jest.fn();
    canvas.drawParagraph = drawParagraph;

    expect(() => label.warmup(canvas)).toThrow(
      `Layout "${label.name}" (${label.uuid}) input "preferredMaxLayoutWidth": must be finite and nonnegative`,
    );
    expect(calls).toHaveLength(0);
    expect(drawParagraph).not.toHaveBeenCalled();
  });

  test.each(["", "<b></b>"])(
    "CountdownScene supports message %j",
    async (text) => {
      const game = fixtures.game();
      await game.initialize();
      installParagraphDouble(game);
      const scene = new CountdownScene({
        milliseconds: 3000,
        text,
        zeroDwellMilliseconds: 1000,
        transition: Transition.none(),
      });
      game.addScene(scene);
      scene.update();
      const labels = scene.descendants.filter((n) => n instanceof Label);
      expect(labels).toHaveLength(2);
      // Both the message and the not-yet-started timer number are empty.
      for (const label of labels) {
        expect(label.size).toEqual({ width: 0, height: 50 });
      }
    },
  );

  test.each([undefined, 0, 50])(
    "explicit interval overrides preferred maximum %s and follows moving cousin edges",
    async (preferred) => {
      const { scene, label, follower } = await setup();
      const leftParent = new LayoutNode({
        position: { x: 20, y: 0 },
        scale: 2,
      });
      const rightParent = new LayoutNode({
        position: { x: 200, y: 0 },
        scale: 0.5,
      });
      const left = new LayoutNode({
        position: { x: 10, y: 0 },
        size: { width: 30, height: 10 },
        anchorPoint: { x: 0, y: 0 },
      });
      const right = new LayoutNode({
        position: { x: 200, y: 0 },
        size: { width: 40, height: 10 },
        anchorPoint: { x: 1, y: 0 },
      });
      scene.addChild(leftParent);
      scene.addChild(rightParent);
      leftParent.addChild(left);
      rightParent.addChild(right);
      label.preferredMaxLayoutWidth = preferred;
      label.anchorPoint = { x: 0, y: 0 };
      label.layout = {
        width: 0,
        marginStart: 10,
        marginEnd: 20,
        constraints: {
          startToEndOf: left,
          endToStartOf: right,
          topToTopOf: scene,
        },
      };
      scene.update();
      // Left end=100; right start=280; margins leave [110,260].
      expect(label.size).toEqual({ width: 150, height: 80 });
      expect(label.absolutePosition).toEqual({ x: 110, y: 0 });
      expect(follower.absolutePosition.y).toBe(85);
      right.position.x -= 100; // right start now 230; available width 100.
      scene.update();
      expect(label.size).toEqual({ width: 100, height: 120 });
      expect(follower.absolutePosition.y).toBe(125);
    },
  );

  test("root, parent and node scales convert world intervals to local paragraph units", async () => {
    const { scene, label, follower } = await setup();
    scene.scale = 2;
    m2c2Globals.rootScale = 2;
    const parent = new LayoutNode({
      scale: 2,
      size: { width: 200, height: 100 },
    });
    scene.addChild(parent);
    scene.removeChild(label);
    parent.addChild(label);
    label.scale = 0.5;
    label.layout = {
      width: 0,
      marginStart: 10,
      marginEnd: 20,
      constraints: {
        startToStartOf: scene,
        endToEndOf: scene,
        topToTopOf: scene,
      },
    };
    scene.update();
    // World interval=800-30*4=680; label scale=2 => local width 340.
    expect(label.size).toEqual({ width: 340, height: 40 });
    expect(label.absolutePosition.x).toBe(380);
    expect(follower.absolutePosition.y).toBe(90);
    label.layout = { marginStart: 10, marginEnd: 20 };
    label.preferredMaxLayoutWidth = 0;
    scene.update();
    // Parent shorthand (200-30)*4/2=340, without opposing constraints.
    expect(label.size).toEqual({ width: 340, height: 40 });
    label.scale = 1;
    scene.update();
    expect(label.size).toEqual({ width: 170, height: 80 });
  });

  test.each([undefined, 250])(
    "intrinsic preferred maximum %s shrinks to longest line",
    async (width) => {
      const { scene, label } = await setup();
      label.layout = {};
      label.preferredMaxLayoutWidth = width;
      label.text = "short";
      scene.update();
      expect(label.size).toEqual({ width: 50, height: 20 });
      expect(label.fontSize).toBe(20);
    },
  );

  test.each([
    {},
    { startToStartOf: "measurement-scene" },
    { endToEndOf: "measurement-scene" },
  ])(
    "explicit width requires opposing edges even with preferred zero: %j",
    async (constraints) => {
      const { scene, label } = await setup();
      label.preferredMaxLayoutWidth = 0;
      label.layout.constraints = constraints;
      expect(() => scene.update()).toThrow(
        /wrapping-label.*(opposing|start.*end)/i,
      );
    },
  );

  test("known zero survives a pending font, reflows positive, and suppresses ink and pointer hits", async () => {
    const { game, scene, label, follower, calls } = await setup();
    game.fontManager.fonts.test.status = M2FontStatus.Loading;
    label.layout.marginStart = 200;
    label.layout.marginEnd = 200;
    scene.update();
    expect(label.size).toEqual({ width: 0, height: 0 });
    expect(getLayoutGeometry(label)?.height).toEqual({
      status: "ready",
      value: 0,
    });
    expect(follower.absolutePosition.y).toBe(5);
    expect(calls).toHaveLength(0);
    expect(isLayoutHitTarget(label)).toBe(false);
    expect(isLayoutDrawable(label)).toBe(false);
    label.layout.marginStart = 100;
    label.layout.marginEnd = 100;
    scene.update();
    expect(getLayoutGeometry(follower)?.y.status).toBe("pending");
    game.fontManager.fonts.test.status = M2FontStatus.Ready;
    scene.update();
    expect(label.size).toEqual({ width: 200, height: 60 });
    expect(follower.absolutePosition.y).toBe(65);
    label.layout.marginStart = 200;
    label.layout.marginEnd = 200;
    game.eventStore.clearEvents();
    scene.update();
    expect(label.size).toEqual({ width: 0, height: 0 });
    expect(isLayoutHitTarget(label)).toBe(false);
    const canvas = game.canvasKit.MakeWebGLCanvasSurface("m2c2kit-canvas")?.getCanvas();
    if (!canvas) throw new Error("Could not create the test surface");
    const draw = jest.fn();
    canvas.drawParagraph = draw;
    scene.draw(canvas);
    expect(draw).not.toHaveBeenCalled();
    expect(calls.every((c) => c.width > 0)).toBe(true);
    expect(label.text).toHaveLength(60);
    expect(label.hidden).toBe(false);
    // The authored margin edit is recorded; resolved size/visibility are not.
    expect(game.eventStore.getEvents()).toEqual([
      expect.objectContaining({ property: "layout", uuid: label.uuid }),
    ]);
    game.fontManager.fonts.test.status = M2FontStatus.Error;
    expect(() => scene.update()).toThrow(/wrapping-label.*font.*test/i);
  });

  test("unknown width defers reflow and inherited dependents, keeping independent content usable", async () => {
    const { scene, label, follower, game, calls } = await setup();
    const target = new LayoutNode({ position: { x: 300, y: 0 } });
    let known = true;
    registerLayoutReadiness(target, () => ({
      width: known ? readyLayoutValue(20) : pendingLayoutValue,
      height: readyLayoutValue(10),
    }));
    scene.addChild(target);
    if (!label.layout.constraints) throw new Error("missing constraints");
    label.layout.constraints.endToStartOf = target;
    delete label.layout.constraints.endToEndOf;
    const independent = new Shape({
      rect: { width: 40, height: 40 },
      position: { x: 350, y: 400 },
      isUserInteractionEnabled: true,
    });
    scene.addChild(independent);
    scene.update();
    expect(label.size.width).toBe(290);
    const count = calls.length;
    const action = jest.fn();
    label.run(Action.custom({ callback: action }));
    known = false;
    scene.update();
    expect(action).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(count);
    expect(getLayoutGeometry(label)?.width.status).toBe("pending");
    expect(getLayoutGeometry(follower)?.y.status).toBe("pending");
    expect(isLayoutDrawable(label)).toBe(false);
    expect(isLayoutDrawable(independent)).toBe(true);
    if (!label.layout.constraints) throw new Error("missing constraints");
    label.layout.constraints.startToStartOf = "missing-width-target";
    expect(() => scene.update()).toThrow(/missing-width-target/);
    label.layout.constraints.startToStartOf = scene;
    game.fontManager.fonts.test.status = M2FontStatus.Error;
    expect(() => scene.update()).toThrow(/wrapping-label.*font.*test/i);
    game.fontManager.fonts.test.status = M2FontStatus.Ready;
    const canvas = document.createElement("canvas");
    document.body.appendChild(canvas);
    const input = new InputManager(game, canvas);
    const hits = jest.fn();
    independent.onTapDown(hits);
    try {
      const event = new Event("pointerdown");
      Object.defineProperties(event, {
        offsetX: { value: 350 },
        offsetY: { value: 400 },
      });
      canvas.dispatchEvent(event);
      expect(hits).toHaveBeenCalledTimes(1);
    } finally {
      input.dispose();
    }
    known = true;
    target.position.x = 210;
    scene.update();
    expect(label.size).toEqual({ width: 200, height: 60 });
    expect(follower.absolutePosition.y).toBe(65);
  });

  test("known negative width fails while font pending without calling CanvasKit", async () => {
    const { scene, label, game, calls } = await setup();
    game.fontManager.fonts.test.status = M2FontStatus.Loading;
    label.layout.marginStart = 401;
    expect(() => scene.update()).toThrow(
      /wrapping-label.*width.*(negative|nonnegative)/i,
    );
    expect(calls).toHaveLength(0);
  });

  test("a measurement error publishes neither earlier reflow nor coordinates", async () => {
    const { scene, label } = await setup();
    const invalid = new Label({
      name: "invalid-label",
      text: "later",
      fontName: "test",
      preferredMaxLayoutWidth: 0,
    });
    scene.addChild(invalid);
    scene.update();
    const previous = { ...label.size };
    const geometry = getLayoutGeometry(label);
    label.layout.marginStart = 200;
    invalid.layout.marginStart = 401;
    expect(() => scene.update()).toThrow(/invalid-label.*width/i);
    expect(label.size).toEqual(previous);
    expect(getLayoutGeometry(label)).toBe(geometry);
  });

  test("nonfinite computed interval is rejected before pending font measurement", async () => {
    const { game, scene, label, calls } = await setup();
    scene.update();
    const size = { ...label.size },
      count = calls.length;
    scene.size.width = Number.MAX_VALUE;
    scene.scale = 2;
    game.fontManager.fonts.test.status = M2FontStatus.Loading;
    expect(() => scene.update()).toThrow(/wrapping-label.*width.*finite/i);
    expect(calls).toHaveLength(count);
    expect(label.size).toEqual(size);
  });

  test("validators see frozen effective wrapping requests before reflow, including an empty relationship list", async () => {
    const { game, scene, label, calls, follower } = await setup();
    const contexts: unknown[] = [];
    await game.registerPlugin({
      id: "wrapping-context",
      type: "Game",
      disabled: true,
      validateLayout: (context) => {
        if (context.scene !== scene) return;
        expect(Object.isFrozen(context.sizingRequests)).toBe(true);
        expect(Object.isFrozen(context.sizingRequests[0])).toBe(true);
        expect(calls).toHaveLength(0);
        contexts.push(context.sizingRequests);
      },
    });
    scene.update();
    expect(contexts[0]).toEqual([
      { node: label, field: "layout.width", mode: "target-interval" },
    ]);
    label.layout = {};
    label.preferredMaxLayoutWidth = 0;
    follower.layout = {};
    calls.length = 0;
    scene.update();
    expect(contexts[1]).toEqual([
      { node: label, field: "preferredMaxLayoutWidth", mode: "parent-width" },
    ]);
  });

  test("validation still diagnoses cycles and private targets at zero/pending width", async () => {
    const { scene, label } = await setup();
    label.layout.marginStart = 400;
    const child = new Shape({
      name: "feedback",
      rect: { width: 0, height: 0 },
      layout: { constraints: { topToBottomOf: label } },
    });
    if (!label.layout.constraints) throw new Error("missing constraints");
    scene.addChild(child);
    label.layout.constraints.topToBottomOf = child;
    delete label.layout.constraints.topToTopOf;
    expect(() => scene.update()).toThrow(/cycle/i);
    delete label.layout.constraints.topToBottomOf;
    const button = new Button({
      name: "private-button",
      text: "button",
      fontName: "test",
    });
    scene.addChild(button);
    label.layout.constraints.startToStartOf = button;
    scene.update();
    label.layout.constraints.startToStartOf = button.children[0];
    expect(() => scene.update()).toThrow(/private descendant/i);
  });

  test("preconfigured localization and same-pass reconciliation retain font size and current width", async () => {
    const { label, follower, game } = await setup();
    game.i18n = new I18n(game, {
      locale: "es",
      translation: {
        configuration: { baseLocale: "es" },
        es: { BODY: "x".repeat(90) },
      },
    });
    await game.i18n.initialize();
    label.text = "BODY";
    await game.registerPlugin({
      id: "move-width",
      type: "Game",
      afterUpdate: () => {
        label.layout.marginStart = 100;
        label.layout.marginEnd = 100;
      },
    });
    (game as unknown as { update(): void }).update();
    expect(label.size).toEqual({ width: 200, height: 100 });
    expect(follower.absolutePosition.y).toBe(105);
    expect(label.fontSize).toBe(20);
  });
});

describe("dimension input diagnostics", () => {
  test.each([-1, NaN, Infinity, -Infinity, "200", null])(
    "invalid preferred maximum %s is rejected, including pending fonts",
    async (value) => {
      const { scene, label, game, calls } = await setup();
      label.layout = {};
      label.preferredMaxLayoutWidth = value as number;
      game.fontManager.fonts.test.status = M2FontStatus.Loading;
      expect(() => scene.update()).toThrow(
        /wrapping-label.*preferredMaxLayoutWidth/,
      );
      expect(calls).toHaveLength(0);
    },
  );

  test.each([1, -1, NaN, Infinity, "0", null])(
    "unsupported Label width %s never reaches paragraph layout",
    async (value) => {
      const { scene, label, calls } = await setup();
      label.layout.width = value as number;
      expect(() => scene.update()).toThrow(/wrapping-label.*width/);
      expect(calls).toHaveLength(0);
    },
  );

  test.each([0, 10, -1, NaN, null])(
    "any Label height %s is unsupported",
    async (value) => {
      const { scene, label } = await setup();
      label.layout.height = value as number;
      expect(() => scene.update()).toThrow(/wrapping-label.*height/);
    },
  );

  test.each([
    "Shape",
    "Sprite",
    "Button",
    "Grid",
    "Container",
    "Scene",
    "TextLine",
  ])(
    "%s rejects any defined dimension even without relationships",
    async (kind) => {
      const { scene, game, label, follower } = await setup();
      scene.removeChild(label);
      scene.removeChild(follower);
      game.fontManager.fonts.test.status = M2FontStatus.Loading;
      game.imageManager.addImage({
        imageName: "declared",
        width: 60,
        height: 30,
        status: M2ImageStatus.Loading,
        canvaskitImage: undefined,
        localize: false,
        isFallback: false,
      });
      const node: M2Node =
        kind === "Shape"
          ? new Shape({ rect: { width: 0, height: 0 } })
          : kind === "Sprite"
            ? new Sprite({ imageName: "declared" })
            : kind === "Button"
              ? new Button({ text: "ok", fontName: "test" })
              : kind === "Grid"
                ? new Grid({
                    rows: 1,
                    columns: 1,
                    size: { width: 100, height: 100 },
                  })
                : kind === "Scene"
                  ? scene
                  : kind === "TextLine"
                    ? new TextLine({ text: "ok", fontName: "test" })
                    : new LayoutNode();
      if (node !== scene) scene.addChild(node);
      for (const field of ["width", "height"] as const) {
        for (const value of [0, 10, -1, NaN, Infinity, "0", null]) {
          node.layout = { [field]: value };
          expect(() => scene.update()).toThrow(field);
          expect(() => scene.update()).toThrow(node.uuid);
        }
      }
      node.layout = { width: undefined, height: undefined };
      expect(() => scene.update()).not.toThrow();
    },
  );

  test.each([0, -1, NaN, Infinity])(
    "shorthand-only scale %s is invalid; unrelated ordinary branches keep negative scales",
    async (scale) => {
      const { scene, label, follower } = await setup();
      label.layout = {};
      label.preferredMaxLayoutWidth = 0;
      follower.layout = {};
      label.scale = scale;
      expect(() => scene.update()).toThrow(/wrapping-label.*scale/i);
      label.scale = 1;
      const ordinary = new LayoutNode({ scale: -1 });
      scene.addChild(ordinary);
      expect(() => scene.update()).not.toThrow();
    },
  );
});
