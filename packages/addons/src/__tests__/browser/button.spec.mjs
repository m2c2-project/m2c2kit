import { expect, test } from "@playwright/test";
import { PNG } from "pngjs";

function bounds(page, name) {
  return page.evaluate(
    (buttonName) => window.buttonFixture?.bounds(buttonName),
    name,
  );
}

async function openFixture(page, name) {
  await page.goto("/");
  await expect.poll(() => bounds(page, name)).toBeDefined();
  return page.locator("#m2c2kit-canvas");
}

async function capture(canvas) {
  return PNG.sync.read(await canvas.screenshot());
}

function pixel(image, x, y) {
  const index = (Math.floor(y) * image.width + Math.floor(x)) * 4;
  return Array.from(image.data.subarray(index, index + 3));
}

function whiteInk(image, { left, right, top, bottom }) {
  const points = [];
  for (let y = Math.ceil(top); y < Math.floor(bottom); y++) {
    for (let x = Math.ceil(left); x < Math.floor(right); x++) {
      if (pixel(image, x, y).every((channel) => channel >= 240)) {
        points.push({ x, y });
      }
    }
  }
  return points;
}

test("renders a bold label and right-facing SVG, with the full Button hit area and inherited opacity", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const canvas = await openFixture(page, "centered");
  const { background, label, image } = await bounds(page, "centered");
  expect(background).toMatchObject({
    left: 32,
    top: 32,
    right: 232,
    bottom: 96,
    width: 200,
    height: 64,
  });
  expect(image).toMatchObject({ width: 24, height: 12, y: background.y });
  expect(label.y).toBe(background.y);
  expect(label.height).toBeGreaterThan(image.height);
  expect(image.left - label.right).toBeCloseTo(10);
  expect(label.left - background.left).toBeCloseTo(
    background.right - image.right,
  );

  const original = await capture(canvas);
  const gap = (label.right + image.left) / 2;
  expect(pixel(original, gap, background.y)).toEqual([45, 45, 45]);
  expect(pixel(original, background.left + 1, background.top + 1)).toEqual([
    255, 255, 255,
  ]);
  const textInk = whiteInk(original, label);
  const arrowInk = whiteInk(original, image);
  expect(textInk.length).toBeGreaterThan(100);
  expect(arrowInk.length).toBeGreaterThan(30);
  const leftmostArrow = Math.min(...arrowInk.map(({ x }) => x));
  const rightmostText = Math.max(...textInk.map(({ x }) => x));
  expect(leftmostArrow - image.left).toBeLessThan(2);
  expect(leftmostArrow - rightmostText - 1).toBeGreaterThanOrEqual(9);
  const arrowHead = arrowInk.filter(({ y }) => y < image.y - 2);
  expect(arrowHead.length).toBeGreaterThan(0);
  expect(arrowHead.every(({ x }) => x > image.x)).toBe(true);

  const hitPoints = [
    { x: label.x, y: label.y },
    { x: gap, y: background.y },
    { x: image.x, y: image.y },
    { x: background.left + 1, y: background.top + 1 },
    { x: background.right - 1, y: background.bottom - 1 },
  ];
  const taps = () => page.evaluate(() => window.buttonFixture.taps);
  for (const [index, point] of hitPoints.entries()) {
    await canvas.click({ position: point });
    expect(await taps()).toBe(index + 1);
  }
  await canvas.click({ position: { x: background.left - 1, y: background.y } });
  expect(await taps()).toBe(hitPoints.length);

  await page.evaluate(() => window.buttonFixture.setEnabled(false));
  for (const point of hitPoints) await canvas.click({ position: point });
  expect(await taps()).toBe(hitPoints.length);
  expect((await capture(canvas)).data.equals(original.data)).toBe(true);

  await page.evaluate(() => window.buttonFixture.setEnabled(true));
  await canvas.click({ position: hitPoints[2] });
  expect(await taps()).toBe(hitPoints.length + 1);

  await page.evaluate(() => window.buttonFixture.setOpacity(0.5));
  await expect
    .poll(async () => pixel(await capture(canvas), gap, background.y)[0])
    .toBeCloseTo(150, 0);
  const dimmed = await capture(canvas);
  const samples = [textInk[0], { x: image.x, y: image.y }];
  for (const { x, y } of samples) {
    const before = pixel(original, x, y)[0];
    const after = pixel(dimmed, x, y)[0];
    expect(before).toBeGreaterThanOrEqual(240);
    expect(after).toBeGreaterThan(190);
    expect(after).toBeLessThan(220);
  }
  expect(errors).toEqual([]);
});

