import { Action, Game, I18n, Label, Layout, Scene, Shape } from "..";
import { Button } from "@m2c2kit/addons";
import {
  M2EventType,
  M2NodeNewEvent,
  M2NodePropertyChangeEvent,
} from "../M2Event";
import { EventStoreMode } from "../EventStore";
import { M2FontStatus } from "../M2Font";
import { isLayoutDrawable, isLayoutHitTarget } from "../LayoutReadiness";
import * as LayoutSnapshot from "../LayoutSnapshot";
import { resolveSceneLayout } from "../SceneLayout";
import {
  installParagraphDouble,
  useLayoutTestLifecycle,
} from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();
const box = (name: string, x = 100) =>
  new Shape({ name, rect: { width: 20, height: 10 }, position: { x, y: 200 } });
const changes = (game: Game) =>
  game.eventStore
    .getEvents()
    .filter(
      (e) =>
        e.type === M2EventType.NodePropertyChange &&
        (e as M2NodePropertyChangeEvent).property === "layout",
    ) as M2NodePropertyChangeEvent[];
async function setup() {
  const game = fixtures.game({ recordEvents: true });
  await game.initialize();
  game.canvasCssWidth = 400;
  game.canvasCssHeight = 800;
  const calls = installParagraphDouble(game);
  const scene = new Scene({ name: "mutation-scene" });
  game.addScene(scene);
  scene._active = true;
  const target = box("target"),
    other = box("other", 250),
    focal = box("focal");
  focal.layout = {
    marginStart: 7,
    constraints: { startToEndOf: target, topToBottomOf: target },
  };
  scene.addChild(target);
  scene.addChild(other);
  scene.addChild(focal);
  scene.update();
  return { game, scene, target, other, focal, calls };
}
async function replay(game: Game) {
  const result = await setup();
  // Discard setup nodes; materialize into a fresh game's scene registry.
  for (const scene of [...result.game.scenes]) result.game.removeScene(scene);
  result.game.materializedNodes.length = 0;
  result.game.eventStore.clearEvents();
  result.game.eventStore.replay(
    JSON.parse(JSON.stringify(game.eventStore.getEvents())),
  );
  result.game.eventMaterializer.materialize(
    result.game.eventStore.dequeueEvents(Infinity),
  );
  const scene = result.game.scenes[0];
  scene.update();
  return { game: result.game, scene };
}

