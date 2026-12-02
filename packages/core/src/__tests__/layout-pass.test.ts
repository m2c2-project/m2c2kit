import {
  Action,
  Composite,
  Game,
  Label,
  LayoutValidationContext,
  M2c2KitHelpers,
  M2Error,
  M2Node,
  Scene,
  Shape,
  Sprite,
  TextLine,
  WebColors,
} from "..";
import { Button, CountdownTimer, Grid, Slider } from "@m2c2kit/addons";
import { Typeface } from "canvaskit-wasm";
import { getLayoutGeometry } from "../LayoutEngine";
import { M2FontStatus } from "../M2Font";
import { M2Image, M2ImageStatus } from "../M2Image";
import { InputManager } from "../InputManager";
import * as LayoutReadiness from "../LayoutReadiness";
import {
  LayoutNode,
  installParagraphDouble,
  installTextLineMetricsDouble,
  useLayoutTestLifecycle,
} from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();
const frame = (game: Game) => (game as unknown as { update(): void }).update();
const box = (name: string, x = 100, y = 200) =>
  new Shape({
    name,
    position: { x, y },
    rect: { width: 20, height: 10 },
    isUserInteractionEnabled: true,
  });

async function setup() {
  const game = fixtures.game({ recordEvents: true });
  await game.initialize();
  game.canvasCssWidth = 400;
  game.canvasCssHeight = 800;
  installParagraphDouble(game);
  installTextLineMetricsDouble(game);
  game.fontManager.fonts.test.typeface = {
    delete: () => undefined,
    isDeleted: () => false,
  } as unknown as Typeface;
  const scene = new Scene({ name: "pass-scene" });
  game.addScene(scene);
  scene._active = true;
  game.sceneManager.currentScene = scene;
  return { game, scene };
}

function inputFor(game: Game) {
  const canvas = document.createElement("canvas");
  document.body.appendChild(canvas);
  const input = new InputManager(game, canvas);
  const dispatch = (type: string, x: number, y: number) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, {
      offsetX: { value: x },
      offsetY: { value: y },
    });
    canvas.dispatchEvent(event);
  };
  return {
    dispose: () => input.dispose(),
    dispatch,
    tap: (x: number, y: number) => {
      dispatch("pointerdown", x, y);
      dispatch("pointerup", x, y);
    },
  };
}

function image(game: Game, status: M2ImageStatus = M2ImageStatus.Loading) {
  const value: M2Image = {
    imageName: "pending-image",
    width: 60,
    height: 30,
    status,
    canvaskitImage: undefined,
    localize: false,
    isFallback: false,
  };
  game.imageManager.addImage(value);
  return value;
}

