// Checks TextLine glyph advances, anchors, localization, replay, and pointer bounds.
// Compares browser pixels and geometry with independent font measurements.
import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";

const action = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
async function settle(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}
async function running(page, id) {
  await page.goto(`/?case=${id}`);
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await settle(page);
}
async function metrics(page) {
  return page.evaluate(() => {
    const g = window.m2c2kitSession.currentActivity,
      ck = g.canvasKit;
    return g.currentScene.descendants
      .filter((n) => n.type === "TextLine")
      .map((n) => {
        const prepared =
          g.i18n && n.localize !== false
            ? g.i18n.getTextLocalization(n.text, n.interpolation)
            : { text: n.text };
        const fontName =
          prepared.fontName ??
          prepared.fontNames?.[0] ??
          n.fontName ??
          g.fontManager.getDefaultFont().fontName;
        const fontSize = prepared.fontSize ?? n.fontSize;
        const ready = g.fontManager.fonts[fontName].status === "Ready";
        let advance, ink;
        if (ready) {
          // Independent Font and raster surface: never read production measurement or bounds helpers.
          const font = new ck.Font(
            g.fontManager.getTypeface(fontName),
            fontSize * window.m2c2Globals.canvasScale,
          );
          advance =
            Array.from(
              font.getGlyphWidths(font.getGlyphIDs(prepared.text)),
            ).reduce((a, b) => a + b, 0) / window.m2c2Globals.canvasScale;
          const width = n.width === undefined ? advance : n.width;
          const left =
            n.absolutePosition.x - n.anchorPoint.x * width * n.absoluteScale;
          const baseline =
            n.absolutePosition.y +
            n.size.height * n.anchorPoint.y * n.absoluteScale;
          const surface = ck.MakeSurface(400, 800),
            canvas = surface.getCanvas(),
            paint = new ck.Paint();
          canvas.clear(ck.WHITE);
          paint.setColor(ck.BLACK);
          paint.setAntiAlias(true);
          const scale = n.absoluteScale / window.m2c2Globals.canvasScale;
          canvas.scale(scale, scale);
          canvas.drawText(
            prepared.text,
            left / scale,
            baseline / scale,
            paint,
            font,
          );
          const img = surface.makeImageSnapshot();
          const data = img.readPixels(0, 0, {
            width: 400,
            height: 800,
            colorType: ck.ColorType.RGBA_8888,
            alphaType: ck.AlphaType.Unpremul,
            colorSpace: ck.ColorSpace.SRGB,
          });
          let x0 = 400,
            x1 = -1,
            y0 = 800,
            y1 = -1;
          for (let y = 0; y < 800; y++)
            for (let x = 0; x < 400; x++) {
              const i = (y * 400 + x) * 4;
              if (data[i] < 100 && data[i + 1] < 100 && data[i + 2] < 100) {
                x0 = Math.min(x0, x);
                x1 = Math.max(x1, x);
                y0 = Math.min(y0, y);
                y1 = Math.max(y1, y);
              }
            }
          ink = x1 < 0 ? null : [x0, y0, x1, y1];
          img.delete();
          paint.delete();
          font.delete();
          surface.dispose();
        }
        return {
          name: n.name,
          text: prepared.text,
          width: n.size.width,
          authored: n.width,
          height: n.size.height,
          x: n.absolutePosition.x,
          y: n.absolutePosition.y,
          scale: n.absoluteScale,
          anchor: { ...n.anchorPoint },
          ready: !n.needsInitialization,
          hidden: n.hidden,
          advance,
          ink,
        };
      });
  });
}
async function raster(page, rows) {
  const png = PNG.sync.read(
    await page.locator("#m2c2kit-canvas").screenshot({ scale: "css" }),
  );
  for (const row of rows) {
    const expected = row.ink;
    if (!expected) continue;
    const [ex0, ey0, ex1, ey1] = expected;
    const minY = Math.max(0, ey0 - 8),
      maxY = Math.min(png.height, ey1 + 9);
    let x0 = png.width,
      x1 = -1,
      y0 = png.height,
      y1 = -1;
    for (let y = minY; y < maxY; y++)
      for (let x = 0; x < png.width; x++) {
        const i = (y * png.width + x) * 4;
        if (
          png.data[i] < 100 &&
          png.data[i + 1] < 100 &&
          png.data[i + 2] < 100
        ) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      }
    for (const [actual, expected] of [
      [x0, ex0],
      [x1, ex1],
      [y0, ey0],
      [y1, ey1],
    ])
      expect(
        Math.abs(actual - expected),
        `${row.name} raster bounds actual=${[x0, y0, x1, y1]} expected=${expected}`,
      ).toBeLessThanOrEqual(2);
  }
}
async function node(page, name) {
  return page.evaluate((name) => {
    const n =
      window.m2c2kitSession.currentActivity.currentScene.descendant(name);
    return {
      x: n.absolutePosition.x,
      y: n.absolutePosition.y,
      width: n.size.width,
      height: n.size.height,
    };
  }, name);
}
async function tap(page, x, y) {
  const canvas = await page.locator("#m2c2kit-canvas").boundingBox();
  await page.mouse.click(canvas.x + x, canvas.y + y);
}

