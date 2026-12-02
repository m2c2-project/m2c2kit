import { Image } from "canvaskit-wasm";
import {
  Button,
  CountdownScene,
  CountdownTimer,
  Instructions,
} from "@m2c2kit/addons";
import {
  Constraints,
  Game,
  GameOptions,
  I18n,
  Label,
  Scene,
  Shape,
  Sprite,
  Transition,
  TransitionDirection,
} from "..";
import { M2NodeNewEvent, M2EventType } from "../M2Event";
import { ConstraintType } from "../ConstraintType";
import { M2FontStatus } from "../M2Font";
import { M2ImageStatus } from "../M2Image";
import { InputManager } from "../InputManager";
import {
  installParagraphDouble,
  useLayoutTestLifecycle,
} from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();

async function initializedGame(options: Partial<GameOptions> = {}) {
  const game = fixtures.game(options);
  await game.initialize();
  // Normally assigned when Game.start() sizes the viewport. Avoid its RAF loop.
  game.canvasCssWidth = 400;
  game.canvasCssHeight = 800;
  const calls = installParagraphDouble(game);
  return { game, calls };
}

function addScene(
  game: Game,
  scene = new Scene({ name: "integration-scene" }),
) {
  game.addScene(scene);
  return scene;
}

function rect(name: string, x = 0, y = 0) {
  return new Shape({
    name,
    position: { x, y },
    rect: { width: 20, height: 10 },
  });
}

function addImage(game: Game, status: M2ImageStatus = M2ImageStatus.Ready) {
  game.imageManager.addImage({
    imageName: "fixture-image",
    width: 60,
    height: 30,
    status,
    canvaskitImage: undefined,
    localize: false,
    isFallback: false,
  });
}

async function recordFixture(form: "object" | "name" | "uuid") {
  const { game } = await initializedGame({ recordEvents: true });
  game.eventStore.clearEvents();
  const scene = addScene(game);
  const target = rect("target", 100, 200);
  scene.addChild(target);
  const reference =
    form === "object" ? target : form === "name" ? target.name : target.uuid;
  const focal = new Shape({
    name: "focal",
    rect: { width: 20, height: 10 },
    layout: {
      marginStart: 7,
      constraints: {
        startToEndOf: reference,
        topToBottomOf: reference,
        horizontalBias: 0.25,
      },
    },
  });
  scene.addChild(focal);
  scene.update();
  expect(focal.absolutePosition).toEqual({ x: 127, y: 210 });
  return { game, scene, target, focal };
}

async function replayRecorded(game: Game) {
  const { game: replayGame } = await initializedGame();
  replayGame.eventStore.replay(game.eventStore.getEvents());
  replayGame.eventMaterializer.materialize(
    replayGame.eventStore.dequeueEvents(Infinity),
  );
  const scene = replayGame.scenes[0];
  scene.update();
  return { game: replayGame, scene };
}

