import * as Core from "..";
import {
  Game,
  M2Node,
  M2NodeOptions,
  Scene,
  Shape,
  Label,
  TextLine,
  Composite,
} from "..";
import {
  compileLayout,
  evaluateLayout,
  getLayoutGeometry,
} from "../LayoutEngine";
import {
  readLayoutSize,
  isLayoutHitTarget,
  registerLayoutReadiness,
  readyLayoutValue as ready,
  pendingLayoutValue as pending,
} from "../LayoutReadiness";
import { LayoutResolver } from "../LayoutResolver";
import * as GuidelineLayout from "../GuidelineLayout";
import { M2EventType, M2NodePropertyChangeEvent } from "../M2Event";
import { EventStoreMode } from "../EventStore";
import {
  LayoutNode,
  useLayoutTestLifecycle,
  installParagraphDouble,
  installTextLineMetricsDouble,
} from "./LayoutTestHelpers";

// Executable reviewed contract before the production export exists.
type Placement = { begin: number } | { end: number } | { percent: number };
type Guide = M2Node & {
  orientation: "vertical" | "horizontal";
  placement: Placement;
};
const Guideline = (
  Core as unknown as {
    Guideline: new (
      options: M2NodeOptions & {
        orientation: "vertical" | "horizontal";
        placement: Placement;
      },
    ) => Guide;
  }
).Guideline;
const fixtures = useLayoutTestLifecycle();
const frame = (g: Game) => (g as unknown as { update(): void }).update();
function guide(
  parent: M2Node,
  placement: Placement = { percent: 0.25 },
  orientation: "vertical" | "horizontal" = "vertical",
) {
  const n = new Guideline({ name: "reference", orientation, placement });
  parent.addChild(n);
  return n;
}
function program(s: Scene) {
  return compileLayout(
    s,
    new Map([s, ...s.descendants].map((n) => [n, readLayoutSize(n)])),
  );
}
class Container extends Composite {
  readonly compositeType = "GuideContainer";
  override initialize() {
    this.needsInitialization = false;
  }
  override warmup() {}
  override duplicate(): Container {
    throw Error("unused");
  }
}
function countHelperWork() {
  const barriers =
    jest.requireActual<
      Record<
        "addBarrierTasks" | "barrierRelationships",
        (...args: unknown[]) => unknown
      >
    >("../BarrierLayout");
  const reductions: unknown[] = [];
  const barrierCalculate: unknown[] = [];
  const addTasks = barriers.addBarrierTasks;
  const barrierCreation = jest
    .spyOn(barriers, "addBarrierTasks")
    .mockImplementation((...args) => {
      const node = args[0] as { edge: string };
      type Add = (
        kind: import("../LayoutTask").LayoutTaskKind,
        edges: import("../LayoutTask").LayoutTaskDependency[],
        fn: import("../LayoutTask").LayoutTask["calculate"],
      ) => void;
      const add = args[3] as Add;
      const wrapped: Add = (kind, edges, fn) =>
        add(kind, edges, (...values) => {
          barrierCalculate.push(node);
          if (
            kind === (node.edge === "start" || node.edge === "end" ? "x" : "y")
          )
            reductions.push(node);
          return fn(...values);
        });
      return addTasks(...args.slice(0, 3), wrapped, ...args.slice(4));
    });
  const barrierReferences = jest.spyOn(barriers, "barrierRelationships");
  const calculate: M2Node[] = [];
  const original = GuidelineLayout.addGuidelineTasks;
  const creation = jest
    .spyOn(GuidelineLayout, "addGuidelineTasks")
    .mockImplementation((n, p, add, dependency) =>
      original(
        n,
        p,
        (kind, edges, fn) =>
          add(kind, edges, (...args) => {
            calculate.push(n);
            return fn(...args);
          }),
        dependency,
      ),
    );
  const references = jest.spyOn(GuidelineLayout, "guidelineRelationship");
  return {
    creation,
    references,
    calculate,
    barrierCreation,
    barrierReferences,
    reductions,
    barrierCalculate,
  };
}