describe("lifecycle and validation boundaries", () => {
  test("callbacks use reverse insertion order even when constraints point the other way", () => {
    const scene = fixtures.scene();
    const order: string[] = [];
    const a = new LayoutNode({ name: "a", position: { x: 100, y: 200 } });
    const b = new LayoutNode({
      name: "b",
      layout: { constraints: { startToEndOf: a } },
    });
    a.onUpdate = () => order.push("a");
    b.onUpdate = () => order.push("b");
    scene.addChild(a);
    scene.addChild(b);
    scene.update();
    expect(order).toEqual(["b", "a"]);
    expect(b.absolutePosition.x).toBe(120);
  });

  test("current-frame actions affect ordinary axes and scale; constrained axes stay owned by layout", () => {
    const scene = fixtures.scene();
    const node = new LayoutNode({
      layout: { constraints: { topToTopOf: scene } },
    });
    scene.addChild(node);
    node.run(
      Action.custom({
        callback: () => {
          node.position = { x: 70, y: 90 };
          node.scale = 2;
        },
      }),
    );
    scene.update();
    expect(node.absolutePosition).toEqual({ x: 70, y: 10 });
    expect(node.absoluteScale).toBe(2);
  });

  test("a reparented child runs once; children created after a parent's snapshot wait a frame", () => {
    const scene = fixtures.scene();
    const a = new LayoutNode({ name: "a" });
    const b = new LayoutNode({ name: "b" });
    const child = new LayoutNode({ name: "moving-child" });
    const late = new LayoutNode({ name: "late" });
    scene.addChild(a);
    scene.addChild(b);
    b.addChild(child);
    child.run(
      Action.custom({
        callback: () => {
          b.removeChild(child);
          a.addChild(child);
          scene.addChild(late);
        },
      }),
    );
    scene.update();
    expect(child.updateCount).toBe(1);
    expect(late.updateCount).toBe(0);
    expect(getLayoutGeometry(late)?.width.status).toBe("pending");
    m2c2Globals.now = 16;
    scene.update();
    expect(child.updateCount).toBe(2);
    expect(late.updateCount).toBe(1);
    expect(late.initializationCount).toBe(1);
  });

  test.each(["object", "name", "uuid"])(
    "interleaved subtrees with different transforms resolve %s targets",
    (form) => {
      const scene = fixtures.scene();
      const left = new LayoutNode({ position: { x: 30, y: 40 }, scale: 2 });
      const right = new LayoutNode({
        position: { x: 200, y: 300 },
        scale: 0.5,
      });
      scene.addChild(left);
      scene.addChild(right);
      const a = new LayoutNode({ name: "a", position: { x: 10, y: 20 } });
      const b = new LayoutNode({ name: "b" });
      const c = new LayoutNode({ name: "c" });
      const ref = (n: M2Node) =>
        form === "object" ? n : form === "name" ? n.name : n.uuid;
      b.layout = {
        marginStart: 7,
        constraints: { startToEndOf: ref(a), topToBottomOf: ref(a) },
      };
      c.layout = {
        constraints: { startToEndOf: ref(b), topToBottomOf: ref(b) },
      };
      left.addChild(a);
      left.addChild(c);
      right.addChild(b);
      scene.update();
      expect(a.absolutePosition).toEqual({ x: 50, y: 80 });
      expect(b.absolutePosition).toEqual({ x: 78.5, y: 92.5 });
      expect(c.absolutePosition).toEqual({ x: 103.5, y: 105 });
    },
  );

  test("descendant anchored independently is legal, inherited feedback is a real cycle", () => {
    const scene = fixtures.scene();
    const parent = new LayoutNode({ name: "parent" });
    const child = new LayoutNode({
      name: "child",
      layout: { constraints: { startToStartOf: scene } },
    });
    scene.addChild(parent);
    parent.addChild(child);
    parent.layout = { constraints: { startToEndOf: child } };
    scene.update();
    expect(parent.absolutePosition.x).toBe(30);
    child.layout = {};
    expect(() => scene.update()).toThrow(/cycle.*|cyclic/i);
    expect(parent.absolutePosition.x).toBe(30);
  });

  test("validators see lifecycle mutations and resolved endpoints even while disabled", async () => {
    const scene = fixtures.scene();
    const a = new LayoutNode({ name: "a", position: { x: 100, y: 200 } });
    const b = new LayoutNode({ name: "b" });
    scene.addChild(a);
    scene.addChild(b);
    const validateLayout = jest.fn(
      (context: LayoutValidationContext): undefined => {
        expect(context.scene).toBe(scene);
        expect(context.nodes).toContain(a);
        expect(context.parents.get(b)).toBe(scene);
        expect(context.relationships).toEqual([
          expect.objectContaining({
            focalNode: b,
            targetNode: a,
            key: "startToEndOf",
          }),
        ]);
        expect(b.absolutePosition.x).toBe(0);
      },
    );
    const plugin = {
      id: "validator",
      type: "Game" as const,
      disabled: true,
      validateLayout,
      afterUpdate: jest.fn(),
    };
    await scene.game.registerPlugin(plugin);
    a.run(
      Action.custom({
        callback: () => {
          b.layout = { constraints: { startToEndOf: a.uuid } };
        },
      }),
    );
    scene.update();
    expect(validateLayout).toHaveBeenCalledTimes(1);
    expect(b.absolutePosition.x).toBe(120);
    expect(plugin.afterUpdate).not.toHaveBeenCalled();
  });

  test("a rejecting validator publishes no geometry from that pass", async () => {
    const scene = fixtures.scene();
    const a = new LayoutNode({ position: { x: 100, y: 200 } });
    const b = new LayoutNode({ layout: { constraints: { startToEndOf: a } } });
    scene.addChild(a);
    scene.addChild(b);
    scene.update();
    const previous = getLayoutGeometry(a);
    const plugin = {
      id: "veto",
      type: "Game" as const,
      validateLayout: () => {
        throw new Error("layout veto");
      },
    };
    await scene.game.registerPlugin(plugin);
    a.position.x = 300;
    expect(() => scene.update()).toThrow("layout veto");
    expect(a.absolutePosition.x).toBe(100);
    expect(b.absolutePosition.x).toBe(120);
    expect(getLayoutGeometry(a)).toBe(previous);
  });

  test.each([
    { kind: "zero", makeResult: () => 0 },
    { kind: "a fulfilled Promise", makeResult: () => Promise.resolve() },
    {
      kind: "a rejected Promise",
      makeResult: () => Promise.reject(new Error("asynchronous veto")),
    },
  ])(
    "a validator returning $kind rejects the pass synchronously",
    async ({ makeResult }) => {
      const scene = fixtures.scene();
      const node = new LayoutNode({ position: { x: 100, y: 200 } });
      scene.addChild(node);
      scene.update();
      const previous = getLayoutGeometry(node);
      const validateLayout = jest.fn();
      await scene.game.registerPlugin({
        id: "invalid-layout-return",
        type: "Game",
        validateLayout,
      });
      const result = makeResult();
      const then =
        result instanceof Promise ? jest.spyOn(result, "then") : undefined;
      validateLayout.mockReturnValue(result);
      node.position.x = 300;

      try {
        expect(() => scene.update()).toThrow(
          new M2Error(
            'Plugin "invalid-layout-return" validateLayout() must return undefined. Throw an M2Error synchronously to reject the layout pass.',
          ),
        );
        expect(node.absolutePosition.x).toBe(100);
        expect(getLayoutGeometry(node)).toBe(previous);
        if (then) {
          expect(then.mock.calls.map(([, reject]) => reject)).toContainEqual(
            expect.any(Function),
          );
        }
      } finally {
        // Handle the test Promise even if the engine failed to observe it.
        await Promise.resolve(result).catch(() => undefined);
      }
    },
  );

  test("validators receive a frozen parent lookup and preserve inherited position", async () => {
    const scene = fixtures.scene();
    const parent = new LayoutNode({ position: { x: 250, y: 100 } });
    const child = new LayoutNode({ position: { x: 20, y: 10 } });
    scene.addChild(parent);
    parent.addChild(child);
    const validateLayout = jest.fn(
      (context: LayoutValidationContext): undefined => {
        if (context.parents instanceof Map) {
          context.parents.set(child, undefined);
        }
      },
    );
    await scene.game.registerPlugin({
      id: "parent-lookup-validator",
      type: "Game",
      validateLayout,
    });

    scene.update();

    const { parents } = validateLayout.mock.calls[0][0];
    expect(child.absolutePosition.x).toBe(270);
    expect(Object.isFrozen(parents)).toBe(true);
    expect(Reflect.ownKeys(parents)).toEqual(["get"]);
    expect(parents.get(child)).toBe(parent);
    expect(parents.get(parent)).toBe(scene);
    expect(parents.get(scene)).toBeUndefined();
  });

  test.each(["active-scene move", "free-node custom action"])(
    "%s publishes the target and follower for drawing and input in the same frame",
    async (actionSource) => {
      const { game, scene } = await setup();
      const target = box("target");
      const follower = box("follower");
      follower.layout = { constraints: { startToEndOf: target } };
      scene.addChild(target);
      scene.addChild(follower);
      const targetHit = jest.fn();
      const followerHit = jest.fn();
      target.onTapDown(targetHit);
      follower.onTapDown(followerHit);

      const input = inputFor(game);
      try {
        frame(game);
        expect(target.absolutePosition.x).toBe(100);
        expect(follower.absolutePosition.x).toBe(120);

        const destination = { x: 260, y: 200 };
        if (actionSource === "active-scene move") {
          target.run(Action.move({ point: destination, duration: 0 }));
        } else {
          const freeNode = new LayoutNode({ name: "free action" });
          game.addFreeNode(freeNode);
          freeNode.run(
            Action.custom({
              callback: () => {
                target.position = destination;
              },
            }),
          );
        }

        const canvas = game.canvasKit.MakeWebGLCanvasSurface("m2c2kit-canvas")?.getCanvas();
        if (!canvas) throw new Error("Could not create the test surface");
        const bounds = jest.spyOn(game.canvasKit, "LTRBRect");
        const draw = jest.spyOn(canvas, "drawRRect");
        frame(game);
        game.sceneManager.drawScenes(canvas);

        expect(target.absolutePosition).toEqual(destination);
        expect(follower.absolutePosition).toEqual({ x: 280, y: 200 });
        expect(draw).toHaveBeenCalledTimes(2);
        expect(bounds).toHaveBeenCalledWith(250, 195, 270, 205);
        expect(bounds).toHaveBeenCalledWith(270, 195, 290, 205);

        input.tap(100, 200);
        input.tap(120, 200);
        expect(targetHit).not.toHaveBeenCalled();
        expect(followerHit).not.toHaveBeenCalled();
        input.tap(260, 200);
        input.tap(280, 200);
        expect(targetHit).toHaveBeenCalledTimes(1);
        expect(followerHit).toHaveBeenCalledTimes(1);
      } finally {
        input.dispose();
      }
    },
  );

  test("final reconciliation validates fresh inputs without repeating lifecycle or simulation", async () => {
    const { game, scene } = await setup();
    const target = box("target");
    const focal = box("focal");
    focal.layout = { constraints: { startToEndOf: target } };
    scene.addChild(target);
    scene.addChild(focal);
    const action = jest.fn();
    target.run(Action.custom({ callback: action }));
    const validateLayout = jest.fn();
    const afterUpdate = jest.fn(() => {
      target.position.x = 300;
    });
    const plugin = {
      id: "reconcile",
      type: "Game" as const,
      validateLayout,
      afterUpdate,
    };
    await game.registerPlugin(plugin);
    frame(game);
    expect(target.absolutePosition.x).toBe(300);
    expect(focal.absolutePosition.x).toBe(320);
    expect(
      validateLayout.mock.calls.filter(([c]) => c.scene === scene),
    ).toHaveLength(2);
    expect(afterUpdate).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(1);
  });

  test("final reconciliation rejects newly enabled dragging before publishing", async () => {
    const { game, scene } = await setup();
    const node = box("focal");
    node.layout = { constraints: { startToStartOf: scene } };
    scene.addChild(node);
    const plugin = {
      id: "mutator",
      type: "Game" as const,
      afterUpdate: () => {
        node.draggable = true;
        node.position.x = 300;
      },
    };
    await game.registerPlugin(plugin);
    expect(() => frame(game)).toThrow(/draggable/);
    expect(node.absolutePosition.x).toBe(10);
  });

  test("active scenes and free nodes each keep their own reference scope", async () => {
    const { game, scene } = await setup();
    const free = box("free", 30, 40);
    game.addFreeNode(free);
    frame(game);
    expect(free.absolutePosition).toEqual({ x: 30, y: 40 });
    free.layout = { constraints: { startToEndOf: scene } };
    expect(() => frame(game)).toThrow(/cross-scene/);
  });

  test("reparenting between active scenes cannot execute lifecycle twice in one frame", async () => {
    const { game, scene } = await setup();
    const second = new Scene({ name: "second" });
    game.addScene(second);
    second._active = true;
    const node = new LayoutNode();
    scene.addChild(node);
    node.run(
      Action.custom({
        callback: () => {
          scene.removeChild(node);
          second.addChild(node);
        },
      }),
    );
    frame(game);
    expect(node.updateCount).toBe(1);
  });
});

