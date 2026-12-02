import { Action, Constraints, M2Node } from "..";
import { LayoutNode, useLayoutTestLifecycle } from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();

function pair() {
  const scene = fixtures.scene();
  const target = new LayoutNode({
    name: "target",
    position: { x: 100, y: 200 },
    size: { width: 80, height: 40 },
  });
  const focal = new LayoutNode({ name: "focal" });
  scene.addChild(target);
  scene.addChild(focal);
  return { scene, target, focal };
}

describe("fixture smoke tests", () => {
  test("fixed geometry uses the real scene tree and initializes once across two updates", () => {
    const { scene, target } = pair();
    expect(scene.game).toBeDefined();
    expect(scene.size).toEqual({ width: 400, height: 800 });
    scene.update();
    expect(target.absolutePosition).toEqual({ x: 100, y: 200 });
    expect(target.initializationCount).toBe(1);
    expect(target.updateCount).toBe(1);
    scene.update();
    expect(target.initializationCount).toBe(1);
    expect(target.updateCount).toBe(2);
  });
});

describe("edge arithmetic", () => {
  test.each([
    ["edge-top-to-top", "topToTopOf", "y", 185],
    ["edge-top-to-bottom", "topToBottomOf", "y", 225],
    ["edge-bottom-to-top", "bottomToTopOf", "y", 175],
    ["edge-bottom-to-bottom", "bottomToBottomOf", "y", 215],
    ["edge-start-to-start", "startToStartOf", "x", 70],
    ["edge-start-to-end", "startToEndOf", "x", 150],
    ["edge-end-to-start", "endToStartOf", "x", 50],
    ["edge-end-to-end", "endToEndOf", "x", 130],
  ] as const)("%s %s", (_id, key, axis, expected) => {
    const { scene, target, focal } = pair();
    focal.layout = { constraints: { [key]: target } };
    scene.update();
    expect(focal.absolutePosition[axis]).toBe(expected);
    scene.update();
    expect(focal.absolutePosition[axis]).toBe(expected);
  });

  test.each([
    ["marginTop", "topToTopOf", "y", 192],
    ["marginBottom", "bottomToBottomOf", "y", 208],
    ["marginStart", "startToStartOf", "x", 77],
    ["marginEnd", "endToEndOf", "x", 123],
  ] as const)(
    "positive-edge-margins %s applies to its focal edge",
    (margin, key, axis, expected) => {
      const { scene, target, focal } = pair();
      focal.layout = { [margin]: 7, constraints: { [key]: target } };
      scene.update();
      expect(focal.absolutePosition[axis]).toBe(expected);
    },
  );

  test.each([
    ["marginTop", "topToTopOf", "y", 178],
    ["marginBottom", "bottomToBottomOf", "y", 222],
    ["marginStart", "startToStartOf", "x", 63],
    ["marginEnd", "endToEndOf", "x", 137],
  ] as const)(
    "negative-edge-margins negative %s",
    (margin, key, axis, expected) => {
      const { scene, target, focal } = pair();
      focal.layout = { [margin]: -7, constraints: { [key]: target } };
      scene.update();
      expect(focal.absolutePosition[axis]).toBe(expected);
    },
  );

  test.each([
    [0, 20, 25],
    [0.25, 105, 207.5],
    [0.5, 190, 390],
    [1, 360, 755],
  ])("opposing-edge-bias opposing edges bias %s", (bias, x, y) => {
    const { scene, focal } = pair();
    focal.layout = {
      marginStart: 10,
      marginEnd: 30,
      marginTop: 20,
      marginBottom: 40,
      constraints: {
        startToStartOf: scene,
        endToEndOf: scene,
        topToTopOf: scene,
        bottomToBottomOf: scene,
        horizontalBias: bias,
        verticalBias: bias,
      },
    };
    scene.update();
    expect(focal.absolutePosition.x).toBeCloseTo(x);
    expect(focal.absolutePosition.y).toBeCloseTo(y);
  });

  test("translated-scaled-scene translated scene at scale 2 includes scaled margins", () => {
    const scene = fixtures.scene(undefined, {
      position: { x: 30, y: 40 },
      scale: 2,
    });
    const node = new LayoutNode({
      layout: {
        marginStart: 7,
        marginTop: 11,
        constraints: { startToStartOf: scene, topToTopOf: scene },
      },
    });
    scene.addChild(node);
    scene.update();
    expect(scene.absolutePosition).toEqual({ x: 60, y: 80 });
    expect(node.absolutePosition).toEqual({ x: 94, y: 112 });
    expect(node.absoluteScale).toBe(2);
  });

  test.each([
    ["target", { x: 0, y: 1 }, { x: 0.5, y: 0.5 }, 110, 165],
    ["focal", { x: 0.5, y: 0.5 }, { x: 0, y: 1 }, 60, 190],
  ])(
    "corner-anchors noncentral %s anchor",
    (_label, targetAnchor, focalAnchor, x, y) => {
      const { scene, target, focal } = pair();
      target.anchorPoint = targetAnchor;
      focal.anchorPoint = focalAnchor;
      focal.layout = {
        constraints: { startToStartOf: target, topToTopOf: target },
      };
      scene.update();
      expect(focal.absolutePosition).toEqual({ x, y });
    },
  );

  test("independently-scaled-nodes independently scaled target and focal extents", () => {
    const { scene, target, focal } = pair();
    target.size = { width: 20, height: 20 };
    target.scale = 3;
    focal.size.height = 20;
    focal.scale = 2;
    focal.layout = {
      constraints: { startToEndOf: target, topToBottomOf: target },
    };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 150, y: 250 });
  });

  test.each([
    ["unconstrained-x-follows-parent", "x"],
    ["unconstrained-y-follows-parent", "y"],
  ] as const)(
    "%s missing %s uses authored position on both frames",
    (_id, axis) => {
      const { scene, focal } = pair();
      focal.position = { x: 70, y: 90 };
      focal.layout = {
        constraints:
          axis === "x" ? { topToTopOf: scene } : { startToStartOf: scene },
      };
      scene.update();
      expect(focal.absolutePosition[axis]).toBe(axis === "x" ? 70 : 90);
      scene.position = { x: 30, y: 40 };
      scene.update();
      expect(focal.absolutePosition[axis]).toBe(axis === "x" ? 100 : 130);
    },
  );

  test("empty-constraints empty constraints behave as ordinary positioning", () => {
    const { scene, focal } = pair();
    focal.position = { x: 70, y: 90 };
    focal.layout = { constraints: {} };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 70, y: 90 });
    scene.position.x = 30;
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 100, y: 90 });
  });

  test.each([
    [0, 300],
    [1, 100],
  ])(
    "fixed-size-overflow-bias crossed candidates retain edge identity at bias %s",
    (bias, x) => {
      const { scene, focal } = pair();
      focal.size.width = 600;
      focal.layout = {
        constraints: {
          startToStartOf: scene,
          endToEndOf: scene,
          horizontalBias: bias,
        },
      };
      scene.update();
      expect(focal.absolutePosition.x).toBe(x);
    },
  );
});

