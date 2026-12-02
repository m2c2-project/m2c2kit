// Checks that live layout edits and their recorded replay produce the same geometry.
// A held locale font also exercises pixel and hit testing during replay.
import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";

const action = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
async function running(page, id) {
  await page.goto(`/?case=${id}`);
  await expect(page.locator("#layout-status")).toHaveText("Running");
}
const state = (page) =>
  page.evaluate(() => {
    const g = window.m2c2kitSession.currentActivity;
    const s = g.currentScene;
    const geometry = (n) => ({
      name: n.name,
      x: n.absolutePosition.x,
      y: n.absolutePosition.y,
      width: n.size.width,
      height: n.size.height,
      scale: n.absoluteScale,
      hidden: n.hidden,
    });
    return {
      nodes: s.descendants
        .filter((n) => n.name.startsWith("reactive") || n.name === "bias-badge")
        .map(geometry),
      scene: s.name,
      locale: g.i18n.locale,
    };
  });
async function measured(page, width, intrinsic = false) {
  return page.evaluate(
    ({ width, intrinsic }) => {
      const g = window.m2c2kitSession.currentActivity,
        ck = g.canvasKit;
      const n = g.currentScene.descendant("reactive-body");
      const text = (
        n.localize === false
          ? n.text
          : g.i18n.getTextLocalization(n.text, n.interpolation).text
      ).replace(/<\/?(?:b|i|u|s|o)>/g, "");
      const builder = ck.ParagraphBuilder.MakeFromFontProvider(
        new ck.ParagraphStyle({
          textStyle: {},
          textAlign: ck.TextAlign.Center,
        }),
        g.fontManager.provider,
      );
      builder.pushStyle({
        fontFamilies: ["Roboto"],
        fontSize: 20,
        heightMultiplier: -1,
        halfLeading: false,
        decoration: 0,
        decorationThickness: 1,
        decorationStyle: ck.DecorationStyle.Solid,
        letterSpacing: 0,
        wordSpacing: 0,
        fontStyle: {
          weight: ck.FontWeight.Normal,
          width: ck.FontWidth.Normal,
          slant: ck.FontSlant.Upright,
        },
      });
      builder.addText(text);
      const p = builder.build();
      p.layout(width);
      if (intrinsic)
        p.layout(text.length === 0 ? 0 : Math.ceil(p.getLongestLine()));
      const size = { width: p.getMaxWidth(), height: p.getHeight() };
      p.delete();
      builder.delete();
      return size;
    },
    { width, intrinsic },
  );
}

test("Margins, bias, target, width mode, parent scale, locale, and text replay identical geometry", async ({
  page,
}) => {
  await running(page, "replay-layout-edits");
  for (const [label, width, intrinsic, scale] of [
    [undefined, 280, false, 1],
    ["Set nested margins to 40", 240, false, 1],
    ["Replace layout with margins 30", 260, false, 1],
    ["Set badge bias to zero", 260, false, 1],
    ["Use nearer target by name", 180, false, 1],
    ["Use maximum wrapping 180", 180, true, 1],
    ["Scale parent to 0.75", 180, true, 0.75],
    ["Use Spanish locale", 180, true, 0.75],
    ["Use formatting-only locale", 180, true, 0.75],
    ["Use empty interpolation", 180, true, 0.75],
    ["Restore interpolated text", 180, true, 0.75],
    ["Use literal text", 180, true, 0.75],
  ]) {
    if (label) await action(page, label);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    const expected = await measured(page, width, intrinsic);
    await expect
      .poll(async () =>
        (await state(page)).nodes.find((n) => n.name === "reactive-body"),
      )
      .toMatchObject({ ...expected, scale });
    const live = await state(page);
    const body = live.nodes.find((n) => n.name === "reactive-body");
    expect(live.nodes.find((n) => n.name === "reactive-image").y).toBeCloseTo(
      140 * scale + expected.height * scale + 27,
    );
    if (label === "Set badge bias to zero")
      expect(live.nodes.find((n) => n.name === "bias-badge").x).toBe(40);
    await page.screenshot({
      path: test
        .info()
        .outputPath(`replay-layout-edits-${label ?? "initial"}-live.png`),
    });
    await action(page, "Replay edits");
    await expect
      .poll(async () => (await state(page)).scene)
      .toBe("reactive-replay");
    await expect
      .poll(async () => (await state(page)).nodes)
      .toEqual(live.nodes);
    expect((await state(page)).locale).toBe(live.locale);
    await page.screenshot({
      path: test
        .info()
        .outputPath(`replay-layout-edits-${label ?? "initial"}-replay.png`),
    });
    await action(page, "Show live");
    await expect
      .poll(async () => (await state(page)).scene)
      .toBe("reactive-live");
    await expect
      .poll(async () => (await state(page)).nodes)
      .toEqual(live.nodes);
    expect(body.hidden).toBe(false);
  }
});

test("Held locale and replay suppress stale ink/hits while independent control remains usable", async ({
  page,
}) => {
  await running(page, "resource-locale-font-replay");
  const geometry = () =>
    page.evaluate(() => {
      const g = window.m2c2kitSession.currentActivity,
        s = g.currentScene;
      const n = s.descendant("locale-body"),
        image = s.descendant("locale-image");
      return {
        font: g.fontManager.fonts["Deferred Roboto"].status,
        ready: !n.needsInitialization,
        height: n.size.height,
        imageY: image.absolutePosition.y,
        hidden: n.hidden,
        text: n.text,
      };
    });
  const canvas = await page.locator("#m2c2kit-canvas").boundingBox();
  for (const name of ["Use held locale", "Replay held locale"]) {
    await action(page, name);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await expect.poll(geometry).toMatchObject({
      font: "Loading",
      ready: false,
      hidden: false,
      text: "BODY",
    });
    await page.mouse.click(canvas.x + 200, canvas.y + 160);
    await expect(page.locator("#layout-hits")).toHaveText(
      name === "Use held locale" ? "Hits: 0" : "Hits: 1",
    );
    await page.mouse.click(canvas.x + 320, canvas.y + 60);
    const png = PNG.sync.read(
      await page.locator("#m2c2kit-canvas").screenshot(),
    );
    let ink = 0;
    for (let y = 140; y < 650; y++)
      for (let x = 70; x < 330; x++) {
        const i = (y * png.width + x) * 4;
        if (png.data[i] < 245 || png.data[i + 1] < 245 || png.data[i + 2] < 245)
          ink++;
      }
    expect(ink).toBe(0);
    await page.screenshot({
      path: test.info().outputPath(`resource-locale-font-replay-${name}.png`),
    });
  }
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 2");
  await action(page, "Release locale font");
  await expect.poll(geometry).toMatchObject({ font: "Ready", ready: true });
  const ready = await geometry();
  expect(ready.imageY).toBeCloseTo(167 + ready.height);
  await page.screenshot({
    path: test.info().outputPath("resource-locale-font-replay-ready.png"),
  });
  await action(page, "Return to English");
  await expect.poll(geometry).toMatchObject({ ready: true, hidden: false });
  await page.screenshot({
    path: test.info().outputPath("resource-locale-font-replay-English.png"),
  });
});