describe("recording and duplication with real games, nodes, stores, and materializers", () => {
  test("replay resolves references only after structural events attach the nodes", async () => {
    const { game } = await recordFixture("object");
    const { game: replayGame } = await initializedGame();
    const events = game.eventStore.getEvents();
    const attachments = events.filter(
      (event) => event.type === M2EventType.NodeAddChild,
    );
    expect(() =>
      replayGame.eventMaterializer.materialize(
        events.filter((event) => event.type !== M2EventType.NodeAddChild),
      ),
    ).not.toThrow();
    const replayScene = replayGame.scenes[0];
    expect(replayScene.children).toHaveLength(0);
    replayGame.eventMaterializer.materialize(attachments);
    replayScene.update();
    expect(replayScene.descendant("focal").absolutePosition).toEqual({
      x: 127,
      y: 210,
    });
  });

  test("copy-with-positional-constraint rejects copying a scene with scene-target constraints", async () => {
    const { game } = await initializedGame();
    const scene = addScene(game);
    const focal = new Shape({
      rect: { width: 20, height: 10 },
      layout: { constraints: { startToStartOf: scene, topToTopOf: scene } },
    });
    scene.addChild(focal);
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 10, y: 5 });
    expect(() => scene.duplicate("copied-scene")).toThrow(
      /Cannot duplicate.*positional constraint/,
    );
    expect(focal.layout.constraints?.startToStartOf === scene).toBe(true);
  });

  test("object targets serialize to UUIDs and preserve bias without mutating the live layout", async () => {
    const { game, target, focal } = await recordFixture("object");
    const event = game.eventStore
      .getEvents()
      .find(
        (e) =>
          e.type === M2EventType.NodeNew &&
          (e as M2NodeNewEvent).nodeOptions.name === "focal",
      ) as M2NodeNewEvent;
    expect(event.nodeOptions.layout?.constraints).toEqual({
      startToEndOf: target.uuid,
      topToBottomOf: target.uuid,
      horizontalBias: 0.25,
    });
    expect(focal.layout.constraints?.startToEndOf).toBe(target);
  });

  test.each(["name", "uuid"] as const)(
    "preserves %s strings during serialization",
    async (form) => {
      const { game, target } = await recordFixture(form);
      const event = game.eventStore
        .getEvents()
        .find(
          (e) =>
            e.type === M2EventType.NodeNew &&
            (e as M2NodeNewEvent).nodeOptions.name === "focal",
        ) as M2NodeNewEvent;
      expect(event.nodeOptions.layout?.constraints?.startToEndOf).toBe(
        form === "name" ? target.name : target.uuid,
      );
    },
  );

  test("replay-constraint-targets object targets record, materialize, and update to identical geometry", async () => {
    const { game, focal } = await recordFixture("object");
    const replay = await replayRecorded(game);
    expect(replay.scene.descendant("focal").absolutePosition).toEqual({
      x: 127,
      y: 210,
    });
    expect(replay.scene.descendant("focal")).not.toBe(focal);
    replay.scene.update();
    expect(replay.scene.descendant("focal").absolutePosition).toEqual({
      x: 127,
      y: 210,
    });
  });

  test.each(["name", "uuid"] as const)(
    "replay-constraint-targets %s target round trip preserves live geometry",
    async (form) => {
      const { game } = await recordFixture(form);
      const replay = await replayRecorded(game);
      expect(replay.scene.descendant("focal").absolutePosition).toEqual({
        x: 127,
        y: 210,
      });
    },
  );

  test.each(["object", "name", "uuid"] as const)(
    "replay-constraint-targets scene-%s targets resolve after replay attachment events",
    async (form) => {
      const { game } = await initializedGame({ recordEvents: true });
      game.eventStore.clearEvents();
      const scene = addScene(game);
      const recorded = new Shape({
        name: "recorded",
        rect: { width: 20, height: 10 },
        layout: {
          constraints: {
            startToStartOf:
              form === "object"
                ? scene
                : form === "name"
                  ? scene.name
                  : scene.uuid,
            topToTopOf:
              form === "object"
                ? scene
                : form === "name"
                  ? scene.name
                  : scene.uuid,
          },
        },
      });
      scene.addChild(recorded);
      scene.update();
      expect(recorded.absolutePosition).toEqual({ x: 10, y: 5 });
      const replay = await replayRecorded(game);
      expect(replay.scene.descendant("recorded").absolutePosition).toEqual({
        x: 10,
        y: 5,
      });
    },
  );

  test("serializes all recognized edges and keeps layout fields and both numeric biases", async () => {
    const { game, target, focal } = await recordFixture("object");
    const constraints: Constraints = { horizontalBias: 0, verticalBias: 1 };
    const expected: Constraints = { horizontalBias: 0, verticalBias: 1 };
    Object.values(ConstraintType).forEach((key, i) => {
      constraints[key] =
        i % 3 === 0 ? target : i % 3 === 1 ? target.name : target.uuid;
      expected[key] = i % 3 === 1 ? target.name : target.uuid;
    });
    const event: M2NodeNewEvent = {
      type: M2EventType.NodeNew,
      target: focal,
      nodeType: focal.type,
      timestamp: 0,
      iso8601Timestamp: new Date(0).toISOString(),
      nodeOptions: {
        layout: { width: 0, height: 30, marginStart: -7, constraints },
      },
    };
    game.eventStore.clearEvents();
    game.eventStore.addEvent(event);
    const saved = game.eventStore.getEvents()[0] as M2NodeNewEvent;
    expect(saved.nodeOptions.layout).toEqual({
      width: 0,
      height: 30,
      marginStart: -7,
      constraints: expected,
    });
    expect(event.target === focal).toBe(true);
    expect(event.nodeOptions.layout?.constraints === constraints).toBe(true);
    expect(constraints.topToTopOf === target).toBe(true);
  });

  test("repeated public serialization preserves UUIDs and accepts frozen live options", async () => {
    const { game, target, focal } = await recordFixture("object");
    const constraints = Object.freeze({
      startToEndOf: target,
      topToBottomOf: target.uuid,
      horizontalBias: 0.25,
    });
    const layout = Object.freeze({ marginStart: 7, constraints });
    const options = Object.freeze({
      name: "focal",
      uuid: focal.uuid,
      rect: { width: 20, height: 10 },
      layout,
    });
    const event: M2NodeNewEvent = Object.freeze({
      type: M2EventType.NodeNew,
      target: focal,
      nodeType: focal.type,
      timestamp: 0,
      iso8601Timestamp: new Date(0).toISOString(),
      sequence: 100,
      nodeOptions: options,
    });
    game.eventStore.clearEvents();
    game.eventStore.addEvent(event);
    game.eventStore.addEvent(event);
    game.eventStore.addEvent(game.eventStore.getEvents()[0]);
    const saved = game.eventStore.getEvents() as M2NodeNewEvent[];
    expect(saved).toHaveLength(3);
    for (const copy of saved) {
      expect(copy.target).toBe(focal.uuid);
      expect(copy.nodeOptions.layout?.constraints).toEqual({
        startToEndOf: target.uuid,
        topToBottomOf: target.uuid,
        horizontalBias: 0.25,
      });
    }
    expect(saved[0]).toEqual(saved[1]);
    expect(saved[1]).toEqual(saved[2]);
    expect(event.target === focal).toBe(true);
    expect(event.nodeOptions === options).toBe(true);
    expect(options.layout === layout).toBe(true);
    expect(layout.constraints === constraints).toBe(true);
  });

  test.each([true, false])(
    "failed serialization leaves the live event and options intact (constraints=%s)",
    async (withConstraints) => {
      const { game, target, focal } = await recordFixture("object");
      const constraints = { startToEndOf: target };
      const options = {
        layout: withConstraints ? { constraints } : {},
        get name(): string {
          throw new Error("serialization fixture failure");
        },
      };
      const event: M2NodeNewEvent = {
        type: M2EventType.NodeNew,
        target: focal,
        nodeType: focal.type,
        timestamp: 0,
        iso8601Timestamp: new Date(0).toISOString(),
        nodeOptions: options,
      };
      game.eventStore.clearEvents();
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(() => game.eventStore.addEvent(event)).toThrow(
          "serialization fixture failure",
        );
        expect(event.target === focal).toBe(true);
        expect(event.nodeOptions === options).toBe(true);
        expect(
          options.layout.constraints ===
            (withConstraints ? constraints : undefined),
        ).toBe(true);
        expect(constraints.startToEndOf === target).toBe(true);
        expect(game.eventStore.eventQueueLength).toBe(0);
      }
    },
  );

  test.each(["object", "name", "uuid"] as const)(
    "forward %s references wait for complete scene attachment",
    async (form) => {
      const { game } = await initializedGame({ recordEvents: true });
      game.eventStore.clearEvents();
      const scene = addScene(game);
      const target = rect("later-target", 100, 200);
      const reference =
        form === "object"
          ? target
          : form === "name"
            ? target.name
            : target.uuid;
      const focal = new Shape({
        name: "forward-focal",
        rect: { width: 20, height: 10 },
        layout: {
          constraints: { startToEndOf: reference, topToBottomOf: reference },
        },
      });
      scene.addChild(focal);
      scene.addChild(target);
      scene.update();
      const { game: replay } = await initializedGame();
      replay.eventStore.replay(
        JSON.parse(JSON.stringify(game.eventStore.getEvents())),
      );
      const events = replay.eventStore.dequeueEvents(Infinity);
      // Materialize the focal constructor before its target, with attachments
      // delivered separately. Resolution belongs to the subsequent layout pass.
      const constructorOrder = [scene.name, focal.name, target.name];
      const constructors = events
        .filter((e): e is M2NodeNewEvent => e.type === M2EventType.NodeNew)
        .sort(
          (a, b) =>
            constructorOrder.findIndex((name) => name === a.nodeOptions.name) -
            constructorOrder.findIndex((name) => name === b.nodeOptions.name),
        );
      expect(() =>
        replay.eventMaterializer.materialize(constructors),
      ).not.toThrow();
      expect(replay.scenes[0].children).toHaveLength(0);
      replay.eventMaterializer.materialize(
        events.filter((e) => e.type !== M2EventType.NodeNew),
      );
      replay.scenes[0].update();
      expect(
        replay.scenes[0].descendant("forward-focal").absolutePosition,
      ).toEqual({ x: 120, y: 210 });
    },
  );

  test.each([
    ["missing-target", /missing target "missing-target"/],
    [null, /target must be a non-null node or string/],
    [12, /target must be a non-null node or string/],
    [{ invalid: true }, /target must be a non-null node or string/],
  ])(
    "malformed reference %p survives recording for a useful layout diagnostic",
    async (reference, diagnostic) => {
      const { game } = await initializedGame({ recordEvents: true });
      game.eventStore.clearEvents();
      const scene = addScene(game);
      const focal = new Shape({
        name: "invalid-focal",
        rect: { width: 20, height: 10 },
        layout: { constraints: { startToEndOf: reference } as Constraints },
      });
      scene.addChild(focal);
      const { game: replay } = await initializedGame();
      replay.eventStore.replay(
        JSON.parse(JSON.stringify(game.eventStore.getEvents())),
      );
      expect(() =>
        replay.eventMaterializer.materialize(
          replay.eventStore.dequeueEvents(Infinity),
        ),
      ).not.toThrow();
      expect(() => replay.scenes[0].update()).toThrow(diagnostic);
      expect(() => replay.scenes[0].update()).toThrow(
        /invalid-focal.*startToEndOf/,
      );
    },
  );

  test("unknown constraint keys remain available to layout validation after replay", async () => {
    const { game } = await initializedGame({ recordEvents: true });
    game.eventStore.clearEvents();
    const scene = addScene(game);
    scene.addChild(
      new Shape({
        name: "unknown-key",
        rect: { width: 20, height: 10 },
        layout: { constraints: { futureField: "keep-me" } },
      }),
    );
    const { game: replay } = await initializedGame();
    replay.eventStore.replay(
      JSON.parse(JSON.stringify(game.eventStore.getEvents())),
    );
    replay.eventMaterializer.materialize(
      replay.eventStore.dequeueEvents(Infinity),
    );
    expect(
      replay.scenes[0].descendant("unknown-key").layout.constraints
        ?.futureField,
    ).toBe("keep-me");
    expect(() => replay.scenes[0].update()).toThrow(
      /unknown-key.*futureField.*unknown key/,
    );
  });

  test("replay-layout-edits nested layout changes are recorded and replayed", async () => {
    const { game, focal } = await recordFixture("object");
    focal.layout.marginStart = 12;
    m2c2Globals.now = 16;
    focal.parent?.update();
    expect(focal.absolutePosition).toEqual({ x: 132, y: 210 });
    const replay = await replayRecorded(game);
    expect(replay.scene.descendant("focal").absolutePosition).toEqual({
      x: 132,
      y: 210,
    });
  });

  test("copy-unconstrained-layout unconstrained scene and descendants receive fresh UUIDs", async () => {
    const { scene, focal } = await recordFixture("object");
    focal.layout.constraints = {};
    const copy = scene.duplicate("copied-scene");
    const originalIds = new Set(
      [scene, ...scene.descendants].map((n) => n.uuid),
    );
    expect(
      [copy, ...copy.descendants].every((n) => !originalIds.has(n.uuid)),
    ).toBe(true);
  });

  test("copy-unconstrained-layout duplication copies layout and empty constraint objects", async () => {
    const { scene, focal } = await recordFixture("object");
    focal.layout.constraints = {};
    const copy = scene.duplicate("copied-scene");
    const copiedFocal = copy.children[1];
    expect(copiedFocal.layout).not.toBe(focal.layout);
    expect(copiedFocal.layout.constraints).not.toBe(focal.layout.constraints);
    copiedFocal.layout.marginStart = 99;
    expect(focal.layout.marginStart).toBe(7);
  });

  test.each(["object", "uuid", "name"] as const)(
    "copy-with-positional-constraint rejects internal %s references instead of remapping them",
    async (form) => {
      const { scene, focal } = await recordFixture(form);
      const reference = focal.layout.constraints?.startToEndOf;
      expect(() => scene.duplicate("copied-scene")).toThrow(
        /Cannot duplicate.*positional constraint/,
      );
      expect(focal.layout.constraints?.startToEndOf === reference).toBe(true);
    },
  );

  test("copy-with-positional-constraint rejects external references when copying a node alone", async () => {
    const { focal } = await recordFixture("object");
    expect(() => focal.duplicate("external-reference-copy")).toThrow(
      /Cannot duplicate.*positional constraint/,
    );
  });
});

