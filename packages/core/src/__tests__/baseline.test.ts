import {
  Action,
  Composite,
  Game,
  Label,
  M2Node,
  Scene,
  Shape,
  TextLine,
} from "..";
import {
  compileLayout,
  evaluateLayout,
  getLayoutGeometry,
} from "../LayoutEngine";
import {
  isLayoutDrawable,
  isLayoutHitTarget,
  readLayoutSize,
} from "../LayoutReadiness";
import { M2FontStatus } from "../M2Font";
import { EventStoreMode } from "../EventStore";
import {
  M2EventType,
  M2NodePropertyChangeEvent,
} from "../M2Event";
import {
  LayoutNode,
  installParagraphDouble,
  installTextLineMetricsDouble,
  useLayoutTestLifecycle,
} from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();
const frame = (g: Game) => (g as unknown as { update(): void }).update();
async function setup(recordEvents = false) {
  const game = fixtures.game({ recordEvents });
  await game.initialize();
  game.canvasCssWidth = 400;
  game.canvasCssHeight = 800;
  const calls = installParagraphDouble(game);
  const scene = new Scene({ name: "baseline-scene" });
  game.addScene(scene);
  scene._active = true;
  game.sceneManager.currentScene = scene;
  const target = new Label({
    name: "target",
    text: "Heading",
    fontName: "test",
    fontSize: 20,
    position: { x: 100, y: 200 },
  });
  const focal = new Label({
    name: "focal",
    text: "Several words across multiple lines",
    fontName: "test",
    fontSize: 40,
    preferredMaxLayoutWidth: 120,
    position: { x: 300, y: 700 },
    isUserInteractionEnabled: true,
  });
  scene.addChild(focal);
  scene.addChild(target);
  return { game, scene, target, focal, calls };
}
const program = (scene: Scene) =>
  compileLayout(
    scene,
    new Map([scene, ...scene.descendants].map((n) => [n, readLayoutSize(n)])),
  );
class Container extends Composite {
  readonly compositeType = "BaselineTestContainer";
  override initialize() {
    this.needsInitialization = false;
  }
  override warmup() {}
  override duplicate(): Container {
    throw Error("unused");
  }
}

