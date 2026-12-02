import {
  Action,
  Game,
  I18n,
  Scene,
  Shape,
  TextLine,
  TextLineOptions,
} from "..";
import { getLayoutGeometry } from "../LayoutEngine";
import {
  isLayoutDrawable,
  isLayoutHitTarget,
  readLayoutSize,
} from "../LayoutReadiness";
import { resolveSceneLayout } from "../SceneLayout";
import { M2FontStatus } from "../M2Font";
import {
  M2EventType,
  M2NodeNewEvent,
  M2NodePropertyChangeEvent,
} from "../M2Event";
import { EventStoreMode } from "../EventStore";
import { InputManager } from "../InputManager";
import { Button } from "@m2c2kit/addons";
import {
  installTextLineMetricsDouble,
  installParagraphDouble,
  useLayoutTestLifecycle,
} from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();
// The intersection makes the reviewed API executable before production adds it.
const authored = (n: TextLine) => n as TextLine & { width: number | undefined };
async function setup(options: TextLineOptions = {}) {
  const game = fixtures.game({ recordEvents: true });
  await game.initialize();
  game.canvasCssWidth = 400;
  game.canvasCssHeight = 800;
  const calls = installTextLineMetricsDouble(game);
  const scene = new Scene({ name: "text-scene" });
  game.addScene(scene);
  scene._active = true;
  game.sceneManager.currentScene = scene;
  const text = new TextLine({
    name: "text",
    text: "ab c",
    fontName: "test",
    fontSize: 20,
    position: { x: 100, y: 200 },
    ...options,
  });
  const follower = new Shape({
    name: "follower",
    rect: { width: 20, height: 10 },
    position: { x: 0, y: 200 },
    layout: { marginStart: 5, constraints: { startToEndOf: text } },
  });
  scene.addChild(text);
  scene.addChild(follower);
  return { game, scene, text, follower, calls };
}
const properties = (game: Game) =>
  game.eventStore
    .getEvents()
    .filter(
      (e) => e.type === M2EventType.NodePropertyChange,
    ) as M2NodePropertyChangeEvent[];