describe("guideline-placement-modes guideline geometry and authored contract", () => {
  test("fixture smoke: ordinary scene uses the actual evaluator", () => {
    const s = fixtures.scene();
    const n = new LayoutNode({ position: { x: 17, y: 29 } });
    s.addChild(n);
    s.update();
    expect(n.absolutePosition).toEqual({ x: 17, y: 29 });
  });
  test.each([
    ["vertical", { begin: 40 }, 40, 400, 0, 800],
    ["vertical", { end: 40 }, 360, 400, 0, 800],
    ["vertical", { percent: 0.25 }, 100, 400, 0, 800],
    ["horizontal", { begin: 40 }, 200, 40, 400, 0],
    ["horizontal", { end: 40 }, 200, 760, 400, 0],
    ["horizontal", { percent: 0.25 }, 200, 200, 400, 0],
  ] as const)(
    "%s %j is a zero-thickness parent-spanning reference",
    (o, p, x, y, w, h) => {
      const s = fixtures.scene();
      const n = guide(s, p, o);
      s.update();
      expect(n.absolutePosition).toEqual({ x, y });
      expect(n.size).toEqual({ width: w, height: h });
      expect(n.isDrawable).toBe(false);
      expect(n.isUserInteractionEnabled).toBe(false);
      expect(isLayoutHitTarget(n)).toBe(false);
    },
  );
  test.each([0, 1])(
    "percent endpoint %s and offsets beyond the parent are defined",
    (p) => {
      const s = fixtures.scene();
      const n = guide(s, { percent: p });
      s.update();
      expect(n.absolutePosition.x).toBe(p * 400);
      n.placement = { begin: 500 };
      s.update();
      expect(n.absolutePosition.x).toBe(500);
      n.placement = { end: 500 };
      s.update();
      expect(n.absolutePosition.x).toBe(-100);
    },
  );
  test("nested asymmetric parent anchors, translation, own parent scale, resize and atomic mode switch", () => {
    const s = fixtures.scene(undefined, {
      position: { x: 20, y: 40 },
      scale: 0.5,
    });
    const p = new LayoutNode({
      position: { x: 100, y: 200 },
      scale: 2,
      size: { width: 120, height: 80 },
      anchorPoint: { x: 0.25, y: 0.75 },
    });
    s.addChild(p);
    const v = guide(p);
    const h = new Guideline({
      name: "horizontal",
      orientation: "horizontal",
      placement: { end: 10 },
    });
    p.addChild(h);
    const f = new LayoutNode({
      layout: { constraints: { startToEndOf: v, topToTopOf: h } },
    });
    s.addChild(f);
    s.update();
    expect(v.absolutePosition).toEqual({ x: 60, y: 100 });
    expect(v.size).toEqual({ width: 0, height: 80 });
    expect(h.absolutePosition).toEqual({ x: 90, y: 130 });
    expect(h.size).toEqual({ width: 120, height: 0 });
    expect(f.absolutePosition).toEqual({ x: 65, y: 132.5 });
    v.placement = { percent: 0.75 };
    p.size.width = 200;
    s.update();
    expect(v.absolutePosition.x).toBe(160);
    v.placement = { end: 15 };
    s.update();
    expect(v.absolutePosition.x).toBe(195);
  });
  test.each(["object", "name", "uuid"])(
    "all relevant coincident edges resolve by %s",
    (form) => {
      const s = fixtures.scene();
      const v = guide(s);
      const h = new Guideline({
        name: "horizontal",
        orientation: "horizontal",
        placement: { percent: 0.25 },
      });
      s.addChild(h);
      const ref = (n: M2Node) =>
        form === "object" ? n : form === "name" ? n.name : n.uuid;
      const horizontal = [
        "startToStartOf",
        "startToEndOf",
        "endToStartOf",
        "endToEndOf",
      ] as const;
      const vertical = [
        "topToTopOf",
        "topToBottomOf",
        "bottomToTopOf",
        "bottomToBottomOf",
      ] as const;
      for (let i = 0; i < 4; i++) {
        const n = new LayoutNode({
          name: `f-${i}`,
          layout: {
            constraints: { [horizontal[i]]: ref(v), [vertical[i]]: ref(h) },
          },
        });
        s.addChild(n);
      }
      s.update();
      for (let i = 0; i < 4; i++)
        expect(s.descendant(`f-${i}`).absolutePosition).toEqual({
          x: i < 2 ? 110 : 90,
          y: i < 2 ? 205 : 195,
        });
    },
  );
  test.each([
    {},
    { begin: 1, end: 2 },
    { begin: 1, percent: 0.5 },
    { percent: -0.1 },
    { percent: 1.1 },
    { percent: NaN },
    { percent: Infinity },
    { begin: -1 },
    { end: -1 },
    { begin: Infinity },
    { end: "10" },
    null,
    { mystery: 1 },
  ])("invalid placement %j receives a useful error", (p) => {
    expect(
      () =>
        new Guideline({
          name: "bad-guide",
          orientation: "vertical",
          placement: p as Placement,
        }),
    ).toThrow(/guideline.*placement/i);
  });
  test("invalid orientation, conflicting ownership and runtime edits fail explicitly", () => {
    const s = fixtures.scene();
    expect(
      () =>
        new Guideline({
          orientation: "diagonal" as "vertical",
          placement: { begin: 0 },
        }),
    ).toThrow(/orientation/i);
    for (const extra of [
      { position: { x: 1, y: 0 } },
      { scale: 2 },
      { size: { width: 3, height: 4 } },
      { isUserInteractionEnabled: true },
    ])
      expect(
        () =>
          new Guideline({
            name: "bad-guide",
            orientation: "vertical",
            placement: { begin: 0 },
            ...extra,
          }),
      ).toThrow(/guideline/i);
    const n = guide(s);
    s.update();
    expect(() => (n.size.width = 20)).toThrow(/derived|size/i);
    expect(() => (n.size = { width: 2, height: 2 })).toThrow(/derived|size/i);
    expect(() => (n.scale = 2)).toThrow(/scale/i);
    expect(() => (n.position.x = 5)).toThrow(/position/i);
    expect(() => (n.position = { x: 1, y: 2 })).toThrow(/position/i);
    expect(() => (n.isUserInteractionEnabled = true)).toThrow(/interaction/i);
    n.layout = { constraints: { startToStartOf: s } };
    expect(() => s.update()).toThrow(/guideline.*constraint/i);
  });
  test("placement snapshots are independent of caller and getter mutations; invalid replacements preserve previous mode", () => {
    const s = fixtures.scene();
    const value = { percent: 0.25 };
    const n = guide(s, value);
    value.percent = 0.9;
    const read = n.placement as { percent: number };
    try {
      read.percent = 0.1;
    } catch {
      /* frozen snapshots are also permitted */
    }
    s.update();
    expect(n.absolutePosition.x).toBe(100);
    expect(() => (n.placement = { begin: -1 })).toThrow(/placement/i);
    s.update();
    expect(n.absolutePosition.x).toBe(100);
  });
  test("pending required parent inputs propagate per axis, resolve automatically, and validate cycles before publication", () => {
    const s = fixtures.scene();
    const p = new LayoutNode({
      position: { x: 100, y: 200 },
      size: { width: 200, height: 100 },
    });
    s.addChild(p);
    let width = pending as ReturnType<typeof ready> | typeof pending;
    registerLayoutReadiness(p, () => ({ width, height: ready(100) }));
    const n = guide(p);
    const f = new LayoutNode({ layout: { constraints: { startToEndOf: n } } });
    s.addChild(f);
    s.update();
    expect(getLayoutGeometry(n)?.x.status).toBe("pending");
    expect(getLayoutGeometry(f)?.x.status).toBe("pending");
    expect(getLayoutGeometry(f)?.y.status).toBe("ready");
    width = ready(200);
    s.update();
    expect(n.absolutePosition.x).toBe(50);
    expect(f.absolutePosition.x).toBe(60);
    width = pending;
    s.update();
    expect(isLayoutHitTarget(f)).toBe(false);
    const old = getLayoutGeometry(f);
    p.layout = { constraints: { startToEndOf: n } };
    expect(() => s.update()).toThrow(/cycle.*guideline/i);
    expect(getLayoutGeometry(f)).toBe(old);
  });
  test.each(["object", "name", "uuid"])(
    "external private helper rejection applies to %s; internal references remain legal",
    (form) => {
      const s = fixtures.scene();
      const c = new Container({ name: "private-owner" });
      s.addChild(c);
      c.size = { width: 100, height: 100 };
      const n = guide(c);
      const inside = new LayoutNode({
        layout: { constraints: { startToEndOf: n } },
      });
      c.addChild(inside);
      s.update();
      const f = new LayoutNode({
        layout: {
          constraints: {
            startToEndOf:
              form === "object" ? n : form === "name" ? n.name : n.uuid,
          },
        },
      });
      s.addChild(f);
      expect(() => s.update()).toThrow(/private descendant.*private-owner/i);
    },
  );
  test("implicit placement is validated without explicit followers and in final reconciliation", async () => {
    const g = fixtures.game();
    await g.initialize();
    g.canvasCssWidth = 400;
    g.canvasCssHeight = 800;
    const s = fixtures.scene(g);
    s._active = true;
    const n = guide(s);
    const contexts: string[][] = [];
    await g.registerPlugin({
      id: "observe-guidelines",
      type: "Game",
      validateLayout: (c) => {
        contexts.push(c.relationships.map((r) => String(r.key)));
      },
    });
    frame(g);
    expect(contexts.filter((keys) => keys.includes("guideline"))).toHaveLength(
      2,
    );
    n.draggable = true;
    expect(() => frame(g)).toThrow(/draggable/i);
  });
  test("copies retain mode with fresh identity; explicit relationships in a copied subtree still reject", async () => {
    const g = fixtures.game();
    await g.initialize();
    g.canvasCssWidth = 400;
    g.canvasCssHeight = 800;
    const s = fixtures.scene(g);
    const n = guide(s);
    s.update();
    const copy = s.duplicate("copy");
    const copied = copy.children[0] as Guide;
    expect(copied.uuid).not.toBe(n.uuid);
    expect(copied.placement).toEqual({ percent: 0.25 });
    copied.placement = { end: 20 };
    copy.update();
    s.update();
    expect(copied.absolutePosition.x).toBe(380);
    expect(n.absolutePosition.x).toBe(100);
    const f = new Shape({
      rect: { width: 20, height: 10 },
      layout: { constraints: { startToEndOf: n } },
    });
    s.addChild(f);
    expect(() => s.duplicate()).toThrow(/duplicat.*constraint/i);
  });
  test("constructor/placement events replay modes and derived bounds emit no property noise", async () => {
    const g = fixtures.game({ recordEvents: true });
    await g.initialize();
    g.canvasCssWidth = 400;
    g.canvasCssHeight = 800;
    const s = new Scene({ name: "live" });
    g.addScene(s);
    const n = guide(s);
    s.update();
    n.placement = { end: 40 };
    s.update();
    n.placement = { begin: 30 };
    s.update();
    const events = JSON.parse(JSON.stringify(g.eventStore.getEvents()));
    const changes = events.filter(
      (e: M2NodePropertyChangeEvent) =>
        e.type === M2EventType.NodePropertyChange && e.uuid === n.uuid,
    );
    expect(changes.map((e: M2NodePropertyChangeEvent) => e.property)).toEqual([
      "placement",
      "placement",
    ]);
    const replay = fixtures.game();
    await replay.initialize();
    replay.canvasCssWidth = 400;
    replay.canvasCssHeight = 800;
    replay.eventStore.mode = EventStoreMode.Replay;
    replay.eventMaterializer.materialize(events);
    const restored = replay.scenes.find((x) => x.name === "live");
    if (!restored) throw Error("missing restored scene");
    restored.update();
    const r = restored.descendant(n.name) as Guide | undefined;
    if (!r) throw Error("missing restored guide");
    expect(r.placement).toEqual({ begin: 30 });
    expect(r.absolutePosition.x).toBe(30);
    r.placement = { percent: 0.75 };
    restored.update();
    expect(r.absolutePosition.x).toBe(300);
  });
});