describe("core eligibility using real composites", () => {
  test.each(["object", "name", "uuid"])(
    "Button bounds public, all descendants private (%s)",
    async (form) => {
      const { scene } = await setup();
      const button = new Button({
        name: "button",
        text: "Public",
        fontName: "test",
        position: { x: 100, y: 200 },
      });
      const follower = box("follower");
      scene.addChild(button);
      scene.addChild(follower);
      const ref = (n: M2Node) =>
        form === "object" ? n : form === "name" ? n.name : n.uuid;
      follower.layout = { constraints: { startToEndOf: ref(button) } };
      scene.update();
      if (!follower.layout.constraints) throw new Error("missing constraints");
      follower.layout.constraints.startToEndOf = ref(button.children[0]);
      expect(() => scene.update()).toThrow(/private descendant.*button/);
      button.text = "Rebuilt";
      expect(() => scene.update()).toThrow(
        /private descendant|missing|not found|detached/,
      );
    },
  );

  test("user Grid content and nested composite internals are private; internal timer layout works", async () => {
    const { scene } = await setup();
    const grid = new Grid({
      name: "grid",
      rows: 1,
      columns: 1,
      size: { width: 200, height: 100 },
    });
    const content = box("stable-user-content");
    content.isPartOfComposite = false;
    grid.addAtCell(content, 0, 0);
    scene.addChild(grid);
    const outer = box("outer");
    scene.addChild(outer);
    outer.layout = { constraints: { startToEndOf: grid } };
    scene.update();
    if (!outer.layout.constraints) throw new Error("missing constraints");
    outer.layout.constraints.startToEndOf = content;
    expect(() => scene.update()).toThrow(/private descendant.*grid/);
    outer.layout = {};
    const timer = new CountdownTimer({ milliseconds: 3000 });
    scene.addChild(timer);
    scene.update();
    expect(timer.children[0].children[0].absolutePosition).toEqual(
      timer.absolutePosition,
    );
  });

  test.each([
    ["draggable-focal-one-axis", 1],
    ["draggable-focal-both-axes", 2],
  ])(
    "%s draggable focal with %s constrained axes fails and runtime edits revalidate",
    (_id, axes) => {
      const scene = fixtures.scene();
      const node = new LayoutNode({ name: "drag", draggable: true });
      scene.addChild(node);
      node.layout = { constraints: { horizontalBias: 0.2 } };
      scene.update();
      if (!node.layout.constraints) throw new Error("missing constraints");
      node.layout.constraints.startToStartOf = scene;
      if (axes === 2) node.layout.constraints.topToTopOf = scene;
      expect(() => scene.update()).toThrow(/draggable/);
      node.draggable = false;
      expect(() => scene.update()).not.toThrow();
    },
  );

  test("draggable-target-and-slider draggable target/follower and a constrained Slider with its thumb remain legal", async () => {
    const { scene } = await setup();
    const target = box("drag-target");
    target.draggable = true;
    const follower = box("follower");
    follower.layout = { constraints: { startToEndOf: target } };
    const slider = new Slider({ name: "slider" });
    slider.layout = { constraints: { topToTopOf: scene } };
    scene.addChild(target);
    scene.addChild(follower);
    scene.addChild(slider);
    scene.update();
    target.position.x = 300;
    scene.update();
    expect(follower.absolutePosition.x).toBe(320);
    expect(slider.descendants.some((n) => n.draggable)).toBe(true);
  });
});