describe("TextLine advance measurement (metrics double, not pixel evidence)", () => {
  test("changed fallback selection and translation content refresh prepared draw inputs", async () => {
    const { game, scene, text } = await setup({ text: "KEY" });
    game.i18n = new I18n(game, {
      locale: "zz",
      fallbackLocale: "en",
      translation: {
        en: { KEY: "ab" },
        es: { KEY: { text: "abc", fontSize: 40 } },
      },
    });
    scene.update();
    expect(text.size.width).toBe(20);
    game.i18n.fallbackLocale = "es";
    scene.update();
    expect(text.size.width).toBe(60);
    game.i18n.translation.es.KEY = "xy";
    scene.update();
    expect(text.size.width).toBe(20);
    await game.registerPlugin({
      id: "late-fallback",
      type: "Game",
      afterUpdate: () => {
        if (!game.i18n) throw new Error("i18n not found");
        game.i18n.fallbackLocale = "en";
      },
    });
    game.i18n.translation.en.KEY = "longer";
    (game as unknown as { update(): void }).update();
    expect(getLayoutGeometry(text)?.width.status).toBe("pending");
    scene.update();
    expect(text.size.width).toBe(60);
  });
  test.each(["object", "name", "uuid"])(
    "automatic TextLine private targets remain rejected after %s reparenting",
    async (form) => {
      const { game, scene, text, follower } = await setup();
      installParagraphDouble(game);
      installTextLineMetricsDouble(game);
      scene.update();
      const composite = new Button({
        name: "private-text-owner",
        text: "button",
        fontName: "test",
      });
      scene.addChild(composite);
      composite.initialize();
      scene.removeChild(text);
      composite.addChild(text);
      if (!follower.layout.constraints) throw new Error("follower layout constraints not found");
      follower.layout.constraints.startToEndOf =
        form === "object" ? text : form === "name" ? text.name : text.uuid;
      expect(() => scene.update()).toThrow(/private descendant/i);
    },
  );
  test("automatic draggable targets remain legal and followers consume current position", async () => {
    const { scene, text, follower } = await setup();
    text.draggable = true;
    scene.update();
    text.position.x = 150;
    scene.update();
    expect(follower.absolutePosition.x).toBe(200);
    text.layout = { constraints: { startToStartOf: scene } };
    expect(() => scene.update()).toThrow(/draggable/i);
  });
  test("later evaluation errors discard a temporary automatic measurement", async () => {
    const { scene, text, follower } = await setup();
    scene.update();
    text.text = "longer";
    follower.size.width = -1;
    expect(() => scene.update()).toThrow(/nonnegative/i);
    expect(text.size.width).toBe(35);
    expect(follower.absolutePosition.x).toBe(150);
    follower.size.width = 20;
    scene.update();
    expect(text.size.width).toBe(60);
  });
  test.each(["width", "nested-size", "whole-size"])(
    "malformed runtime %s writes preserve the previous explicit intent",
    async (mode) => {
      const { scene, text } = await setup({ width: 80 });
      scene.update();
      for (const width of [-1, NaN, Infinity, null]) {
        const change = () => {
          if (mode === "width") authored(text).width = width as number;
          else if (mode === "nested-size") text.size.width = width as number;
          else text.size = { width: width as number, height: 20 };
        };
        expect(change).toThrow(/width.*finite.*nonnegative/i);
        expect(authored(text).width).toBe(80);
      }
    },
  );
  test("disposing a reused TextLine retains its manager-owned typeface for other live/replayed nodes", async () => {
    const { game, scene, text } = await setup();
    scene.update();
    const dispose = jest.spyOn(game.fontManager.getTypeface("test"), "delete");
    text.dispose();
    expect(dispose).not.toHaveBeenCalled();
  });
  test("textline-automatic-and-fixed-width automatic advance includes spaces, publishes without authored geometry noise", async () => {
    const { game, scene, text, follower, calls } = await setup();
    const before = properties(game).filter((e) => e.uuid === text.uuid).length;
    scene.update();
    expect(text.size.width).toBe(35);
    expect(authored(text).width).toBeUndefined();
    expect(follower.absolutePosition.x).toBe(150);
    expect(calls).toEqual(["ab c"]);
    expect(properties(game).filter((e) => e.uuid === text.uuid)).toHaveLength(
      before,
    );
    expect(isLayoutDrawable(text)).toBe(true);
  });
  test.each([0, 5, 100])(
    "textline-automatic-and-fixed-width explicit width %s does not wrap, clip, or measure",
    async (width) => {
      const { scene, text, follower, calls } = await setup({ width });
      scene.update();
      expect(text.size.width).toBe(width);
      expect(authored(text).width).toBe(width);
      expect(follower.absolutePosition.x).toBe(115 + width);
      expect(calls).toHaveLength(0);
    },
  );
  test.each([-1, NaN, Infinity, -Infinity, null])(
    "textline-invalid-width rejects malformed authored width %s",
    (width) => {
      expect(
        () => new TextLine({ name: "invalid-width", width: width as number }),
      ).toThrow(/invalid-width.*width.*finite.*nonnegative/i);
    },
  );
  test.each([NaN, Infinity, -1])(
    "invalid measured advance %s cannot publish partial geometry",
    async (value) => {
      const { game, scene, text, follower } = await setup();
      scene.update();
      const old = { width: text.size.width, x: follower.absolutePosition.x };
      const Font = game.canvasKit.Font;
      jest
        .spyOn(Font.prototype, "getGlyphWidths")
        .mockReturnValue(Float32Array.of(value));
      text.text = "x";
      follower.position.y = 400;
      expect(() => scene.update()).toThrow(/text.*(advance|metric|width)/i);
      expect(text.size.width).toBe(old.width);
      expect(follower.absolutePosition).toEqual({ x: old.x, y: 200 });
    },
  );
  test("textline-automatic-and-fixed-width nonempty and empty glyph arrays, empty transitions and literal markup", async () => {
    const { game, scene, text } = await setup();
    scene.update();
    for (const [value, width] of [
      ["", 0],
      ["<b></b>", 70],
      ["restored", 80],
      ["", 0],
    ] as const) {
      text.text = value;
      scene.update();
      expect(text.size.width).toBe(width);
    }
    text.text = "no glyphs";
    jest
      .spyOn(game.canvasKit.Font.prototype, "getGlyphIDs")
      .mockReturnValue(new Uint16Array());
    scene.update();
    expect(text.size.width).toBe(0);
    authored(text).width = 80;
    text.text = "";
    scene.update();
    expect(text.size.width).toBe(80);
  });
  test.each(["width", "nested-size", "whole-size"])(
    "textline-reactive-width %s equal-value write selects explicit mode; undefined restores automatic",
    async (mode) => {
      const { scene, text } = await setup();
      scene.update();
      if (mode === "width") authored(text).width = 35;
      else if (mode === "nested-size") text.size.width = 35;
      else text.size = { width: 35, height: text.size.height };
      text.text = "longer";
      scene.update();
      expect(text.size.width).toBe(35);
      expect(authored(text).width).toBe(35);
      authored(text).width = undefined;
      scene.update();
      expect(text.size.width).toBe(60);
      expect(authored(text).width).toBeUndefined();
    },
  );
  test("textline-reactive-width text/font/size, localized overrides, interpolation and localize=false consume current inputs", async () => {
    const { game, scene, text } = await setup({
      text: "KEY",
      interpolation: { value: "ab" },
    });
    game.fontManager.fonts.other = {
      ...game.fontManager.fonts.test,
      fontName: "other",
    };
    game.i18n = new I18n(game, {
      locale: "en",
      fallbackLocale: "en",
      translation: {
        en: { KEY: "{{value}}" },
        es: { KEY: { text: "abc", fontSize: 40, overrideFontName: "other" } },
        fr: { KEY: "" },
      },
    });
    scene.update();
    expect(text.size.width).toBe(20);
    text.interpolation = { value: "" };
    scene.update();
    expect(text.size.width).toBe(0);
    game.i18n.locale = "es";
    scene.update();
    expect(text.size.width).toBe(60);
    game.i18n.locale = "fr";
    scene.update();
    expect(text.size.width).toBe(0);
    text.localize = false;
    scene.update();
    expect(text.size.width).toBe(30);
    text.fontName = "other";
    text.fontSize = 30;
    scene.update();
    expect(text.size.width).toBe(45);
  });
  test.each([
    "startToStartOf",
    "startToEndOf",
    "endToStartOf",
    "endToEndOf",
  ] as const)(
    "textline-horizontal-relationships %s works with TextLine as focal and target across scaled parents",
    async (key) => {
      const { scene, text, follower } = await setup({
        anchorPoint: { x: 0.5, y: 0.5 },
        scale: 2,
      });
      const parent = new Shape({
        name: "parent",
        rect: { width: 0, height: 0 },
        position: { x: 30, y: 10 },
        scale: 0.5,
      });
      scene.addChild(parent);
      scene.removeChild(text);
      parent.addChild(text);
      const target = new Shape({
        name: "target",
        rect: { width: 80, height: 10 },
        position: { x: 200, y: 200 },
        scale: 2,
      });
      scene.addChild(target);
      text.layout = {
        marginStart: 8,
        marginEnd: 12,
        constraints: { [key]: target },
      };
      follower.layout = { constraints: { [key]: text } };
      scene.update();
      // Target edges 120/280; text extent 35, margins 4/6 in scene units.
      const x = {
        startToStartOf: 141.5,
        startToEndOf: 301.5,
        endToStartOf: 96.5,
        endToEndOf: 256.5,
      }[key];
      expect(text.absolutePosition.x).toBe(x);
      const followerX = key.startsWith("start")
        ? x + (key === "startToStartOf" ? -17.5 : 17.5) + 10
        : x + (key === "endToStartOf" ? -17.5 : 17.5) - 10;
      expect(follower.absolutePosition.x).toBe(followerX);
    },
  );
  test.each([0, 0.5, 1])(
    "opposing edges preserve bias %s with margins",
    async (bias) => {
      const { scene, text } = await setup({ anchorPoint: { x: 0.5, y: 0.5 } });
      text.layout = {
        marginStart: 10,
        marginEnd: 20,
        constraints: {
          startToStartOf: scene,
          endToEndOf: scene,
          horizontalBias: bias,
        },
      };
      scene.update();
      expect(text.absolutePosition.x).toBe(27.5 + bias * 335);
    },
  );
  test("textline-pending-font ready -> pending -> ready suppresses stale ink/hits; explicit followers remain known", async () => {
    const { game, scene, text, follower } = await setup();
    scene.update();
    const width = text.size.width;
    game.fontManager.fonts.test.status = M2FontStatus.Loading;
    text.text = "longer";
    expect(readLayoutSize(text).width.status).toBe("pending");
    scene.update();
    expect(getLayoutGeometry(text)?.width.status).toBe("pending");
    expect(getLayoutGeometry(follower)?.x.status).toBe("pending");
    expect(isLayoutDrawable(text)).toBe(false);
    expect(isLayoutHitTarget(text)).toBe(false);
    expect(isLayoutDrawable(follower)).toBe(false);
    expect(text.hidden).toBe(false);
    expect(text.size.width).toBe(width);
    authored(text).width = 90;
    resolveSceneLayout(scene);
    expect(getLayoutGeometry(follower)?.x).toEqual({
      status: "ready",
      value: 205,
    });
    expect(isLayoutDrawable(text)).toBe(false);
    authored(text).width = undefined;
    game.fontManager.fonts.test.status = M2FontStatus.Ready;
    scene.update();
    expect(text.size.width).toBe(60);
    expect(isLayoutDrawable(text)).toBe(true);
  });
  test("prepared empty text resolves horizontal followers while its deferred font loads", async () => {
    const { game, scene, text, follower, calls } = await setup({
      text: "",
      isUserInteractionEnabled: true,
    });
    const font = game.fontManager.fonts.test;
    font.status = M2FontStatus.Deferred;
    const prepare = jest
      .spyOn(game.fontManager, "prepareDeferredFont")
      .mockImplementation((deferred) => {
        deferred.status = M2FontStatus.Loading;
        return Promise.resolve();
      });

    resolveSceneLayout(scene);
    expect(getLayoutGeometry(text)?.width.status).toBe("pending");
    expect(prepare).not.toHaveBeenCalled();

    scene.update();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledWith(font);
    expect(font.status).toBe(M2FontStatus.Loading);
    expect(getLayoutGeometry(text)?.width).toEqual({
      status: "ready",
      value: 0,
    });
    expect(readLayoutSize(text).width).toEqual({ status: "ready", value: 0 });
    expect(getLayoutGeometry(text)?.height.status).toBe("pending");
    expect(text.size.width).toBe(0);
    expect(getLayoutGeometry(follower)?.x).toEqual({
      status: "ready",
      value: 115,
    });
    expect(isLayoutDrawable(follower)).toBe(true);
    expect(isLayoutDrawable(text)).toBe(false);
    expect(isLayoutHitTarget(text)).toBe(false);
    expect(calls).toEqual([]);

    text.text = "shown";
    resolveSceneLayout(scene);
    expect(getLayoutGeometry(text)?.width.status).toBe("pending");
    expect(getLayoutGeometry(follower)?.x.status).toBe("pending");

    text.text = "";
    font.status = M2FontStatus.Error;
    expect(() => scene.update()).toThrow(/text.*font.*failed/i);
  });

  test.each(["locale", "fallback", "translation", "interpolation", "localize"])(
    "late %s edits invalidate a localized empty width while the font loads",
    async (edit) => {
      const { game, scene, text, follower } = await setup({
        text: "shown",
        interpolation: { value: "" },
      });
      const i18n = new I18n(game, {
        locale: "unlisted",
        fallbackLocale: "en",
        translation: { en: { shown: "{{value}}" }, es: { shown: "shown" } },
      });
      game.i18n = i18n;
      const font = game.fontManager.fonts.test;
      font.status = M2FontStatus.Loading;
      scene.update();
      expect(getLayoutGeometry(text)?.width).toEqual({
        status: "ready",
        value: 0,
      });
      expect(follower.absolutePosition.x).toBe(115);

      switch (edit) {
        case "locale":
          i18n.locale = "es";
          break;
        case "fallback":
          i18n.fallbackLocale = "es";
          break;
        case "translation":
          i18n.translation.en.shown = "shown";
          break;
        case "interpolation":
          text.interpolation = { value: "shown" };
          break;
        case "localize":
          text.localize = false;
          break;
      }
      resolveSceneLayout(scene);
      expect(getLayoutGeometry(text)?.width.status).toBe("pending");
      expect(getLayoutGeometry(follower)?.x.status).toBe("pending");

      scene.update();
      expect(getLayoutGeometry(follower)?.x.status).toBe("pending");
      font.status = M2FontStatus.Ready;
      scene.update();
      expect(text.size.width).toBe(50);
      expect(follower.absolutePosition.x).toBe(165);
    },
  );

  test("pending inputs still validate cycles, missing targets and dragging; failures are errors", async () => {
    const { game, scene, text, follower } = await setup();
    game.fontManager.fonts.test.status = M2FontStatus.Loading;
    text.layout = { constraints: { startToEndOf: follower } };
    expect(() => scene.update()).toThrow(/cycle/i);
    text.layout = { constraints: { startToEndOf: "missing" } };
    expect(() => scene.update()).toThrow(/missing/i);
    text.layout = { constraints: { startToStartOf: scene } };
    text.draggable = true;
    expect(() => scene.update()).toThrow(/draggable/i);
    text.draggable = false;
    text.layout = {};
    game.fontManager.fonts.test.status = M2FontStatus.Error;
    expect(() => scene.update()).toThrow(/text.*font.*failed/i);
  });
  test("final reconciliation sees late edits as pending without repeating lifecycle/actions", async () => {
    const { game, scene, text } = await setup();
    let actions = 0;
    text.run(
      Action.custom({
        callback: () => {
          actions++;
          text.text = "changed";
        },
      }),
    );
    const initialize = jest.spyOn(text, "initialize");
    scene.update();
    expect(actions).toBe(1);
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(getLayoutGeometry(text)?.width.status).toBe("pending");
    scene.update();
    expect(text.size.width).toBe(70);
    await game.registerPlugin({
      id: "late-text",
      type: "Game",
      afterUpdate: () => {
        text.text = "plugin";
      },
    });
    (game as unknown as { update(): void }).update();
    expect(getLayoutGeometry(text)?.width.status).toBe("pending");
  });
  test.each([1, 2, 3])(
    "textline-scaled-unicode canvas scale %s is removed; transforms do not change intrinsic width or Y placement",
    async (canvasScale) => {
      const { game, scene, text } = await setup({
        anchorPoint: { x: 0.5, y: 0.5 },
        scale: 2,
      });
      m2c2Globals.canvasScale = canvasScale;
      scene.scale = 0.75;
      scene.update();
      expect(text.size.width).toBe(35);
      const canvas = game.canvasKit.MakeWebGLCanvasSurface("m2c2kit-canvas")?.getCanvas();
      if (!canvas) throw new Error("Could not create the test surface");
      const draw = jest.spyOn(canvas, "drawText");
      scene.draw(canvas);
      expect(draw).toHaveBeenCalledWith(
        "ab c",
        ((75 - 26.25) * canvasScale) / 1.5,
        ((150 + 15) * canvasScale) / 1.5,
        expect.anything(),
        expect.anything(),
      );
      scene.scale = 1.5;
      scene.update();
      expect(text.size.width).toBe(35);
    },
  );
  test("textline-copy-and-replay construction/options, copies and mode transitions replay authored intent without measured widths", async () => {
    const { game, scene, text } = await setup();
    // Unconstrained text is duplicable; its constrained follower is not copied.
    scene.update();
    const copy = text.duplicate("copy");
    scene.addChild(copy);
    copy.text = "independent";
    scene.update();
    expect(copy.uuid).not.toBe(text.uuid);
    expect(copy.size.width).toBe(110);
    expect(text.size.width).toBe(35);
    text.size.height = 25;
    scene.update();
    authored(text).width = 35;
    text.text = "longer";
    scene.update();
    authored(text).width = undefined;
    scene.update();
    const events = JSON.parse(JSON.stringify(game.eventStore.getEvents()));
    const constructions = events.filter(
      (e: M2NodeNewEvent) =>
        e.type === M2EventType.NodeNew && e.nodeType === "TextLine",
    );
    expect(
      constructions.every((e: M2NodeNewEvent) => !("width" in e.nodeOptions)),
    ).toBe(true);
    expect(
      properties(game)
        .filter((e) => e.uuid === text.uuid && e.property === "size")
        .every((e) => !("width" in (e.value as object))),
    ).toBe(true);
    const replay = fixtures.game();
    await replay.initialize();
    installTextLineMetricsDouble(replay);
    replay.canvasCssWidth = 400;
    replay.canvasCssHeight = 800;
    replay.eventStore.mode = EventStoreMode.Replay;
    replay.eventMaterializer.materialize(events);
    const restored = replay.scenes.find((s) => s.name === scene.name);
    if (!restored) throw new Error("Restored scene not found");
    restored.update();
    const n = restored.descendant<TextLine>("text");
    expect(authored(n).width).toBeUndefined();
    expect(n.size).toEqual({ width: 60, height: 25 });
    n.text = "replayed";
    restored.update();
    expect(n.size.width).toBe(80);
    n.layout = { constraints: { startToStartOf: restored } };
    expect(() => n.duplicate()).toThrow(/duplicat.*constraint/i);
  });
  test.each([
    { localize: false, translation: "translated", width: 30, editedWidth: 30 },
    { localize: true, translation: "{{value}}", width: 20, editedWidth: 60 },
  ])(
    "textline-copy-and-replay copy and replay retain authored text inputs with localize=$localize",
    async ({ localize, translation, width, editedWidth }) => {
      const { game, scene, text } = await setup({
        text: "KEY",
        interpolation: { value: "ab" },
        localize,
      });
      const i18nOptions = {
        locale: "en",
        fallbackLocale: "en",
        translation: { en: { KEY: translation } },
      };
      game.i18n = new I18n(game, i18nOptions);
      scene.update();
      const copy = text.duplicate("copy");
      scene.addChild(copy);
      scene.update();

      expect(text.size.width).toBe(width);
      expect(copy.size.width).toBe(width);
      expect(copy.width).toBeUndefined();
      expect(copy.localize).toBe(localize);
      expect(copy.interpolation).toEqual({ value: "ab" });
      expect(copy.interpolation).not.toBe(text.interpolation);

      copy.interpolation = { value: "longer" };
      scene.update();
      expect(text.size.width).toBe(width);
      expect(copy.size.width).toBe(editedWidth);

      const events = JSON.parse(
        JSON.stringify(game.eventStore.getEvents()),
      ) as ReturnType<typeof game.eventStore.getEvents>;
      const copyConstruction = events.find(
        (event) =>
          event.type === M2EventType.NodeNew &&
          (event as M2NodeNewEvent).nodeOptions.uuid === copy.uuid,
      );
      expect(copyConstruction).toMatchObject({
        nodeOptions: { localize, interpolation: { value: "ab" } },
      });

      const replay = fixtures.game();
      await replay.initialize();
      installTextLineMetricsDouble(replay);
      replay.canvasCssWidth = 400;
      replay.canvasCssHeight = 800;
      replay.i18n = new I18n(replay, i18nOptions);
      replay.eventStore.mode = EventStoreMode.Replay;
      replay.eventMaterializer.materialize(events);
      const [restored] = replay.scenes;
      expect(restored.uuid).toBe(scene.uuid);
      restored.update();
      const restoredCopy = restored.descendant<TextLine>(copy.name);
      expect(restored.descendant(text.name).size.width).toBe(width);
      expect(restoredCopy.width).toBeUndefined();
      expect(restoredCopy.localize).toBe(localize);
      expect(restoredCopy.interpolation).toEqual({ value: "longer" });
      expect(restoredCopy.size.width).toBe(editedWidth);
    },
  );
  test("textline-copy-and-replay explicit zero and finite widths survive options/copy/replay independently", async () => {
    const { game, scene, text } = await setup({ width: 0 });
    scene.update();
    const copy = text.duplicate("explicit-copy");
    scene.addChild(copy);
    copy.text = "long";
    scene.update();
    expect(copy.size.width).toBe(0);
    const event = game.eventStore
      .getEvents()
      .find(
        (e) =>
          e.type === M2EventType.NodeNew &&
          (e as M2NodeNewEvent).nodeOptions.name === "text",
      ) as M2NodeNewEvent;
    expect((event.nodeOptions as TextLineOptions).width).toBe(0);
    authored(copy).width = 80;
    expect(copy.size.width).toBe(80);
  });
  test("textline-pointer-bounds pointer bounds honor anchors, explicit zero, and pending state", async () => {
    const { game, scene, text } = await setup({
      anchorPoint: { x: 0.5, y: 0.5 },
      isUserInteractionEnabled: true,
    });
    let hits = 0;
    text.onTapDown(() => hits++);
    const canvas = document.createElement("canvas");
    document.body.appendChild(canvas);
    const input = new InputManager(game, canvas);
    const tap = (x: number, y: number) => {
      for (const type of ["pointerdown", "pointerup"]) {
        const e = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperties(e, {
          offsetX: { value: x },
          offsetY: { value: y },
        });
        canvas.dispatchEvent(e);
      }
    };
    try {
      scene.update();
      tap(100, 200);
      tap(80, 200);
      expect(hits).toBe(1);
      authored(text).width = 0;
      scene.update();
      tap(100, 200);
      expect(hits).toBe(1);
      expect(isLayoutHitTarget(text)).toBe(false);
      authored(text).width = undefined;
      text.text = "";
      scene.update();
      tap(100, 200);
      expect(hits).toBe(1);
      text.text = "pending";
      game.fontManager.fonts.test.status = M2FontStatus.Loading;
      scene.update();
      tap(100, 200);
      expect(hits).toBe(1);
    } finally {
      input.dispose();
    }
  });
});
