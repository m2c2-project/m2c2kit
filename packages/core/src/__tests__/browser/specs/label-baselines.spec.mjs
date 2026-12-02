// Checks first-line Label baseline alignment after edits and replay using real CanvasKit metrics.
// Covers mixed fonts, scaled parents, pending fonts, and invalid baseline relationships.
import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";
const action = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
async function running(page, id) {
  await page.goto(`/?case=${id}`);
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect(page.locator("#layout-case")).toHaveValue(id);
}
// Fresh independent paragraphs use the public CanvasKit API, never production
// Label measurement state or a production bounds/baseline helper.
async function baselines(page) {
  return page.evaluate(() => {
    const g = window.m2c2kitSession.currentActivity,
      ck = g.canvasKit;
    return g.currentScene.descendants
      .filter((n) => n.name.startsWith("baseline-") && n.type === "Label")
      .map((n) => {
        const b = ck.ParagraphBuilder.MakeFromFontProvider(
          new ck.ParagraphStyle({
            textStyle: {},
            textAlign: ck.TextAlign.Center,
          }),
          g.fontManager.provider,
        );
        const scale = window.m2c2Globals.canvasScale;
        b.pushStyle({
          fontFamilies: [n.fontName],
          fontSize: n.fontSize * scale,
          heightMultiplier: -1,
          halfLeading: false,
          letterSpacing: 0,
          wordSpacing: 0,
          decoration: 0,
          decorationThickness: 1,
          decorationStyle: ck.DecorationStyle.Solid,
          fontStyle: {
            weight: ck.FontWeight.Normal,
            width: ck.FontWidth.Normal,
            slant: ck.FontSlant.Upright,
          },
        });
        b.addText(n.text);
        const p = b.build();
        p.layout(n.preferredMaxLayoutWidth * scale);
        p.layout(Math.ceil(p.getLongestLine()));
        const metric = p.getLineMetricsAt(0),
          height = p.getHeight() / scale;
        const result = {
          name: n.name,
          y: n.absolutePosition.y,
          x: n.absolutePosition.x,
          height: n.size.height,
          measuredHeight: height,
          baseline:
            n.absolutePosition.y -
            height * n.anchorPoint.y * n.absoluteScale +
            (metric.baseline / scale) * n.absoluteScale,
          lines: p.getNumberOfLines(),
        };
        p.delete();
        b.delete();
        return result;
      });
  });
}
async function aligned(page) {
  await expect
    .poll(async () => {
      const a = await baselines(page);
      return Math.max(...a.map((n) => Math.abs(n.baseline - a[0].baseline)));
    })
    .toBeLessThan(0.001);
  for (const n of await baselines(page))
    expect(n.height).toBeCloseTo(n.measuredHeight, 5);
}
test("Real different fonts/sizes and multiline labels share the independently measured rendered first-line baseline through edits and replay", async ({
  page,
}) => {
  await running(page, "baseline-mixed-fonts");
  await aligned(page);
  const initial = await baselines(page);
  expect(initial).toHaveLength(3);
  expect(initial[0].baseline).toBeCloseTo(218.1171875, 5);
  expect(initial.some((n) => n.lines > 1)).toBe(true);
  await action(page, "Increase target font");
  await expect
    .poll(async () => (await baselines(page))[0].baseline)
    .not.toBe(initial[0].baseline);
  await aligned(page);
  await action(page, "Change multiline wrapping");
  await aligned(page);
  const live = await baselines(page);
  await action(page, "Replay baseline edits");
  await expect
    .poll(() =>
      page.evaluate(
        () => window.m2c2kitSession.currentActivity.currentScene.name,
      ),
    )
    .toBe("baseline-replay");
  await aligned(page);
  expect(await baselines(page)).toEqual(live);
});
test("Nested independently scaled parents and asymmetric anchors align in scene coordinates", async ({
  page,
}) => {
  await running(page, "baseline-scaled-parents");
  await aligned(page);
  const initial = await baselines(page);
  expect(initial[0].baseline).toBeCloseTo(239.275390625, 5);
  await action(page, "Move and scale target parent");
  await expect
    .poll(async () => (await baselines(page))[0].baseline)
    .not.toBe(initial[0].baseline);
  await aligned(page);
});
test("Pending font removes baseline follower pixels and input until measurement recovers", async ({
  page,
}) => {
  await running(page, "baseline-pending-font");
  await aligned(page);
  const bounds = await page.locator("#m2c2kit-canvas").boundingBox();
  const pixelCount = async () => {
    const png = PNG.sync.read(
      await page.locator("#m2c2kit-canvas").screenshot(),
    );
    let count = 0;
    for (let i = 0; i < png.data.length; i += 4)
      if (png.data[i] < 100 && png.data[i + 1] < 160 && png.data[i + 2] > 150)
        count++;
    return count;
  };
  const tap = async () => {
    const n = (await baselines(page)).find((n) => n.name === "baseline-focal");
    await page.mouse.click(bounds.x + n.x + 12, bounds.y + n.y + 12);
  };
  await expect.poll(pixelCount).toBeGreaterThan(100);
  await tap();
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await action(page, "Hold target font");
  await expect.poll(pixelCount).toBe(0);
  await tap();
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await action(page, "Release target font");
  await expect.poll(pixelCount).toBeGreaterThan(100);
  await aligned(page);
  await tap();
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 2");
});
test("CanvasKit characterizes real empty/formatting-only paragraphs and actual first-line metrics", async ({
  page,
}) => {
  await running(page, "baseline-mixed-fonts");
  const metrics = await page.evaluate(() => {
    const g = window.m2c2kitSession.currentActivity,
      ck = g.canvasKit;
    return ["", "<b></b>", " ", "\n", "\u200b", "Actual text"].map((text) => {
      const b = ck.ParagraphBuilder.MakeFromFontProvider(
        new ck.ParagraphStyle({
          textStyle: { fontFamilies: ["Roboto"], fontSize: 20 },
        }),
        g.fontManager.provider,
      );
      b.addText(text.replace(/<\/?b>/g, ""));
      const p = b.build();
      p.layout(200);
      const result = {
        text,
        line: p.getLineMetricsAt(0)?.baseline ?? null,
        alphabetic: p.getAlphabeticBaseline(),
        height: p.getHeight(),
      };
      p.delete();
      b.delete();
      return result;
    });
  });
  for (const m of metrics.slice(0, 2)) {
    expect(m.line).toBeNull();
    expect(m.height).toBeGreaterThan(0);
    expect(m.alphabetic).toBeGreaterThan(0);
  }
  for (const m of metrics.slice(2)) expect(m.line).toBeGreaterThan(0);
  expect(metrics.at(-1).line).not.toBe(metrics.at(-1).alphabetic);
});
for (const [id, diagnostic] of [
  ["baseline-empty-label", /baselineToBaselineOf.*first.line baseline/i],
  [
    "baseline-formatting-only-label",
    /baselineToBaselineOf.*first.line baseline/i,
  ],
  ["baseline-zero-width-label", /baselineToBaselineOf.*first.line baseline/i],
  ["baseline-private-target", /baselineToBaselineOf.*private descendant/i],
  ["baseline-physics-target", /baselineToBaselineOf.*physicsBody/i],
  ["baseline-draggable-focal", /baselineToBaselineOf.*draggable/i],
  [
    "baseline-conflicting-constraints",
    /baselineToBaselineOf.*topToTopOf|topToTopOf.*baselineToBaselineOf/i,
  ],
  ["baseline-textline-target", /baselineToBaselineOf.*Label/i],
  ["baseline-cycle", /cycle.*baselineToBaselineOf/i],
  ["baseline-duplication-rejected", /duplicat.*baselineToBaselineOf/i],
])
  test(`${id} reports the expected rejection`, async ({ page }) => {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Fixture error");
    await expect(page.locator("#layout-diagnostic")).toHaveText(diagnostic);
  });
