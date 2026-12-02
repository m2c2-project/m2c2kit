import * as Core from "..";
import {
  Composite,
  Game,
  Label,
  M2Node,
  M2NodeOptions,
  Scene,
  Shape,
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
import {
  M2EventType,
  M2NodeNewEvent,
  M2NodePropertyChangeEvent,
} from "../M2Event";
import { EventStoreMode } from "../EventStore";
import {
  LayoutNode,
  useLayoutTestLifecycle,
  installParagraphDouble,
} from "./LayoutTestHelpers";

// Desired public contract, executable before the production API exists.
type Edge = "start" | "end" | "top" | "bottom";
type Reference = M2Node | string;
type BarrierNode = M2Node & {
  readonly edge: Edge;
  references: readonly Reference[];
  offset: number;
};
const Barrier = (
  Core as unknown as {
    Barrier: new (
      options: M2NodeOptions & {
        edge: Edge;
        references: readonly Reference[];
        offset?: number;
      },
    ) => BarrierNode;
  }
).Barrier;
const fixtures = useLayoutTestLifecycle();
const frame = (g: Game) => (g as unknown as { update(): void }).update();
function barrier(
  parent: M2Node,
  references: readonly Reference[],
  edge: Edge = "end",
  offset = 0,
) {
  const node = new Barrier({ name: "barrier", edge, references, offset });
  parent.addChild(node);
  return node;
}
function program(scene: Scene) {
  return compileLayout(
    scene,
    new Map([scene, ...scene.descendants].map((n) => [n, readLayoutSize(n)])),
  );
}
function members(scene: Scene) {
  const a = new LayoutNode({
    name: "a",
    position: { x: 100, y: 200 },
    size: { width: 40, height: 20 },
  });
  const b = new LayoutNode({
    name: "b",
    position: { x: 150, y: 250 },
    size: { width: 60, height: 40 },
  });
  scene.addChild(a);
  scene.addChild(b);
  return { a, b };
}
class Container extends Composite {
  readonly compositeType = "BarrierContainer";
  override initialize() {
    this.needsInitialization = false;
  }
  override warmup() {}
  override duplicate(): Container {
    throw Error("unused");
  }
}

describe("barrier-paragraphs barrier geometry and authored contract", () => {
  test("ordinary fixture smoke uses the real evaluator", () => {
    const s = fixtures.scene(),
      { a } = members(s);
    s.update();
    expect(a.absolutePosition).toEqual({ x: 100, y: 200 });
  });
  test.each([
    ["start", 80, 400, 0, 800],
    ["end", 180, 400, 0, 800],
    ["top", 200, 190, 400, 0],
    ["bottom", 200, 270, 400, 0],
  ] as const)(
    "%s reduces the relevant edges and spans its parent",
    (edge, x, y, width, height) => {
      const s = fixtures.scene(),
        { a, b } = members(s);
      const n = barrier(s, [a, b], edge);
      s.update();
      expect(n.absolutePosition).toEqual({ x, y });
      expect(n.size).toEqual({ width, height });
      expect(n.isDrawable).toBe(false);
      expect(n.isUserInteractionEnabled).toBe(false);
      expect(isLayoutHitTarget(n)).toBe(false);
    },
  );
  test.each(["start", "end", "top", "bottom"] as const)(
    "%s always adds signed offset, independently of follower margins",
    (edge) => {
      const s = fixtures.scene(),
        { a, b } = members(s),
        n = barrier(s, [a, b], edge, 10);
      const horizontal = edge === "start" || edge === "end";
      const base =
        edge === "start"
          ? 80
          : edge === "end"
            ? 180
            : edge === "top"
              ? 190
              : 270;
      const f = new LayoutNode({
        layout: {
          constraints: horizontal ? { startToEndOf: n } : { topToBottomOf: n },
          marginStart: 7,
          marginTop: 7,
        },
      });
      s.addChild(f);
      s.update();
      const axis = horizontal ? "x" : "y";
      expect(n.absolutePosition[axis]).toBe(base + 10);
      expect(f.absolutePosition[axis]).toBe(
        base + 10 + 7 + (horizontal ? 10 : 5),
      );
      n.offset = -20;
      s.update();
      expect(n.absolutePosition[axis]).toBe(base - 20);
    },
  );
  test("nested independent scales/anchors use world member edges and parent logical offset; parent resize affects span", () => {
    const s = fixtures.scene(undefined, {
      position: { x: 20, y: 40 },
      scale: 0.5,
    });
    const p = new LayoutNode({
      name: "p",
      position: { x: 100, y: 200 },
      scale: 2,
      size: { width: 120, height: 80 },
      anchorPoint: { x: 0.25, y: 0.75 },
    });
    const a = new LayoutNode({
      name: "a",
      position: { x: 20, y: 10 },
      scale: 3,
      size: { width: 20, height: 10 },
      anchorPoint: { x: 0, y: 1 },
    });
    s.addChild(p);
    p.addChild(a);
    const b = new LayoutNode({
      name: "b",
      position: { x: 200, y: 300 },
      scale: 2,
      size: { width: 40, height: 20 },
    });
    s.addChild(b);
    const n = barrier(p, [a, b], "end", -5);
    const f = new LayoutNode({ layout: { constraints: { startToEndOf: n } } });
    s.addChild(f);
    s.update();
    // a world right=140, b world right=130; parent absoluteScale=1.
    expect(n.absolutePosition).toEqual({ x: 135, y: 100 });
    expect(n.size).toEqual({ width: 0, height: 80 });
    expect(f.absolutePosition.x).toBe(140);
    p.size.height = 120;
    s.update();
    expect(n.absolutePosition.y).toBe(90);
    expect(n.size.height).toBe(120);
  });
  test.each(["object", "name", "uuid"])(
    "%s references share resolution, repeated members remain valid, current geometry drives followers",
    (form) => {
      const s = fixtures.scene(),
        { a, b } = members(s);
      const ref = (n: M2Node) =>
        form === "object" ? n : form === "name" ? n.name : n.uuid;
      const n = barrier(s, [ref(a), ref(b), ref(b)]);
      const f = new LayoutNode({
        layout: { constraints: { startToEndOf: n } },
      });
      s.addChild(f);
      s.update();
      expect(f.absolutePosition.x).toBe(190);
      b.position.x = 50;
      s.update();
      expect(f.absolutePosition.x).toBe(130);
      n.references = [ref(b)];
      s.update();
      expect(f.absolutePosition.x).toBe(90);
    },
  );
  test("UUID-first, local name precedence, scene root and ambiguous/missing/cross-scene/detached references use shared rules", () => {
    const s = fixtures.scene(),
      { a, b } = members(s),
      parent = new LayoutNode({ name: "parent" });
    s.addChild(parent);
    const nested = new LayoutNode({ name: "a" });
    parent.addChild(nested);
    const n = barrier(s, ["a"]);
    s.update();
    expect(n.absolutePosition.x).toBe(120);
    b.name = a.uuid;
    n.references = [a.uuid];
    s.update();
    expect(n.absolutePosition.x).toBe(120);
    n.references = [s.name];
    s.update();
    expect(n.absolutePosition.x).toBe(400);
    n.references = ["missing"];
    expect(() => s.update()).toThrow(/barrier.*missing/i);
    const detached = new LayoutNode();
    n.references = [detached];
    expect(() => s.update()).toThrow(/detached/i);
    const other = fixtures.scene();
    other.addChild(detached);
    expect(() => s.update()).toThrow(/cross-scene/i);
    n.references = ["a"];
    s.removeChild(a);
    expect(() => s.update()).not.toThrow();
    const q = new LayoutNode();
    s.addChild(q);
    q.addChild(new LayoutNode({ name: "a" }));
    expect(() => s.update()).toThrow(/ambiguous.*a/i);
  });
  test.each([[], null, "a", [null], [42], [{}]])(
    "invalid membership %j is rejected",
    (references) => {
      expect(
        () =>
          new Barrier({ edge: "end", references: references as Reference[] }),
      ).toThrow(/barrier.*references/i);
    },
  );
  test.each([NaN, Infinity, -Infinity, "5", null])(
    "invalid offset %s is rejected",
    (offset) => {
      const s = fixtures.scene(),
        { a } = members(s);
      expect(
        () =>
          new Barrier({
            edge: "end",
            references: [a],
            offset: offset as number,
          }),
      ).toThrow(/barrier.*offset/i);
    },
  );
  test("invalid direction, conflicting ownership, runtime invalid edits and built-in dragging fail explicitly", () => {
    const s = fixtures.scene(),
      { a } = members(s);
    expect(
      () => new Barrier({ edge: "diagonal" as Edge, references: [a] }),
    ).toThrow(/edge/i);
    for (const extra of [
      { position: { x: 1, y: 0 } },
      { scale: 2 },
      { size: { width: 1, height: 1 } },
      { isUserInteractionEnabled: true },
    ])
      expect(
        () => new Barrier({ edge: "end", references: [a], ...extra }),
      ).toThrow(/barrier/i);
    const n = barrier(s, [a]);
    s.update();
    expect(() => {
      n.size.width = 2;
    }).toThrow(/size|derived/i);
    expect(() => {
      n.size = { width: 1, height: 2 };
    }).toThrow(/size|derived/i);
    expect(() => {
      n.position.x = 1;
    }).toThrow(/position/i);
    expect(() => {
      n.position = { x: 1, y: 1 };
    }).toThrow(/position/i);
    expect(() => {
      n.scale = 2;
    }).toThrow(/scale/i);
    expect(() => {
      n.isUserInteractionEnabled = true;
    }).toThrow(/interaction/i);
    expect(() => {
      n.references = [];
    }).toThrow(/references/i);
    expect(() => {
      n.offset = NaN;
    }).toThrow(/offset/i);
    n.layout.constraints = { startToStartOf: s };
    expect(() => s.update()).toThrow(/barrier.*constraint/i);
    n.layout = {};
    n.draggable = true;
    expect(() => s.update()).toThrow(/draggable/i);
  });
  test("membership snapshots cannot be changed through caller/getter arrays and compiled inputs are captured", () => {
    const s = fixtures.scene(),
      { a, b } = members(s),
      refs = [a];
    const n = barrier(s, refs);
    refs.push(b);
    try {
      (n.references as Reference[]).push(b);
    } catch {
      /* frozen snapshot */
    }
    s.update();
    expect(n.absolutePosition.x).toBe(120);
    const p = program(s);
    n.references = [b];
    n.offset = -10;
    evaluateLayout(p);
    expect(n.absolutePosition.x).toBe(120);
    s.update();
    expect(n.absolutePosition.x).toBe(170);
  });
  test.each(["object", "name", "uuid"])(
    "self reference by %s is rejected even with pending inputs",
    (form) => {
      const s = fixtures.scene(),
        { a } = members(s),
        n = barrier(s, [a]);
      n.references = [
        form === "object" ? n : form === "name" ? n.name : n.uuid,
      ];
      expect(() => s.update()).toThrow(/barrier.*self/i);
    },
  );
  test("barrier cycles and descendant feedback reject atomically, including pending geometry", () => {
    const s = fixtures.scene(),
      { a } = members(s),
      n = barrier(s, [a]);
    s.update();
    const old = getLayoutGeometry(a);
    a.layout = { constraints: { startToEndOf: n } };
    registerLayoutReadiness(a, () => ({ width: pending, height: ready(10) }));
    expect(() => s.update()).toThrow(/cycle.*barrier/i);
    expect(getLayoutGeometry(a)).toBe(old);
    a.layout = {};
    const child = new LayoutNode();
    n.addChild(child);
    n.references = [child];
    expect(() => s.update()).toThrow(/cycle.*barrier/i);
  });
  test("independent X/Y barrier references are accepted; chained helpers and eligible dragging targets work", () => {
    const s = fixtures.scene(),
      { a, b } = members(s),
      n = barrier(s, [a]);
    const h = new Barrier({ name: "bottom", edge: "bottom", references: [b] });
    s.addChild(h);
    a.layout = { constraints: { topToBottomOf: h } };
    b.layout = { constraints: { startToEndOf: n } };
    a.draggable = false;
    s.update();
    expect(n.absolutePosition.x).toBe(120);
    expect(h.absolutePosition.y).toBe(270);
    a.layout = {};
    a.draggable = true;
    h.references = [n];
    s.update();
    expect(h.absolutePosition.y).toBe(800);
  });
  test("pending member edges and parent span propagate only required geometry; hidden members with known geometry contribute", () => {
    const s = fixtures.scene(),
      { a, b } = members(s);
    b.hidden = true;
    let width = pending as ReturnType<typeof ready> | typeof pending;
    registerLayoutReadiness(b, () => ({ width, height: pending }));
    const n = barrier(s, [a, b]);
    const f = new LayoutNode({ layout: { constraints: { startToEndOf: n } } });
    s.addChild(f);
    s.update();
    expect(getLayoutGeometry(n)?.x.status).toBe("pending");
    expect(getLayoutGeometry(f)?.x.status).toBe("pending");
    expect(getLayoutGeometry(f)?.y.status).toBe("ready");
    expect(isLayoutHitTarget(f)).toBe(false);
    width = ready(60);
    s.update();
    expect(n.absolutePosition.x).toBe(180);
    expect(f.absolutePosition.x).toBe(190);
    expect(isLayoutHitTarget(f)).toBe(true);
    width = pending;
    s.update();
    expect(isLayoutHitTarget(f)).toBe(false);
    registerLayoutReadiness(s, () => ({ width: ready(400), height: pending }));
    width = ready(60);
    s.update();
    expect(getLayoutGeometry(n)?.height.status).toBe("pending");
    expect(getLayoutGeometry(n)?.x.status).toBe("ready");
    expect(getLayoutGeometry(f)?.x.status).toBe("ready");
  });
  test.each(["", "<b></b>"])(
    "empty/formatting-only %j members retain ready zero width, paragraph height and exact wrapping width across edits",
    async (text) => {
      const g = fixtures.game();
      await g.initialize();
      installParagraphDouble(g);
      const s = fixtures.scene(g),
        label = new Label({
          name: "label",
          text: "abcd",
          fontName: "test",
          fontSize: 20,
          preferredMaxLayoutWidth: 200,
          position: { x: 100, y: 100 },
        });
      s.addChild(label);
      const x = barrier(s, [label]);
      const y = new Barrier({
        name: "bottom",
        edge: "bottom",
        references: [label],
      });
      s.addChild(y);
      s.update();
      expect(x.absolutePosition.x).toBe(120);
      label.text = text;
      s.update();
      expect(label.size.width).toBe(0);
      expect(label.size.height).toBe(20);
      expect(x.absolutePosition.x).toBe(100);
      expect(y.absolutePosition.y).toBe(110);
      label.preferredMaxLayoutWidth = 0;
      s.update();
      expect(label.size.width).toBe(400);
      expect(x.absolutePosition.x).toBe(300);
      label.preferredMaxLayoutWidth = 200;
      label.text = "abcd";
      s.update();
      expect(x.absolutePosition.x).toBe(120);
    },
  );
  test.each(["object", "name", "uuid"])(
    "private member %s cannot be exposed by a barrier; internal helpers respect nested composite boundaries",
    (form) => {
      const s = fixtures.scene(),
        c = new Container({ name: "private-owner" }),
        a = new LayoutNode({ name: "private-member" });
      s.addChild(c);
      c.addChild(a);
      const ref = form === "object" ? a : form === "name" ? a.name : a.uuid;
      const n = barrier(s, [ref]);
      expect(() => s.update()).toThrow(
        /barrier.*private descendant.*private-owner/i,
      );
      s.removeChild(n);
      c.addChild(n);
      expect(() => s.update()).not.toThrow();
      const nested = new Container({ name: "nested-private" });
      c.addChild(nested);
      c.removeChild(a);
      nested.addChild(a);
      expect(() => s.update()).toThrow(/private descendant.*nested-private/i);
    },
  );
  test("validator sees all memberships and implicit parent input without followers, on initial and final passes", async () => {
    const g = fixtures.game();
    await g.initialize();
    g.canvasCssWidth = 400;
    g.canvasCssHeight = 800;
    const s = fixtures.scene(g);
    s._active = true;
    const { a, b } = members(s),
      n = barrier(s, [a, b, b]);
    const seen: M2Node[][] = [];
    await g.registerPlugin({
      id: "observe-barrier",
      type: "Game",
      validateLayout: (c) => {
        const refs = c.relationships.filter((r) => String(r.key) === "barrier");
        if (c.scene === s) {
          expect(refs.every((r) => r.focalNode === n)).toBe(true);
          seen.push(refs.map((r) => r.targetNode));
        }
      },
    });
    frame(g);
    expect(seen).toEqual([
      [s, a, b, b],
      [s, a, b, b],
    ]);
    await g.registerPlugin({
      id: "late-drag",
      type: "Game",
      afterUpdate: () => {
        n.draggable = true;
      },
    });
    expect(() => frame(g)).toThrow(/barrier.*draggable/i);
  });
  test("barriers reject duplication directly and anywhere inside a subtree before any copy events", async () => {
    const g = fixtures.game({ recordEvents: true });
    await g.initialize();
    const s = fixtures.scene(g),
      a = new Shape({ rect: { width: 20, height: 10 } });
    s.addChild(a);
    const n = barrier(s, [a]);
    const count = g.eventStore.getEvents().length;
    expect(() => n.duplicate()).toThrow(/duplicat.*barrier|barrier.*duplicat/i);
    expect(() => s.duplicate()).toThrow(/duplicat.*barrier|barrier.*duplicat/i);
    expect(g.eventStore.getEvents()).toHaveLength(count);
  });
  test.each(["object", "name", "uuid"])(
    "constructor and runtime references/offset events round trip by %s without cycles or geometry event noise",
    async (form) => {
      const g = fixtures.game({ recordEvents: true });
      await g.initialize();
      g.canvasCssWidth = 400;
      g.canvasCssHeight = 800;
      const s = new Scene({ name: "live" });
      g.addScene(s);
      const a = new Shape({
        name: "a",
        rect: { width: 40, height: 20 },
        position: { x: 100, y: 200 },
      });
      const b = new Shape({
        name: "b",
        rect: { width: 60, height: 40 },
        position: { x: 150, y: 250 },
      });
      s.addChild(a);
      s.addChild(b);
      const ref = (n: M2Node) =>
        form === "object" ? n : form === "name" ? n.name : n.uuid;
      const n = barrier(s, [ref(a)]);
      s.update();
      n.references = [ref(a), ref(b), ref(b)];
      n.offset = -10;
      s.update();
      const events = JSON.parse(JSON.stringify(g.eventStore.getEvents()));
      const changes = events.filter(
        (e: M2NodePropertyChangeEvent) =>
          e.type === M2EventType.NodePropertyChange && e.uuid === n.uuid,
      );
      expect(changes.map((e: M2NodePropertyChangeEvent) => e.property)).toEqual(
        ["references", "offset"],
      );
      const construction = events.find(
        (e: { type: string; target: string }) =>
          e.type === M2EventType.NodeNew && e.target === n.uuid,
      );
      expect(construction.nodeOptions.references).toEqual([
        form === "name" ? a.name : a.uuid,
      ]);
      const replay = fixtures.game();
      await replay.initialize();
      replay.canvasCssWidth = 400;
      replay.canvasCssHeight = 800;
      replay.eventStore.mode = EventStoreMode.Replay;
      replay.eventMaterializer.materialize(events);
      const restored = replay.scenes.find((x) => x.name === "live");
      if (!restored) throw new Error("Restored scene not found");
      restored.update();
      const r = restored.descendant<BarrierNode>(n.name);
      expect(r.offset).toBe(-10);
      expect(r.absolutePosition.x).toBe(170);
      restored.descendant("b").position.x = 200;
      restored.update();
      expect(r.absolutePosition.x).toBe(220);
    },
  );
  test("detached construction and membership edits retain separate event snapshots and resolve after later attachment", async () => {
    const g = fixtures.game({ recordEvents: true });
    await g.initialize();
    const a = new Shape({ name: "a", rect: { width: 20, height: 10 } }),
      b = new Shape({ name: "b", rect: { width: 20, height: 10 } });
    const n = new Barrier({ edge: "end", references: [a] });
    n.references = [b];
    const s = new Scene({ name: "live" });
    g.addScene(s);
    s.addChild(n);
    s.addChild(a);
    s.addChild(b);
    s.update();
    const events = g.eventStore.getEvents();
    const construction = events.find(
      (e) => e.type === M2EventType.NodeNew && e.target === n.uuid,
    ) as M2NodeNewEvent;
    expect(
      (construction.nodeOptions as unknown as { references: string[] })
        .references,
    ).toEqual([a.uuid]);
    const change = events.find(
      (e) =>
        e.type === M2EventType.NodePropertyChange &&
        (e as M2NodePropertyChangeEvent).uuid === n.uuid,
    ) as M2NodePropertyChangeEvent;
    expect(change.value).toEqual([b.uuid]);
  });
});
