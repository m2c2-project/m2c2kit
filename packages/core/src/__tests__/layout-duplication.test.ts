import { Button, Grid, CountdownTimer } from "@m2c2kit/addons";
import { Label, Scene, Shape, Sprite, TextLine, SoundPlayer } from "..";
import { Uuid } from "../Uuid";
import { Constraints } from "../Constraints";
import { M2EventType } from "../M2Event";
import {
  installParagraphDouble,
  useLayoutTestLifecycle,
} from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();
const rectangle = (name: string) =>
  new Shape({ name, rect: { width: 20, height: 10 } });
async function setup() {
  const game = fixtures.game();
  await game.initialize();
  game.canvasCssWidth = 400;
  game.canvasCssHeight = 800;
  installParagraphDouble(game);
  const scene = new Scene({ name: "original" });
  game.addScene(scene);
  return { game, scene };
}

// Positional relationships are rejected regardless of reference form or whether
// resolving/remapping that particular relationship would have been easy.
const edgeKeys = [
  "topToTopOf",
  "topToBottomOf",
  "bottomToTopOf",
  "bottomToBottomOf",
  "startToStartOf",
  "startToEndOf",
  "endToStartOf",
  "endToEndOf",
] as const;

describe("node duplication and layout constraints", () => {
  test.each([
    () => rectangle("shape"),
    () => fixtures.scene(),
    () => new Label({ text: "label" }),
    () => new TextLine({ text: "text", fontName: "test" }),
    () => new Sprite({ imageName: "not-loaded" }),
  ])(
    "fresh identities and independent non-positional layout for concrete nodes %#",
    (create) => {
      const original = create();
      original.layout = {
        width: 24,
        height: 16,
        marginStart: -2,
        constraints: { horizontalBias: 0.25 },
      };
      const child = rectangle("child");
      original.addChild(child);
      const copy = original.duplicate();
      expect(copy.uuid).not.toBe(original.uuid);
      expect(copy.name).toBe(copy.uuid);
      expect(copy.children[0].uuid).not.toBe(child.uuid);
      expect(copy.children[0].parent === copy).toBe(true);
      expect(copy.layout).toEqual(original.layout);
      expect(copy.layout).not.toBe(original.layout);
      expect(copy.layout.constraints).not.toBe(original.layout.constraints);
      if (!copy.layout.constraints) throw new Error("missing constraints");
      copy.layout.constraints.horizontalBias = 1;
      if (!original.layout.constraints) throw new Error("missing constraints");
      expect(original.layout.constraints.horizontalBias).toBe(0.25);
    },
  );

  test("an anchor edit on a detached Shape copy stays local and records separately from construction", async () => {
    const { game, scene } = await setup();
    game.eventStore.record();
    const original = rectangle("anchored");
    original.anchorPoint = { x: 0.25, y: 0.75 };
    scene.addChild(original);
    game.eventStore.clearEvents();

    const copy = original.duplicate("anchored-copy");
    expect(copy.anchorPoint).toEqual({ x: 0.25, y: 0.75 });
    copy.anchorPoint.x = 0.75;
    scene.addChild(copy);

    expect(copy.anchorPoint).toEqual({ x: 0.75, y: 0.75 });
    expect(original.anchorPoint).toEqual({ x: 0.25, y: 0.75 });
    const events = game.eventStore.getEvents();
    expect(events).toContainEqual(
      expect.objectContaining({
        type: M2EventType.NodeNew,
        target: copy.uuid,
        nodeOptions: expect.objectContaining({
          anchorPoint: { x: 0.25, y: 0.75 },
        }),
      }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: M2EventType.NodePropertyChange,
        target: copy.uuid,
        property: "anchorPoint",
        value: { x: 0.75, y: 0.75 },
      }),
    );
    expect(events).not.toContainEqual(
      expect.objectContaining({
        type: M2EventType.NodePropertyChange,
        target: original.uuid,
        property: "anchorPoint",
      }),
    );
  });

  test("a Label copy retains its font list and localization options", () => {
    const original = new Label({
      text: "title",
      fontNames: ["text-font", "emoji-font"],
      localize: false,
      interpolation: { title: "Hello" },
    });
    const copy = original.duplicate();

    expect(copy.fontNames).toEqual(["text-font", "emoji-font"]);
    expect(copy.fontNames).not.toBe(original.fontNames);
    expect(copy.localize).toBe(false);
    expect(copy.interpolation).toEqual({ title: "Hello" });
    expect(copy.interpolation).not.toBe(original.interpolation);
  });

  test.each([
    undefined,
    {},
    { horizontalBias: 0.25, verticalBias: 0.75 },
    { startToEndOf: undefined },
  ])("empty/omitted/bias-only constraints are allowed: %j", (constraints) => {
    const original = rectangle("original");
    original.layout = { marginStart: 12, constraints };
    const copy = original.duplicate("copy");
    expect(copy.name).toBe("copy");
    copy.layout.marginStart = 32;
    expect(original.layout.marginStart).toBe(12);
    if (constraints !== undefined)
      expect(copy.layout.constraints).not.toBe(constraints);
  });

  test.each(edgeKeys)(
    "rejects %s for object, UUID, and name targets",
    (key) => {
      const target = rectangle("target");
      for (const reference of [target, target.uuid, target.name]) {
        const original = rectangle("focal");
        original.layout = { constraints: { [key]: reference } };
        expect(() => original.duplicate()).toThrow(
          /Cannot duplicate.*positional constraint/,
        );
        expect(() => original.duplicate()).toThrow(key);
        if (!original.layout.constraints) throw new Error("missing constraints");
        expect(original.layout.constraints[key] === reference).toBe(true);
      }
    },
  );

  test.each(["future-target", null, 42])(
    "does not resolve or remap a positional target: %s",
    (reference) => {
      const original = rectangle("original");
      original.layout = {
        constraints: { startToEndOf: reference } as unknown as Constraints,
      };
      expect(() => original.duplicate()).toThrow(
        /positional constraint "startToEndOf"/,
      );
    },
  );

  test("checks the complete subtree before allocating any copy and leaves originals untouched", async () => {
    const { scene } = await setup();
    const parent = rectangle("parent");
    const focal = rectangle("nested-focal");
    focal.layout = { constraints: { topToTopOf: parent } };
    parent.addChild(focal);
    scene.addChild(parent);
    scene.addChild(rectangle("ordinary-sibling"));
    const generate = jest.spyOn(Uuid, "generate");
    expect(() => scene.duplicate()).toThrow(focal.uuid);
    expect(generate).not.toHaveBeenCalled();
    expect(focal.parent === parent).toBe(true);
    if (!focal.layout.constraints) throw new Error("missing constraints");
    expect(focal.layout.constraints.topToTopOf === parent).toBe(true);
    focal.layout.constraints = {};
    expect(scene.duplicate("valid-copy").name).toBe("valid-copy");
  });

  test("constructor UUIDs remain accepted, and frozen layout options stay independent", () => {
    const original = new Shape(
      Object.freeze({
        uuid: "recorded-uuid",
        rect: { width: 20, height: 10 },
        layout: Object.freeze({
          marginStart: 7,
          constraints: Object.freeze({ horizontalBias: 0.25 }),
        }),
      }),
    );
    const copy = original.duplicate("renamed");
    expect(original.uuid).toBe("recorded-uuid");
    expect(copy.uuid).not.toBe(original.uuid);
    expect(copy.name).toBe("renamed");
    copy.layout.marginStart = 27;
    if (!copy.layout.constraints) throw new Error("missing constraints");
    copy.layout.constraints.horizontalBias = 1;
    expect(original.layout.marginStart).toBe(7);
    if (!original.layout.constraints) throw new Error("missing constraints");
    expect(original.layout.constraints.horizontalBias).toBe(0.25);
  });

  test("unconstrained scene copies record, materialize, and update normally", async () => {
    const { game, scene } = await setup();
    const child = rectangle("child");
    child.position = { x: 120, y: 200 };
    scene.addChild(child);
    game.eventStore.record();
    const copy = scene.duplicate("copy");
    game.addScene(copy);
    copy.update();
    const events = JSON.parse(JSON.stringify(game.eventStore.getEvents()));
    const { game: replayGame } = await setup();
    replayGame.eventStore.replay(events);
    replayGame.eventMaterializer.materialize(
      replayGame.eventStore.dequeueEvents(Infinity),
    );
    const replay = replayGame.scenes.find((s) => s.uuid === copy.uuid);
    if (!replay) throw new Error("missing replay scene");
    replay.update();
    expect(replay.children).toHaveLength(1);
    expect(replay.children[0].absolutePosition).toEqual({ x: 120, y: 200 });
  });
});

