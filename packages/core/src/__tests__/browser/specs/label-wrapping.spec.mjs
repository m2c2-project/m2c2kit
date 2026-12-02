// Checks real-font Label wrapping, follower geometry, and input for zero-width and pending text.
// Also checks diagnostics for unsupported dimensions and physics-owned sizing.
import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";

async function running(page, id) {
  await page.goto(`/?case=${id}`);
  await expect(page.locator("#layout-status")).toHaveText("Running");
}
const node = (page, name) =>
  page.evaluate((name) => {
    const n =
      window.m2c2kitSession.currentActivity.currentScene.descendant(name);
    return {
      x: n.absolutePosition.x,
      y: n.absolutePosition.y,
      width: n.size.width,
      height: n.size.height,
      scale: n.absoluteScale,
    };
  }, name);
// Independent real-font paragraph; no production Label measurement/bounds calls.
async function measure(page, name, width, intrinsic = false) {
  return page.evaluate(
    ({ name, width, intrinsic }) => {
      const g = window.m2c2kitSession.currentActivity,
        ck = g.canvasKit;
      const n = g.currentScene.descendant(name);
      const localizedText =
        g.i18n && n.localize !== false
          ? g.i18n.getTextLocalization(n.text, {}).text
          : n.text;
      // Fixtures use valid Label tags; measure their rendered text independently.
      const text = localizedText.replace(/<\/?(?:b|i|u|s|o)>/g, "");
      const b = ck.ParagraphBuilder.MakeFromFontProvider(
        new ck.ParagraphStyle({
          textStyle: {},
          textAlign: ck.TextAlign.Center,
        }),
        g.fontManager.provider,
      );
      b.pushStyle({
        fontFamilies: ["Roboto"],
        fontSize: n.fontSize,
        fontStyle: {
          weight: ck.FontWeight.Normal,
          width: ck.FontWidth.Normal,
          slant: ck.FontSlant.Upright,
        },
        heightMultiplier: -1,
        halfLeading: false,
        decoration: 0,
        decorationThickness: 1,
        decorationStyle: ck.DecorationStyle.Solid,
        letterSpacing: 0,
        wordSpacing: 0,
      });
      b.addText(text);
      const p = b.build();
      p.layout(width);
      if (intrinsic)
        p.layout(text.length === 0 ? 0 : Math.ceil(p.getLongestLine()));
      const result = { width: p.getMaxWidth(), height: p.getHeight() };
      p.delete();
      b.delete();
      return result;
    },
    { name, width, intrinsic },
  );
}
async function tap(page, x, y) {
  const c = await page.locator("#m2c2kit-canvas").boundingBox();
  await page.mouse.click(c.x + x, c.y + y);
}

test("Margin and movable-target intervals reflow real font and downstream image", async ({
  page,
}) => {
  await running(page, "label-margin-reflow");
  await page
    .getByRole("button", { name: "Set start/end margins to 90", exact: true })
    .click();
  const margin = await measure(page, "body", 220);
  await expect.poll(() => node(page, "body")).toMatchObject(margin);
  await running(page, "label-target-interval");
  const initial = await measure(page, "body", 200);
  expect(await node(page, "body")).toMatchObject({
    ...initial,
    x: 200,
    y: 160 + initial.height / 2,
  });
  await page
    .getByRole("button", {
      name: "Move right target left by 40 (guides show initial interval)",
      exact: true,
    })
    .click();
  const narrow = await measure(page, "body", 160);
  await expect
    .poll(() => node(page, "body"))
    .toMatchObject({ ...narrow, x: 180, y: 160 + narrow.height / 2 });
  expect(await node(page, "image")).toMatchObject({
    y: 160 + narrow.height + 27,
  });
  await page.screenshot({
    path: test.info().outputPath("label-target-interval-narrow.png"),
  });
});

test("Localized cousin edges use anchors and all three scales", async ({
  page,
}) => {
  await running(page, "label-scaled-localization");
  await expect
    .poll(() => node(page, "scaled-body"))
    .toMatchObject({ width: 120, x: 150, y: 125, scale: 1.25 });
  for (const [action, width] of [
    [undefined, 120],
    ["Narrow cousin interval", 80],
    ["Use large font", 80],
  ]) {
    if (action)
      await page.getByRole("button", { name: action, exact: true }).click();
    const expected = await measure(page, "scaled-body", width);
    await expect.poll(() => node(page, "scaled-body")).toMatchObject(expected);
    expect((await node(page, "scaled-image")).y).toBeCloseTo(
      158.75 + expected.height * 1.25,
    );
    await page.screenshot({
      path: test
        .info()
        .outputPath(`label-scaled-localization-${action ?? "initial"}.png`),
    });
  }
});