test("Automatic widths, spaces, Unicode, literal tags and explicit overrides agree with actual glyph pixels", async ({
  page,
}) => {
  for (const id of [
    "textline-automatic-width-vertical",
    "textline-automatic-width-horizontal",
    "textline-automatic-and-fixed-width",
  ]) {
    await running(page, id);
    const rows = await metrics(page);
    for (const r of rows) {
      expect(r.width).toBeCloseTo(r.authored ?? r.advance, 4);
      if (id === "textline-automatic-and-fixed-width") {
        const i = Number(r.name.split("-").at(-1));
        expect(await node(page, `advance-follow-${i}`)).toMatchObject({
          x: 66 + r.width,
          y: 126 + i * 80,
        });
      }
    }
    await raster(
      page,
      rows.filter((r) => r.name !== "advance-4"),
    );
    await page.screenshot({ path: test.info().outputPath(`${id}.png`) });
  }
});
test("All horizontal relationships with measured focal/targets, cross-parent scales and nondefault anchors", async ({
  page,
}) => {
  await running(page, "textline-horizontal-relationships");
  const rows = await metrics(page);
  for (const [i, r] of rows.entries()) {
    const start = i < 2,
      targetEdge = i % 2 === 0 ? 160 : 240;
    const expected = start
      ? targetEdge + 4 + r.anchor.x * r.advance
      : targetEdge - 6 - (1 - r.anchor.x) * r.advance;
    expect(r.x).toBeCloseTo(expected, 4);
    expect(r.width).toBeCloseTo(r.advance, 4);
    const edge = r.x + (i % 2 === 0 ? -r.anchor.x : 1 - r.anchor.x) * r.advance;
    expect((await node(page, `edge-follower-${i}`)).x).toBeCloseTo(
      edge + (start ? 8 : -8),
      4,
    );
  }
  await raster(page, rows);
  await page.screenshot({
    path: test.info().outputPath("textline-horizontal-relationships.png"),
  });
});
test("Current localized and authored inputs, equal-value overrides, and automatic reset", async ({
  page,
}) => {
  await running(page, "textline-reactive-width");
  let fixed;
  for (const name of [
    undefined,
    "Use Spanish",
    "Use empty locale",
    "Use empty interpolation",
    "Restore text",
    "Fix current measured width",
    "Change interpolation",
    "Restore automatic width",
    "Use large font",
    "Scale parent",
    "Use fallback locale",
    "Change fallback locale",
    "Use literal tags",
  ]) {
    if (name) {
      await action(page, name);
      await settle(page);
    }
    const [r] = await metrics(page);
    if (name === "Fix current measured width") fixed = r.advance;
    expect(r.width).toBeCloseTo(r.authored ?? r.advance, 4);
    if (name === "Change interpolation") {
      expect(r.width).toBe(fixed);
      expect(r.width).not.toBe(r.advance);
    }
    expect((await node(page, "advance-follower")).x).toBeCloseTo(
      r.x + r.width * r.scale + 16,
      4,
    );
    await raster(page, [r]);
    await page.screenshot({
      path: test
        .info()
        .outputPath(`textline-reactive-width-${name ?? "initial"}.png`),
    });
  }
});
test("Pending fonts remove stale pixels/hits while explicit followers and independent controls remain usable", async ({
  page,
}) => {
  await running(page, "textline-pending-font");
  const initial = await metrics(page);
  await tap(page, 70, 180);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await action(page, "Use held font");
  await settle(page);
  expect((await metrics(page)).every((r) => !r.ready && !r.hidden)).toBe(true);
  await tap(page, 70, 180);
  await tap(page, 70, 320);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await tap(page, 320, 60);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 2");
  const png = PNG.sync.read(
    await page.locator("#m2c2kit-canvas").screenshot({ scale: "css" }),
  );
  let ink = 0;
  for (let y = 140; y < 350; y++)
    for (let x = 40; x < 350; x++) {
      const i = (y * png.width + x) * 4;
      if (png.data[i] < 100 && png.data[i + 1] < 100 && png.data[i + 2] < 100)
        ink++;
    }
  expect(ink).toBe(0);
  expect(await node(page, "fixed-follower")).toMatchObject({ x: 186, y: 316 });
  const fixedPixel = (316 * png.width + 186) * 4;
  expect(Array.from(png.data.subarray(fixedPixel, fixedPixel + 3))).toEqual([
    65, 105, 225,
  ]);
  const i =
    (175 * png.width + Math.round(initial[0].x + initial[0].advance + 16)) * 4;
  expect(Array.from(png.data.subarray(i, i + 3))).toEqual([255, 255, 255]);
  await page.screenshot({
    path: test.info().outputPath("textline-pending-font-pending.png"),
  });
  await action(page, "Release text font");
  await expect
    .poll(async () => (await metrics(page)).every((r) => r.ready))
    .toBe(true);
  await settle(page);
  const ready = await metrics(page);
  expect(ready[0].width).toBeCloseTo(ready[0].advance, 4);
  expect(ready[1].width).toBe(120);
  await raster(page, ready);
  await page.screenshot({
    path: test.info().outputPath("textline-pending-font-ready.png"),
  });
  await action(page, "Return to English");
  await settle(page);
  await raster(page, await metrics(page));
});
test("Scene, parent, and device scaling preserve logical glyph advances and baselines", async ({
  baseURL,
  browser,
}) => {
  for (const dpr of [1, 2]) {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1000, height: 1000 },
      deviceScaleFactor: dpr,
    });
    const p = await context.newPage();
    await p.goto("/?case=textline-scaled-unicode");
    await expect(p.locator("#layout-status")).toHaveText("Running");
    await settle(p);
    const rows = await metrics(p);
    for (const r of rows) {
      expect(r.width).toBeCloseTo(r.advance, 4);
      expect(r.scale).toBeCloseTo(1.5, 4);
      expect(r.x - r.anchor.x * r.advance * r.scale).toBeCloseTo(80, 4);
    }
    await raster(p, rows);
    await p.screenshot({
      path: test.info().outputPath(`textline-scaled-unicode-dpr${dpr}.png`),
    });
    await context.close();
  }
});
test("Copies and recording/replay retain automatic and explicit intent after edits", async ({
  page,
}) => {
  await running(page, "textline-copy-and-replay");
  for (const name of [
    undefined,
    "Edit original text",
    "Edit copy font",
    "Fix equal measured width",
    "Remeasure original",
    "Make fixed automatic",
  ]) {
    if (name) {
      await action(page, name);
      await settle(page);
    }
    const live = await metrics(page);
    await raster(page, live);
    await action(page, "Replay TextLines");
    await expect
      .poll(() =>
        page.evaluate(
          () => window.m2c2kitSession.currentActivity.currentScene.name,
        ),
      )
      .toBe("text-replay");
    await settle(page);
    expect(await metrics(page)).toEqual(live);
    await raster(page, await metrics(page));
    await page.screenshot({
      path: test
        .info()
        .outputPath(`textline-copy-and-replay-${name ?? "initial"}-replay.png`),
    });
    await action(page, "Show live TextLines");
    await settle(page);
  }
});
test("Real pointer events respect measured centered bounds, scaling, outside and zero/empty widths", async ({
  page,
}) => {
  await running(page, "textline-pointer-bounds");
  let [r] = await metrics(page);
  expect(r.x).toBe(200);
  expect(r.y).toBe(250);
  expect(r.scale).toBe(1);
  await tap(page, r.x - r.advance / 2 + 2, r.y);
  await tap(page, r.x + r.advance / 2 - 2, r.y);
  await tap(page, r.x + r.advance / 2 + 3, r.y);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 2");
  const f = await node(page, "advance-follower");
  await tap(page, f.x, f.y);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 3");
  for (const name of ["Set zero bounds", "Set empty automatic"]) {
    await action(page, name);
    await settle(page);
    await tap(page, r.x, r.y);
    await expect(page.locator("#layout-hits")).toHaveText("Hits: 3");
  }
  await action(page, "Restore pointer text");
  await settle(page);
  await raster(page, await metrics(page));
  await page.screenshot({
    path: test.info().outputPath("textline-pointer-bounds-restored.png"),
  });
});
test("Invalid sizing and font failures remain useful errors", async ({
  page,
}) => {
  for (const [id, message] of [
    ["textline-physics-body", "physicsBody"],
    ["textline-physics-ancestor", "physicsBody"],
    ["textline-invalid-width", "finite and nonnegative"],
    ["textline-font-load-error", "font"],
  ]) {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Fixture error");
    await expect(page.locator("#layout-diagnostic")).toContainText(message);
    await page.screenshot({ path: test.info().outputPath(`${id}.png`) });
  }
});
