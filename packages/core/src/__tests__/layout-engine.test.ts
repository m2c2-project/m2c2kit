import { Action, M2Node, Scene } from "..";
import { M2NodeType } from "../M2NodeType";
import {
  compileLayout,
  evaluateLayout,
  getLayoutGeometry,
} from "../LayoutEngine";
import { LayoutSizeInput } from "../LayoutTask";
import { LayoutNode, useLayoutTestLifecycle } from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();
const ready = (value: number) => ({ status: "ready" as const, value });
const pending = { status: "pending" as const };
function sizes(scene: Scene): Map<M2Node, LayoutSizeInput> {
  return new Map(
    [scene, ...scene.descendants].map((node) => [
      node,
      {
        width: ready(node.size.width),
        height: ready(node.size.height),
      },
    ]),
  );
}
function run(scene: Scene, inputs = sizes(scene)) {
  return evaluateLayout(compileLayout(scene, inputs));
}
function pair() {
  const scene = fixtures.scene();
  const target = new LayoutNode({
    name: "target",
    position: { x: 100, y: 200 },
    size: { width: 80, height: 40 },
  });
  const focal = new LayoutNode({ name: "focal", position: { x: 17, y: 29 } });
  scene.addChild(focal);
  scene.addChild(target);
  return { scene, focal, target };
}