// A sized container has no drawable anchor property at all.
class LayoutContainer extends M2Node {
  override initialize(): void {
    this.needsInitialization = false;
  }
  override duplicate(): LayoutContainer {
    return new LayoutContainer();
  }
}

describe("supported geometry", () => {
  test.each([
    ["topToTopOf", "y", 682],
    ["topToBottomOf", "y", 922],
    ["bottomToTopOf", "y", 577],
    ["bottomToBottomOf", "y", 817],
    ["startToStartOf", "x", 385],
    ["startToEndOf", "x", 865],
    ["endToStartOf", "x", 301],
    ["endToEndOf", "x", 781],
  ] as const)(
    "%s uses asymmetric anchors, own scales, and parent-unit margins",
    (key, axis, expected) => {
      const scene = fixtures.scene(undefined, {
        position: { x: 30, y: 40 },
        scale: 2,
      });
      const parent = new LayoutNode({ position: { x: 50, y: 70 }, scale: 1.5 });
      const target = new LayoutNode({
        position: { x: 100, y: 200 },
        size: { width: 80, height: 40 },
        anchorPoint: { x: 0.25, y: 0.75 },
        scale: 2,
      });
      const focal = new LayoutNode({
        position: { x: 9, y: 19 },
        anchorPoint: { x: 0.8, y: 0.2 },
        scale: 0.5,
        layout: {
          marginStart: 7,
          marginEnd: 11,
          marginTop: 13,
          marginBottom: 17,
          constraints: { [key]: target },
        },
      });
      scene.addChild(parent);
      parent.addChild(target);
      parent.addChild(focal);
      scene.update();
      expect(focal.absolutePosition[axis]).toBeCloseTo(expected);
      expect(focal.absolutePosition[axis === "x" ? "y" : "x"]).toBe(
        axis === "x" ? 277 : 187,
      );
      expect(focal.position).toEqual({ x: 9, y: 19 });
      scene.update();
      expect(focal.absolutePosition[axis]).toBeCloseTo(expected);
    },
  );

  test("plain sized containers use centered anchors as targets and focal nodes", () => {
    const scene = fixtures.scene();
    const parent = new LayoutContainer({
      position: { x: 100, y: 200 },
      scale: 2,
    });
    parent.size = { width: 80, height: 40 };
    const focal = new LayoutContainer({
      scale: 0.5,
      layout: {
        constraints: { startToStartOf: parent, bottomToBottomOf: parent },
      },
    });
    focal.size = { width: 20, height: 10 };
    expect("anchorPoint" in parent).toBe(false);
    expect("anchorPoint" in focal).toBe(false);
    scene.addChild(parent);
    parent.addChild(focal);
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 30, y: 235 });
  });

  test.each([0, 0.25, 0.5, 1])(
    "vertical overflow preserves top/bottom identity at bias %s",
    (bias) => {
      const { scene, focal } = pair();
      focal.size.height = 1000;
      // Supply bottom first to ensure property order does not define bias direction.
      focal.layout = {
        constraints: {
          bottomToBottomOf: scene,
          topToTopOf: scene,
          verticalBias: bias,
        },
      };
      scene.update();
      expect(focal.absolutePosition.y).toBe(500 - 200 * bias);
    },
  );

  test.each(["x", "y", "both"] as const)(
    "moving and scaling a nested parent updates missing %s",
    (axis) => {
      const { scene, target: parent, focal } = pair();
      scene.removeChild(focal);
      parent.addChild(focal);
      focal.position = { x: 7, y: 9 };
      focal.layout = {
        constraints:
          axis === "x"
            ? { topToTopOf: parent }
            : axis === "y"
              ? { startToStartOf: parent }
              : {},
      };
      scene.update();
      expect(focal.absolutePosition).toEqual({
        x: axis === "y" ? 70 : 107,
        y: axis === "x" ? 185 : 209,
      });
      parent.position = { x: 130, y: 240 };
      parent.scale = 2;
      scene.update();
      expect(focal.absolutePosition).toEqual({
        x: axis === "y" ? 70 : 144,
        y: axis === "x" ? 210 : 258,
      });
      expect(focal.position).toEqual({ x: 7, y: 9 });
    },
  );

  test.each(["focal", "target", "parent", "scene"] as const)(
    "rejects invalid scales on participating %s and its ancestors",
    (participant) => {
      for (const scale of [0, -1, NaN, Infinity, -Infinity]) {
        const scene = fixtures.scene();
        const parent = new LayoutNode({ name: "parent" });
        const target = new LayoutNode({ name: "target" });
        const focal = new LayoutNode({
          name: "focal",
          layout: { constraints: { startToEndOf: target } },
        });
        scene.addChild(parent);
        parent.addChild(target);
        parent.addChild(focal);
        const invalid = { focal, target, parent, scene }[participant];
        invalid.scale = scale;
        expect(() => scene.update()).toThrow(/scale.*positive.*finite/i);
        expect(() => scene.update()).toThrow(invalid.uuid);
        expect(() => scene.update()).toThrow(/startToEndOf/);
        expect(() => scene.update()).toThrow(focal.uuid);
      }
    },
  );

  test.each([1e200, 1e-200])(
    "rejects nonrepresentable inherited scale %s",
    (scale) => {
      const { scene, target, focal } = pair();
      scene.scale = scale;
      target.scale = scale;
      focal.layout = { constraints: { startToEndOf: target } };
      expect(() => scene.update()).toThrow(/scale.*positive.*finite/i);
    },
  );

  test("unrelated negative scales and empty constraints retain ordinary positioning", () => {
    const scene = fixtures.scene();
    const unrelated = new LayoutNode({
      scale: -2,
      position: { x: 10, y: 20 },
      layout: { constraints: {} },
    });
    const focal = new LayoutNode({
      layout: { constraints: { startToStartOf: scene } },
    });
    scene.addChild(unrelated);
    scene.addChild(focal);
    expect(() => scene.update()).not.toThrow();
    expect(unrelated.absoluteScale).toBe(-2);
    const ordinaryScene = fixtures.scene(undefined, { scale: -1 });
    ordinaryScene.addChild(new LayoutNode({ position: { x: 10, y: 20 } }));
    expect(() => ordinaryScene.update()).not.toThrow();
  });

  test("rotation does not alter the unrotated layout rectangle", () => {
    const { scene, target, focal } = pair();
    target.zRotation = Math.PI / 3;
    focal.zRotation = Math.PI / 4;
    focal.layout = {
      constraints: { startToEndOf: target, topToBottomOf: target },
    };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 150, y: 225 });
  });
});