describe("baseline-mixed-fonts first-line baseline placement", () => {
  test("ordinary Label smoke preserves wrapping and does no baseline metric work", async () => {
    const { scene, target, focal } = await setup();
    scene.update();
    expect(target.size).toEqual({ width: 70, height: 20 });
    expect(target.absolutePosition.y).toBe(200);
    expect(focal.size.height).toBeGreaterThan(40);
    expect("firstLineBaseline" in target).toBe(false);
    const paragraph = (
      target as unknown as {
        paragraph: { getLineMetricsAt(index: number): { baseline: number } };
      }
    ).paragraph;
    const metrics = jest.spyOn(paragraph, "getLineMetricsAt");
    scene.update();
    expect(metrics).not.toHaveBeenCalled();
    focal.layout = { constraints: { baselineToBaselineOf: target } };
    scene.update();
    expect(metrics).toHaveBeenCalledWith(0);
  });
  test("a measured baseline of zero is valid and is never a loading sentinel", async () => {
    const { scene, target, focal } = await setup();
    scene.update();
    const paragraph = (
      target as unknown as {
        paragraph: { getLineMetricsAt(index: number): { baseline: number } };
      }
    ).paragraph;
    jest.spyOn(paragraph, "getLineMetricsAt").mockReturnValue({ baseline: 0 });
    focal.layout = { constraints: { baselineToBaselineOf: target } };
    scene.update();
    expect(focal.absolutePosition.y).toBe(280);
  });
  test.each(["object", "name", "uuid"])(
    "%s relationship aligns the first line while preserving intrinsic sizes and horizontal fallback",
    async (form) => {
      const { scene, target, focal } = await setup();
      focal.layout = {
        constraints: {
          baselineToBaselineOf:
            form === "object"
              ? target
              : form === "name"
                ? target.name
                : target.uuid,
        },
      };
      scene.update();
      // Target top=190, measured baseline=15. Focal baseline=30, height=240.
      expect(target.size).toEqual({ width: 70, height: 20 });
      expect(focal.size).toEqual({ width: 120, height: 240 });
      expect(focal.absolutePosition).toEqual({ x: 300, y: 295 });
      scene.update();
      expect(focal.absolutePosition.y).toBe(295);
      target.position.y = 240;
      scene.update();
      expect(focal.absolutePosition.y).toBe(335);
    },
  );
  test.each([1, 2])(
    "canvasScale %s converts metrics to logical units; anchors and independent nested scales use scene coordinates",
    async (canvasScale) => {
      const { scene, target, focal } = await setup();
      m2c2Globals.canvasScale = canvasScale;
      const left = new LayoutNode({ position: { x: 50, y: 80 }, scale: 2 });
      const right = new LayoutNode({
        position: { x: 200, y: 100 },
        scale: 0.5,
      });
      scene.addChild(left);
      scene.addChild(right);
      scene.removeChild(target);
      scene.removeChild(focal);
      left.addChild(target);
      right.addChild(focal);
      target.position = { x: 20, y: 30 };
      target.scale = 1.5;
      target.anchorPoint = { x: 0, y: 0.25 };
      focal.scale = 2;
      focal.anchorPoint = { x: 1, y: 0.75 };
      focal.layout = {
        constraints: { baselineToBaselineOf: target, startToEndOf: target },
        marginStart: 8,
      };
      scene.initialize();
      scene.position = { x: 20, y: 40 };
      scene.scale = 0.5;
      scene.update();
      // Target world anchor Y=90, scale=1.5: baseline=90-7.5+22.5=105.
      // Focal scale=.5, height=240: anchor=105-15+90=180.
      expect(target.absolutePosition).toEqual({ x: 55, y: 90 });
      expect(focal.absolutePosition).toEqual({ x: 222, y: 180 });
    },
  );
  test("baseline uses each reflow's first line after font size, text and wrapping changes, including same-width cache reuse", async () => {
    const { scene, target, focal, calls } = await setup();
    focal.layout = { constraints: { baselineToBaselineOf: target } };
    scene.update();
    expect(focal.absolutePosition.y).toBe(295);
    const count = calls.length;
    scene.update();
    expect(calls).toHaveLength(count);
    target.fontSize = 40;
    scene.update();
    expect(focal.absolutePosition.y).toBe(300);
    focal.text = "Short";
    scene.update();
    expect(focal.size.height).toBe(40);
    expect(focal.absolutePosition.y).toBe(200);
    focal.text = "Several words across multiple lines";
    focal.preferredMaxLayoutWidth = 240;
    scene.update();
    expect(focal.size.height).toBe(120);
    expect(focal.absolutePosition.y).toBe(240);
  });
  test.each([0, 0.5, 1])(
    "top/bottom margins and verticalBias %s do not offset the baseline",
    async (verticalBias) => {
      const { scene, target, focal } = await setup();
      focal.layout = {
        marginTop: 75,
        marginBottom: -12,
        constraints: { baselineToBaselineOf: target, verticalBias },
      };
      scene.update();
      expect(focal.absolutePosition.y).toBe(295);
    },
  );
  test("chains retain independent horizontal relationships and descendants inherit current baseline position", async () => {
    const { scene, target, focal } = await setup();
    focal.layout = { constraints: { baselineToBaselineOf: target } };
    const next = new Label({
      name: "next",
      text: "Next",
      fontName: "test",
      fontSize: 20,
      layout: {
        constraints: { baselineToBaselineOf: focal, startToEndOf: target },
      },
    });
    scene.addChild(next);
    const child = new LayoutNode({ position: { x: 3, y: 7 } });
    focal.addChild(child);
    scene.update();
    expect(next.absolutePosition.y).toBe(200);
    expect(next.absolutePosition.x).toBe(155);
    expect(child.absolutePosition.y).toBe(302);
  });
});