describe("layout operation counts in ordinary scenes and scenes with guidelines or barriers", () => {
  test.each([8, 128])(
    "ordinary %s-node fixture keeps tasks, edges, execution and lifecycle unchanged",
    async (count) => {
      const {
        creation,
        references,
        calculate,
        barrierCreation,
        barrierReferences,
        reductions,
        barrierCalculate,
      } = countHelperWork();
      const g = fixtures.game();
      await g.initialize();
      g.canvasCssWidth = 400;
      g.canvasCssHeight = 800;
      installParagraphDouble(g);
      installTextLineMetricsDouble(g);
      const s = fixtures.scene(g);
      s._active = true;
      const nodes: LayoutNode[] = [];
      for (let i = 0; i < count; i++) {
        const n = new LayoutNode({
          name: `ordinary-${i}`,
          position: { x: i, y: i },
          ...(i % 4 === 1
            ? { layout: { constraints: { startToEndOf: nodes[i - 1] } } }
            : {}),
        });
        s.addChild(n);
        nodes.push(n);
      }
      s.addChild(
        new Label({
          text: "paragraph",
          fontName: "test",
          preferredMaxLayoutWidth: 120,
        }),
      );
      s.addChild(new TextLine({ text: "advances", fontName: "test" }));
      frame(g);
      const p = program(s);
      expect(p.tasks.size).toBe(5 * (count + 3) + 2);
      expect(
        [...p.tasks.values()].reduce((n, t) => n + t.dependencies.length, 0),
      ).toBe(6 * count + 15);
      let calls = 0,
        helperCalls = 0;
      const order = p.order.map((t) => ({
        ...t,
        calculate: (...args: Parameters<typeof t.calculate>) => {
          calls++;
          if (t.dependencies.some((d) => /guideline|barrier/i.test(d.reason)))
            helperCalls++;
          return t.calculate(...args);
        },
      }));
      evaluateLayout({ ...p, order });
      expect(calls).toBe(p.tasks.size);
      expect(helperCalls).toBe(0);
      expect(nodes.map((n) => [n.updateCount, n.initializationCount])).toEqual(
        nodes.map(() => [1, 1]),
      );
      frame(g);
      expect(nodes.map((n) => [n.updateCount, n.initializationCount])).toEqual(
        nodes.map(() => [2, 1]),
      );
      expect(creation).not.toHaveBeenCalled();
      expect(references).not.toHaveBeenCalled();
      expect(calculate).toHaveLength(0);
      expect(barrierCreation).not.toHaveBeenCalled();
      expect(barrierReferences).not.toHaveBeenCalled();
      expect(reductions).toHaveLength(0);
      expect(barrierCalculate).toHaveLength(0);
    },
  );
  test.each(["guideline", "barrier"])(
    "positive %s control detects actual helper work, isolates scenes, and removes the last helper",
    async (kind) => {
      const g = fixtures.game();
      await g.initialize();
      g.canvasCssWidth = 400;
      g.canvasCssHeight = 800;
      const s = fixtures.scene(g);
      s._active = true;
      const ordinary = fixtures.scene(g);
      ordinary.name = "ordinary-scene";
      ordinary._active = true;
      const child = new LayoutNode();
      ordinary.addChild(child);
      const p = program(s);
      const {
        creation,
        references,
        calculate,
        barrierCreation,
        barrierReferences,
        reductions,
        barrierCalculate,
      } = countHelperWork();
      const resolver = jest.spyOn(
        LayoutResolver.prototype as unknown as { resolveString(): M2Node },
        "resolveString",
      );
      const helper =
        kind === "guideline"
          ? guide(s)
          : new (
              Core as unknown as {
                Barrier: new (o: {
                  edge: "end";
                  references: M2Node[];
                }) => M2Node;
              }
            ).Barrier({ edge: "end", references: [s] });
      if (kind === "barrier") s.addChild(helper);
      const positive = program(s);
      expect(positive.tasks.size).toBe(10);
      expect(
        [...positive.tasks.values()].reduce(
          (n, t) => n + t.dependencies.length,
          0,
        ),
      ).toBe(kind === "guideline" ? 10 : 11);
      let detected = 0;
      evaluateLayout({
        ...positive,
        order: positive.order.map((t) => ({
          ...t,
          calculate: (...args: Parameters<typeof t.calculate>) => {
            if (
              t.node === helper &&
              t.dependencies.some((d) => /guideline|barrier/i.test(d.reason))
            )
              detected++;
            return t.calculate(...args);
          },
        })),
      });
      expect(detected).toBeGreaterThan(0);
      expect(resolver).not.toHaveBeenCalled();
      expect(creation).toHaveBeenCalledTimes(kind === "guideline" ? 1 : 0);
      expect(references).toHaveBeenCalledTimes(kind === "guideline" ? 1 : 0);
      expect(calculate).toEqual(
        kind === "guideline" ? [helper, helper, helper, helper] : [],
      );
      expect(barrierCreation).toHaveBeenCalledTimes(kind === "barrier" ? 1 : 0);
      expect(barrierReferences).toHaveBeenCalledTimes(
        kind === "barrier" ? 1 : 0,
      );
      expect(reductions).toEqual(kind === "barrier" ? [helper] : []);
      expect(barrierCalculate).toEqual(
        kind === "barrier" ? Array(4).fill(helper) : [],
      );
      creation.mockClear();
      references.mockClear();
      calculate.length = 0;
      barrierCreation.mockClear();
      barrierReferences.mockClear();
      reductions.length = 0;
      barrierCalculate.length = 0;
      const perScene: { scene: M2Node; helpers: number }[] = [];
      await g.registerPlugin({
        id: "helper-counter",
        type: "Game",
        validateLayout: (c) => {
          perScene.push({
            scene: c.scene,
            helpers: c.relationships.filter((r) => String(r.key) === kind)
              .length,
          });
        },
      });
      frame(g);
      expect(
        perScene.filter((c) => c.scene === s).map((c) => c.helpers),
      ).toEqual(kind === "guideline" ? [1, 1] : [2, 2]);
      expect(
        perScene.filter((c) => c.scene !== s).map((c) => c.helpers),
      ).toEqual([0, 0, 0, 0]);
      expect(child.updateCount).toBe(1);
      expect(creation.mock.calls.map((c) => c[0])).toEqual(
        kind === "guideline" ? [helper, helper] : [],
      );
      expect(references.mock.calls.map((c) => c[0])).toEqual(
        kind === "guideline" ? [helper, helper] : [],
      );
      expect(calculate).toEqual(
        kind === "guideline" ? Array(8).fill(helper) : [],
      );
      expect(barrierCreation.mock.calls.map((c) => c[0])).toEqual(
        kind === "barrier" ? [helper, helper] : [],
      );
      expect(barrierReferences.mock.calls.map((c) => c[0])).toEqual(
        kind === "barrier" ? [helper, helper] : [],
      );
      expect(reductions).toEqual(kind === "barrier" ? [helper, helper] : []);
      expect(barrierCalculate).toEqual(
        kind === "barrier" ? Array(8).fill(helper) : [],
      );
      s.removeChild(helper);
      const restored = program(s);
      expect(restored.tasks.size).toBe(p.tasks.size);
      expect(
        [...restored.tasks.values()].reduce(
          (n, t) => n + t.dependencies.length,
          0,
        ),
      ).toBe(2);
      creation.mockClear();
      references.mockClear();
      calculate.length = 0;
      barrierCreation.mockClear();
      barrierReferences.mockClear();
      reductions.length = 0;
      barrierCalculate.length = 0;
      perScene.length = 0;
      frame(g);
      expect(perScene.every((c) => c.helpers === 0)).toBe(true);
      expect(child.updateCount).toBe(2);
      expect(creation).not.toHaveBeenCalled();
      expect(references).not.toHaveBeenCalled();
      expect(calculate).toHaveLength(0);
      expect(barrierCreation).not.toHaveBeenCalled();
      expect(barrierReferences).not.toHaveBeenCalled();
      expect(reductions).toHaveLength(0);
      expect(barrierCalculate).toHaveLength(0);
    },
  );
});
