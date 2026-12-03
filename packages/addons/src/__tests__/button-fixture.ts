import type { Canvas, Image } from "canvaskit-wasm";
import type { Button } from "@m2c2kit/addons";
import {
  Game,
  GameOptions,
  IDrawable,
  Label,
  M2Node,
  M2ImageStatus,
  M2c2KitHelpers,
  Scene,
  Shape,
  Sprite,
} from "@m2c2kit/core";
import {
  installParagraphDouble,
  useLayoutTestLifecycle,
} from "../../../core/src/__tests__/LayoutTestHelpers";

function imageDouble(): Image {
  return { delete: jest.fn(), isDeleted: () => false } as unknown as Image;
}

export function useButtonFixture() {
  const fixtures = useLayoutTestLifecycle();

  async function game(options: Partial<GameOptions> = {}) {
    const result = fixtures.game({ dynamicSizing: false, ...options });
    await result.initialize();
    result.canvasCssWidth = 400;
    result.canvasCssHeight = 800;
    result.canvasKit.MakeImageFromEncoded = imageDouble;
    const calls = installParagraphDouble(result);
    for (const [imageName, width, height] of [
      ["arrow", 24, 12],
      ["wide-arrow", 40, 16],
    ] as const) {
      result.imageManager.addImage({
        imageName,
        width,
        height,
        status: M2ImageStatus.Ready,
        canvaskitImage: imageDouble(),
        localize: false,
        isFallback: false,
      });
    }
    return { game: result, calls };
  }

  async function scene(options?: Partial<GameOptions>) {
    const fixture = await game(options);
    const scene = new Scene({ name: "button-scene" });
    fixture.game.addScene(scene);
    return { ...fixture, scene };
  }

  return { game, scene };
}

export function buttonParts(button: Button) {
  const [background] = button.children;
  const label = background?.children[0];
  if (!(background instanceof Shape) || !(label instanceof Label)) {
    throw new Error("Button fixture is missing its rectangle or label");
  }
  const image = background.children.find((node) => node instanceof Sprite);
  return { background, label, image };
}

export function imageButtonParts(button: Button) {
  const { background, label, image } = buttonParts(button);
  if (!image) throw new Error("Button fixture is missing its image");
  return { background, label, image };
}

export function horizontalBounds(node: M2Node & IDrawable) {
  const { xMin, xMax } = M2c2KitHelpers.calculateNodeAbsoluteBoundingBox(node);
  return [xMin, xMax];
}

export function expectCenteredPair(
  button: Button,
  gap: number,
  side: "leading" | "trailing" = "trailing",
) {
  const { background, label, image } = imageButtonParts(button);
  const [first, second] = side === "leading" ? [image, label] : [label, image];
  const [left, right] = horizontalBounds(background);
  const [firstStart, firstEnd] = horizontalBounds(first);
  const [secondStart, secondEnd] = horizontalBounds(second);
  const pairStart = Math.min(firstStart, secondStart);
  const pairEnd = Math.max(firstEnd, secondEnd);
  expect(pairStart - left).toBeCloseTo(right - pairEnd);
  expect(secondStart - firstEnd).toBeCloseTo(gap * background.absoluteScale);
  expect(first.absolutePosition.y).toBeCloseTo(background.absolutePosition.y);
  expect(second.absolutePosition.y).toBeCloseTo(background.absolutePosition.y);
}

export function canvasDouble() {
  const drawImage = jest.fn();
  const drawRRect = jest.fn<void, Parameters<Canvas["drawRRect"]>>();
  const canvas = {
    save: jest.fn(),
    restore: jest.fn(),
    scale: jest.fn(),
    drawRRect,
    drawParagraph: jest.fn(),
    drawImage,
  } as unknown as Canvas;
  return { canvas, drawImage, drawRRect };
}

export function controlDeferredImageLoad(game: Game, pixels = imageDouble()) {
  let release: (() => void) | undefined;
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prepare = jest
    .spyOn(game.imageManager, "prepareDeferredImage")
    .mockImplementation(async (image) => {
      image.status = M2ImageStatus.Loading;
      await loaded;
      image.canvaskitImage = pixels;
      image.status = M2ImageStatus.Ready;
    });
  return {
    pixels,
    prepare,
    finish: async () => {
      release?.();
      await loaded;
    },
  };
}

export function tap(canvas: HTMLCanvasElement, x: number, y: number) {
  for (const type of ["pointerdown", "pointerup"]) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, {
      offsetX: { value: x },
      offsetY: { value: y },
    });
    canvas.dispatchEvent(event);
  }
}