test("moves the outline and tap bounds when the Button grows taller", async ({
  page,
}) => {
  const canvas = await openFixture(page, "centered");
  const { background } = await bounds(page, "centered");
  const { x, y } = background;
  const newHeight = 80;
  const top = y - newHeight / 2;
  const inside = { x, y: top + 1 };
  const outside = { x, y: top - 1 };
  expect(inside.y).toBeLessThan(background.top);

  await page.evaluate(() => window.buttonFixture.enableOutline());
  await expect
    .poll(async () => pixel(await capture(canvas), x, background.top - 1))
    .toEqual([0, 0, 255]);
  await page.evaluate(
    (height) => window.buttonFixture.setHeight(height),
    newHeight,
  );
  await expect
    .poll(async () => {
      const frame = await capture(canvas);
      return [pixel(frame, x, outside.y), pixel(frame, x, top - 5)];
    })
    .toEqual([
      [0, 0, 255],
      [255, 255, 255],
    ]);
  expect(await bounds(page, "centered")).toMatchObject({
    background: { x, y, top, height: newHeight },
  });

  const taps = () => page.evaluate(() => window.buttonFixture.taps);
  await canvas.click({ position: inside });
  expect(await taps()).toBe(1);
  await canvas.click({ position: outside });
  expect(await taps()).toBe(1);
});

test("updates the painted outline after an edited color is assigned", async ({
  page,
}) => {
  const canvas = await openFixture(page, "centered");
  const { background } = await bounds(page, "centered");
  const { x, top } = background;
  const outlinePixel = async () => pixel(await capture(canvas), x, top - 1);

  await page.evaluate(() => window.buttonFixture.enableOutline());
  await expect.poll(outlinePixel).toEqual([0, 0, 255]);
  await page.evaluate(() => window.buttonFixture.setOutlineAlpha(0));
  await expect.poll(outlinePixel).toEqual([255, 255, 255]);
});

test("wraps a longer translation beside a pinned icon and reflows around a wider SVG", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const canvas = await openFixture(page, "pinned");
  const initial = await bounds(page, "pinned");
  expect(initial.background.height).toBe(96);
  expect(initial.label).toMatchObject({ left: 48, right: 182, width: 134 });
  expect(initial.image).toMatchObject({ left: 192, right: 216, width: 24 });
  const shortInk = whiteInk(await capture(canvas), initial.label);
  expect(shortInk.length).toBeGreaterThan(100);

  await page.evaluate(() => window.buttonFixture.useLongTranslation());
  await expect
    .poll(async () => (await bounds(page, "pinned"))?.label.height)
    .toBeGreaterThan(initial.label.height);
  const translated = await bounds(page, "pinned");
  expect(translated.image).toEqual(initial.image);
  expect(translated.background).toEqual(initial.background);
  expect(translated.label).toMatchObject({
    left: 48,
    right: 182,
    width: 134,
    y: 176,
  });
  expect(translated.image.left - translated.label.right).toBe(10);
  const longFrame = await capture(canvas);
  const longInk = whiteInk(longFrame, translated.label);
  expect(longInk.length).toBeGreaterThan(shortInk.length);
  expect(Math.min(...longInk.map(({ y }) => y))).toBeLessThan(
    initial.label.top,
  );
  expect(Math.max(...longInk.map(({ y }) => y))).toBeGreaterThan(
    initial.label.bottom,
  );
  expect(pixel(longFrame, translated.image.x, translated.image.y)).toEqual([
    255, 255, 255,
  ]);

  await page.evaluate(() => window.buttonFixture.useWiderImage());
  await expect
    .poll(() => bounds(page, "pinned"))
    .toMatchObject({
      background: initial.background,
      label: { left: 48, right: 166, width: 118 },
      image: { left: 176, right: 216, width: 40, y: 176 },
    });
  // This sample is to the left of the original image, inside the wider shaft.
  expect(pixel(longFrame, 179, 176)).not.toEqual([255, 255, 255]);
  await expect
    .poll(async () => pixel(await capture(canvas), 179, 176))
    .toEqual([255, 255, 255]);
  expect(errors).toEqual([]);
});