describe("input validation", () => {
  test.each([
    { bottomToTopOf: "target", bottomToBottomOf: "target" },
    { topToTopOf: "target", topToBottomOf: "target" },
    { endToStartOf: "target", endToEndOf: "target" },
    { horizontalBias: -0.1 },
    { verticalBias: Infinity },
    { startToStartOf: {} },
    { startToStartOf: false },
  ])("rejects malformed constraints %j", (constraints) => {
    const { scene, focal } = pair();
    focal.layout = { constraints: constraints as unknown as Constraints };
    expect(() => scene.update()).toThrow(/focal/);
    expect(() => scene.update()).toThrow(focal.uuid);
  });

  test.each(["marginTop", "marginBottom", "marginStart", "marginEnd"])(
    "rejects nonfinite %s even without positional constraints",
    (key) => {
      const { scene, focal } = pair();
      focal.layout = { [key]: Infinity };
      expect(() => scene.update()).toThrow(key);
      expect(() => scene.update()).toThrow(focal.uuid);
    },
  );

  test.each([
    [
      "competing-edge-constraints",
      { startToStartOf: "target", startToEndOf: "target" },
      /startToStartOf|startToEndOf/,
    ],
    [
      "competing start constraints with an end constraint",
      {
        startToStartOf: "target",
        startToEndOf: "target",
        endToEndOf: "target",
      },
      /startToStartOf|startToEndOf/,
    ],
    ["unknown-constraint-key", { strtToStartOf: "target" }, /strtToStartOf/],
    [
      "bias-out-of-range",
      { startToStartOf: "target", endToEndOf: "target", horizontalBias: 1.1 },
      /horizontalBias/,
    ],
    [
      "NaN vertical bias",
      { topToTopOf: "target", verticalBias: NaN },
      /verticalBias/,
    ],
    ["numeric constraint target", { startToStartOf: 42 }, /startToStartOf/],
    ["null constraint target", { startToStartOf: null }, /startToStartOf/],
  ])(
    "%s rejects invalid constraints with focal identity and key",
    (_id, constraints, key) => {
      const { scene, focal } = pair();
      focal.layout = { constraints: constraints as unknown as Constraints };
      expect(() => scene.update()).toThrow(key);
      expect(() => scene.update()).toThrow(/focal/);
    },
  );

  test.each([NaN, Infinity, -Infinity])(
    "nonfinite-margin rejects nonfinite margin %s",
    (value) => {
      const { scene, focal, target } = pair();
      focal.layout = {
        marginStart: value,
        constraints: { startToStartOf: target },
      };
      expect(() => scene.update()).toThrow(/marginStart/);
    },
  );
});