test("Zero geometry needs no font, positive width waits, zero draws no ink/hits", async ({
  page,
}) => {
  await running(page, "label-zero-width-readiness");
  expect(await node(page, "zero-body")).toMatchObject({ width: 0, height: 0 });
  expect((await node(page, "zero-follower")).y).toBe(142);
  await tap(page, 320, 60);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await page
    .getByRole("button", { name: "Open interval", exact: true })
    .click();
  await page.getByRole("button", { name: "Release font", exact: true }).click();
  await expect
    .poll(async () => (await node(page, "zero-body")).height)
    .toBeGreaterThan(0);
  const positive = await measure(page, "zero-body", 200);
  expect(await node(page, "zero-body")).toMatchObject(positive);
  await page
    .getByRole("button", { name: "Return to zero", exact: true })
    .click();
  await expect
    .poll(() => node(page, "zero-body"))
    .toMatchObject({ width: 0, height: 0 });
  await tap(page, 200, 120);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  const png = PNG.sync.read(await page.locator("#m2c2kit-canvas").screenshot());
  let ink = 0;
  for (let y = 160; y < 500; y++)
    for (let x = 100; x < 300; x++) {
      const i = (y * png.width + x) * 4;
      if (png.data[i] < 90 && png.data[i + 1] < 90 && png.data[i + 2] < 90)
        ink++;
    }
  expect(ink).toBe(0);
  await page
    .getByRole("button", { name: "Make interval negative", exact: true })
    .click();
  await expect(page.locator("#layout-status")).toHaveText("Fixture error");
  await expect(page.locator("#layout-diagnostic")).toContainText("nonnegative");
});

test("Positive maximum shrinks; explicit interval and parent shorthand stay exact", async ({
  page,
}) => {
  await running(page, "label-wrapping-modes");
  const expected = await measure(page, "maximum-body", 200, true);
  expect(expected.width).toBeLessThan(200);
  expect(await node(page, "maximum-body")).toMatchObject(expected);
  expect((await node(page, "exact-body")).width).toBe(200);
  expect((await node(page, "alias-body")).width).toBe(300);
});

test("Empty and formatting-only text retain real line metrics in every width mode", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await running(page, "label-wrapping-modes");
  for (const text of [
    "",
    "<b></b>",
    "<b><i><u></u></i></b>",
    " ",
    "\n",
    "\u200b",
    "Short text",
  ]) {
    await page.evaluate((text) => {
      const s = window.m2c2kitSession.currentActivity.currentScene;
      for (const name of ["maximum-body", "exact-body", "alias-body"])
        s.descendant(name).text = text;
    }, text);
    for (const [name, width, intrinsic] of [
      ["maximum-body", 200, true],
      ["exact-body", 200, false],
      ["alias-body", 300, false],
    ]) {
      const expected = await measure(page, name, width, intrinsic);
      expect(expected.height).toBeGreaterThan(0);
      if (intrinsic && ["", "<b></b>", "<b><i><u></u></i></b>"].includes(text))
        expect(expected.width).toBe(0);
      if (!intrinsic) expect(expected.width).toBe(width);
      await expect.poll(() => node(page, name)).toMatchObject(expected);
    }
    await expect(page.locator("#layout-status")).toHaveText("Running");
  }
  expect(errors).toEqual([]);
});

test("Unsupported dimensions, physics wrapping and negative pending width diagnose inputs", async ({
  page,
}) => {
  for (const [id, diagnostic] of [
    ...[
      "Label-width",
      "Label-height",
      "Shape",
      "Sprite",
      "Button",
      "Grid",
      "Container",
      "Scene",
      "TextLine",
    ].map((kind) => [
      `unsupported-dimension-${kind.toLowerCase()}`,
      "unsupported dimension",
    ]),
    ...["interval", "parent-width", "descendant-body"].map((kind) => [
      `physics-label-${kind}`,
      "physicsBody",
    ]),
    ["label-negative-width", "nonnegative"],
  ]) {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Fixture error");
    await expect(page.locator("#layout-diagnostic")).toContainText(diagnostic);
    await page.screenshot({ path: test.info().outputPath(`${id}.png`) });
  }
});