describe("boundary-coalesced authored layout", () => {
  test("an invalid authored edit is recorded at its boundary and replay rejects it before geometry publication", async () => {
    const { game, scene, focal } = await setup();
    const before = changes(game).length;
    const position = { ...focal.absolutePosition };
    focal.layout = { constraints: { startToEndOf: focal } };
    expect(() => scene.update()).toThrow(/cycle/i);
    expect(focal.absolutePosition).toEqual(position);
    expect(changes(game)).toHaveLength(before + 1);
    await expect(replay(game)).rejects.toThrow(/cycle/i);
  });

  test.each([
    ["null", null],
    ["an empty array", []],
    ["a string", "target"],
    ["a number", 12],
    ["a boolean", false],
  ])(
    "constraints set to %s survive recording and replay",
    async (_, constraints) => {
      const { game, scene, focal } = await setup();
      const before = changes(game).length;
      const position = { ...focal.absolutePosition };
      const message = `Layout "${focal.name}" (${focal.uuid}) input "layout.constraints": must be a non-null, non-array object`;

      focal.layout = { constraints } as unknown as Layout;
      expect(() => scene.update()).toThrow(message);
      expect(focal.absolutePosition).toEqual(position);
      expect(
        changes(game)
          .slice(before)
          .map((e) => e.value),
      ).toEqual([{ constraints }]);

      expect(() => scene.update()).toThrow(message);
      expect(changes(game)).toHaveLength(before + 1);
      await expect(replay(game)).rejects.toMatchObject({
        name: "M2Error",
        message,
      });
    },
  );

  test("malformed construction arrays are copied and replayed, including edits before attachment", async () => {
    const { game, scene } = await setup();
    const edges = ["original"];
    const node = new Shape({
      name: "invalid-construction",
      rect: { width: 20, height: 10 },
      layout: { constraints: [{ edges }] } as unknown as Layout,
    });
    edges.push("edited");
    scene.addChild(node);
    const message = `Layout "${node.name}" (${node.uuid}) input "layout.constraints": must be a non-null, non-array object`;
    const construction = game.eventStore
      .getEvents()
      .find(
        (e) =>
          e.type === M2EventType.NodeNew &&
          (e as M2NodeNewEvent).nodeOptions.name === node.name,
      ) as M2NodeNewEvent;
    expect(construction.nodeOptions.layout).toEqual({
      constraints: [{ edges: ["original"] }],
    });
    await expect(replay(game)).rejects.toMatchObject({
      name: "M2Error",
      message,
    });

    expect(() => scene.update()).toThrow(message);
    expect(() => scene.update()).toThrow(message);
    expect(
      changes(game)
        .filter((e) => e.uuid === node.uuid)
        .map((e) => e.value),
    ).toEqual([{ constraints: [{ edges: ["original", "edited"] }] }]);
  });

  test("an invalid width is recorded when a text edit reinitializes the Label", async () => {
    const { game, scene, calls } = await setup();
    const label = new Label({
      name: "edited-label",
      text: "Text",
      fontName: "test",
    });
    scene.addChild(label);
    scene.update();
    const size = { ...label.size };
    const measureCount = calls.length;
    const message = `Layout "${label.name}" (${label.uuid}) input "layout.width": unsupported dimension request`;

    label.text = "New text";
    label.layout.width = 50;
    expect(() => scene.update()).toThrow(message);
    expect(label.size).toEqual(size);
    expect(calls).toHaveLength(measureCount);
    expect(
      changes(game)
        .filter((e) => e.uuid === label.uuid)
        .map((e) => e.value),
    ).toEqual([{ width: 50 }]);
    await expect(replay(game)).rejects.toThrow(message);
  });

  test("materialized construction layouts do not alias the input recording", async () => {
    const { game } = await setup();
    const events = JSON.parse(JSON.stringify(game.eventStore.getEvents()));
    const { game: copy } = await setup();
    for (const s of [...copy.scenes]) copy.removeScene(s);
    copy.materializedNodes.length = 0;
    copy.eventStore.mode = EventStoreMode.Replay;
    copy.eventMaterializer.materialize(
      events.filter(
        (e: { type: string }) => e.type !== M2EventType.NodePropertyChange,
      ),
    );
    const node = copy.scenes[0].descendant("focal");
    const construction = events.find(
      (e: M2NodeNewEvent) =>
        e.type === M2EventType.NodeNew && e.nodeOptions.name === "focal",
    );
    node.layout.marginStart = 100;
    expect(construction.nodeOptions.layout.marginStart).toBeUndefined();
  });
  test.each(["setter", "nested", "mixed"])(
    "%s edits record one copied event at the boundary, then replay",
    async (mode) => {
      const { game, scene, target, other, focal } = await setup();
      const before = changes(game).length;
      m2c2Globals.now = 16;
      if (mode !== "nested")
        focal.layout = { ...focal.layout, marginStart: 10 };
      focal.layout.marginStart = 12;
      if (!focal.layout.constraints) throw new Error("missing constraints");
      focal.layout.constraints.startToEndOf = other;
      expect(changes(game)).toHaveLength(before);
      scene.update();
      expect(focal.absolutePosition).toEqual({ x: 282, y: 210 });
      expect(changes(game)).toHaveLength(before + 1);
      const saved = changes(game)[changes(game).length - 1];
      expect(saved.timestamp).toBe(16);
      expect(saved.value).toEqual({
        marginStart: 12,
        constraints: { startToEndOf: other.uuid, topToBottomOf: target.uuid },
      });
      focal.layout.marginStart = 99;
      expect((saved.value as Layout).marginStart).toBe(12);
      focal.layout.marginStart = 12;
      scene.update();
      resolveSceneLayout(scene);
      expect(changes(game)).toHaveLength(before + 1);
      const copy = await replay(game);
      expect(copy.scene.descendant("focal").absolutePosition).toEqual({
        x: 282,
        y: 210,
      });
      expect(changes(copy.game)).toHaveLength(0);
    },
  );

  test("equivalent UUID normalization, reordered keys, and reverted edits emit nothing", async () => {
    const { game, scene, target, focal } = await setup();
    const before = changes(game).length;
    focal.layout = {
      constraints: { topToBottomOf: target.uuid, startToEndOf: target.uuid },
      marginStart: 7,
    };
    scene.update();
    focal.layout.marginStart = 99;
    focal.layout.marginStart = 7;
    scene.update();
    expect(changes(game)).toHaveLength(before);
  });

  test("steady passes reuse empty and constrained layout snapshots", async () => {
    const { game, scene, focal, other } = await setup();
    const snapshot = jest.spyOn(LayoutSnapshot, "snapshotLayout");
    const before = changes(game).length;

    scene.update();
    resolveSceneLayout(scene);
    expect(snapshot).not.toHaveBeenCalled();
    expect(changes(game)).toHaveLength(before);

    const { constraints } = focal.layout;
    if (!constraints) throw new Error("Expected a constrained fixture node");
    constraints.startToEndOf = other;
    scene.update();
    expect(snapshot).toHaveBeenCalled();
    expect(changes(game)).toHaveLength(before + 1);
    expect(focal.absolutePosition.x).toBe(277);

    snapshot.mockClear();
    resolveSceneLayout(scene);
    expect(snapshot).not.toHaveBeenCalled();
    expect(changes(game)).toHaveLength(before + 1);
  });

  test("construction snapshot survives nested edits before attachment", async () => {
    const { game, scene, target } = await setup();
    const node = new Shape({
      name: "detached",
      rect: { width: 20, height: 10 },
      layout: { marginStart: 3, constraints: { startToEndOf: target } },
    });
    if (!node.layout.constraints) throw new Error("missing constraints");
    node.layout.marginStart = 15;
    node.layout.constraints.topToBottomOf = target;
    scene.addChild(node);
    scene.update();
    const construction = game.eventStore
      .getEvents()
      .find(
        (e) =>
          e.type === M2EventType.NodeNew &&
          (e as M2NodeNewEvent).nodeOptions.name === "detached",
      ) as M2NodeNewEvent;
    expect(construction.nodeOptions.layout).toEqual({
      marginStart: 3,
      constraints: { startToEndOf: target.uuid },
    });
    expect(changes(game).filter((e) => e.uuid === node.uuid)).toHaveLength(1);
    expect(
      (await replay(game)).scene.descendant("detached").absolutePosition,
    ).toEqual({ x: 135, y: 210 });
  });

  test("construction layout does not emit a redundant first-boundary change", async () => {
    const { game, scene, target } = await setup();
    const node = new Shape({
      name: "authored",
      rect: { width: 20, height: 10 },
      layout: { constraints: { startToEndOf: target } },
    });
    scene.addChild(node);
    scene.update();
    expect(changes(game).filter((e) => e.uuid === node.uuid)).toHaveLength(0);
  });

  test("deleted edges and whole-layout clearing replay ordinary positioning", async () => {
    const { game, scene, focal } = await setup();
    if (!focal.layout.constraints) throw new Error("missing constraints");
    delete focal.layout.constraints.startToEndOf;
    scene.update();
    expect(focal.absolutePosition).toEqual({ x: 100, y: 210 });
    focal.layout = {};
    scene.update();
    expect(
      (await replay(game)).scene.descendant("focal").absolutePosition,
    ).toEqual({ x: 100, y: 200 });
  });

  test.each(["action", "reconciliation"])(
    "%s changes are captured at the next geometry boundary",
    async (phase) => {
      const { game, scene, focal } = await setup();
      const before = changes(game).length;
      if (phase === "action")
        focal.run(
          Action.custom({
            callback: () => {
              focal.layout.marginStart = 20;
            },
          }),
        );
      else focal.layout.marginStart = 20;
      if (phase === "action") scene.update();
      else resolveSceneLayout(scene);
      expect(focal.absolutePosition.x).toBe(140);
      expect(changes(game)).toHaveLength(before + 1);
    },
  );

  test("name/attachment changes re-resolve unchanged layout; geometry changes emit no layout events", async () => {
    const { game, scene, target, other, focal } = await setup();
    if (!focal.layout.constraints) throw new Error("missing constraints");
    focal.layout.constraints.startToEndOf = "target";
    scene.update();
    const before = changes(game).length;
    target.name = "renamed";
    other.name = "target";
    scene.update();
    expect(focal.absolutePosition.x).toBe(277);
    other.position.x = 300;
    other.scale = 2;
    scene.update();
    expect(focal.absolutePosition.x).toBe(337);
    scene.removeChild(other);
    expect(() => scene.update()).toThrow(/missing target/);
    expect(changes(game)).toHaveLength(before);
  });

  test.each(["setter", "nested", "replay"])(
    "%s edits retain draggable and composite privacy validation",
    async (mode) => {
      const { game, scene, target, focal } = await setup();
      const apply = (layout: Layout) => {
        if (mode === "setter") focal.layout = layout;
        else if (mode === "nested")
          focal.layout.constraints = layout.constraints;
        else {
          game.materializedNodes.push(focal);
          game.eventMaterializer.materialize([
            {
              type: M2EventType.NodePropertyChange,
              target: focal,
              uuid: focal.uuid,
              property: "layout",
              value: layout,
              timestamp: 0,
              iso8601Timestamp: "",
            } as M2NodePropertyChangeEvent,
          ]);
        }
      };
      focal.draggable = true;
      apply({ constraints: { startToEndOf: target.uuid } });
      expect(() => scene.update()).toThrow(/draggable/);
      focal.draggable = false;
      const button = new Button({ name: "private-owner", text: "Tap" });
      scene.addChild(button);
      focal.layout = {};
      scene.update();
      apply({ constraints: { startToEndOf: button.children[0].uuid } });
      expect(() => scene.update()).toThrow(/private|Composite|composite/);
    },
  );
});

