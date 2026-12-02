import {
  Game,
  GameOptions,
  M2Node,
  M2NodeOptions,
  Point,
  Scene,
  Size,
} from "..";
import { M2FontStatus } from "../M2Font";
import { TextStyle } from "canvaskit-wasm";
import { TestHelpers } from "./TestHelpers";

/** Fixed rectangle surrogate: real M2Node.update(), no rendering or assets. */
export class LayoutNode extends M2Node {
  isDrawable = true;
  anchorPoint: Point;
  zPosition = 0;
  initializationCount = 0;
  updateCount = 0;
  onUpdate?: () => void;

  constructor(
    options: M2NodeOptions & { size?: Size; anchorPoint?: Point } = {},
  ) {
    super(options);
    this.size = options.size ?? { width: 20, height: 10 };
    this.anchorPoint = options.anchorPoint ?? { x: 0.5, y: 0.5 };
  }

  override initialize(): void {
    this.initializationCount++;
    this.needsInitialization = false;
  }

  override update(): void {
    this.updateCount++;
    this.onUpdate?.();
    super.update();
  }

  override duplicate(newName?: string): LayoutNode {
    return new LayoutNode({
      ...this.getNodeOptions(),
      name: newName,
      size: this.size,
    });
  }

  draw(): void {}
  warmup(): void {}
}

/**
 * Isolated hooks, including descriptors changed by TestHelpers but not restored
 * there. All games are real Games; arithmetic fixtures simply do not initialize
 * their CanvasKit/asset managers. No game, resolver, or update stub is used.
 */
export function useLayoutTestLifecycle() {
  const games: Game[] = [];
  let globalDescriptors: PropertyDescriptorMap;
  let mediaDescriptor: PropertyDescriptor | undefined;
  let resizeDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    globalDescriptors = Object.getOwnPropertyDescriptors(m2c2Globals);
    mediaDescriptor = Object.getOwnPropertyDescriptor(window, "matchMedia");
    resizeDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "ResizeObserver",
    );
    TestHelpers.createM2c2KitMock();
    TestHelpers.setupDomAndGlobals();
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 0;
    Object.assign(m2c2Globals, {
      now: 0,
      deltaTime: 16,
      canvasScale: 1,
      rootScale: 1,
      canvasCssWidth: 400,
      canvasCssHeight: 800,
      __sequence: 0,
      m2NodeClassRegistry: { ...m2c2Globals.m2NodeClassRegistry },
      addedScriptUrls: [],
    });
  });

  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games });
    games.length = 0;
    jest.restoreAllMocks();
    Object.defineProperties(m2c2Globals, globalDescriptors);
    if (mediaDescriptor)
      Object.defineProperty(window, "matchMedia", mediaDescriptor);
    else Reflect.deleteProperty(window, "matchMedia");
    if (resizeDescriptor)
      Object.defineProperty(globalThis, "ResizeObserver", resizeDescriptor);
    else Reflect.deleteProperty(globalThis, "ResizeObserver");
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 0;
  });

  function game(options: Partial<GameOptions> = {}) {
    const result = new Game({
      name: "layout test",
      id: "layout-test",
      version: "0.1",
      publishUuid: "00000000-0000-0000-0000-000000000000",
      width: 400,
      height: 800,
      ...options,
    });
    games.push(result);
    return result;
  }

  function scene(
    owner = game(),
    options: { position?: Point; scale?: number } = {},
  ) {
    const result = new Scene({
      name: "layout-scene",
      position: options.position ?? { x: 0, y: 0 },
      scale: options.scale ?? 1,
    });
    owner.addScene(result);
    // Bypass only Scene's CanvasKit initialization, with every transform input
    // explicit. Used solely by arithmetic/graph fixtures, never replay tests.
    result.size = { width: 400, height: 800 };
    result.needsInitialization = false;
    return result;
  }

  return { game, scene };
}

/**
 * Per-game paragraph double, never installed in TestHelpers/global CanvasKit.
 * Each character occupies fontSize/2 logical units and each line fontSize units.
 * It tests width/reflow scheduling only, not real text shaping or rendering.
 * Font records stand in for ready asset data; all managers and Label.initialize
 * remain real. Calls expose the actual width supplied by production code.
 */
export function installParagraphDouble(game: Game) {
  const calls: { text: string; width: number; fontSize: number }[] = [];
  // TestHelpers returns the same CanvasKit mock to games in one test. Isolate
  // this extension so a replay game's measurements cannot change a live game.
  game.canvasKit = { ...game.canvasKit };
  Object.assign(game.canvasKit, {
    ParagraphStyle: function ParagraphStyle() {},
    FontWeight: { Normal: 400 },
    FontWidth: { Normal: 5 },
    FontSlant: { Upright: 0 },
    DecorationStyle: { Solid: 0 },
    ParagraphBuilder: {
      MakeFromFontProvider: () => {
        let text = "";
        let fontSize = 20;
        return {
          pushPaintStyle: (style: TextStyle) => {
            fontSize = style.fontSize ?? 20;
          },
          addText: (value: string) => {
            text += value;
          },
          pop: () => undefined,
          delete: () => undefined,
          isDeleted: () => false,
          build: () => {
            let width = 0;
            return {
              layout: (value: number) => {
                width = value;
                calls.push({ text, width, fontSize });
              },
              getLongestLine: () =>
                // CanvasKit 0.42 reports -FLT_MAX for an empty paragraph.
                text.length === 0
                  ? -3.4028234663852886e38
                  : Math.min(width, (text.length * fontSize) / 2),
              getMaxWidth: () => width,
              // Scheduling double only; real first-line metrics are checked in
              // the gallery. Like CanvasKit, empty paragraphs have no line 0.
              getLineMetricsAt: (index: number) =>
                index === 0 && text.length > 0
                  ? { baseline: fontSize * 0.75 }
                  : null,
              getHeight: () =>
                text.length === 0
                  ? fontSize
                  : Math.max(
                      1,
                      Math.ceil((text.length * fontSize) / 2 / width),
                    ) * fontSize,
              delete: () => undefined,
              isDeleted: () => false,
            };
          },
        };
      },
    },
  });
  game.fontManager.fonts.test = {
    fontName: "test",
    default: true,
    status: M2FontStatus.Ready,
    url: "test-only:no-font-fetch",
    typeface: undefined,
    data: undefined,
  };
  return calls;
}

/** Glyph-advance arithmetic double only; browser tests use actual CanvasKit/fonts. */
export function installTextLineMetricsDouble(game: Game) {
  const calls: string[] = [];
  game.canvasKit = { ...game.canvasKit };
  Object.assign(game.canvasKit, {
    Font: class {
      constructor(
        _typeface: unknown,
        private size: number,
      ) {}
      getGlyphIDs(text: string) {
        calls.push(text);
        return Uint16Array.from(text, (c) => c.codePointAt(0) ?? 0);
      }
      getGlyphWidths(glyphs: Uint16Array) {
        return Float32Array.from(
          glyphs,
          (g) => (g === 32 ? 0.25 : 0.5) * this.size,
        );
      }
      delete() {}
      isDeleted() {
        return false;
      }
    },
  });
  game.fontManager.fonts.test = {
    fontName: "test",
    default: true,
    status: M2FontStatus.Ready,
    url: "test-only:no-font-fetch",
    data: undefined,
    typeface: {
      delete: () => undefined,
      isDeleted: () => false,
    } as unknown as import("canvaskit-wasm").Typeface,
  };
  return calls;
}