describe("addon integration fixtures", () => {
  test.each([
    [false, false, false],
    [true, false, false],
    [false, true, false],
    [false, false, true],
    [true, true, false],
    [true, false, true],
    [false, true, true],
    [true, true, true],
  ])(
    "instructions-content-and-navigation Instructions title=%s text=%s image=%s",
    async (title, text, image) => {
      const { game } = await initializedGame();
      addImage(game);
      const spec = {
        title: title ? "TITLE" : undefined,
        titleFontSize: 20,
        text: text ? "x".repeat(60) : undefined,
        textFontSize: 20,
        imageName: image ? "fixture-image" : undefined,
      };
      const scenes = Instructions.create({ instructionScenes: [spec, spec] });
      game.addScenes(scenes);
      for (const scene of scenes) {
        scene.update();
        const titleNode = scene.children.find(
          (n) => n instanceof Label && n.text === "TITLE",
        );
        const textNode = scene.children.find(
          (n) => n instanceof Label && n.text === "x".repeat(60),
        );
        const imageNode = scene.children.find((n) => n instanceof Sprite);
        expect(Boolean(titleNode)).toBe(title);
        expect(Boolean(textNode)).toBe(text);
        expect(Boolean(imageNode)).toBe(image);
        if (titleNode)
          expect(titleNode.absolutePosition).toEqual({ x: 200, y: 58 });
        if (textNode)
          expect(textNode.absolutePosition).toEqual({ x: 200, y: 400 });
        if (imageNode)
          expect(imageNode.absolutePosition).toEqual({
            x: 200,
            y: text ? 365 : 400,
          });
        expect(scene.descendant("nextButton").absolutePosition).toEqual({
          x: 305.5,
          y: 695,
        });
        const childIds = scene.descendants.map((n) => n.uuid);
        m2c2Globals.now += 16;
        scene.update();
        expect(scene.descendants.map((n) => n.uuid)).toEqual(childIds);
      }
      expect(scenes[0].children.some((n) => n.name === "backButton")).toBe(
        false,
      );
      expect(scenes[1].descendant("backButton").absolutePosition).toEqual({
        x: 94.5,
        y: 695,
      });
    },
  );

  test("instructions-content-and-navigation image below text retains its specified gap", async () => {
    const { game } = await initializedGame();
    addImage(game);
    const [scene] = Instructions.create({
      instructionScenes: [
        {
          text: "x".repeat(60),
          textFontSize: 20,
          imageName: "fixture-image",
          imageAboveText: false,
          imageMarginTop: 12,
        },
      ],
    });
    game.addScene(scene);
    scene.update();
    expect(
      scene.children.find((n) => n instanceof Sprite)?.absolutePosition,
    ).toEqual({ x: 200, y: 447 });
    scene.update();
    expect(
      scene.children.find((n) => n instanceof Sprite)?.absolutePosition,
    ).toEqual({ x: 200, y: 447 });
  });

  test("countdown-scene CountdownScene positions the shape, number, and following text", async () => {
    const { game } = await initializedGame();
    const scene = addScene(game, new CountdownScene({ milliseconds: 3000 }));
    game.presentScene(scene, Transition.none());
    game.sceneManager.handleIncomingSceneTransitions();
    scene.update();
    const shape = scene.children.find((n) => n instanceof Shape);
    if (!shape) throw new Error("missing shape");
    const number = shape.children[0] as Label;
    const text = scene.children.find((n) => n instanceof Label);
    if (!text) throw new Error("missing text");
    expect(shape.absolutePosition).toEqual({ x: 200, y: 400 });
    expect(number.text).toBe("3");
    expect(number.absolutePosition).toEqual({ x: 200, y: 400 });
    expect(text.absolutePosition).toEqual({ x: 200, y: 557 });
    m2c2Globals.now = 16;
    scene.update();
    expect(text.absolutePosition).toEqual({ x: 200, y: 557 });
  });

  test("nested-countdown-timer CountdownTimer creates nested parent constraints during initialization", async () => {
    const { game } = await initializedGame();
    const scene = addScene(game);
    const timer = new CountdownTimer({
      position: { x: 100, y: 200 },
      milliseconds: 3000,
    });
    scene.addChild(timer);
    scene.update();
    const shape = timer.children[0];
    const number = shape.children[0] as Label;
    expect(timer.size).toEqual({ width: 200, height: 200 });
    expect(number.text).toBe("3");
    expect(number.absolutePosition).toEqual({ x: 100, y: 200 });
    scene.update();
    expect(timer.children[0]).toBe(shape);
    expect(shape.children[0]).toBe(number);
    expect(number.absolutePosition).toEqual({ x: 100, y: 200 });
  });

  test.each([
    [TransitionDirection.Left, 410, 210],
    [TransitionDirection.Right, -390, -190],
  ] as const)(
    "instructions-slide-timing %s slide uses current-frame scene motion for constraints",
    async (direction, start, halfway) => {
      const { game } = await initializedGame();
      const outgoing = addScene(game, new Scene({ name: "outgoing" }));
      const incoming = addScene(game, new Scene({ name: "incoming" }));
      const focal = rect("focal");
      focal.layout = {
        constraints: { startToStartOf: incoming, topToTopOf: incoming },
      };
      incoming.addChild(focal);
      game.presentScene(outgoing, Transition.none());
      game.sceneManager.handleIncomingSceneTransitions();
      outgoing.update();
      // Snapshot asset stand-in only; the transition scheduler is real. No claim
      // that a screenshot was drawn or that CanvasKit pixels have been verified.
      game.sceneManager.snapshots.push({
        delete: () => undefined,
        isDeleted: () => false,
      } as unknown as Image);
      game.presentScene(
        incoming,
        Transition.slide({ direction, duration: 500 }),
      );
      game.sceneManager.handleIncomingSceneTransitions();
      incoming.update();
      expect(focal.absolutePosition).toEqual({ x: start, y: 5 });
      m2c2Globals.now = 250;
      incoming.update();
      expect(focal.absolutePosition.x).toBeCloseTo(halfway);
    },
  );

  test("button-hit-regions actual button receives DOM taps at its hand-calculated corners and center", async () => {
    const { game } = await initializedGame();
    const scene = addScene(game);
    const button = new Button({
      name: "hit-button",
      text: "Next",
      size: { width: 125, height: 50 },
      isUserInteractionEnabled: true,
      layout: {
        marginEnd: 32,
        marginBottom: 80,
        constraints: { endToEndOf: scene, bottomToBottomOf: scene },
      },
    });
    const taps = jest.fn();
    button.onTapDown(taps);
    scene.addChild(button);
    game.presentScene(scene, Transition.none());
    game.sceneManager.handleIncomingSceneTransitions();
    scene.update();
    expect(button.absolutePosition).toEqual({ x: 305.5, y: 695 });
    const canvas = document.createElement("canvas");
    document.body.appendChild(canvas);
    const input = new InputManager(game, canvas);
    const tap = (x: number, y: number) => {
      for (const type of ["pointerdown", "pointerup"]) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperties(event, {
          offsetX: { value: x },
          offsetY: { value: y },
        });
        canvas.dispatchEvent(event);
      }
    };
    try {
      // Rectangle bounds: x=243..368, y=670..720. Points one unit inside.
      tap(244, 671);
      tap(305.5, 695);
      tap(367, 719);
      tap(240, 695);
      expect(taps).toHaveBeenCalledTimes(3);
      m2c2Globals.now = 16;
      scene.update();
      tap(305.5, 695);
      expect(taps).toHaveBeenCalledTimes(4);
    } finally {
      input.dispose();
    }
  });
});