function dag(order = [0, 1, 2]) {
  const scene = fixtures.scene();
  const nodes = ["a", "b", "c"].map(
    (name) => new LayoutNode({ name, size: { width: 20, height: 20 } }),
  );
  const [a, b, c] = nodes;
  a.layout = { constraints: { startToEndOf: b, topToTopOf: scene } };
  b.layout = { constraints: { startToEndOf: c, topToTopOf: scene } };
  c.position = { x: 100, y: 200 };
  order.forEach((i) => scene.addChild(nodes[i]));
  return { scene, a, b, c };
}

describe("dependency graph", () => {
  test("dependency-chain chain updates targets before dependents", () => {
    const { scene, a, b, c } = dag();
    scene.update();
    expect([
      a.absolutePosition.x,
      b.absolutePosition.x,
      c.absolutePosition.x,
    ]).toEqual([140, 120, 100]);
    expect([a.updateCount, b.updateCount, c.updateCount]).toEqual([1, 1, 1]);
    scene.update();
    expect([a.updateCount, b.updateCount, c.updateCount]).toEqual([2, 2, 2]);
  });

  test("dependency-diamond diamond resolves both prerequisites", () => {
    const { scene, a, b, c } = dag();
    a.layout = { constraints: { startToEndOf: b, topToBottomOf: c } };
    const d = new LayoutNode({
      name: "d",
      position: { x: 50, y: 60 },
      size: { width: 20, height: 20 },
    });
    b.layout = { constraints: { startToEndOf: d, topToTopOf: scene } };
    c.layout = { constraints: { startToStartOf: d, topToBottomOf: d } };
    scene.addChild(d);
    scene.update();
    expect(a.absolutePosition).toEqual({ x: 90, y: 100 });
    expect([
      a.updateCount,
      b.updateCount,
      c.updateCount,
      d.updateCount,
    ]).toEqual([1, 1, 1, 1]);
  });

  test("shared-target-on-both-axes repeated target on both axes is not a cycle", () => {
    const { scene, target, focal } = pair();
    focal.layout = {
      constraints: { startToEndOf: target, topToBottomOf: target },
    };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 150, y: 225 });
    expect([target.updateCount, focal.updateCount]).toEqual([1, 1]);
  });

  test.each([
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ])("resolves a dependency chain in insertion order %j %j %j", (...order) => {
    const { scene, a, b, c } = dag(order);
    scene.update();
    expect([
      a.absolutePosition.x,
      b.absolutePosition.x,
      c.absolutePosition.x,
    ]).toEqual([140, 120, 100]);
  });

  test.each([
    "self-dependency-cycle",
    "two-node-dependency-cycle",
    "disconnected-dependency-cycle",
    "dependency-cycle-with-followers",
  ])("%s reports a cycle before updating children", (kind) => {
    const { scene, a, b, c } = dag();
    a.layout = {
      constraints: { startToEndOf: kind === "self-dependency-cycle" ? a : b },
    };
    b.layout = {
      constraints: kind === "self-dependency-cycle" ? {} : { startToEndOf: a },
    };
    if (kind === "dependency-cycle-with-followers")
      c.layout = { constraints: { startToEndOf: a } };
    if (
      kind === "self-dependency-cycle" ||
      kind === "two-node-dependency-cycle"
    )
      scene.removeChild(c);
    const descendant = new LayoutNode({ name: "cycle-descendant" });
    a.addChild(descendant);
    expect(() => scene.update()).toThrow(/cycle/i);
    expect(() => scene.update()).toThrow(/\ba\b/);
    expect(() => scene.update()).toThrow(/startToEndOf/);
    expect([a.updateCount, b.updateCount, descendant.updateCount]).toEqual([
      3, 3, 3,
    ]);
    if (
      [
        "disconnected-dependency-cycle",
        "dependency-cycle-with-followers",
      ].includes(kind)
    )
      expect(c.updateCount).toBe(3);
    for (const node of [a, b, c, descendant])
      expect(node.initializationCount).toBe(
        scene.children.includes(node) || node === descendant ? 1 : 0,
      );
  });

  test("cycle diagnostic contains a deterministic closed constraint path only", () => {
    const { scene, a, b, c } = dag();
    const tail = new LayoutNode({ name: "unresolved-tail" });
    scene.addChild(tail);
    a.layout = { constraints: { startToEndOf: b, topToBottomOf: b } };
    b.layout = { constraints: { startToEndOf: a, topToBottomOf: tail } };
    c.layout = { constraints: { startToEndOf: a } };
    const calls: string[] = [];
    for (const node of [a, b, c, tail]) {
      node.onUpdate = () => calls.push(node.name);
      node.run(Action.custom({ callback: () => calls.push("action") }));
    }
    const path = /Layout task dependency cycle/;
    for (let frame = 0; frame < 2; frame++) {
      try {
        scene.update();
        throw new Error("Expected cycle rejection");
      } catch (error) {
        expect(String(error)).toMatch(path);
        expect(String(error)).not.toContain(c.uuid);
        expect(String(error)).not.toContain(tail.uuid);
      }
      m2c2Globals.now += 16;
    }
    expect(calls).toEqual([
      "unresolved-tail",
      "action",
      "c",
      "action",
      "b",
      "action",
      "a",
      "action",
      "unresolved-tail",
      "c",
      "b",
      "a",
    ]);
  });

  test("cycle search backtracks past unresolved targets outside the cycle", () => {
    const { scene, a, b, c } = dag();
    a.layout = { constraints: { topToBottomOf: c, startToEndOf: b } };
    b.layout = { constraints: { startToEndOf: a } };
    expect(() => scene.update()).toThrow(/Layout task dependency cycle/);
    expect([a.updateCount, b.updateCount, c.updateCount]).toEqual([1, 1, 1]);
  });

  test("lifecycle uses reverse insertion order with repeated edges", () => {
    const scene = fixtures.scene();
    const [a, b, c, isolated] = ["a", "b", "c", "isolated"].map(
      (name) => new LayoutNode({ name }),
    );
    a.layout = { constraints: { startToEndOf: c, topToBottomOf: c } };
    const calls: string[] = [];
    for (const node of [a, b, c, isolated]) {
      node.onUpdate = () => calls.push(node.name);
      scene.addChild(node);
    }
    scene.update();
    expect(calls).toEqual(["isolated", "c", "b", "a"]);
    expect([
      a.updateCount,
      b.updateCount,
      c.updateCount,
      isolated.updateCount,
    ]).toEqual([1, 1, 1, 1]);
  });

  test("interleaved duplicate targets do not reorder lifecycle", () => {
    const { scene, a, b, c } = dag();
    a.layout = {
      constraints: { topToBottomOf: b, bottomToTopOf: c, startToEndOf: b },
    };
    b.layout = {};
    const calls: string[] = [];
    for (const node of [a, b, c]) node.onUpdate = () => calls.push(node.name);
    scene.update();
    expect(calls).toEqual(["c", "b", "a"]);
  });

  test("independent-axis-dependencies independent X/Y relationships resolve without a node-level cycle", () => {
    const { scene, a, b } = dag();
    a.layout = { constraints: { startToEndOf: b, topToTopOf: scene } };
    b.layout = { constraints: { startToStartOf: scene, topToBottomOf: a } };
    scene.update();
    expect(a.absolutePosition).toEqual({ x: 30, y: 10 });
    expect(b.absolutePosition).toEqual({ x: 10, y: 30 });
  });
});