describe("resource readiness (real nodes/managers, controlled asset records)", () => {
  test("resource-pending-font-chain pending font delays a label/image/button chain, independent control renders and receives taps", async () => {
    const { game, scene } = await setup();
    game.fontManager.fonts.test.status = M2FontStatus.Loading;
    const label = new Label({
      name: "label",
      text: "x".repeat(60),
      fontName: "test",
      fontSize: 20,
      preferredMaxLayoutWidth: 300,
      position: { x: 200, y: 100 },
    });
    image(game, M2ImageStatus.Ready);
    const sprite = new Sprite({
      imageName: "pending-image",
      layout: { constraints: { topToBottomOf: label } },
    });
    const button = new Button({
      name: "dependent",
      text: "Button",
      size: { width: 120, height: 50 },
      layout: { constraints: { topToBottomOf: sprite } },
    });
    const independent = box("independent", 300, 400);
    const taps = jest.fn();
    independent.onTapDown(taps);
    for (const n of [label, sprite, button, independent]) scene.addChild(n);
    const input = inputFor(game);
    try {
      scene.update();
      expect(getLayoutGeometry(label)?.height.status).toBe("pending");
      expect(getLayoutGeometry(sprite)?.y.status).toBe("pending");
      expect(getLayoutGeometry(button)?.y.status).toBe("pending");
      input.tap(300, 400);
      expect(taps).toHaveBeenCalledTimes(1);
      const draw = jest.spyOn(independent, "draw");
      const delayedDraw = jest.spyOn(sprite, "draw");
      const canvas = game.canvasKit.MakeWebGLCanvasSurface("m2c2kit-canvas")?.getCanvas();
      if (!canvas) throw new Error("Could not create the test surface");
      scene.draw(canvas);
      expect(draw).toHaveBeenCalledTimes(1);
      expect(delayedDraw).not.toHaveBeenCalled();
      game.fontManager.fonts.test.status = M2FontStatus.Ready;
      scene.update();
      expect(label.size.height).toBe(40);
      expect(sprite.absolutePosition.y).toBe(135);
      expect(button.absolutePosition.y).toBe(175);
      expect(getLayoutGeometry(button)?.y.status).toBe("ready");
    } finally {
      input.dispose();
    }
  });

  test("resource-pending-image-pixels declared image bounds serve a ready follower before pixels; ready children are not pruned", async () => {
    const { game, scene } = await setup();
    image(game);
    const sprite = new Sprite({
      imageName: "pending-image",
      position: { x: 100, y: 200 },
      isUserInteractionEnabled: true,
    });
    const follower = box("follower");
    follower.layout = {
      constraints: { startToEndOf: sprite, topToBottomOf: sprite },
    };
    const child = box("ready-child", 0, 50);
    sprite.addChild(child);
    scene.addChild(sprite);
    scene.addChild(follower);
    const spriteHits = jest.fn();
    const followerHits = jest.fn();
    const childTapUp = jest.fn();
    sprite.onTapDown(spriteHits);
    follower.onTapDown(followerHits);
    child.onTapUp(childTapUp);
    const input = inputFor(game);
    try {
      scene.update();
      expect(follower.absolutePosition).toEqual({ x: 140, y: 220 });
      input.tap(100, 200);
      input.tap(140, 220);
      input.tap(100, 250);
      expect(spriteHits).not.toHaveBeenCalled();
      expect(followerHits).toHaveBeenCalledTimes(1);
      expect(childTapUp).toHaveBeenCalledTimes(1);
      const drawImage = jest.fn();
      const childDraw = jest.spyOn(child, "draw");
      const canvas = game.canvasKit.MakeWebGLCanvasSurface("m2c2kit-canvas")?.getCanvas();
      if (!canvas) throw new Error("Could not create the test surface");
      canvas.drawImage = drawImage;
      scene.draw(canvas);
      expect(drawImage).not.toHaveBeenCalled();
      expect(childDraw).toHaveBeenCalledTimes(1);
    } finally {
      input.dispose();
    }
  });

  test("a sprite uses live bounds for constraints until reinitialization is due", async () => {
    const { game, scene } = await setup();
    const record = image(game, M2ImageStatus.Ready);
    const surface = game.canvasKit.MakeCanvasSurface("m2c2kit-canvas");
    if (!surface) throw new Error("Could not create the test surface");
    record.canvaskitImage = surface.makeImageSnapshot();
    const sprite = new Sprite({
      imageName: record.imageName,
      position: { x: 100, y: 200 },
      isUserInteractionEnabled: true,
    });
    const follower = box("sprite-follower");
    follower.layout = {
      constraints: { startToEndOf: sprite, topToBottomOf: sprite },
    };
    scene.addChild(sprite);
    scene.addChild(follower);
    const spriteHits = jest.fn();
    sprite.onTapDown(spriteHits);
    const afterUpdate = jest.fn();
    await game.registerPlugin({
      id: "sprite-size-edits",
      type: "Game",
      afterUpdate,
    });

    const input = inputFor(game);
    try {
      frame(game);
      expect(follower.absolutePosition).toEqual({ x: 140, y: 220 });
      input.tap(145, 200);
      expect(spriteHits).not.toHaveBeenCalled();

      afterUpdate.mockImplementationOnce(() => {
        sprite.size.width = 100;
        sprite.size.height = 50;
      });
      frame(game);
      expect(follower.absolutePosition).toEqual({ x: 160, y: 230 });
      input.tap(145, 200);
      expect(spriteHits).toHaveBeenCalledTimes(1);

      afterUpdate.mockImplementationOnce(() => {
        game.imageManager.reinitializeLocalizedImages();
      });
      frame(game);
      expect(sprite.needsInitialization).toBe(true);
      expect(sprite.size).toEqual({ width: 100, height: 50 });
      expect(follower.absolutePosition).toEqual({ x: 140, y: 220 });

      frame(game);
      expect(sprite.size).toEqual({ width: 60, height: 30 });
    } finally {
      input.dispose();
    }
  });

  test("a sprite image swap supplies the new declared bounds in final reconciliation", async () => {
    const { game, scene } = await setup();
    const original = image(game);
    const replacement = {
      ...original,
      imageName: "replacement-image",
      width: 80,
      height: 40,
    };
    game.imageManager.addImage(replacement);
    const sprite = new Sprite({
      imageName: original.imageName,
      position: { x: 100, y: 200 },
    });
    const follower = box("sprite-follower");
    follower.layout = {
      constraints: { startToEndOf: sprite, topToBottomOf: sprite },
    };
    scene.addChild(sprite);
    scene.addChild(follower);
    const afterUpdate = jest.fn();
    await game.registerPlugin({
      id: "sprite-image-swap",
      type: "Game",
      afterUpdate,
    });

    frame(game);
    expect(follower.absolutePosition).toEqual({ x: 140, y: 220 });

    afterUpdate.mockImplementationOnce(() => {
      sprite.imageName = replacement.imageName;
    });
    frame(game);
    expect(sprite.needsInitialization).toBe(true);
    expect(sprite.size).toEqual({ width: 60, height: 30 });
    expect(follower.absolutePosition).toEqual({ x: 150, y: 225 });

    frame(game);
    expect(sprite.size).toEqual({ width: 80, height: 40 });
    expect(follower.absolutePosition).toEqual({ x: 150, y: 225 });
  });

  test("resource-font-change a later unknown measurement suppresses stale drawing/hits but keeps lifecycle and authored visibility", async () => {
    const { game, scene } = await setup();
    const label = new Label({
      text: "ready",
      fontName: "test",
      position: { x: 100, y: 200 },
    });
    const follower = box("follower", 200, 0);
    follower.layout = { constraints: { topToBottomOf: label } };
    scene.addChild(label);
    scene.addChild(follower);
    scene.update();
    const previousY = follower.absolutePosition.y;
    const hits = jest.fn();
    follower.onTapDown(hits);
    const input = inputFor(game);
    const callbacks = jest.fn();
    try {
      input.tap(200, previousY);
      expect(hits).toHaveBeenCalledTimes(1);
      game.fontManager.fonts.test.status = M2FontStatus.Loading;
      label.text = "changed text";
      follower.run(Action.custom({ callback: callbacks }));
      game.eventStore.clearEvents();
      scene.update();
      expect(getLayoutGeometry(follower)?.y.status).toBe("pending");
      input.tap(200, previousY);
      expect(hits).toHaveBeenCalledTimes(1);
      expect(callbacks).toHaveBeenCalledTimes(1);
      expect(follower.hidden).toBe(false);
      expect(label.hidden).toBe(false);
      expect(
        game.eventStore.getEvents().filter((e) => e.type !== "DomPointerDown"),
      ).toEqual([]);
      const draw = jest.spyOn(follower, "draw");
      const canvas = game.canvasKit
        .MakeWebGLCanvasSurface("m2c2kit-canvas")
        ?.getCanvas();
      if (!canvas) throw new Error("Could not create the test surface");
      scene.draw(canvas);
      expect(draw).not.toHaveBeenCalled();
      game.fontManager.fonts.test.status = M2FontStatus.Ready;
      scene.update();
      expect(getLayoutGeometry(follower)?.y.status).toBe("ready");
    } finally {
      input.dispose();
    }
  });

  test.each(["pointer-up", "no pointer event"])(
    "pending layout cancels a pressed and hovered follower with %s during the wait",
    async (whilePending) => {
      const { game, scene } = await setup();
      const label = new Label({
        text: "ready",
        fontName: "test",
        position: { x: 100, y: 200 },
      });
      const follower = box("follower", 200, 0);
      follower.layout = { constraints: { topToBottomOf: label } };
      scene.addChild(label);
      scene.addChild(follower);
      const tapUp = jest.fn();
      const tapUpAny = jest.fn();
      const pointerUp = jest.fn();
      const pointerLeave = jest.fn();
      follower.onTapUp(tapUp);
      follower.onTapUpAny(tapUpAny);
      follower.onPointerUp(pointerUp);
      follower.onPointerLeave(pointerLeave);
      const input = inputFor(game);
      try {
        scene.update();
        const { x, y } = follower.absolutePosition;
        input.dispatch("pointermove", x, y);
        input.dispatch("pointerdown", x, y);
        expect(follower.pressedAndWithinHitArea).toBe(true);
        expect(follower.withinHitArea).toBe(true);

        game.fontManager.fonts.test.status = M2FontStatus.Loading;
        label.text = "changed text";
        scene.update();
        expect(getLayoutGeometry(follower)?.y.status).toBe("pending");
        if (whilePending === "pointer-up") input.dispatch("pointerup", x, y);

        game.fontManager.fonts.test.status = M2FontStatus.Ready;
        scene.update();
        expect(getLayoutGeometry(follower)?.y.status).toBe("ready");
        input.dispatch("pointerup", 300, 400);
        input.dispatch("pointermove", 300, 400);
        expect(tapUp).not.toHaveBeenCalled();
        expect(tapUpAny).not.toHaveBeenCalled();
        expect(pointerUp).not.toHaveBeenCalled();
        expect(pointerLeave).not.toHaveBeenCalled();

        input.dispatch("pointerup", x, follower.absolutePosition.y);
        expect(pointerUp).toHaveBeenCalledTimes(1);
        expect(tapUpAny).not.toHaveBeenCalled();
        input.tap(x, follower.absolutePosition.y);
        expect(tapUp).toHaveBeenCalledTimes(1);
        expect(tapUpAny).toHaveBeenCalledTimes(1);
      } finally {
        input.dispose();
      }
    },
  );

  test.each([
    "canvas leave",
    "handled pointer-up",
    "invalidation in a callback",
  ])(
    "%s cancels a drag when paint is pending between layout passes",
    async (ending) => {
      const { game, scene } = await setup();
      const target = box("draggable");
      target.draggable = true;
      scene.addChild(target);
      const overlay = box("overlay", 300, 400);
      const overlayUp = jest.fn();
      overlay.onPointerUp((event) => {
        overlayUp();
        if (ending === "handled pointer-up") event.handled = true;
        if (ending === "invalidation in a callback") {
          target.fillColor = WebColors.Blue;
        }
      });
      game.addFreeNode(overlay);
      const drag = jest.fn();
      const dragEnd = jest.fn();
      target.onDrag(drag);
      target.onDragEnd(dragEnd);
      const input = inputFor(game);
      try {
        frame(game);
        input.dispatch("pointerdown", 100, 200);
        input.dispatch("pointermove", 105, 200);
        expect(target.dragging).toBe(true);
        expect(target.position.x).toBe(105);

        if (ending !== "invalidation in a callback") {
          target.fillColor = WebColors.Blue;
        }
        if (ending === "canvas leave") {
          input.dispatch("pointerleave", -1, 200);
        } else {
          input.dispatch("pointerup", 300, 400);
          expect(overlayUp).toHaveBeenCalledTimes(1);
        }
        expect(target.needsInitialization).toBe(true);

        frame(game);
        expect(target.needsInitialization).toBe(false);
        input.dispatch("pointermove", 130, 200);
        input.dispatch("pointerup", 130, 200);
        expect(target.position.x).toBe(105);
        expect(drag).not.toHaveBeenCalled();
        expect(dragEnd).not.toHaveBeenCalled();
      } finally {
        input.dispose();
      }
    },
  );

  test("a repaint from tap-down preserves the tap if ready by the next layout pass", async () => {
    const { game, scene } = await setup();
    const target = box("repainted");
    scene.addChild(target);
    target.onTapDown(() => {
      target.fillColor = WebColors.Blue;
    });
    const tapUp = jest.fn();
    target.onTapUp(tapUp);
    const input = inputFor(game);
    try {
      frame(game);
      input.dispatch("pointerdown", 100, 200);
      expect(target.needsInitialization).toBe(true);
      frame(game);
      expect(target.needsInitialization).toBe(false);
      input.dispatch("pointerup", 100, 200);
      expect(tapUp).toHaveBeenCalledTimes(1);
    } finally {
      input.dispose();
    }
  });

  test("a pointer move without callbacks checks layout hit eligibility once per idle node", async () => {
    const { game, scene } = await setup();
    const target = box("hit-target");
    scene.addChild(target);
    scene.update();
    const eligibility = jest.spyOn(LayoutReadiness, "isLayoutHitTarget");
    const input = inputFor(game);
    try {
      input.dispatch("pointermove", 300, 400);
      expect(
        eligibility.mock.calls.filter(([node]) => node === target),
      ).toHaveLength(1);
    } finally {
      input.dispose();
    }
  });

  test.each(["pointermove", "pointerleave"])(
    "%s checks eligibility again after a tap-leave listener invalidates paint",
    async (type) => {
      const { game, scene } = await setup();
      const target = box("repainted-on-leave");
      scene.addChild(target);
      const tapLeave = jest.fn(() => {
        target.fillColor = WebColors.Blue;
      });
      const pointerLeave = jest.fn();
      target.onTapLeave(tapLeave);
      target.onPointerLeave(pointerLeave);
      const input = inputFor(game);
      try {
        scene.update();
        input.dispatch("pointermove", 100, 200);
        input.dispatch("pointerdown", 100, 200);
        expect(target.withinHitArea).toBe(true);
        expect(target.pressedAndWithinHitArea).toBe(true);

        input.dispatch(type, -1, 200);
        expect(tapLeave).toHaveBeenCalledTimes(1);
        expect(target.needsInitialization).toBe(true);
        expect(pointerLeave).not.toHaveBeenCalled();
      } finally {
        input.dispose();
      }
    },
  );

  test("a pointer-move listener can invalidate the following bounds check", async () => {
    const { game, scene } = await setup();
    const target = box("repainted-on-move");
    scene.addChild(target);
    const pointerMove = jest.fn(() => {
      target.size.width = 2;
      target.fillColor = WebColors.Blue;
    });
    const pointerLeave = jest.fn();
    target.onPointerMove(pointerMove);
    target.onPointerLeave(pointerLeave);
    const input = inputFor(game);
    try {
      scene.update();
      input.dispatch("pointermove", 109, 200);
      expect(pointerMove).toHaveBeenCalledTimes(1);
      expect(target.needsInitialization).toBe(true);
      expect(pointerLeave).not.toHaveBeenCalled();
    } finally {
      input.dispose();
    }
  });

  test("zero is ready; failures, missing targets and cycles remain errors with pending fonts", async () => {
    const { game, scene } = await setup();
    const zero = new Shape({ name: "zero", rect: { width: 0, height: 0 } });
    scene.addChild(zero);
    const label = new Label({ text: "pending", fontName: "test" });
    scene.addChild(label);
    game.fontManager.fonts.test.status = M2FontStatus.Loading;
    scene.update();
    expect(getLayoutGeometry(zero)?.width).toEqual({
      status: "ready",
      value: 0,
    });
    zero.layout = { constraints: { topToBottomOf: "missing" } };
    expect(() => scene.update()).toThrow(/missing/);
    if (!zero.layout.constraints) throw new Error("missing constraints");
    zero.layout.constraints.topToBottomOf = label;
    label.layout = { constraints: { topToBottomOf: zero } };
    expect(() => scene.update()).toThrow(/cycle|cyclic/i);
    zero.layout = {};
    label.layout = {};
    game.fontManager.fonts.test.status = M2FontStatus.Error;
    expect(() => scene.update()).toThrow(/font.*test.*|test.*font/i);
    game.fontManager.fonts.test.status = M2FontStatus.Ready;
    image(game, M2ImageStatus.Error);
    scene.addChild(new Sprite({ imageName: "pending-image" }));
    expect(() => scene.update()).toThrow(/image.*pending-image/);
  });

  test("resource-font-load-error a failed deferred font fetch becomes an asset error on the next pass", async () => {
    const { game, scene } = await setup();
    const font = game.fontManager.fonts.test;
    font.status = M2FontStatus.Deferred;
    const fetching = jest
      .fn()
      .mockRejectedValue(new Error("fixture fetch failed"));
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      value: fetching,
    });
    scene.addChild(
      new Label({ name: "failed-font", text: "text", fontName: "test" }),
    );
    scene.update();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    Reflect.deleteProperty(globalThis, "fetch");
    expect(fetching).toHaveBeenCalledTimes(1);
    expect(font.status).toBe(M2FontStatus.Error);
    expect(() => scene.update()).toThrow(/failed-font.*font.*test/);
  });

  test("resource-image-load-error a deferred image element error becomes an asset error on the next pass", async () => {
    const { game, scene } = await setup();
    const record = image(game, M2ImageStatus.Deferred);
    record.svgString = '<svg xmlns="http://www.w3.org/2000/svg"/>';
    const element = document.createElement("img");
    const create = document.createElement.bind(document);
    jest
      .spyOn(document, "createElement")
      .mockImplementation((tag, options) =>
        tag === "img" ? element : create(tag, options),
      );
    scene.addChild(
      new Sprite({ name: "failed-image", imageName: "pending-image" }),
    );
    scene.update();
    expect(record.status).toBe(M2ImageStatus.Loading);
    expect(element.src).toMatch(/^data:image\/svg\+xml,/);
    element.dispatchEvent(new Event("error"));
    await Promise.resolve();
    await Promise.resolve();
    expect(record.status).toBe(M2ImageStatus.Error);
    expect(() => scene.update()).toThrow(/failed-image.*image.*pending-image/);
  });

  test("resource-image-load-error a deferred image fetch allows scene updates and reports a rejection on the next pass", async () => {
    const { game, scene } = await setup();
    const record = image(game, M2ImageStatus.Deferred);
    record.url = "https://example.test/deferred-image.png";
    const prepareDeferredImage = jest.spyOn(
      game.imageManager,
      "prepareDeferredImage",
    );
    let rejectFetch!: (error: Error) => void;
    const request = new Promise<Response>((_resolve, reject) => {
      rejectFetch = reject;
    });
    const fetching = jest.fn().mockReturnValue(request);
    const fetchDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "fetch",
    );
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      value: fetching,
    });

    try {
      const independent = new LayoutNode();
      scene.addChild(independent);
      scene.addChild(
        new Sprite({ name: "failed-fetch-image", imageName: record.imageName }),
      );
      scene.update();
      scene.update();
      expect(independent.updateCount).toBe(2);
      expect(fetching).toHaveBeenCalledTimes(1);
      expect(fetching).toHaveBeenCalledWith(record.url);
      expect(record.status).toBe(M2ImageStatus.Loading);

      const fetchError = new TypeError("fixture fetch failed");
      rejectFetch(fetchError);
      await expect(
        prepareDeferredImage.mock.results[0].value,
      ).rejects.toMatchObject({
        name: "M2Error",
        message: expect.stringMatching(/pending-image.*deferred-image\.png/),
        cause: fetchError,
      });
      expect(record.status).toBe(M2ImageStatus.Error);
      expect(() => scene.update()).toThrow(/failed-fetch-image.*pending-image/);
    } finally {
      if (fetchDescriptor) {
        Object.defineProperty(globalThis, "fetch", fetchDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, "fetch");
      }
    }
  });

  test("textline-pending-font declared TextLine width supplies horizontal geometry while its font is pending", async () => {
    const { game, scene } = await setup();
    game.fontManager.fonts.test.status = M2FontStatus.Loading;
    const text = new TextLine({
      text: "pending",
      fontName: "test",
      width: 80,
      position: { x: 100, y: 200 },
    });
    const follower = box("horizontal-follower");
    follower.layout = { constraints: { startToEndOf: text } };
    scene.addChild(text);
    scene.addChild(follower);
    scene.update();
    expect(getLayoutGeometry(text)?.width).toEqual({
      status: "ready",
      value: 80,
    });
    expect(follower.absolutePosition.x).toBe(190);
  });

  test("changing a rectangle's paint keeps its follower visible and tappable", async () => {
    const { game, scene } = await setup();
    const target = new Shape({
      name: "paint-target",
      position: { x: 100, y: 200 },
      rect: { width: 30, height: 10 },
    });
    target.size.width = 20;
    const follower = box("paint-follower");
    follower.layout = { constraints: { startToEndOf: target } };
    scene.addChild(target);
    scene.addChild(follower);
    await game.registerPlugin({
      id: "paint-change",
      type: "Game",
      afterUpdate: () => {
        target.fillColor = WebColors.Blue;
      },
    });
    frame(game);
    expect(target.needsInitialization).toBe(true);
    expect(getLayoutGeometry(target)).toMatchObject({
      width: { status: "ready", value: 20 },
      height: { status: "ready", value: 10 },
    });
    expect(getLayoutGeometry(follower)?.x).toEqual({
      status: "ready",
      value: 120,
    });

    const drawTarget = jest.spyOn(target, "draw");
    const drawFollower = jest.spyOn(follower, "draw");
    const taps = jest.fn();
    follower.onTapDown(taps);
    const surface = game.canvasKit.MakeCanvasSurface("m2c2kit-canvas");
    if (!surface) throw new Error("Could not create the test surface");
    const input = inputFor(game);
    try {
      scene.draw(surface.getCanvas());
      expect(drawTarget).not.toHaveBeenCalled();
      expect(drawFollower).toHaveBeenCalledTimes(1);
      input.tap(120, 200);
      expect(taps).toHaveBeenCalledTimes(1);
    } finally {
      input.dispose();
    }
  });

  test.each([0, 15])(
    "a circle reports its current radius %i and falls back when cleared",
    async (radius) => {
      const { game, scene } = await setup();
      const target = new Shape({
        position: { x: 100, y: 200 },
        circleOfRadius: 10,
      });
      const follower = box("circle-follower");
      follower.layout = { constraints: { startToEndOf: target } };
      scene.addChild(target);
      scene.addChild(follower);
      const afterUpdate = jest.fn();
      await game.registerPlugin({
        id: "circle-edits",
        type: "Game",
        afterUpdate,
      });

      afterUpdate.mockImplementationOnce(() => {
        target.circleOfRadius = radius;
        target.fillColor = WebColors.Blue;
      });
      frame(game);
      expect(target.needsInitialization).toBe(true);
      expect(getLayoutGeometry(target)).toMatchObject({
        width: { status: "ready", value: radius * 2 },
        height: { status: "ready", value: radius * 2 },
      });
      expect(follower.absolutePosition.x).toBe(110 + radius);

      frame(game);
      expect(target.needsInitialization).toBe(false);
      expect(follower.absolutePosition.x).toBe(110 + radius);

      afterUpdate.mockImplementationOnce(() => {
        target.circleOfRadius = undefined;
      });
      frame(game);
      expect(getLayoutGeometry(target)?.width.status).toBe("pending");
      expect(getLayoutGeometry(follower)?.x.status).toBe("pending");
      frame(game);
      expect(getLayoutGeometry(target)?.width).toEqual({
        status: "ready",
        value: 20,
      });
      expect(follower.absolutePosition.x).toBe(120);
    },
  );

  test.each([
    { edit: "a path replacement", inPlace: false },
    { edit: "an in-place edit", inPlace: true },
  ])(
    "an SVG supplies measured bounds during repaint and waits after $edit",
    async ({ inPlace }) => {
      const { game, scene } = await setup();
      const shortPath = "M0 0 H20 V10 H0 Z";
      const widePath = "M0 0 H40 V10 H0 Z";
      const makeFromSVGString = jest.fn((path: string) => ({
        getBounds: () =>
          Float32Array.of(0, 0, path === shortPath ? 20 : 40, 10),
        delete: () => undefined,
        isDeleted: () => false,
      }));
      Object.assign(game.canvasKit, {
        Path: { MakeFromSVGString: makeFromSVGString },
      });
      const path = { pathString: shortPath };
      const target = new Shape({ position: { x: 100, y: 200 }, path });
      const follower = box("svg-follower");
      follower.layout = { constraints: { startToEndOf: target } };
      const afterUpdate = jest.fn();
      await game.registerPlugin({ id: "svg-edits", type: "Game", afterUpdate });

      afterUpdate.mockImplementationOnce(() => {
        scene.addChild(target);
        scene.addChild(follower);
      });
      frame(game);
      expect(makeFromSVGString).not.toHaveBeenCalled();
      expect(getLayoutGeometry(target)?.width.status).toBe("pending");
      expect(getLayoutGeometry(follower)?.x.status).toBe("pending");

      afterUpdate.mockImplementationOnce(() => {
        target.fillColor = WebColors.Blue;
      });
      frame(game);
      expect(target.needsInitialization).toBe(true);
      expect(getLayoutGeometry(target)).toMatchObject({
        width: { status: "ready", value: 20 },
        height: { status: "ready", value: 10 },
      });
      expect(follower.absolutePosition.x).toBe(120);
      frame(game);

      if (inPlace) {
        path.pathString = widePath;
        frame(game);
        expect(target.needsInitialization).toBe(false);
        expect(getLayoutGeometry(follower)?.x).toEqual({
          status: "ready",
          value: 120,
        });
        afterUpdate.mockImplementationOnce(() => {
          target.fillColor = WebColors.Green;
        });
      } else {
        afterUpdate.mockImplementationOnce(() => {
          target.path = { pathString: widePath };
        });
      }
      frame(game);
      expect(makeFromSVGString).not.toHaveBeenCalledWith(widePath);
      expect(target.size.width).toBe(20);
      expect(getLayoutGeometry(target)?.width.status).toBe("pending");
      expect(getLayoutGeometry(follower)?.x.status).toBe("pending");

      frame(game);
      expect(makeFromSVGString).toHaveBeenCalledWith(widePath);
      expect(getLayoutGeometry(target)?.width).toEqual({
        status: "ready",
        value: 40,
      });
      expect(follower.absolutePosition.x).toBe(130);
    },
  );

  test("a sized composite using the base initializer supplies its bounds", async () => {
    class SizedComposite extends Composite {
      override warmup(): void {
        // The fixture only supplies layout bounds.
      }

      override duplicate(): Composite {
        throw new Error("The fixture is only used as a layout target");
      }
    }
    const { scene } = await setup();
    const target = new SizedComposite({ position: { x: 100, y: 200 } });
    target.size = { width: 20, height: 10 };
    const follower = box("composite-follower");
    follower.layout = { constraints: { startToEndOf: target } };
    scene.addChild(target);
    scene.addChild(follower);
    const initialize = jest.spyOn(target, "initialize");

    scene.update();
    expect(target.needsInitialization).toBe(false);
    expect(getLayoutGeometry(target)?.width).toEqual({
      status: "ready",
      value: 20,
    });
    expect(getLayoutGeometry(follower)?.x.status).toBe("ready");
    expect(follower.absolutePosition.x).toBe(120);
    scene.update();
    expect(initialize).toHaveBeenCalledTimes(1);
  });

  test("automatic TextLine has measured bounds and supports vertical constraints", async () => {
    const { game, scene } = await setup();
    const text = new TextLine({
      name: "widthless",
      text: "hello",
      fontName: "test",
      layout: { constraints: { topToTopOf: scene } },
      position: { x: 70, y: 90 },
    });
    const follower = box("follower");
    follower.layout = { constraints: { topToBottomOf: text } };
    scene.addChild(text);
    scene.addChild(follower);
    scene.update();
    expect(text.size.width).toBe(40);
    expect(text.absolutePosition.x).toBe(70);
    expect(follower.absolutePosition.y).toBe(text.size.height + 5);
    const canvas = game.canvasKit.MakeWebGLCanvasSurface("m2c2kit-canvas")?.getCanvas();
    if (!canvas) throw new Error("Could not create the test surface");
    const drawText = jest.spyOn(canvas, "drawText");
    scene.draw(canvas);
    expect(drawText).toHaveBeenCalledTimes(1);
  });

  test.each(["focal", "target"])(
    "automatic TextLine as horizontal %s measures without an authored width",
    async (role) => {
      const { scene } = await setup();
      const text = new TextLine({
        name: "widthless",
        text: "hello",
        fontName: "test",
      });
      const other = box("other");
      scene.addChild(text);
      scene.addChild(other);
      if (role === "focal")
        text.layout = { constraints: { startToStartOf: scene } };
      else other.layout = { constraints: { startToEndOf: text } };
      expect(() => scene.update()).not.toThrow();
      expect(text.size.width).toBe(40);
      text.size.width = 80;
      expect(() => scene.update()).not.toThrow();
    },
  );
});

