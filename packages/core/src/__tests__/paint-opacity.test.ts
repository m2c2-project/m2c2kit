import type { Image } from "canvaskit-wasm";
import { Label, Scene, Shape, Sprite, TextLine, WebColors } from "..";
import { CanvasKitHelpers } from "../CanvasKitHelpers";
import { M2FontStatus } from "../M2Font";
import { M2Image, M2ImageStatus } from "../M2Image";
import {
  installParagraphDouble,
  installTextLineMetricsDouble,
  useLayoutTestLifecycle,
} from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();

async function setup() {
  const game = fixtures.game();
  await game.initialize();
  game.canvasCssWidth = 400;
  game.canvasCssHeight = 800;
  installParagraphDouble(game);
  installTextLineMetricsDouble(game);

  const scene = new Scene({ name: "paint-opacity" });
  game.addScene(scene);
  const surface = game.canvasKit.MakeWebGLCanvasSurface("m2c2kit-canvas");
  if (!surface) throw new Error("Could not create the test surface");
  const canvas = surface.getCanvas();
  Object.assign(canvas, { drawParagraph: jest.fn() });
  return { game, scene, canvas };
}

test("a Shape applies inherited opacity before its first draw after pending layout", async () => {
  const { game, scene, canvas } = await setup();
  const label = new Label({ text: "Ready", fontName: "test" });
  const shape = new Shape({
    rect: { width: 20, height: 10 },
    fillColor: [255, 0, 0, 0.5],
    layout: { constraints: { topToBottomOf: label } },
  });
  scene.addChild(label);
  scene.addChild(shape);
  const drawnAlphas: number[] = [];
  jest.spyOn(canvas, "drawRRect").mockImplementation((_rect, paint) => {
    drawnAlphas.push(paint.getColor()[3]);
  });

  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.5]);
  const setAlpha = jest.spyOn(shape.fillColorPaintAntialiased, "setAlphaf");

  game.fontManager.fonts.test.status = M2FontStatus.Loading;
  label.text = "Waiting for a new measurement";
  scene.alpha = 0.5;
  scene.update();
  scene.draw(canvas);
  scene.alpha = 0.25;
  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.5]);
  expect(shape.absoluteAlpha).toBe(0.25);

  game.fontManager.fonts.test.status = M2FontStatus.Ready;
  scene.update();
  expect(shape.absoluteAlphaChange).toBe(0);
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.5, 0.125]);

  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.5, 0.125, 0.125]);
  expect(setAlpha).toHaveBeenCalledTimes(1);
});

test("Shape fades each paint from its own authored alpha and restores that alpha at full opacity", async () => {
  const { game, scene, canvas } = await setup();
  const shape = new Shape({
    rect: { width: 20, height: 10 },
    fillColor: WebColors.Transparent,
    strokeColor: [0, 0, 0, 0.75],
    lineWidth: 2,
  });
  scene.addChild(shape);
  const paintAlphas = () =>
    [
      shape.fillColorPaintAntialiased,
      shape.fillColorPaintNotAntialiased,
      shape.strokeColorPaintAntialiased,
      shape.strokeColorPaintNotAntialiased,
    ].map((paint) => paint.getColor()[3]);

  scene.update();
  scene.draw(canvas);
  expect(paintAlphas()).toEqual([0, 0, 0.75, 0.75]);

  shape.alpha = 0.25;
  scene.update();
  scene.draw(canvas);
  expect(paintAlphas()).toEqual([0, 0, 0.1875, 0.1875]);

  shape.fillColorPaintAntialiased = CanvasKitHelpers.makePaint(
    game.canvasKit,
    [0, 0, 255, 0.5],
    game.canvasKit.PaintStyle.Fill,
    true,
  );
  scene.update();
  scene.draw(canvas);
  expect(paintAlphas()).toEqual([0.125, 0, 0.1875, 0.1875]);

  shape.alpha = 0.5;
  scene.update();
  scene.draw(canvas);
  expect(paintAlphas()).toEqual([0.25, 0, 0.375, 0.375]);

  shape.strokeColorPaintAntialiased = CanvasKitHelpers.makePaint(
    game.canvasKit,
    [0, 0, 0, 0.75],
    game.canvasKit.PaintStyle.Stroke,
    true,
  );
  shape.alpha = 1;
  scene.update();
  scene.draw(canvas);
  expect(paintAlphas()).toEqual([0.5, 0, 0.75, 0.75]);
});

test("cached multicolor path strokes retain their authored alpha through opacity changes", async () => {
  const { scene, canvas } = await setup();
  const shape = new Shape({
    alpha: 0.5,
    size: { width: 20, height: 10 },
    path: {
      subpaths: [
        [
          { x: 0, y: 0 },
          { x: 5, y: 0 },
          { x: 10, y: 0 },
        ],
      ],
      linePresentations: [
        {
          subpathIndex: 0,
          pointIndex: 0,
          lineWidth: 2,
          strokeColor: [255, 0, 0, 0.5],
        },
        {
          subpathIndex: 0,
          pointIndex: 1,
          lineWidth: 2,
          strokeColor: [0, 0, 255, 0.25],
        },
      ],
    },
  });
  scene.addChild(shape);
  const drawnAlphas: number[] = [];
  jest
    .spyOn(canvas, "drawLine")
    .mockImplementation((_x0, _y0, _x1, _y1, paint) => {
      drawnAlphas.push(paint.getColor()[3]);
    });

  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.25, 0.125]);

  shape.alpha = 1;
  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.25, 0.125, 0.5, 0.25]);
});