describe("reference resolution", () => {
  test("empty names remain valid string references", () => {
    const { scene, target, focal } = pair();
    target.name = "";
    focal.layout = { constraints: { startToEndOf: "", topToBottomOf: "" } };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 150, y: 225 });
  });

  test.each(["name", "uuid"])(
    "resolves a nested parent target by %s",
    (form) => {
      const { scene, target, focal } = pair();
      scene.removeChild(focal);
      target.addChild(focal);
      const reference = form === "name" ? target.name : target.uuid;
      focal.layout = {
        constraints: { startToStartOf: reference, topToTopOf: reference },
      };
      scene.update();
      expect(focal.absolutePosition).toEqual({ x: 70, y: 185 });
    },
  );

  test("a child resolves a parent with the same name", () => {
    const { scene, target, focal } = pair();
    scene.removeChild(focal);
    target.name = "shared";
    focal.name = "shared";
    target.addChild(focal);
    focal.layout = { constraints: { startToStartOf: "shared" } };
    scene.update();
    expect(focal.absolutePosition.x).toBe(70);
  });

  test("UUID takes precedence over a local name", () => {
    const { scene, target, focal } = pair();
    scene.addChild(new LayoutNode({ name: target.uuid }));
    focal.layout = {
      constraints: { startToEndOf: target.uuid, topToBottomOf: target.uuid },
    };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 150, y: 225 });
  });

  test("parent and sibling name collision lists both candidates", () => {
    const { scene, target, focal } = pair();
    target.name = scene.name;
    focal.layout = { constraints: { startToEndOf: scene.name } };
    for (const identity of [
      focal.uuid,
      scene.uuid,
      target.uuid,
      "startToEndOf",
      "ambiguous",
    ])
      expect(() => scene.update()).toThrow(identity);
  });

  test("scene-wide ambiguous names list all candidates", () => {
    const { scene, target, focal } = pair();
    const other = new LayoutNode({ name: "other-parent" });
    scene.addChild(other);
    const first = new LayoutNode({ name: "shared" });
    const second = new LayoutNode({ name: "shared" });
    target.addChild(first);
    other.addChild(second);
    focal.layout = { constraints: { startToEndOf: "shared" } };
    for (const identity of [
      focal.uuid,
      first.uuid,
      second.uuid,
      "startToEndOf",
      "ambiguous",
    ])
      expect(() => scene.update()).toThrow(identity);
  });

  test("a unique self-reference by name reports a cycle", () => {
    const { scene, focal } = pair();
    focal.layout = { constraints: { startToStartOf: focal.name } };
    expect(() => scene.update()).toThrow(/Layout task dependency cycle/);
  });

  test("a self-reference by name is ambiguous when another branch shares it", () => {
    const { scene, target, focal } = pair();
    const namesake = new LayoutNode({ name: focal.name });
    target.addChild(namesake);
    focal.layout = { constraints: { startToStartOf: focal.name } };
    for (const detail of [
      `ambiguous target "${focal.name}"`,
      focal.uuid,
      namesake.uuid,
    ])
      expect(() => scene.update()).toThrow(detail);
  });

  test.each(["object", "name", "uuid"])(
    "uniquely resolved cousin %s now has scene scope",
    (form) => {
      const { scene, target, focal } = pair();
      const cousin = new LayoutNode({ name: "cousin" });
      target.addChild(cousin);
      const reference =
        form === "object"
          ? cousin
          : form === "name"
            ? cousin.name
            : cousin.uuid;
      focal.layout = { constraints: { startToEndOf: reference } };
      scene.update();
      expect(focal.absolutePosition.x).toBe(120);
    },
  );

  test("ancestor target is legal; descendant inherited feedback reports its cycle", () => {
    const { scene, target, focal } = pair();
    scene.removeChild(focal);
    target.addChild(focal);
    focal.layout = { constraints: { startToEndOf: scene } };
    scene.update();
    expect(focal.absolutePosition.x).toBe(410);
    const child = new LayoutNode({ name: "descendant" });
    focal.addChild(child);
    if (!focal.layout.constraints) throw new Error("missing constraints");
    focal.layout.constraints.startToEndOf = child;
    expect(() => scene.update()).toThrow(/cycle/i);
    expect(() => scene.update()).toThrow(child.uuid);
  });

  test.each(["detached", "cross-scene"])(
    "replay registry cannot authorize a %s target",
    (scope) => {
      const { scene, focal } = pair();
      const registered = new LayoutNode({ name: "registered-target" });
      scene.game.materializedNodes.push(registered);
      if (scope === "cross-scene")
        fixtures.scene(scene.game).addChild(registered);
      focal.layout = { constraints: { startToEndOf: registered.uuid } };
      for (const identity of [
        focal.uuid,
        registered.uuid,
        "startToEndOf",
        scope,
      ])
        expect(() => scene.update()).toThrow(identity);
    },
  );

  test("object identity cannot impersonate an attached UUID", () => {
    const { scene, focal, target } = pair();
    const impostor = new LayoutNode({ name: "impostor", uuid: target.uuid });
    focal.layout = { constraints: { startToEndOf: impostor } };
    expect(() => scene.update()).toThrow(/detached/);
    expect(() => scene.update()).toThrow(/impostor/);
  });

  test("resolves after construction and observes attachment changes on update", () => {
    const scene = fixtures.scene();
    const target = new LayoutNode({
      name: "late-target",
      position: { x: 100, y: 200 },
    });
    const focal = new LayoutNode({
      name: "focal",
      layout: {
        constraints: { startToEndOf: target.uuid, topToBottomOf: target.uuid },
      },
    });
    scene.game.materializedNodes.push(target, focal);
    scene.addChild(focal);
    scene.addChild(target);
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 120, y: 210 });
    scene.removeChild(target);
    expect(() => scene.update()).toThrow(/detached/);
    scene.addChild(target);
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 120, y: 210 });
  });

  test("resolves a direct parent by object reference", () => {
    const { scene, focal } = pair();
    focal.layout = {
      constraints: { startToStartOf: scene, topToTopOf: scene },
    };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 10, y: 5 });
  });

  test.each(["object", "name", "uuid"])(
    "resolves a sibling target by %s",
    (form) => {
      const { scene, target, focal } = pair();
      const reference =
        form === "object"
          ? target
          : form === "name"
            ? target.name
            : target.uuid;
      focal.layout = {
        constraints: { startToEndOf: reference, topToBottomOf: reference },
      };
      scene.update();
      expect(focal.absolutePosition).toEqual({ x: 150, y: 225 });
    },
  );

  test("nested-parent-and-sibling-targets nested direct-parent and sibling constraints", () => {
    const { scene, target } = pair();
    const first = new LayoutNode({
      name: "nested-first",
      layout: { constraints: { startToStartOf: target, topToTopOf: target } },
    });
    const second = new LayoutNode({
      name: "nested-second",
      layout: { constraints: { startToEndOf: first, topToBottomOf: first } },
    });
    target.addChild(second);
    target.addChild(first);
    scene.update();
    expect(first.absolutePosition).toEqual({ x: 70, y: 185 });
    expect(second.absolutePosition).toEqual({ x: 90, y: 195 });
  });

  test("missing-constraint-target missing reference already throws with the missing name", () => {
    const { scene, focal } = pair();
    focal.layout = { constraints: { startToStartOf: "missing-target" } };
    expect(() => scene.update()).toThrow(/missing-target/);
  });
  test("missing-constraint-target missing target diagnostic includes focal and key", () => {
    const { scene, focal } = pair();
    focal.layout = { constraints: { startToStartOf: "missing-target" } };
    expect(() => scene.update()).toThrow(/focal/);
    expect(() => scene.update()).toThrow(/startToStartOf/);
  });

  test.each([
    ["scene-target-by-name", "name"],
    ["scene-target-by-uuid", "uuid"],
  ])("%s scene %s reference includes the root", (_id, form) => {
    const { scene, focal } = pair();
    const reference = form === "name" ? scene.name : scene.uuid;
    focal.layout = {
      constraints: { startToStartOf: reference, topToTopOf: reference },
    };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 10, y: 5 });
  });

  test("duplicate names in other parents do not hide a sibling", () => {
    const scene = fixtures.scene();
    const left = new LayoutNode({ name: "left", position: { x: 30, y: 40 } });
    const right = new LayoutNode({
      name: "right",
      position: { x: 100, y: 200 },
    });
    scene.addChild(left);
    scene.addChild(right);
    left.addChild(new LayoutNode({ name: "shared" }));
    const sibling = new LayoutNode({
      name: "shared",
      position: { x: 50, y: 60 },
    });
    const focal = new LayoutNode({
      name: "focal",
      layout: {
        constraints: { startToEndOf: "shared", topToBottomOf: "shared" },
      },
    });
    right.addChild(sibling);
    right.addChild(focal);
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 170, y: 270 });
  });

  test("cross-parent-cousin-alignment cousin target uses common coordinates", () => {
    const scene = fixtures.scene();
    const left = new LayoutNode({ name: "left", position: { x: 30, y: 40 } });
    const right = new LayoutNode({
      name: "right",
      position: { x: 100, y: 200 },
    });
    scene.addChild(left);
    scene.addChild(right);
    const target = new LayoutNode({
      name: "cousin-target",
      position: { x: 50, y: 60 },
    });
    const focal = new LayoutNode({
      name: "focal",
      layout: { constraints: { startToEndOf: target, topToBottomOf: target } },
    });
    left.addChild(target);
    right.addChild(focal);
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 100, y: 110 });
  });

  test("resolves a non-immediate ancestor as a layout target", () => {
    const { scene, target } = pair();
    const focal = new LayoutNode({
      name: "nested-focal",
      layout: { constraints: { startToStartOf: scene, topToTopOf: scene } },
    });
    target.addChild(focal);
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 10, y: 5 });
  });

  test.each(["detached", "cross-scene"])("diagnoses %s target", (scope) => {
    const { scene, focal } = pair();
    const target = new LayoutNode({ name: "invalid-target" });
    if (scope === "cross-scene") fixtures.scene().addChild(target);
    focal.layout = { constraints: { startToEndOf: target } };
    expect(() => scene.update()).toThrow(/focal/);
    expect(() => scene.update()).toThrow(/startToEndOf/);
    expect(() => scene.update()).toThrow(/invalid-target/);
  });

  test("reparenting a target updates its dependent on the next frame", () => {
    const { scene, focal, target } = pair();
    focal.layout = {
      constraints: { startToEndOf: target, topToBottomOf: target },
    };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 150, y: 225 });
    const container = new LayoutNode({
      name: "container",
      position: { x: 30, y: 40 },
    });
    scene.addChild(container);
    scene.removeChild(target);
    container.addChild(target);
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 180, y: 265 });
  });
});