describe("circle layout, drawing, and input", () => {
  test("a noncentral circle's painted and hit bounds follow the live layout diameter", async () => {
    const { game, scene } = await setup();
    const parent = new Shape({
      position: { x: 80, y: 160 },
      rect: { width: 10, height: 10 },
      fillColor: WebColors.Transparent,
      scale: 2,
    });
    const circle = new Shape({
      position: { x: 10, y: 20 },
      anchorPoint: { x: 0, y: 0 },
      circleOfRadius: 10,
      strokeColor: WebColors.Black,
      lineWidth: 2,
      isUserInteractionEnabled: true,
    });
    const follower = box("circle-edge-follower", 0, 300);
    follower.layout = { constraints: { startToEndOf: circle } };
    parent.addChild(circle);
    scene.addChild(parent);
    scene.addChild(follower);

    const surface = game.canvasKit.MakeCanvasSurface("m2c2kit-canvas");
    if (!surface) throw new Error("Could not create the test surface");
    const canvas = surface.getCanvas();
    const drawCircle = jest.spyOn(canvas, "drawCircle");
    const tapDown = jest.fn();
    circle.onTapDown(tapDown);
    const input = inputFor(game);
    try {
      scene.update();
      scene.draw(canvas);
      expect(circle.absolutePosition).toEqual({ x: 100, y: 200 });
      expect(circle.absoluteScale).toBe(2);
      expect(follower.absolutePosition.x).toBe(150);
      // CanvasKit receives half the scene coordinates at absolute scale 2.
      expect(drawCircle.mock.calls.map((call) => call.slice(0, 3))).toEqual([
        [60, 110, 10],
        [60, 110, 10],
      ]);
      input.tap(101, 201);
      expect(tapDown).not.toHaveBeenCalled();
      input.tap(136, 220);
      expect(tapDown).toHaveBeenCalledTimes(1);
      expect(tapDown).toHaveBeenLastCalledWith(
        expect.objectContaining({ point: { x: 18, y: 10 } }),
      );

      drawCircle.mockClear();
      circle.circleOfRadius = 25;
      scene.update();
      scene.draw(canvas);
      expect(circle.size).toEqual({ width: 20, height: 20 });
      expect(follower.absolutePosition.x).toBe(210);
      expect(drawCircle.mock.calls.map((call) => call.slice(0, 3))).toEqual([
        [75, 125, 25],
        [75, 125, 25],
      ]);
      input.tap(201, 250);
      expect(tapDown).toHaveBeenCalledTimes(1);
      input.tap(196, 250);
      expect(tapDown).toHaveBeenCalledTimes(2);
      expect(tapDown).toHaveBeenLastCalledWith(
        expect.objectContaining({ point: { x: 48, y: 25 } }),
      );
    } finally {
      input.dispose();
    }
  });

  test("a zero-radius circle supplies a layout edge and allows taps through", async () => {
    const { game, scene } = await setup();
    const behind = box("behind-circle");
    const circle = new Shape({
      position: { x: 100, y: 200 },
      circleOfRadius: 0,
      isUserInteractionEnabled: true,
    });
    const follower = box("zero-radius-follower", 0, 260);
    follower.layout = { constraints: { startToEndOf: circle } };
    scene.addChild(behind);
    scene.addChild(follower);
    scene.addChild(circle);
    const circleTap = jest.fn();
    const behindTap = jest.fn();
    circle.onTapDown(circleTap);
    behind.onTapDown(behindTap);
    const input = inputFor(game);
    try {
      scene.update();
      expect(follower.absolutePosition.x).toBe(110);
      input.tap(100, 200);
      expect(circleTap).not.toHaveBeenCalled();
      expect(behindTap).toHaveBeenCalledTimes(1);
      expect(M2c2KitHelpers.calculateNodeAbsoluteBoundingBox(circle)).toEqual({
        xMin: 100,
        xMax: 100,
        yMin: 200,
        yMax: 200,
      });
    } finally {
      input.dispose();
    }
  });

  test("shrinking a pressed and hovered circle to zero clears pointer state", async () => {
    const { game, scene } = await setup();
    const circle = new Shape({
      position: { x: 100, y: 200 },
      circleOfRadius: 10,
      isUserInteractionEnabled: true,
    });
    scene.addChild(circle);
    const tapUp = jest.fn();
    circle.onTapUp(tapUp);
    const input = inputFor(game);
    try {
      scene.update();
      input.dispatch("pointermove", 100, 200);
      input.dispatch("pointerdown", 100, 200);
      expect(circle.pressedAndWithinHitArea).toBe(true);
      expect(circle.withinHitArea).toBe(true);

      circle.circleOfRadius = 0;
      scene.update();
      expect(getLayoutGeometry(circle)?.width).toEqual({
        status: "ready",
        value: 0,
      });
      expect(circle.pressed).toBe(false);
      expect(circle.pressedAndWithinHitArea).toBe(false);
      expect(circle.withinHitArea).toBe(false);

      circle.circleOfRadius = 10;
      scene.update();
      input.dispatch("pointerup", 300, 400);
      expect(tapUp).not.toHaveBeenCalled();
      input.tap(100, 200);
      expect(tapUp).toHaveBeenCalledTimes(1);
    } finally {
      input.dispose();
    }
  });

  test("a circle that a pointer callback shrinks to zero does not receive a tap", async () => {
    const { game, scene } = await setup();
    const circle = new Shape({
      position: { x: 100, y: 200 },
      circleOfRadius: 10,
      isUserInteractionEnabled: true,
    });
    scene.addChild(circle);
    const pointerDown = jest.fn(() => {
      circle.circleOfRadius = 0;
    });
    const tapDown = jest.fn();
    circle.onPointerDown(pointerDown);
    circle.onTapDown(tapDown);
    const input = inputFor(game);
    try {
      scene.update();
      input.dispatch("pointerdown", 100, 200);
      expect(pointerDown).toHaveBeenCalledTimes(1);
      expect(tapDown).not.toHaveBeenCalled();
      expect(circle.pressed).toBe(false);
    } finally {
      input.dispose();
    }
  });
});
