import {
  Action,
  ConstraintType,
  Game,
  Label,
  M2Node,
  Scene,
  Shape,
  TextLine,
} from "@m2c2kit/core";
import * as Core from "@m2c2kit/core";
import { Physics } from "../Physics";
import { PhysicsBody } from "../PhysicsBody";
import { M2NodeExtended } from "../M2NodeExtended";
import {
  M2EventType,
  M2NodePropertyChangeEvent,
} from "../../../core/src/M2Event";
import {
  installParagraphDouble,
  installTextLineMetricsDouble,
  useLayoutTestLifecycle,
} from "../../../core/src/__tests__/LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();
const frame = (game: Game) => (game as unknown as { update(): void }).update();
const bodyOf = (node: M2Node) => node as M2NodeExtended;
const box = (name: string) =>
  new Shape({
    name,
    position: { x: 100, y: 200 },
    rect: { width: 20, height: 10 },
  });

// Physics installs prototype accessors; restore them for isolation from other tests.
let descriptors: PropertyDescriptorMap;
beforeEach(() => {
  descriptors = Object.getOwnPropertyDescriptors(M2Node.prototype);
});
afterEach(() => {
  for (const key of Object.getOwnPropertyNames(M2Node.prototype)) {
    if (!(key in descriptors)) Reflect.deleteProperty(M2Node.prototype, key);
  }
  Object.defineProperties(M2Node.prototype, descriptors);
});

async function setup(disabled = true) {
  const game = fixtures.game();
  await game.initialize();
  game.canvasCssWidth = 400;
  game.canvasCssHeight = 800;
  const physics = new Physics({ gravity: { dx: 0, dy: 1 } });
  await game.registerPlugin(physics);
  (physics as Physics & { disabled?: boolean }).disabled = disabled;
  const scene = new Scene({ name: "physics-layout" });
  game.addScene(scene);
  scene._active = true;
  const target = box("target");
  const focal = box("focal");
  scene.addChild(target);
  scene.addChild(focal);
  return { game, physics, scene, target, focal };
}