describe("baseline readiness, missing metrics and atomic publication", () => {
  test.each(["target", "focal"])(
    "pending %s font suppresses dependent pixels/hits and recovers current measurements without skipping lifecycle",
    async (role) => {
      const { game, scene, target, focal } = await setup();
      focal.layout = { constraints: { baselineToBaselineOf: target } };
      scene.update();
      const label = role === "target" ? target : focal;
      const font: typeof game.fontManager.fonts.test = {
        ...game.fontManager.fonts.test,
        fontName: "pending",
        status: M2FontStatus.Loading,
      };
      game.fontManager.fonts.pending = font;
      label.fontName = "pending";
      const callback = jest.fn();
      focal.run(Action.custom({ callback }));
      scene.update();
      expect(callback).toHaveBeenCalledTimes(1);
      expect(getLayoutGeometry(focal)?.y.status).toBe("pending");
      expect(isLayoutDrawable(focal)).toBe(false);
      expect(isLayoutHitTarget(focal)).toBe(false);
      target.position.y = 250;
      font.status = M2FontStatus.Ready;
      scene.update();
      expect(focal.absolutePosition.y).toBe(345);
      expect(isLayoutDrawable(focal)).toBe(true);
      expect(isLayoutHitTarget(focal)).toBe(true);
    },
  );
  test.each(["target", "focal"])(
    "a ready empty %s throws and discards its paragraph while the other font is loading",
    async (role) => {
      const { game, scene, target, focal } = await setup();
      focal.layout = { constraints: { baselineToBaselineOf: target } };
      scene.update();
      const targetGeometry = getLayoutGeometry(target);
      const focalGeometry = getLayoutGeometry(focal);
      const ready = role === "target" ? target : focal;
      const waiting = role === "target" ? focal : target;
      const publishedParagraph = (
        ready as unknown as { paragraph: { delete(): void } }
      ).paragraph;
      const deletePublished = jest.spyOn(publishedParagraph, "delete");
      const deleteNew = jest.fn();
      const { ParagraphBuilder } = game.canvasKit;
      const makeBuilder =
        ParagraphBuilder.MakeFromFontProvider.bind(ParagraphBuilder);
      jest
        .spyOn(ParagraphBuilder, "MakeFromFontProvider")
        .mockImplementationOnce((...args) => {
          const builder = makeBuilder(...args);
          const build = builder.build.bind(builder);
          jest.spyOn(builder, "build").mockImplementation(() => {
            const paragraph = build();
            jest.spyOn(paragraph, "delete").mockImplementation(deleteNew);
            return paragraph;
          });
          return builder;
        });
      game.fontManager.fonts.pending = {
        ...game.fontManager.fonts.test,
        fontName: "pending",
        status: M2FontStatus.Loading,
      };
      waiting.fontName = "pending";
      ready.text = "";

      expect(() => scene.update()).toThrow(
        new RegExp(
          `baselineToBaselineOf.*Label .*${role}.*has no first-line baseline`,
        ),
      );
      expect(getLayoutGeometry(target)).toBe(targetGeometry);
      expect(getLayoutGeometry(focal)).toBe(focalGeometry);
      expect(deleteNew).toHaveBeenCalledTimes(1);
      expect(deletePublished).not.toHaveBeenCalled();
    },
  );
  test.each(["", "<b></b>", "<b><i></i></b>"])(
    "ready paragraph %j without a first-line metric fails for either endpoint, including after an existing paragraph",
    async (text) => {
      const { scene, target, focal } = await setup();
      focal.layout = { constraints: { baselineToBaselineOf: target } };
      scene.update();
      const before = { ...focal.absolutePosition },
        size = { ...focal.size };
      target.text = text;
      expect(() => scene.update()).toThrow(
        /baselineToBaselineOf.*target.*first.line baseline/i,
      );
      expect(focal.absolutePosition).toEqual(before);
      expect(focal.size).toEqual(size);
      target.text = "Heading";
      focal.text = text;
      expect(() => scene.update()).toThrow(
        /baselineToBaselineOf.*focal.*first.line baseline/i,
      );
    },
  );
  test.each(["target", "focal"])(
    "zero wrapping width on %s has no baseline, including zero-to-positive-to-zero transitions",
    async (role) => {
      const { scene, target, focal } = await setup();
      focal.layout = { constraints: { baselineToBaselineOf: target } };
      const label = role === "target" ? target : focal;
      const saved = label.layout;
      label.layout = {
        ...saved,
        width: 0,
        constraints: {
          ...saved.constraints,
          startToStartOf: scene,
          endToStartOf: scene,
        },
      };
      expect(() => scene.update()).toThrow(
        /baselineToBaselineOf.*first.line baseline/i,
      );
      if (!label.layout.constraints) throw Error("missing constraints");
      label.layout.constraints.endToStartOf = undefined;
      label.layout.constraints.endToEndOf = scene;
      expect(() => scene.update()).not.toThrow();
      label.layout.constraints.endToEndOf = undefined;
      label.layout.constraints.endToStartOf = scene;
      expect(() => scene.update()).toThrow(/first.line baseline/i);
    },
  );
  test("nonfinite actual metric rejects the pass without publishing new coordinates or paragraphs", async () => {
    const { scene, target, focal } = await setup();
    focal.layout = { constraints: { baselineToBaselineOf: target } };
    scene.update();
    const before = { ...focal.absolutePosition };
    const paragraph = (
      target as unknown as {
        paragraph: { getLineMetricsAt(index: number): { baseline: number } };
      }
    ).paragraph;
    jest
      .spyOn(paragraph, "getLineMetricsAt")
      .mockReturnValue({ baseline: NaN });
    target.position.y = 500;
    expect(() => evaluateLayout(program(scene))).toThrow(/baseline.*finite/i);
    expect(focal.absolutePosition).toEqual(before);
    expect(target.absolutePosition.y).toBe(200);
  });
});