describe("composite duplication and layout constraints", () => {
  test.each([false, true])(
    "Grid retains unconstrained cell content before/after initialization: %s",
    async (initialize) => {
      const { game, scene } = await setup();
      const grid = new Grid({
        name: "grid",
        rows: 2,
        columns: 2,
        size: { width: 200, height: 200 },
      });
      const button = new Button({
        name: "nested-button",
        text: "PRESS",
        fontName: "test",
      });
      const container = rectangle("cell-content");
      const child = rectangle("child");
      child.position = { x: 20, y: 30 };
      container.addChild(child);
      grid.addAtCell(button, 0, 1);
      grid.addAtCell(container, 1, 0);
      scene.addChild(grid);
      if (initialize) scene.update();
      const copy = scene.duplicate("copy");
      game.addScene(copy);
      const copiedGrid = copy.children[0] as Grid;
      expect(
        copiedGrid.gridChildren.map(({ row, column }) => [row, column]),
      ).toEqual([
        [0, 1],
        [1, 0],
      ]);
      const copiedButton = copiedGrid.gridChildren[0].node as Button;
      const copiedContainer = copiedGrid.gridChildren[1].node;
      expect(copiedButton.children).toHaveLength(0);
      expect(copiedGrid.children).toHaveLength(0);
      copy.update();
      scene.update();
      expect(copiedContainer.children[0].absolutePosition).toEqual(
        child.absolutePosition,
      );
      const ids = new Set([scene, ...scene.descendants].map((n) => n.uuid));
      expect([copy, ...copy.descendants].every((n) => !ids.has(n.uuid))).toBe(
        true,
      );
      copiedButton.text = "CHANGED";
      copiedGrid.gridLineWidth = 2;
      copy.update();
      expect(copiedGrid.gridChildren[0].node === copiedButton).toBe(true);
      expect(copiedButton.children[0].children[0] instanceof Label).toBe(true);
      expect(button.text).toBe("PRESS");
    },
  );

  test.each([false, true])(
    "rejects constraints in logical Grid content before/after initialization: %s",
    async (initialize) => {
      const { scene } = await setup();
      const grid = new Grid({
        rows: 1,
        columns: 1,
        size: { width: 100, height: 100 },
      });
      const content = rectangle("content");
      grid.addAtCell(content, 0, 0);
      scene.addChild(grid);
      if (initialize) scene.update();
      content.layout = {
        constraints: { startToStartOf: "external-or-internal-target" },
      };
      const generate = jest.spyOn(Uuid, "generate");
      expect(() => scene.duplicate()).toThrow(content.uuid);
      expect(generate).not.toHaveBeenCalled();
      expect(() => grid.duplicate()).toThrow(/positional constraint/);
    },
  );

  test("checks positional constraints on generated composite pieces", async () => {
    const { scene } = await setup();
    const button = new Button({
      name: "button",
      text: "PRESS",
      fontName: "test",
    });
    scene.addChild(button);
    scene.update();
    const generated = button.children[0];
    generated.layout = { constraints: { topToTopOf: button } };
    expect(() => button.duplicate()).toThrow(generated.uuid);
    expect(() => scene.duplicate()).toThrow(/positional constraint/);
  });

  test("repeated Grid cell entries still refer to one copied content node", () => {
    const grid = new Grid({
      rows: 1,
      columns: 2,
      size: { width: 200, height: 100 },
    });
    const content = rectangle("content");
    grid.addAtCell(content, 0, 0);
    grid.addAtCell(content, 0, 1);
    const copy = grid.duplicate();
    expect(copy.gridChildren[0].node === copy.gridChildren[1].node).toBe(true);
    expect(copy.gridChildren[0].node === content).toBe(false);
  });

  test("Button duplication accepts omitted fontNames and non-positional layout", () => {
    const button = new Button({
      text: "PRESS",
      fontName: "test",
      layout: { marginStart: 12 },
    });
    const copy = button.duplicate();
    expect(copy.fontNames).toBeUndefined();
    expect(copy.layout).not.toBe(button.layout);
    expect(copy.layout.marginStart).toBe(12);
  });

  test("existing unsupported duplicate methods keep throwing", () => {
    expect(() => new SoundPlayer({ soundName: "unused" }).duplicate()).toThrow(
      /not implemented/,
    );
    expect(() =>
      new CountdownTimer({ milliseconds: 3000 }).duplicate(),
    ).toThrow(/not implemented/);
  });
});