describe("scene geometry evaluator", () => {
  test.each([
    ["topToTopOf", "y", 185],
    ["topToBottomOf", "y", 225],
    ["bottomToTopOf", "y", 175],
    ["bottomToBottomOf", "y", 215],
    ["startToStartOf", "x", 70],
    ["startToEndOf", "x", 150],
    ["endToStartOf", "x", 50],
    ["endToEndOf", "x", 130],
  ] as const)(
    "applies %s and preserves the authored position on the unconstrained axis",
    (key, axis, expected) => {
      const { scene, focal, target } = pair();
      focal.layout = { constraints: { [key]: target } };
      run(scene);
      expect(focal.absolutePosition[axis]).toBe(expected);
      expect(focal.absolutePosition[axis === "x" ? "y" : "x"]).toBe(
        axis === "x" ? 29 : 17,
      );
    },
  );

  test.each([7, -7])("applies a margin of %s in parent units", (margin) => {
    const { scene, focal, target } = pair();
    scene.scale = 2;
    focal.layout = {
      marginStart: margin,
      marginBottom: margin,
      constraints: { startToEndOf: target, bottomToBottomOf: target },
    };
    run(scene);
    expect(focal.absolutePosition).toEqual({
      x: 300 + margin * 2,
      y: 430 - margin * 2,
    });
  });

  test.each([0, 0.25, 0.5, 1])(
    "bias %s preserves crossed edge identity",
    (bias) => {
      const { scene, focal } = pair();
      focal.size = { width: 600, height: 1000 };
      focal.layout = {
        constraints: {
          startToStartOf: scene,
          endToEndOf: scene,
          topToTopOf: scene,
          bottomToBottomOf: scene,
          horizontalBias: bias,
          verticalBias: bias,
        },
      };
      run(scene);
      expect(focal.absolutePosition).toEqual({
        x: 300 - 200 * bias,
        y: 500 - 200 * bias,
      });
    },
  );

  test("root coordinates, asymmetric anchors and independent scales", () => {
    const { scene, target, focal } = pair();
    scene.position = { x: 30, y: 40 };
    scene.scale = 2;
    target.anchorPoint = { x: 0, y: 1 };
    target.scale = 3;
    focal.anchorPoint = { x: 1, y: 0 };
    focal.scale = 0.5;
    focal.layout = {
      marginStart: 7,
      marginTop: 11,
      constraints: { startToEndOf: target, topToBottomOf: target },
    };
    run(scene);
    expect(scene.absolutePosition).toEqual({ x: 60, y: 80 });
    expect(focal.absolutePosition).toEqual({ x: 774, y: 502 });
    expect(focal.absoluteScale).toBe(1);
  });

  test("non-drawable containers use centered bounds; empty constraints stay ordinary", () => {
    const { scene, target, focal } = pair();
    target.isDrawable = false;
    focal.layout = { constraints: { startToEndOf: target } };
    run(scene);
    expect(focal.absolutePosition.x).toBe(150);
    focal.layout = { constraints: {} };
    run(scene);
    expect(focal.absolutePosition).toEqual({ x: 17, y: 29 });
  });

  test.each([
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ])(
    "resolves a chain with a shared target in insertion order %j %j %j",
    (...order) => {
      const scene = fixtures.scene();
      const nodes = ["a", "b", "c"].map((name) => new LayoutNode({ name }));
      const [a, b, c] = nodes;
      c.position = { x: 100, y: 100 };
      b.layout = { constraints: { startToEndOf: c, topToBottomOf: c } };
      a.layout = { constraints: { startToEndOf: b, topToBottomOf: c } };
      for (const i of order) scene.addChild(nodes[i]);
      run(scene);
      expect(a.absolutePosition).toEqual({ x: 140, y: 110 });
      expect(b.absolutePosition).toEqual({ x: 120, y: 110 });
    },
  );

  test("independent-axis-dependencies independent axes resolve without a node-level cycle", () => {
    const { scene, focal: a, target: b } = pair();
    a.layout = { constraints: { startToEndOf: b, topToTopOf: scene } };
    b.layout = { constraints: { startToStartOf: scene, topToBottomOf: a } };
    run(scene);
    expect(a.absolutePosition).toEqual({ x: 90, y: 5 });
    expect(b.absolutePosition).toEqual({ x: 40, y: 30 });
  });

  test("stable task IDs and prerequisite-to-dependent reasons", () => {
    const { scene, focal, target } = pair();
    focal.layout = {
      constraints: { startToEndOf: target, endToEndOf: target },
    };
    const program = compileLayout(scene, sizes(scene));
    expect([...program.tasks.keys()]).toContain(`${focal.uuid}:x`);
    const dependencies = program.tasks.get(`${focal.uuid}:x`)?.dependencies;
    if (!dependencies) throw new Error("missing dependencies");
    expect(dependencies.map((d) => d.taskId)).toContain(`${target.uuid}:x`);
    expect(dependencies.map((d) => d.reason).join(" ")).toMatch(
      /startToEndOf.*endToEndOf/,
    );
    expect(dependencies.map((d) => d.taskId)).not.toContain(`${scene.uuid}:x`);
    const result = evaluateLayout(program);
    expect(result.get(focal)?.x.status).toBe("ready");
  });

  test.each(["x", "y", "self"] as const)(
    "real same-axis %s cycle publishes nothing, even with pending sizes",
    (axis) => {
      const { scene, focal, target } = pair();
      run(scene);
      const previous = getLayoutGeometry(focal);
      const oldPosition = { ...target.absolutePosition };
      const horizontal = axis !== "y";
      focal.layout = {
        constraints: {
          [horizontal ? "startToEndOf" : "topToBottomOf"]:
            axis === "self" ? focal : target,
        },
      };
      if (axis !== "self")
        target.layout = {
          constraints: {
            [horizontal ? "startToEndOf" : "topToBottomOf"]: focal,
          },
        };
      const inputs = sizes(scene);
      inputs.set(focal, { width: pending, height: pending });
      target.position.x = 900;
      expect(() => evaluateLayout(compileLayout(scene, inputs))).toThrow(
        /cycle.*(startToEndOf|topToBottomOf)/i,
      );
      expect(() => compileLayout(scene, inputs)).toThrow(focal.uuid);
      expect(getLayoutGeometry(focal)).toBe(previous);
      expect(target.absolutePosition).toEqual(oldPosition);
    },
  );

  test("eligible descendant anchored independently does not acquire a false parent-X edge", () => {
    const scene = fixtures.scene();
    const parent = new LayoutNode({
      name: "parent",
      position: { x: 0, y: 60 },
    });
    const child = new LayoutNode({ name: "child" });
    scene.addChild(parent);
    parent.addChild(child);
    child.layout = { constraints: { startToStartOf: scene } };
    parent.layout = { constraints: { startToEndOf: child } };
    run(scene);
    expect(child.absolutePosition.x).toBe(10);
    expect(parent.absolutePosition.x).toBe(30);
    child.layout = {};
    expect(() => run(scene)).toThrow(/cycle.*(parent|startToEndOf)/i);
  });

  test.each(["object", "name", "uuid"])(
    "cross-parent-cousin-alignment scene-wide %s resolution with different parent transforms",
    (form) => {
      const { scene, focal, target } = pair();
      scene.removeChild(focal);
      scene.removeChild(target);
      const left = new LayoutNode({ position: { x: 10, y: 20 }, scale: 2 });
      const right = new LayoutNode({
        position: { x: 300, y: 400 },
        scale: 0.5,
      });
      scene.addChild(left);
      scene.addChild(right);
      left.addChild(target);
      right.addChild(focal);
      const ref =
        form === "object"
          ? target
          : form === "name"
            ? target.name
            : target.uuid;
      focal.layout = { marginStart: 7, constraints: { startToEndOf: ref } };
      run(scene);
      expect(target.absolutePosition).toEqual({ x: 210, y: 420 });
      expect(focal.absolutePosition).toEqual({ x: 298.5, y: 414.5 });
      scene.update();
      expect(focal.absolutePosition).toEqual({ x: 298.5, y: 414.5 });
    },
  );

  test("grandparent references and scene name/UUID keep top-left root bounds", () => {
    const { scene, focal, target } = pair();
    scene.removeChild(focal);
    target.addChild(focal);
    focal.layout = {
      constraints: { startToStartOf: scene.name, topToBottomOf: scene.uuid },
    };
    run(scene);
    expect(focal.absolutePosition).toEqual({ x: 10, y: 805 });
  });

  test.each([
    "missing",
    "detached",
    "cross-scene",
    "ambiguous",
    "unknown",
    "conflict",
    "bias",
    "margin",
  ])("invalid %s is an error while geometry is pending", (kind) => {
    const { scene, focal, target } = pair();
    focal.layout = { constraints: { startToEndOf: target } };
    if (!focal.layout.constraints) throw new Error("missing constraints");
    if (kind === "missing") focal.layout.constraints.startToEndOf = "missing";
    if (kind === "detached") scene.removeChild(target);
    if (kind === "cross-scene") {
      scene.removeChild(target);
      fixtures.scene().addChild(target);
    }
    if (kind === "ambiguous") {
      scene.removeChild(target);
      const p = new LayoutNode();
      const q = new LayoutNode();
      scene.addChild(p);
      scene.addChild(q);
      p.addChild(target);
      q.addChild(new LayoutNode({ name: "target" }));
      focal.layout.constraints.startToEndOf = "target";
    }
    if (kind === "unknown") focal.layout.constraints["typo"] = target;
    if (kind === "conflict") focal.layout.constraints.startToStartOf = target;
    if (kind === "bias") focal.layout.constraints.horizontalBias = NaN;
    if (kind === "margin") focal.layout.marginStart = Infinity;
    const inputs = sizes(scene);
    inputs.set(focal, { width: pending, height: pending });
    expect(() => run(scene, inputs)).toThrow();
    expect(getLayoutGeometry(focal)).toBeUndefined();
  });

  test.each(["object", "name", "uuid"])(
    "external private composite %s targets rejected; outer bounds allowed",
    (form) => {
      const { scene, target: composite, focal } = pair();
      composite.type = M2NodeType.Composite;
      const child = new LayoutNode({ name: "private-child" });
      composite.addChild(child);
      focal.layout = {
        constraints: {
          startToEndOf:
            form === "object"
              ? child
              : form === "name"
                ? child.name
                : child.uuid,
        },
      };
      expect(() => run(scene)).toThrow(
        /private.*private-child.*focal.*startToEndOf|startToEndOf.*private/i,
      );
      expect(() => run(scene)).toThrow(composite.uuid);
      if (!focal.layout.constraints) throw new Error("missing constraints");
      focal.layout.constraints.startToEndOf = composite;
      run(scene);
      expect(focal.absolutePosition.x).toBe(150);
    },
  );

  test("internal composite references work; nested composite privacy still applies", () => {
    const { scene, target: outer, focal } = pair();
    outer.type = M2NodeType.Composite;
    scene.removeChild(focal);
    outer.addChild(focal);
    const sibling = new LayoutNode({ name: "internal" });
    outer.addChild(sibling);
    focal.layout = {
      constraints: { startToEndOf: sibling, topToTopOf: outer },
    };
    run(scene);
    sibling.type = M2NodeType.Composite;
    const privateChild = new LayoutNode();
    sibling.addChild(privateChild);
    if (!focal.layout.constraints) throw new Error("missing constraints");
    focal.layout.constraints.startToEndOf = privateChild;
    expect(() => run(scene)).toThrow(/private/i);
  });

  test("composite may reference its own independently anchored child", () => {
    const scene = fixtures.scene();
    const c = new LayoutNode();
    c.type = M2NodeType.Composite;
    const child = new LayoutNode();
    scene.addChild(c);
    c.addChild(child);
    c.layout = { constraints: { startToEndOf: child } };
    child.layout = { constraints: { startToStartOf: scene } };
    run(scene);
    expect(c.absolutePosition.x).toBe(30);
  });

  test("draggable focal fails; legal draggable targets and bias-only dragging work", () => {
    const { scene, focal, target } = pair();
    target.draggable = true;
    focal.layout = { constraints: { startToEndOf: target } };
    run(scene);
    focal.draggable = true;
    expect(() => run(scene)).toThrow(
      /draggable.*startToEndOf|startToEndOf.*draggable/,
    );
    focal.layout = { marginStart: 7, constraints: { horizontalBias: 0.2 } };
    run(scene);
    expect(focal.absolutePosition).toEqual({ x: 17, y: 29 });
  });

  test("pending sizes propagate only through required axes, with unrelated nodes ready", () => {
    const { scene, focal, target } = pair();
    focal.layout = { constraints: { topToBottomOf: target } };
    const tail = new LayoutNode({ name: "tail" });
    focal.addChild(tail);
    const independent = new LayoutNode({ position: { x: 123, y: 456 } });
    scene.addChild(independent);
    const inputs = sizes(scene);
    inputs.set(target, { width: ready(80), height: pending });
    const result = run(scene, inputs);
    expect(result.get(target)?.y).toEqual(ready(200));
    expect(result.get(focal)?.x).toEqual(ready(17));
    expect(result.get(focal)?.y).toEqual(pending);
    expect(result.get(tail)?.y).toEqual(pending);
    expect(result.get(tail)?.x).toEqual(ready(17));
    expect(result.get(independent)?.y).toEqual(ready(456));
    inputs.set(target, { width: ready(80), height: ready(40) });
    run(scene, inputs);
    expect(focal.absolutePosition.y).toBe(225);
    expect(tail.absolutePosition.y).toBe(225);
    inputs.set(target, { width: ready(80), height: pending });
    run(scene, inputs);
    expect(getLayoutGeometry(focal)?.y).toEqual(pending); // retained numbers are not current geometry
    expect(getLayoutGeometry(tail)?.y).toEqual(pending);
    expect(focal.hidden).toBe(false);
  });

  test("declared geometry works before initialization; zero is valid geometry", () => {
    const { scene, focal, target } = pair();
    focal.layout = {
      constraints: { startToEndOf: target, topToBottomOf: target },
    };
    const inputs = sizes(scene);
    inputs.set(target, { width: ready(0), height: ready(0) });
    run(scene, inputs);
    expect(target.needsInitialization).toBe(true);
    expect(focal.absolutePosition).toEqual({ x: 110, y: 205 });
    expect(target.size).toEqual({ width: 80, height: 40 }); // effective inputs do not rewrite authored sizes
  });

  test("pending focal size does not block ordinary position, but does block constraints", () => {
    const { scene, focal, target } = pair();
    const inputs = sizes(scene);
    inputs.set(focal, { width: pending, height: pending });
    let result = run(scene, inputs);
    expect(result.get(focal)?.x).toEqual(ready(17));
    focal.layout = { constraints: { startToEndOf: target } };
    result = run(scene, inputs);
    expect(result.get(focal)?.x).toEqual(pending);
    expect(result.get(focal)?.y).toEqual(ready(29));
  });

  test.each([NaN, Infinity, -1])(
    "invalid ready dimension %s prevents all publication",
    (bad) => {
      const { scene, focal, target } = pair();
      run(scene);
      const old = getLayoutGeometry(focal);
      const oldPosition = { ...focal.absolutePosition };
      focal.position.x = 999;
      const inputs = sizes(scene);
      inputs.set(target, { width: ready(bad), height: pending });
      expect(() => run(scene, inputs)).toThrow(/width.*finite.*nonnegative/i);
      expect(getLayoutGeometry(focal)).toBe(old);
      expect(focal.absolutePosition).toEqual(oldPosition);
    },
  );

  test.each([0, -1, Infinity, NaN])(
    "invalid participating scale %s fails even when sizes pending",
    (scale) => {
      const { scene, focal, target } = pair();
      scene.scale = scale;
      focal.layout = { constraints: { startToEndOf: target } };
      const inputs = sizes(scene);
      inputs.set(focal, { width: pending, height: pending });
      expect(() => run(scene, inputs)).toThrow(/scale.*positive.*finite/i);
      expect(getLayoutGeometry(scene)).toBeUndefined();
    },
  );

  test("unrelated unconstrained negative scale remains allowed", () => {
    const { scene, focal, target } = pair();
    focal.scale = -2;
    run(scene);
    expect(focal.absoluteScale).toBe(-2);
    expect(target.absolutePosition.x).toBe(100);
  });

  test("overflow during evaluation prevents partial publication", () => {
    const { scene, focal, target } = pair();
    run(scene);
    const old = getLayoutGeometry(focal);
    focal.position.x = 777;
    target.position.x = Number.MAX_VALUE;
    scene.scale = 2;
    expect(() => run(scene)).toThrow(/finite/i);
    expect(getLayoutGeometry(focal)).toBe(old);
    expect(focal.absolutePosition.x).toBe(17);
  });

  test("snapshot captures authored inputs and sizes, never stale absolute fields", () => {
    const { scene, focal, target } = pair();
    focal.layout = { marginStart: 7, constraints: { startToEndOf: target } };
    const inputs = sizes(scene);
    const program = compileLayout(scene, inputs);
    target.position.x = 900;
    target.scale = 4;
    target.anchorPoint.x = 0;
    focal.layout.marginStart = 50;
    if (!focal.layout.constraints) throw new Error("missing constraints");
    focal.layout.constraints.startToEndOf = scene;
    const targetSize = inputs.get(target);
    if (!targetSize) {
      throw new Error("missing target size");
    }
    targetSize.width = ready(999);
    target.absolutePosition.x = -1000;
    target.absoluteScale = -1000;
    evaluateLayout(program);
    expect(focal.absolutePosition.x).toBe(157);
    run(scene);
    expect(focal.absolutePosition.x).toBe(460);
  });

  test("no initialization, lifecycle, actions, authored writes, or property events", () => {
    const { scene, focal } = pair();
    const callback = jest.fn();
    focal.run(Action.custom({ callback }));
    const authoredPosition = { ...focal.position };
    const authoredLayout = focal.layout;
    const events = jest.spyOn(scene.game.eventStore, "addEvent");
    events.mockClear();
    run(scene);
    run(scene);
    expect(callback).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
    expect(focal.initializationCount).toBe(0);
    expect(focal.updateCount).toBe(0);
    expect(focal.position).toEqual(authoredPosition);
    expect(focal.layout).toBe(authoredLayout);
  });

  test("missing explicit size input is diagnosed rather than silently consuming stale size", () => {
    const { scene, target } = pair();
    const inputs = sizes(scene);
    inputs.delete(target);
    expect(() => run(scene, inputs)).toThrow(/size input/i);
    expect(getLayoutGeometry(scene)).toBeUndefined();
  });

  test.each(["focal anchor", "target anchor", "ordinary position"])(
    "invalid %s cannot be hidden by a pending dependency",
    (kind) => {
      const { scene, focal, target } = pair();
      focal.layout = { constraints: { startToEndOf: target } };
      if (kind === "focal anchor") focal.anchorPoint.x = NaN;
      if (kind === "target anchor") target.anchorPoint.x = Infinity;
      if (kind === "ordinary position") {
        const parent = new LayoutNode({
          layout: { constraints: { topToBottomOf: target } },
        });
        scene.removeChild(focal);
        scene.addChild(parent);
        parent.addChild(focal);
        focal.position.y = NaN;
      }
      const inputs = sizes(scene);
      inputs.set(target, { width: pending, height: pending });
      expect(() => run(scene, inputs)).toThrow(/(anchor|position).*finite/i);
      expect(getLayoutGeometry(scene)).toBeUndefined();
    },
  );
});