describe("lifecycle", () => {
  test("parent motion updates an unconstrained axis after a valid first frame", () => {
    const { scene, focal } = pair();
    focal.layout = { constraints: { topToTopOf: scene } };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 0, y: 5 });
    scene.position = { x: 30, y: 40 };
    m2c2Globals.now = 16;
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 30, y: 45 });
  });

  test("empty scene can update twice", () => {
    const scene = fixtures.scene();
    expect(() => scene.update()).not.toThrow();
    expect(() => scene.update()).not.toThrow();
  });

  test("unconstrained siblings update in reverse insertion order", () => {
    const scene = fixtures.scene();
    const order: string[] = [];
    for (const name of ["a", "b", "c"]) {
      const node = new LayoutNode({ name });
      node.onUpdate = () => order.push(name);
      scene.addChild(node);
    }
    scene.update();
    expect(order).toEqual(["c", "b", "a"]);
    scene.update();
    expect(order).toEqual(["c", "b", "a", "c", "b", "a"]);
  });

  test("initialization and custom action run once, descendants update once per frame", () => {
    const { scene, target, focal } = pair();
    const child = new LayoutNode({ name: "child" });
    const callback = jest.fn();
    target.addChild(child);
    focal.layout = {
      constraints: { startToEndOf: target, topToBottomOf: target },
    };
    child.run(Action.custom({ callback }));
    scene.update();
    expect(callback).toHaveBeenCalledTimes(1);
    expect([target.updateCount, focal.updateCount, child.updateCount]).toEqual([
      1, 1, 1,
    ]);
    m2c2Globals.now = 16;
    scene.update();
    expect(callback).toHaveBeenCalledTimes(1);
    expect([
      target.initializationCount,
      focal.initializationCount,
      child.initializationCount,
    ]).toEqual([1, 1, 1]);
    expect([target.updateCount, focal.updateCount, child.updateCount]).toEqual([
      2, 2, 2,
    ]);
  });

  test("parent motion moves fully constrained descendants on the second update", () => {
    const { scene, target, focal } = pair();
    scene.removeChild(focal);
    target.addChild(focal);
    focal.layout = {
      constraints: { startToStartOf: target, topToTopOf: target },
    };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 70, y: 185 });
    target.position = { x: 130, y: 240 };
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 100, y: 225 });
  });
});

describe("future API fixture specifications (not executable coverage)", () => {
  test.todo(
    "[DEFERRED: future work] 400-wide RTL scene, 20-wide focal, start margin 30: focal x=360; verify bias endpoints and physical position.x",
  );
  test.todo(
    "[DEFERRED: pending repeatable Instructions scene requirements] optional Instructions title/text/image/buttons in a small viewport reports required/available height and overflow without resizing or pagination",
  );
});