describe("physics layout exclusion at resolved scene boundaries", () => {
  test.each([8, 128])(
    "bounds physics body lookups by node count for %s layout relationships and detects attachment and removal",
    async (count) => {
      const { physics, scene, target } = await setup();
      const followers = Array.from({ length: count }, (_, i) => {
        const node = box(`follower-${i}`);
        node.layout = { constraints: { startToEndOf: target } };
        scene.addChild(node);
        return node;
      });
      let bodyReads = 0;
      const nodes = [scene, ...scene.descendants];
      const accessor = Object.getOwnPropertyDescriptor(
        M2Node.prototype,
        "physicsBody",
      );
      if (!accessor) throw new Error("Missing physicsBody accessor");
      for (const node of nodes)
        Object.defineProperty(node, "physicsBody", {
          configurable: true,
          get() {
            bodyReads++;
            return accessor.get!.call(this);
          },
          set: accessor.set,
        });
      const context = {
        scene,
        nodes,
        parents: new Map(nodes.map((n) => [n, n.parent])),
        relationships: followers.map((n) => ({
          focalNode: n,
          targetNode: target,
          key: ConstraintType.startToEndOf,
        })),
        sizingRequests: [],
      };
      // The actual plugin validator, with simulation disabled and no bodies.
      physics.validateLayout(context);
      expect(bodyReads).toBeLessThanOrEqual(nodes.length);

      // Per-pass summaries must never hide new bodies or retain removed ones.
      bodyOf(target).physicsBody = new PhysicsBody({
        rect: { width: 20, height: 10 },
      });
      expect(() => physics.validateLayout(context)).toThrow(target.uuid);
      bodyOf(target).physicsBody = undefined;
      expect(() => physics.validateLayout(context)).not.toThrow();
    },
  );

  test.each(["object", "name", "uuid"])(
    "baseline-physics-target baseline target excludes physics bodies and ancestors through %s references while fonts are pending",
    async (form) => {
      const { game, scene } = await setup();
      installParagraphDouble(game);
      game.fontManager.fonts.test.status = "Loading";
      const target = new Label({
        name: "baseline-target",
        text: "Target",
        fontName: "test",
      });
      const focal = new Label({
        name: "baseline-focal",
        text: "Focal",
        fontName: "test",
        layout: {
          constraints: {
            baselineToBaselineOf:
              form === "object"
                ? target
                : form === "name"
                  ? target.name
                  : target.uuid,
          },
        },
      });
      scene.addChild(target);
      scene.addChild(focal);
      const owner = box("baseline-body-owner");
      scene.addChild(owner);
      scene.removeChild(target);
      owner.addChild(target);
      for (const bodyNode of [target, owner]) {
        bodyOf(bodyNode).physicsBody = new PhysicsBody({
          rect: { width: 20, height: 10 },
          isDynamic: false,
        });
        expect(() => scene.update()).toThrow(
          /baselineToBaselineOf.*physicsBody/i,
        );
        expect(() => scene.update()).toThrow(bodyNode.uuid);
        bodyOf(bodyNode).physicsBody = undefined;
      }
      game.fontManager.fonts.test.status = "Ready";
      expect(() => scene.update()).not.toThrow();
    },
  );
  test.each(["body", "ancestor", "descendant"])(
    "baseline focal excludes physics %s with simulation disabled",
    async (where) => {
      const { game, scene, target: body } = await setup();
      installParagraphDouble(game);
      const target = new Label({
        name: "baseline-target",
        text: "Target",
        fontName: "test",
      });
      const focal = new Label({
        name: "baseline-focal",
        text: "Focal",
        fontName: "test",
        layout: { constraints: { baselineToBaselineOf: target } },
      });
      scene.addChild(target);
      scene.addChild(focal);
      if (where === "ancestor") {
        scene.removeChild(focal);
        body.addChild(focal);
      }
      if (where === "descendant") {
        scene.removeChild(body);
        focal.addChild(body);
      }
      bodyOf(where === "body" ? focal : body).physicsBody = new PhysicsBody({
        rect: { width: 20, height: 10 },
      });
      expect(() => scene.update()).toThrow(
        /baselineToBaselineOf.*physicsBody/i,
      );
    },
  );
  test.each(["object", "name", "uuid"])(
    "barrier-physics-member barrier membership rejects physics by %s, without a proxy loophole",
    async (form) => {
      const { scene, target } = await setup();
      const Barrier = (
        Core as unknown as {
          Barrier: new (o: {
            name: string;
            edge: "end";
            references: (M2Node | string)[];
          }) => M2Node;
        }
      ).Barrier;
      const n = new Barrier({
        name: "physics-barrier",
        edge: "end",
        references: [
          form === "object"
            ? target
            : form === "name"
              ? target.name
              : target.uuid,
        ],
      });
      scene.addChild(n);
      for (const options of [{}, { isDynamic: false }, { resting: true }]) {
        bodyOf(target).physicsBody = new PhysicsBody({
          rect: target.size,
          ...options,
        });
        expect(() => scene.update()).toThrow(/barrier.*physicsBody/i);
        expect(() => scene.update()).toThrow(target.uuid);
        expect(bodyOf(target).physicsBody?.needsInitialization).toBe(true);
        bodyOf(target).physicsBody = undefined;
      }
      expect(() => scene.update()).not.toThrow();
      const owner = box("physics-owner");
      scene.addChild(owner);
      scene.removeChild(target);
      owner.addChild(target);
      bodyOf(owner).physicsBody = new PhysicsBody({ rect: owner.size });
      expect(() => scene.update()).toThrow(owner.uuid);
    },
  );
  test.each(["body", "ancestor", "descendant"])(
    "derived barrier rejects physics %s even without followers",
    async (where) => {
      const { scene, target, focal } = await setup();
      const Barrier = (
        Core as unknown as {
          Barrier: new (o: { edge: "end"; references: M2Node[] }) => M2Node;
        }
      ).Barrier;
      const n = new Barrier({ edge: "end", references: [scene] });
      target.addChild(n);
      const owner =
        where === "body" ? n : where === "ancestor" ? target : focal;
      if (where === "descendant") {
        scene.removeChild(focal);
        n.addChild(focal);
      }
      bodyOf(owner).physicsBody = new PhysicsBody({
        rect: { width: 20, height: 10 },
      });
      expect(() => scene.update()).toThrow(/barrier.*physicsBody/i);
    },
  );
  test("barrier-physics-member barrier allows independent physics and vetoes late member body attachment before publication", async () => {
    const { game, scene, target, focal } = await setup();
    const Barrier = (
      Core as unknown as {
        Barrier: new (o: { edge: "end"; references: M2Node[] }) => M2Node;
      }
    ).Barrier;
    bodyOf(focal).physicsBody = new PhysicsBody({ rect: focal.size });
    const n = new Barrier({ edge: "end", references: [target] });
    scene.addChild(n);
    expect(() => scene.update()).not.toThrow();
    const before = { ...n.absolutePosition };
    await game.registerPlugin({
      id: "late-member-body",
      type: "Game",
      afterUpdate: () => {
        target.position.x = 300;
        bodyOf(target).physicsBody = new PhysicsBody({ rect: target.size });
      },
    });
    expect(() => frame(game)).toThrow(/barrier.*physicsBody/i);
    expect(n.absolutePosition).toEqual(before);
  });
  test.each(["body", "ancestor", "descendant"])(
    "guideline-physics-parent implicit guideline placement rejects physics %s without followers",
    async (where) => {
      const { scene, target, focal } = await setup();
      const Guideline = (
        Core as unknown as {
          Guideline: new (o: {
            name: string;
            orientation: "vertical";
            placement: { percent: number };
          }) => M2Node;
        }
      ).Guideline;
      const n = new Guideline({
        name: "physics-guide",
        orientation: "vertical",
        placement: { percent: 0.25 },
      });
      target.addChild(n);
      const owner =
        where === "body" ? n : where === "ancestor" ? target : focal;
      if (where === "descendant") {
        scene.removeChild(focal);
        n.addChild(focal);
      }
      bodyOf(owner).physicsBody = new PhysicsBody({
        rect: { width: 20, height: 10 },
      });
      const before = { ...target.absolutePosition };
      expect(() => scene.update()).toThrow(/guideline.*physicsBody/i);
      expect(target.absolutePosition).toEqual(before);
    },
  );
  test("guideline-physics-parent scene guideline may coexist with independent physics; runtime reparenting to physics rejects", async () => {
    const { scene, target } = await setup();
    const Guideline = (
      Core as unknown as {
        Guideline: new (o: {
          orientation: "vertical";
          placement: { begin: number };
        }) => M2Node;
      }
    ).Guideline;
    const n = new Guideline({
      orientation: "vertical",
      placement: { begin: 40 },
    });
    scene.addChild(n);
    bodyOf(target).physicsBody = new PhysicsBody({
      rect: { width: 20, height: 10 },
    });
    expect(() => scene.update()).not.toThrow();
    scene.removeChild(n);
    target.addChild(n);
    expect(() => scene.update()).toThrow(/guideline.*physicsBody/i);
  });
  test.each([true, false])(
    "[textline-physics-body, textline-physics-ancestor] automatic TextLine sizing rejects body/ancestor with disabled=%s and no relationships",
    async (disabled) => {
      const { game, scene } = await setup(disabled);
      const calls = installTextLineMetricsDouble(game);
      const text = new TextLine({
        name: "automatic-physics",
        text: "abc",
        fontName: "test",
        fontSize: 20,
      });
      scene.addChild(text);
      const child = box("text-physics-child");
      text.addChild(child);
      const body = new PhysicsBody({ rect: { width: 20, height: 10 } });
      bodyOf(text).physicsBody = body;
      expect(() => scene.update()).toThrow(
        /automatic-physics.*width.*physicsBody/i,
      );
      expect(calls).toHaveLength(0);
      expect(body.needsInitialization).toBe(true);
      bodyOf(text).physicsBody = undefined;
      bodyOf(child).physicsBody = body;
      expect(() => scene.update()).toThrow(child.uuid);
      expect(calls).toHaveLength(0);
      // A finite authored size selects explicit width, even without relationships.
      text.size.width = 80;
      expect(() => scene.update()).not.toThrow();
      (text as TextLine & { width: number | undefined }).width = undefined;
      expect(() => scene.update()).toThrow(child.uuid);
      bodyOf(child).physicsBody = undefined;
      expect(() => scene.update()).not.toThrow();
      expect(text.size.width).toBe(30);
    },
  );
  test("textline-physics-ancestor a late body or reparented descendant vetoes automatic width before publication, including replayed mode edits", async () => {
    const { game, scene, target } = await setup();
    installTextLineMetricsDouble(game);
    const text = new TextLine({
      name: "edited-auto",
      text: "abc",
      fontName: "test",
      fontSize: 20,
      width: 80,
    });
    scene.addChild(text);
    scene.update();
    bodyOf(target).physicsBody = new PhysicsBody({
      rect: { width: 20, height: 10 },
    });
    scene.removeChild(target);
    text.addChild(target);
    game.materializedNodes.push(text);
    game.eventMaterializer.materialize([
      {
        type: M2EventType.NodePropertyChange,
        target: text,
        uuid: text.uuid,
        property: "width",
        value: undefined,
        timestamp: 0,
        iso8601Timestamp: new Date(0).toISOString(),
      } as M2NodePropertyChangeEvent,
    ]);
    expect(() => scene.update()).toThrow(target.uuid);
    expect(text.size.width).toBe(80);
  });
  test.each(["setter", "nested", "replay"])(
    "[physics-runtime-attachment, physics-label-interval] %s edits revalidate positional targets and effective Label wrapping",
    async (mode) => {
      const { game, scene, target, focal } = await setup();
      installParagraphDouble(game);
      const label = new Label({
        name: "edited-wrapping",
        text: "text",
        fontName: "test",
        preferredMaxLayoutWidth: 200,
      });
      scene.addChild(label);
      scene.update();
      game.materializedNodes.push(focal, label);
      const apply = (node: M2Node, layout: M2Node["layout"]) => {
        if (mode === "setter") node.layout = layout;
        else if (mode === "nested") Object.assign(node.layout, layout);
        else
          game.eventMaterializer.materialize([
            {
              type: M2EventType.NodePropertyChange,
              target: node,
              uuid: node.uuid,
              property: "layout",
              value: layout,
              timestamp: 0,
              iso8601Timestamp: "",
            } as M2NodePropertyChangeEvent,
          ]);
      };
      const body = new PhysicsBody({ rect: target.size });
      bodyOf(target).physicsBody = body;
      apply(focal, { constraints: { startToEndOf: target.uuid } });
      expect(() => scene.update()).toThrow(target.uuid);
      focal.layout = {};
      bodyOf(target).physicsBody = undefined;
      bodyOf(label).physicsBody = body;
      apply(label, {
        width: 0,
        constraints: { startToStartOf: scene.uuid, endToEndOf: scene.uuid },
      });
      expect(() => scene.update()).toThrow(label.uuid);
      expect(body.needsInitialization).toBe(true);
      bodyOf(label).physicsBody = undefined;
      expect(() => scene.update()).not.toThrow();
      expect(label.size.width).toBe(400);
      // Equal layout snapshots cannot conceal attachment/removal on either path.
      bodyOf(label).physicsBody = body;
      expect(() => scene.update()).toThrow(label.uuid);
    },
  );
  test("physics-label-parent-width initialized colliders and normal viewport/authored sizes remain unchanged by rejected wrapping", async () => {
    const { game, physics, scene } = await setup(false);
    installParagraphDouble(game);
    const label = new Label({
      name: "initialized-physics-label",
      text: "ordinary intrinsic",
      fontName: "test",
      preferredMaxLayoutWidth: 200,
    });
    scene.addChild(label);
    const body = new PhysicsBody({ rect: { width: 80, height: 20 } });
    bodyOf(label).physicsBody = body;
    frame(game);
    expect(body.needsInitialization).toBe(false);
    const bounds = JSON.parse(JSON.stringify(body.body.bounds));
    (physics as Physics & { disabled?: boolean }).disabled = true;
    scene.size.width = 500;
    label.preferredMaxLayoutWidth = 0;
    expect(() => scene.update()).toThrow(label.uuid);
    expect(body.body.bounds).toEqual(bounds);
    label.preferredMaxLayoutWidth = 200;
    expect(() => scene.update()).not.toThrow();
    expect(body.body.bounds).toEqual(bounds);
  });
  test.each(["interval", "parent-width"])(
    "[physics-label-interval, physics-label-parent-width, physics-label-descendant-body] %s wrapping rejects a body on the Label or below it, with disabled simulation",
    async (mode) => {
      const { game, scene } = await setup();
      const calls = installParagraphDouble(game);
      const label = new Label({
        name: "physics-wrapping",
        text: "x".repeat(60),
        fontName: "test",
        fontSize: 20,
        ...(mode === "parent-width"
          ? { preferredMaxLayoutWidth: 0 }
          : {
              layout: {
                width: 0,
                constraints: { startToStartOf: scene, endToEndOf: scene },
              },
            }),
      });
      scene.addChild(label);
      const body = new PhysicsBody({ rect: { width: 20, height: 10 } });
      bodyOf(label).physicsBody = body;
      expect(() => scene.update()).toThrow(
        /physics-wrapping.*(width|wrapping|preferredMaxLayoutWidth)/i,
      );
      expect(calls).toHaveLength(0);
      expect(body.needsInitialization).toBe(true);
      bodyOf(label).physicsBody = undefined;
      const child = box("physics-child");
      label.addChild(child);
      bodyOf(child).physicsBody = body;
      expect(() => scene.update()).toThrow(child.uuid);
      expect(body.needsInitialization).toBe(true);
      bodyOf(child).physicsBody = undefined;
      expect(() => scene.update()).not.toThrow();
      expect(label.size.width).toBe(400);
      // Runtime wrapping edits are checked even without relationships.
      label.layout = {};
      label.preferredMaxLayoutWidth = 200;
      bodyOf(label).physicsBody = body;
      expect(() => scene.update()).not.toThrow();
      label.preferredMaxLayoutWidth = 0;
      expect(() => scene.update()).toThrow(label.uuid);
    },
  );

  test("physics-label-parent-width runtime body attachment in final reconciliation vetoes wrapping without collider mutation", async () => {
    const { game, scene } = await setup();
    installParagraphDouble(game);
    const label = new Label({
      name: "reconcile-wrapping",
      text: "text",
      fontName: "test",
      preferredMaxLayoutWidth: 0,
    });
    scene.addChild(label);
    const body = new PhysicsBody({ rect: { width: 20, height: 10 } });
    await game.registerPlugin({
      id: "attach-wrapping-body",
      type: "Game",
      afterUpdate: () => {
        bodyOf(label).physicsBody = body;
        label.layout.marginStart = 100;
      },
    });
    expect(() => frame(game)).toThrow(
      /reconcile-wrapping.*preferredMaxLayoutWidth/,
    );
    expect(label.size.width).toBe(400);
    expect(body.needsInitialization).toBe(true);
  });

  test.each(
    ["object", "name", "uuid"].flatMap((form) =>
      ["focal", "target"].map((role) => [form, role]),
    ),
  )(
    "[physics-focal, physics-target-object, physics-target-name, physics-target-uuid] initialized dynamic/static/sleeping %s reference with physics %s",
    async (form, role) => {
      const { game, physics, scene, target, focal } = await setup(false);
      const participant = role === "focal" ? focal : target;
      for (const options of [{}, { isDynamic: false }, { resting: true }]) {
        focal.layout = {};
        bodyOf(participant).physicsBody = new PhysicsBody({
          rect: participant.size,
          ...options,
        });
        (physics as Physics & { disabled?: boolean }).disabled = false;
        frame(game);
        expect(bodyOf(participant).physicsBody?.needsInitialization).toBe(
          false,
        );
        (physics as Physics & { disabled?: boolean }).disabled = true;
        const ref =
          form === "object"
            ? target
            : form === "name"
              ? target.name
              : target.uuid;
        focal.layout = { constraints: { startToEndOf: ref } };
        expect(() => scene.update()).toThrow(participant.uuid);
        bodyOf(participant).physicsBody = undefined;
      }
    },
  );
  test.each(["object", "name", "uuid"])(
    "[physics-focal, physics-target-object, physics-target-name, physics-target-uuid] physics focal and target reject %s references, even with disabled simulation",
    async (form) => {
      const { scene, target, focal } = await setup();
      const ref =
        form === "object"
          ? target
          : form === "name"
            ? target.name
            : target.uuid;
      focal.layout = { constraints: { startToEndOf: ref } };
      for (const node of [focal, target]) {
        for (const options of [{}, { isDynamic: false }, { resting: true }]) {
          bodyOf(node).physicsBody = new PhysicsBody({
            rect: node.size,
            ...options,
          });
          expect(() => scene.update()).toThrow(/physics.*|physicsBody/i);
          expect(() => scene.update()).toThrow(node.uuid);
          expect(() => scene.update()).toThrow("startToEndOf");
          expect(bodyOf(node).physicsBody?.needsInitialization).toBe(true);
          bodyOf(node).physicsBody = undefined;
        }
      }
      expect(() => scene.update()).not.toThrow();
    },
  );

  test.each(["focal-ancestor", "target-ancestor", "focal-descendant"])(
    "[physics-target-ancestor, physics-focal-descendant] rejects %s physics ownership",
    async (kind) => {
      const { scene, target, focal } = await setup();
      const physicsNode = box("physics-owner");
      bodyOf(physicsNode).physicsBody = new PhysicsBody({
        rect: physicsNode.size,
      });
      if (kind === "focal-descendant") focal.addChild(physicsNode);
      else {
        scene.addChild(physicsNode);
        const nested = kind === "focal-ancestor" ? focal : target;
        scene.removeChild(nested);
        physicsNode.addChild(nested);
      }
      focal.layout = { constraints: { topToBottomOf: target } };
      expect(() => scene.update()).toThrow(physicsNode.uuid);
      expect(() => scene.update()).toThrow("topToBottomOf");
    },
  );

  test("physics-body-and-hud legal physics and scene-anchored HUD coexist, final coordinates reflect one simulation step", async () => {
    const { game, physics, scene, target, focal } = await setup(false);
    bodyOf(target).physicsBody = new PhysicsBody({ rect: target.size });
    focal.layout = {
      constraints: { topToTopOf: scene, startToStartOf: scene },
    };
    const simulation = jest.spyOn(physics, "afterUpdate");
    m2c2Globals.deltaTime = 1000 / 60;
    frame(game);
    expect(simulation).toHaveBeenCalledTimes(1);
    expect(target.position.y).toBeGreaterThan(200);
    expect(target.absolutePosition.y).toBe(target.position.y);
    expect(focal.absolutePosition).toEqual({ x: 10, y: 5 });
  });

  test("physics-runtime-attachment body attachment/removal and nested target edits are validated every pass", async () => {
    const { scene, target, focal } = await setup();
    focal.layout = { constraints: { startToEndOf: target.uuid } };
    scene.update();
    bodyOf(target).physicsBody = new PhysicsBody({ rect: target.size });
    expect(() => scene.update()).toThrow(target.uuid);
    if (!focal.layout.constraints) throw new Error("Missing constraints");
    focal.layout.constraints.startToEndOf = scene.name;
    expect(() => scene.update()).not.toThrow();
    focal.layout.constraints.startToEndOf = target.name;
    expect(() => scene.update()).toThrow(target.uuid);
    bodyOf(target).physicsBody = undefined;
    expect(() => scene.update()).not.toThrow();
    const parent = box("body-parent");
    bodyOf(parent).physicsBody = new PhysicsBody({ rect: parent.size });
    scene.addChild(parent);
    scene.removeChild(target);
    parent.addChild(target);
    expect(() => scene.update()).toThrow(parent.uuid);
  });

  test.each(["lifecycle", "afterUpdate"])(
    "physics-runtime-attachment body added during %s is rejected before the next publication",
    async (phase) => {
      const { game, target, focal } = await setup();
      focal.layout = { constraints: { startToEndOf: target } };
      const mutate = () => {
        bodyOf(target).physicsBody = new PhysicsBody({ rect: target.size });
      };
      if (phase === "lifecycle")
        target.run(Action.custom({ callback: mutate }));
      else
        await game.registerPlugin({
          id: "attach-body",
          type: "Game",
          afterUpdate: mutate,
        });
      expect(() => frame(game)).toThrow(target.uuid);
      expect(focal.absolutePosition.x).toBe(phase === "lifecycle" ? 0 : 120);
    },
  );
});