describe("baseline constraint validation and persistence", () => {
  test.each([
    "topToTopOf",
    "topToBottomOf",
    "bottomToTopOf",
    "bottomToBottomOf",
  ])(
    "rejects competing %s with identities and relationship keys",
    async (key) => {
      const { scene, target, focal } = await setup();
      focal.layout = {
        constraints: { baselineToBaselineOf: target, [key]: scene },
      };
      expect(() => scene.update()).toThrow(
        new RegExp(`baselineToBaselineOf.*${key}|${key}.*baselineToBaselineOf`),
      );
      expect(() => scene.update()).toThrow(focal.uuid);
    },
  );
  test.each(["target", "focal"])(
    "%s must be a Label; TextLine is not baseline-compatible even while its font is pending",
    async (role) => {
      const { game, scene, target, focal } = await setup();
      installTextLineMetricsDouble(game);
      game.fontManager.fonts.test.status = M2FontStatus.Loading;
      for (const node of [
        new Shape({ name: "shape", rect: { width: 20, height: 10 } }),
        new TextLine({
          name: "textline",
          text: "Text",
          fontName: "test",
          width: 40,
        }),
      ]) {
        scene.addChild(node);
        const f = role === "focal" ? node : focal,
          t = role === "target" ? node : target;
        f.layout = { constraints: { baselineToBaselineOf: t } };
        expect(() => scene.update()).toThrow(/baselineToBaselineOf.*Label/i);
        f.layout = {};
      }
    },
  );
  test.each(["object", "name", "uuid"])(
    "%s private targets, draggable focal nodes and detached references use common validators",
    async (form) => {
      const { scene, target, focal } = await setup();
      const owner = new Container({ name: "private-owner" });
      scene.addChild(owner);
      scene.removeChild(target);
      owner.addChild(target);
      focal.layout = {
        constraints: {
          baselineToBaselineOf:
            form === "object"
              ? target
              : form === "name"
                ? target.name
                : target.uuid,
        },
      };
      expect(() => scene.update()).toThrow(
        /baselineToBaselineOf.*private descendant.*private-owner/i,
      );
      scene.removeChild(focal);
      owner.addChild(focal);
      expect(() => scene.update()).not.toThrow();
      focal.draggable = true;
      expect(() => scene.update()).toThrow(/baselineToBaselineOf.*draggable/i);
      focal.draggable = false;
      target.draggable = true;
      expect(() => scene.update()).not.toThrow();
      owner.removeChild(target);
      expect(() => scene.update()).toThrow(
        /baselineToBaselineOf.*detached|baselineToBaselineOf.*missing target/i,
      );
    },
  );
  test.each(["self", "pair"])(
    "%s cycle rejected even with pending font measurements",
    async (kind) => {
      const { game, scene, target, focal } = await setup();
      game.fontManager.fonts.test.status = M2FontStatus.Loading;
      focal.layout = {
        constraints: { baselineToBaselineOf: kind === "self" ? focal : target },
      };
      if (kind === "pair")
        target.layout = { constraints: { baselineToBaselineOf: focal } };
      expect(() => scene.update()).toThrow(/cycle.*baselineToBaselineOf/i);
    },
  );
  test("plugin sees resolved endpoints on initial/final passes; late dragging vetoes reconciliation", async () => {
    const { game, scene, target, focal } = await setup();
    focal.layout = { constraints: { baselineToBaselineOf: target.uuid } };
    const seen: M2Node[] = [];
    await game.registerPlugin({
      id: "observe-baseline",
      type: "Game",
      validateLayout: (context) => {
        if (context.scene !== scene) return;
        const relation = context.relationships.find(
          (r) => String(r.key) === "baselineToBaselineOf",
        );
        if (!relation) throw Error("missing baselineToBaselineOf relation");
        expect(relation.focalNode).toBe(focal);
        seen.push(relation.targetNode);
      },
    });
    frame(game);
    expect(seen).toEqual([target, target]);
    await game.registerPlugin({
      id: "late-drag",
      type: "Game",
      afterUpdate: () => {
        focal.draggable = true;
      },
    });
    expect(() => frame(game)).toThrow(/baselineToBaselineOf.*draggable/i);
  });
  test.each(["object", "name", "uuid"])(
    "%s constructor and changed baseline references record/replay without derived property events; duplication rejects before copying",
    async (form) => {
      const { game, scene, target, focal } = await setup(true);
      const ref = (n: M2Node) =>
        form === "object" ? n : form === "name" ? n.name : n.uuid;
      const second = new Label({
        name: "second",
        text: "Other",
        fontName: "test",
        fontSize: 20,
        position: { x: 100, y: 400 },
        layout: { constraints: { baselineToBaselineOf: ref(target) } },
      });
      scene.addChild(second);
      focal.layout = { constraints: { baselineToBaselineOf: ref(second) } };
      scene.update();
      second.layout = {};
      scene.update();
      expect(focal.absolutePosition.y).toBe(495);
      const events = JSON.parse(JSON.stringify(game.eventStore.getEvents()));
      const construction = events.find(
        (e: { type: string; target: string }) =>
          e.type === M2EventType.NodeNew && e.target === second.uuid,
      );
      expect(
        construction.nodeOptions.layout.constraints.baselineToBaselineOf,
      ).toBe(form === "name" ? target.name : target.uuid);
      const changes = events.filter(
        (e: M2NodePropertyChangeEvent) =>
          e.type === M2EventType.NodePropertyChange && e.uuid === focal.uuid,
      );
      expect(
        changes.filter(
          (e: M2NodePropertyChangeEvent) => e.property === "layout",
        ),
      ).toHaveLength(1);
      expect(
        changes.filter(
          (e: M2NodePropertyChangeEvent) =>
            ![
              "position",
              "isUserInteractionEnabled",
              "text",
              "fontName",
              "fontSize",
              "preferredMaxLayoutWidth",
              "layout",
            ].includes(e.property),
        ),
      ).toEqual([]);
      const count = game.eventStore.getEvents().length;
      expect(() => scene.duplicate()).toThrow(
        /duplicat.*baselineToBaselineOf/i,
      );
      expect(game.eventStore.getEvents()).toHaveLength(count);
      const replay = fixtures.game();
      await replay.initialize();
      replay.canvasCssWidth = 400;
      replay.canvasCssHeight = 800;
      installParagraphDouble(replay);
      replay.eventStore.mode = EventStoreMode.Replay;
      replay.eventMaterializer.materialize(events);
      const restored = replay.scenes.find((s) => s.name === scene.name);
      if (!restored) throw Error("missing restored scene");
      restored.update();
      expect(restored.descendant("focal").absolutePosition).toEqual(
        focal.absolutePosition,
      );
    },
  );
});