describe("locale events and current paragraph inputs", () => {
  async function localized(mode = "interval") {
    const value = await setup();
    const { game, scene } = value;
    game.i18n = new I18n(game, {
      locale: "en",
      translation: {
        configuration: { baseLocale: "en" },
        en: { BODY: "x".repeat(60), TEMPLATE: "{{value}}" },
        es: { BODY: "", TEMPLATE: "{{value}}" },
        fr: { BODY: "<b><i></i></b>" },
        de: { BODY: { text: "x".repeat(90), overrideFontName: "held" } },
      },
    });
    await game.i18n.initialize();
    const label = new Label({
      name: "localized",
      text: "BODY",
      fontName: "test",
      fontSize: 20,
      isUserInteractionEnabled: true,
      layout: {
        ...(mode === "interval" ? { width: 0 } : {}),
        constraints: {
          startToStartOf: scene,
          endToEndOf: scene,
          topToTopOf: scene,
        },
      },
      ...(mode === "parent-width"
        ? { preferredMaxLayoutWidth: 0 }
        : mode === "maximum"
          ? { preferredMaxLayoutWidth: 200 }
          : {}),
    });
    const follower = box("text-follower");
    follower.layout = { constraints: { topToBottomOf: label } };
    scene.addChild(follower);
    scene.addChild(label);
    scene.update();
    return { ...value, label, follower };
  }

  test("locale setup emits nothing; assignment and switchToLocale each emit once, same-locale emits nothing", async () => {
    const { game, scene } = await localized();
    const events = () =>
      game.eventStore.getEvents().filter((e) => e.type === "I18nLocaleChange");
    expect(events()).toHaveLength(0);
    if (!game.i18n) throw new Error("Missing i18n");
    game.i18n.locale = "es";
    game.i18n.locale = "es";
    game.i18n.switchToLocale("fr");
    scene.update();
    expect(
      events().map((e) => (e as unknown as { locale: string }).locale),
    ).toEqual(["es", "fr"]);
  });

  test("locale assignment, switch and replay each refresh localized images once without replaying preference persistence", async () => {
    const { game } = await localized();
    jest.spyOn(game, "hasKeyValueStore").mockReturnValue(true);
    const persist = jest
      .spyOn(game, "storeSetItem")
      .mockResolvedValue(undefined);
    const refresh = jest.spyOn(
      game.imageManager,
      "reinitializeLocalizedImages",
    );
    if (!game.i18n) throw new Error("Missing i18n");
    game.i18n.locale = "es";
    game.i18n.locale = "es";
    expect(refresh).toHaveBeenCalledTimes(1);
    game.i18n.switchToLocale("fr");
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(persist).toHaveBeenCalledTimes(2);
    const event = game.eventStore
      .getEvents()
      .find((e) => e.type === "I18nLocaleChange");
    if (!event) throw new Error("Missing event");
    game.eventStore.mode = EventStoreMode.Replay;
    game.eventMaterializer.materialize([event]);
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(persist).toHaveBeenCalledTimes(2);
  });

  test("a locale event immediately after replay configuration refreshes images synchronously", async () => {
    const { game } = await localized();
    const refresh = jest.spyOn(
      game.imageManager,
      "reinitializeLocalizedImages",
    );
    game.eventStore.mode = EventStoreMode.Replay;
    const events = [
      {
        type: M2EventType.I18nDataReadyEvent,
        target: "I18n",
        timestamp: 0,
        iso8601Timestamp: "",
        localizationOptions: {
          locale: "en",
          translation: {
            configuration: { baseLocale: "en" },
            en: { BODY: "text" },
            es: { BODY: "" },
          },
        },
      },
      {
        type: M2EventType.I18nLocaleChange,
        target: "I18n",
        timestamp: 0,
        iso8601Timestamp: "",
        locale: "es",
      },
    ];
    game.eventMaterializer.materialize(events);
    if (!game.i18n) throw new Error("Missing i18n");
    expect(game.i18n.locale).toBe("es");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test.each(["intrinsic", "maximum", "interval", "parent-width"])(
    "%s locale and interpolation transitions preserve empty line height and exact width",
    async (mode) => {
      const { game, scene, label, follower, calls } = await localized(mode);
      if (!game.i18n) throw new Error("Missing i18n");
      for (const locale of ["es", "fr", "en"]) {
        game.i18n.locale = locale;
        scene.update();
        expect(label.size.height).toBe(
          locale === "en" ? (mode === "maximum" ? 60 : 40) : 20,
        );
        expect(label.size.width).toBe(
          mode === "interval" || mode === "parent-width"
            ? 400
            : locale === "en"
              ? mode === "maximum"
                ? 200
                : 400
              : 0,
        );
        expect(follower.absolutePosition.y).toBe(label.size.height + 5);
      }
      label.text = "TEMPLATE";
      for (const value of ["", "<b></b>", "restored"]) {
        label.interpolation = { value };
        scene.update();
        expect(label.size.height).toBe(20);
        expect(label.size.width).toBe(
          mode === "interval" || mode === "parent-width"
            ? 400
            : value === "restored"
              ? 80
              : 0,
        );
      }
      expect(calls.every((c) => Number.isFinite(c.width) && c.width >= 0)).toBe(
        true,
      );
    },
  );

  test("resource-locale-font-replay locale font changes go ready → pending → ready without authored visibility/size events", async () => {
    const { game, scene, label, follower } = await localized();
    game.fontManager.fonts.held = {
      ...game.fontManager.fonts.test,
      fontName: "held",
      default: false,
      status: M2FontStatus.Loading,
    };
    game.eventStore.clearEvents();
    if (!game.i18n) throw new Error("Missing i18n");
    game.i18n.locale = "de";
    scene.update();
    for (const node of [label, follower]) {
      expect(isLayoutDrawable(node)).toBe(false);
      expect(isLayoutHitTarget(node)).toBe(false);
      expect(node.hidden).toBe(false);
    }
    game.fontManager.fonts.held.status = M2FontStatus.Ready;
    scene.update();
    expect(label.size).toEqual({ width: 400, height: 60 });
    expect(follower.absolutePosition.y).toBe(65);
    game.i18n.locale = "en";
    scene.update();
    label.localize = false;
    label.text = "plain";
    scene.update();
    expect(label.size.height).toBe(20);
    expect(
      game.eventStore
        .getEvents()
        .filter(
          (e) =>
            e.type === M2EventType.NodePropertyChange &&
            ["hidden", "size"].includes(
              (e as M2NodePropertyChangeEvent).property,
            ),
        ),
    ).toHaveLength(0);
  });

  test("locale replay is synchronous, keeps the I18n instance and suppresses recording", async () => {
    const { game, scene, label } = await localized();
    if (!game.i18n) throw new Error("Missing i18n");
    game.i18n.locale = "es";
    scene.update();
    const event = game.eventStore
      .getEvents()
      .find((e) => e.type === "I18nLocaleChange");
    if (!event) throw new Error("Missing event");
    expect(event).toBeDefined();
    const original = game.i18n;
    game.i18n.locale = "en";
    scene.update();
    game.eventStore.clearEvents();
    game.eventStore.mode = EventStoreMode.Replay;
    game.eventMaterializer.materialize([event]);
    expect(game.i18n).toBe(original);
    expect(game.i18n.locale).toBe("es");
    scene.update();
    expect(label.text).toBe("BODY");
    expect(label.size).toEqual({ width: 400, height: 20 });
    expect(game.eventStore.getEvents()).toHaveLength(0);
  });

  test("replayed wrapping edits use current fonts and never mutate the saved event", async () => {
    const { game, scene, label, follower } = await localized();
    game.materializedNodes.push(label);
    const event: M2NodePropertyChangeEvent = {
      type: M2EventType.NodePropertyChange,
      target: label,
      uuid: label.uuid,
      property: "layout",
      value: { ...label.layout, marginStart: 100 },
      timestamp: 0,
      iso8601Timestamp: "",
    };
    label.fontName = "held";
    game.fontManager.fonts.held = {
      ...game.fontManager.fonts.test,
      fontName: "held",
      status: M2FontStatus.Loading,
      default: false,
    };
    game.eventStore.mode = EventStoreMode.Replay;
    game.eventMaterializer.materialize([event]);
    scene.update();
    expect(isLayoutDrawable(follower)).toBe(false);
    game.fontManager.fonts.held.status = M2FontStatus.Ready;
    scene.update();
    expect(label.size).toEqual({ width: 300, height: 40 });
    label.layout.marginStart = 80;
    expect((event.value as Layout).marginStart).toBe(100);
  });

  test("initial configuration and locale/interpolation edits replay in order, including empty prepared text", async () => {
    const game = fixtures.game({
      recordEvents: true,
      locale: "en",
      translation: {
        configuration: { baseLocale: "en" },
        en: { BODY: "{{value}}" },
        es: { BODY: "<b></b>" },
      },
    });
    await game.initialize();
    game.canvasCssWidth = 400;
    game.canvasCssHeight = 800;
    installParagraphDouble(game);
    const scene = new Scene({ name: "ordered-replay" });
    game.addScene(scene);
    const label = new Label({
      name: "ordered-label",
      text: "BODY",
      interpolation: { value: "content" },
      fontSize: 20,
    });
    scene.addChild(label);
    scene.update();
    const { game: copy } = await setup();
    for (const s of [...copy.scenes]) copy.removeScene(s);
    copy.materializedNodes.length = 0;
    copy.eventStore.clearEvents();
    copy.eventStore.mode = EventStoreMode.Replay;
    let seen = 0;
    if (!game.i18n) throw new Error("Missing i18n");
    for (const state of ["initial", "formatted", "empty", "restored"]) {
      if (state === "formatted") game.i18n.locale = "es";
      if (state === "empty") {
        game.i18n.locale = "en";
        label.interpolation = { value: "" };
      }
      if (state === "restored") label.interpolation = { value: "content" };
      scene.update();
      const events = JSON.parse(JSON.stringify(game.eventStore.getEvents()));
      copy.eventMaterializer.materialize(events.slice(seen));
      seen = events.length;
      copy.scenes[0].update();
      if (!copy.i18n) throw new Error("Missing i18n");
      const actual = copy.scenes[0].descendant<Label>("ordered-label");
      expect(copy.i18n.locale).toBe(game.i18n.locale);
      expect(actual.text).toBe("BODY");
      expect(actual.size).toEqual({
        width: state === "initial" || state === "restored" ? 70 : 0,
        height: 20,
      });
    }
    expect(copy.eventStore.getEvents()).toHaveLength(0);
  });

  test.each(["setter", "nested"])(
    "label-zero-width-readiness %s zero → positive → zero wrapping edits gate stale font geometry",
    async (mode) => {
      const { game, scene, label, follower } = await localized();
      const edit = (margin: number) => {
        if (mode === "setter")
          label.layout = { ...label.layout, marginStart: margin };
        else label.layout.marginStart = margin;
      };
      game.fontManager.fonts.test.status = M2FontStatus.Loading;
      edit(400);
      scene.update();
      expect(label.size).toEqual({ width: 0, height: 0 });
      expect(isLayoutDrawable(follower)).toBe(true);
      edit(100);
      scene.update();
      expect(isLayoutDrawable(label)).toBe(false);
      expect(isLayoutHitTarget(label)).toBe(false);
      expect(isLayoutDrawable(follower)).toBe(false);
      expect(follower.hidden).toBe(false);
      game.fontManager.fonts.test.status = M2FontStatus.Ready;
      scene.update();
      expect(label.size).toEqual({ width: 300, height: 40 });
      edit(400);
      scene.update();
      expect(label.size).toEqual({ width: 0, height: 0 });
      expect(follower.absolutePosition.y).toBe(5);
    },
  );
});
