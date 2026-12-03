import { Button, type ButtonOptions } from "@m2c2kit/addons";
import { M2c2KitHelpers, type RgbaColor } from "@m2c2kit/core";
import {
  buttonParts,
  canvasDouble,
  expectCenteredPair,
  useButtonFixture,
} from "./button-fixture";

const fixtures = useButtonFixture();
const strokeColor: RgbaColor = [10, 20, 30, 0.75];
const transparentStrokeColor: RgbaColor = [10, 20, 30, 0];

function expectOutlineDraw(
  button: Button,
  outline?: { strokeColor: RgbaColor; lineWidth: number },
) {
  const parts = buttonParts(button);
  const { background } = parts;
  expect(background.strokeColor).toEqual(outline?.strokeColor);
  expect(background.lineWidth).toBe(outline?.lineWidth);

  const { canvas, drawRRect } = canvasDouble();
  button.draw(canvas);
  const calls = drawRRect.mock.calls;
  expect(calls).toHaveLength(outline ? 2 : 1);
  expect(calls[0][1]).toBe(background.fillColorPaintAntialiased);
  if (outline) {
    expect(calls[1][0]).toEqual(calls[0][0]);
    expect(calls[1][1]).toBe(background.strokeColorPaintAntialiased);
  }
  return parts;
}

test.each<{
  name: string;
  options: ButtonOptions;
  expectedWidth?: number;
}>([
  { name: "neither option", options: {} },
  { name: "color only", options: { strokeColor } },
  { name: "width only", options: { lineWidth: 6 }, expectedWidth: 6 },
  {
    name: "zero width",
    options: { strokeColor, lineWidth: 0 },
    expectedWidth: 0,
  },
  { name: "negative width", options: { strokeColor, lineWidth: -1 } },
  { name: "NaN width", options: { strokeColor, lineWidth: NaN } },
  { name: "infinite width", options: { strokeColor, lineWidth: Infinity } },
  {
    name: "negative infinite width",
    options: { strokeColor, lineWidth: -Infinity },
  },
])("draws the fill only with $name", async ({ options, expectedWidth }) => {
  const { scene } = await fixtures.scene();
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  const button = new Button({ text: "Begin", ...options });
  scene.addChild(button);
  scene.update();

  expect(button.strokeColor).toEqual(options.strokeColor);
  expect(button.lineWidth).toBe(expectedWidth);
  expectOutlineDraw(button);
  expect(warn).not.toHaveBeenCalledWith(
    expect.stringMatching(/(?:strokeColor|lineWidth) = .*both would be set/),
  );
});

test.each([
  { name: "a custom color", color: strokeColor },
  { name: "a color with zero alpha", color: transparentStrokeColor },
])(
  "strokes the rounded rectangle after the fill with $name",
  async ({ color }) => {
    const { scene } = await fixtures.scene();
    const button = new Button({
      text: "Begin",
      strokeColor: color,
      lineWidth: 6,
    });
    scene.addChild(button);
    scene.update();

    expect(button.strokeColor).toEqual(color);
    expect(button.lineWidth).toBe(6);
    expectOutlineDraw(button, { strokeColor: color, lineWidth: 6 });
  },
);

test("enables and disables the outline without affecting the rectangle or label layout", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({
    text: "Begin",
    position: { x: 140, y: 100 },
    size: { width: 180, height: 56 },
    strokeColor,
  });
  scene.addChild(button);
  scene.update();
  expect(button.strokeColor).toEqual(strokeColor);
  expect(button.lineWidth).toBeUndefined();
  const original = expectOutlineDraw(button);
  const buttonSize = { ...button.size };
  const backgroundSize = { ...original.background.size };
  const labelCenter = { ...original.label.absolutePosition };

  button.lineWidth = 6;
  scene.update();
  expect(button.strokeColor).toEqual(strokeColor);
  expect(button.lineWidth).toBe(6);
  const outlined = expectOutlineDraw(button, { strokeColor, lineWidth: 6 });
  expect(button.size).toEqual(buttonSize);
  expect(outlined.background.size).toEqual(backgroundSize);
  expect(outlined.label.absolutePosition).toEqual(labelCenter);

  button.strokeColor = undefined;
  scene.update();
  expect(button.strokeColor).toBeUndefined();
  expect(button.lineWidth).toBe(6);
  expectOutlineDraw(button);

  button.strokeColor = strokeColor;
  scene.update();
  expect(button.strokeColor).toEqual(strokeColor);
  expect(button.lineWidth).toBe(6);
  expectOutlineDraw(button, { strokeColor, lineWidth: 6 });

  button.lineWidth = 0;
  scene.update();
  expect(button.strokeColor).toEqual(strokeColor);
  expect(button.lineWidth).toBe(0);
  expectOutlineDraw(button);
});

test("preserves the centering and gap of a label and image when enabling an outline", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({
    text: "Begin",
    imageName: "arrow",
    imageLayout: { marginStart: 10 },
    strokeColor,
  });
  scene.addChild(button);
  scene.update();
  expectCenteredPair(button, 10);

  button.lineWidth = 6;
  scene.update();
  expectOutlineDraw(button, { strokeColor, lineWidth: 6 });
  expectCenteredPair(button, 10);
});

test("resizes the outlined background in place with the Button", async () => {
  const { scene } = await fixtures.scene();
  const position = { x: 200, y: 100 };
  const lineWidth = 6;
  const button = new Button({
    text: "Begin",
    imageName: "arrow",
    imageLayout: { marginStart: 10 },
    position,
    size: { width: 200, height: 50 },
    strokeColor,
    lineWidth,
  });
  scene.addChild(button);
  scene.update();
  const { background, label, image } = buttonParts(button);
  const fillPaint = background.fillColorPaintAntialiased;
  const strokePaint = background.strokeColorPaintAntialiased;

  function expectSize(width: number, height: number) {
    expect(button.size).toEqual({ width, height });
    expect(background.size).toEqual({ width, height });
    scene.update();
    const resized = expectOutlineDraw(button, { strokeColor, lineWidth });
    expect(resized.background).toBe(background);
    expect(resized.label).toBe(label);
    expect(resized.image).toBe(image);
    expect(background.fillColorPaintAntialiased).toBe(fillPaint);
    expect(background.strokeColorPaintAntialiased).toBe(strokePaint);
    expect(M2c2KitHelpers.calculateNodeAbsoluteBoundingBox(background)).toEqual(
      {
        xMin: position.x - width / 2,
        xMax: position.x + width / 2,
        yMin: position.y - height / 2,
        yMax: position.y + height / 2,
      },
    );
    expectCenteredPair(button, 10);
  }

  button.size = { width: 300, height: 80 };
  expectSize(300, 80);
  button.size = { width: 300, height: 60 };
  expectSize(300, 60);
  button.size.width = 260;
  expectSize(260, 60);
  button.size.height = 70;
  expectSize(260, 70);
});