test("a Sprite applies opacity on its first draw after its image becomes ready", async () => {
  const { game, scene, canvas } = await setup();
  const image: M2Image = {
    imageName: "pending-image",
    width: 20,
    height: 10,
    status: M2ImageStatus.Loading,
    canvaskitImage: undefined,
    localize: false,
    isFallback: false,
  };
  game.imageManager.addImage(image);
  const sprite = new Sprite({ imageName: image.imageName, alpha: 0.5 });
  scene.addChild(sprite);
  const drawnAlphas: number[] = [];
  jest
    .spyOn(canvas, "drawImage")
    .mockImplementation((_image, _x, _y, paint) => {
      if (paint) drawnAlphas.push(paint.getColor()[3]);
    });

  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([]);

  image.canvaskitImage = {
    delete: () => undefined,
    isDeleted: () => false,
  } as Image;
  image.status = M2ImageStatus.Ready;
  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.5]);
});

test("sprites sharing a fallback border apply their own opacity to its authored color", async () => {
  const { game, scene, canvas } = await setup();
  const image: M2Image = {
    imageName: "fallback-image",
    width: 20,
    height: 10,
    status: M2ImageStatus.Ready,
    canvaskitImage: {
      delete: () => undefined,
      isDeleted: () => false,
    } as Image,
    localize: true,
    isFallback: true,
  };
  game.imageManager.addImage(image);
  game.imageManager.missingLocalizationImagePaint = CanvasKitHelpers.makePaint(
    game.canvasKit,
    [255, 0, 0, 0.5],
    game.canvasKit.PaintStyle.Fill,
    true,
  );
  scene.addChild(new Sprite({ imageName: image.imageName, alpha: 0.25 }));
  scene.addChild(new Sprite({ imageName: image.imageName, zPosition: 1 }));
  const drawnAlphas: number[] = [];
  jest.spyOn(canvas, "drawRRect").mockImplementation((_rect, paint) => {
    drawnAlphas.push(paint.getColor()[3]);
  });

  scene.update();
  scene.draw(canvas);
  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.125, 0.5, 0.125, 0.5]);
});

test("TextLine multiplies steady node opacity by the rebuilt font paint's color alpha", async () => {
  const { scene, canvas } = await setup();
  const text = new TextLine({
    text: "Hello",
    fontName: "test",
    fontColor: [0, 0, 0, 0.75],
    alpha: 0.5,
  });
  scene.addChild(text);
  const drawnAlphas: number[] = [];
  jest.spyOn(canvas, "drawText").mockImplementation((_text, _x, _y, paint) => {
    drawnAlphas.push(paint.getColor()[3]);
  });

  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.375]);

  text.fontColor = [0, 0, 255, 0.25];
  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.375, 0.125]);

  text.alpha = 1;
  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.375, 0.125, 0.25]);
});

test("Scene multiplies steady node opacity by the rebuilt background paint's color alpha", async () => {
  const { scene, canvas } = await setup();
  scene.alpha = 0.5;
  scene.backgroundColor = [255, 0, 0, 0.25];
  const drawnAlphas: number[] = [];
  jest.spyOn(canvas, "drawRect").mockImplementation((_rect, paint) => {
    drawnAlphas.push(paint.getColor()[3]);
  });

  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.125]);

  scene.backgroundColor = [0, 0, 255, 0.75];
  scene.update();
  scene.draw(canvas);
  expect(drawnAlphas).toEqual([0.125, 0.375]);
});

test("Label multiplies inherited opacity by the authored text, background, and decoration alpha", async () => {
  const { game, scene } = await setup();
  const label = new Label({
    text: "<u>Hello</u>",
    fontName: "test",
    fontColor: [0, 0, 0, 0.5],
    backgroundColor: [0, 0, 0, 0.25],
  });
  scene.addChild(label);
  const { ParagraphBuilder } = game.canvasKit;
  const makeBuilder =
    ParagraphBuilder.MakeFromFontProvider.bind(ParagraphBuilder);
  let styledAlphas: number[] | undefined;
  jest
    .spyOn(ParagraphBuilder, "MakeFromFontProvider")
    .mockImplementation((style, provider) => {
      const builder = makeBuilder(style, provider);
      const pushPaintStyle = builder.pushPaintStyle.bind(builder);
      builder.pushPaintStyle = (style, foreground, background) => {
        if (Array.isArray(style.decorationColor)) {
          styledAlphas = [
            foreground.getColor()[3],
            background.getColor()[3],
            style.decorationColor[3],
          ];
        }
        pushPaintStyle(style, foreground, background);
      };
      return builder;
    });

  scene.update();
  expect(styledAlphas).toEqual([0.5, 0.25, 0.5]);

  scene.alpha = 0.5;
  label.alpha = 0.5;
  scene.update();
  expect(styledAlphas).toEqual([0.125, 0.0625, 0.125]);

  scene.alpha = 1;
  label.alpha = 1;
  scene.update();
  expect(styledAlphas).toEqual([0.5, 0.25, 0.5]);
});