describe("measurement scheduling (paragraph double, no claim about rendered wrapping)", () => {
  async function measured() {
    const { game, calls } = await initializedGame();
    const scene = addScene(game);
    const label = new Label({
      name: "measured-label",
      text: "x".repeat(60),
      fontSize: 20,
      preferredMaxLayoutWidth: 0,
      layout: {
        marginStart: 50,
        marginEnd: 50,
        constraints: {
          topToTopOf: scene,
          startToStartOf: scene,
          endToEndOf: scene,
        },
      },
    });
    const follower = rect("follower");
    follower.layout = {
      constraints: { topToBottomOf: label, startToStartOf: scene },
    };
    scene.addChild(follower);
    scene.addChild(label);
    return { game, calls, scene, label, follower };
  }

  test("label-parent-width existing scene-width shorthand supplies parent width minus margins", async () => {
    const { scene, label, follower, calls } = await measured();
    scene.update();
    expect(calls).toEqual([{ text: "x".repeat(60), width: 300, fontSize: 20 }]);
    expect(label.size).toEqual({ width: 300, height: 40 });
    expect(follower.absolutePosition.y).toBe(45);
    scene.update();
    expect(calls).toHaveLength(1);
  });

  test.each([
    ["label-margin-reflow", "margin"],
    ["Label", "parent width"],
  ])(
    "%s reflows after %s changes and moves its follower",
    async (_id, input) => {
      const { scene, label, follower, calls } = await measured();
      scene.update();
      expect(label.size).toEqual({ width: 300, height: 40 });
      expect(follower.absolutePosition.y).toBe(45);
      if (input === "margin") label.layout.marginStart = 150;
      else scene.size.width = 300;
      m2c2Globals.now = 16;
      scene.update();
      expect(label.size).toEqual({ width: 200, height: 60 });
      expect(calls[calls.length - 1].width).toBe(200);
      expect(follower.absolutePosition.y).toBe(65);
    },
  );

  test.each([
    ["label-text-and-font-size", "text"],
    ["label-text-and-font-size", "fontSize"],
    ["Label", "fontName"],
  ])(
    "%s %s setter remeasures and updates downstream geometry",
    async (_id, input) => {
      const { scene, label, follower, game, calls } = await measured();
      scene.update();
      if (input === "text") label.text = "x".repeat(90);
      if (input === "fontSize") label.fontSize = 30;
      if (input === "fontName") {
        game.fontManager.fonts.other = {
          ...game.fontManager.fonts.test,
          fontName: "other",
          default: false,
        };
        label.fontName = "other";
      }
      m2c2Globals.now = 16;
      scene.update();
      const height = input === "text" ? 60 : input === "fontSize" ? 90 : 40;
      expect(label.size.height).toBe(height);
      expect(follower.absolutePosition.y).toBe(height + 5);
      expect(calls).toHaveLength(2);
    },
  );

  test("locale changes remeasure translated text without manual invalidation", async () => {
    const { game, scene, label, follower } = await measured();
    game.i18n = new I18n(game, {
      locale: "en",
      translation: {
        configuration: { baseLocale: "en" },
        en: { BODY: "x".repeat(60) },
        es: { BODY: "x".repeat(90) },
      },
    });
    await game.i18n.initialize();
    label.text = "BODY";
    scene.update();
    expect(label.size.height).toBe(40);
    game.i18n.locale = "es";
    scene.update();
    expect(label.size.height).toBe(60);
    expect(follower.absolutePosition.y).toBe(65);
  });

  test("label-deferred-assets deferred font completion initializes on the next update and positions its follower", async () => {
    const { game, scene, label, follower, calls } = await measured();
    const font = game.fontManager.fonts.test;
    font.status = M2FontStatus.Deferred;
    let complete!: () => void;
    const ready = new Promise<void>((resolve) => {
      complete = resolve;
    });
    const load = jest
      .spyOn(game.fontManager, "prepareDeferredFont")
      .mockImplementation(async () => {
        font.status = M2FontStatus.Loading;
        await ready;
        font.status = M2FontStatus.Ready;
      });
    scene.update();
    expect(label.needsInitialization).toBe(true);
    expect(calls).toHaveLength(0);
    expect(load).toHaveBeenCalledTimes(1);
    complete();
    await load.mock.results[0].value;
    scene.update();
    expect(label.needsInitialization).toBe(false);
    expect(label.size).toEqual({ width: 300, height: 40 });
    expect(follower.absolutePosition.y).toBe(45);
  });

  test("resource-pending-image-pixels declared sprite dimensions remain stable through deferred image completion", async () => {
    const { game } = await initializedGame();
    const scene = addScene(game);
    addImage(game, M2ImageStatus.Deferred);
    const sprite = new Sprite({
      imageName: "fixture-image",
      position: { x: 100, y: 200 },
    });
    const follower = rect("follower");
    follower.layout = {
      constraints: { topToBottomOf: sprite, startToStartOf: scene },
    };
    scene.addChild(follower);
    scene.addChild(sprite);
    scene.update();
    expect(sprite.size).toEqual({ width: 60, height: 30 });
    expect(follower.absolutePosition.y).toBe(220);
    game.imageManager.images["fixture-image"].status = M2ImageStatus.Ready;
    scene.update();
    expect(follower.absolutePosition.y).toBe(220);
  });

  test("label-target-interval match-constraint label measures between actual sibling edges", async () => {
    const { game, calls } = await initializedGame();
    const scene = addScene(game);
    const left = rect("left", 50, 100);
    const right = rect("right", 250, 100);
    const label = new Label({
      text: "x".repeat(60),
      fontSize: 20,
      layout: {
        width: 0,
        marginStart: 10,
        marginEnd: 20,
        constraints: {
          startToEndOf: left,
          endToStartOf: right,
          topToTopOf: scene,
        },
      },
    });
    scene.addChild(left);
    scene.addChild(right);
    scene.addChild(label);
    scene.update();
    expect(calls[0].width).toBe(150);
    expect(label.size).toEqual({ width: 150, height: 80 });
    expect(label.absolutePosition.x).toBe(145);
  });
});
