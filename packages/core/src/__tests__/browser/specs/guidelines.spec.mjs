// Checks how guideline modes and parent geometry place rendered followers.
// Covers resizing, replay, copies, font readiness, and invalid relationships.
import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";
const action = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
async function running(page, id) {
  await page.goto(`/?case=${id}`);
  await expect(page.locator("#layout-status")).toHaveText("Running");
}
async function position(page, name) {
  return page.evaluate((name) => {
    const n =
      window.m2c2kitSession?.currentActivity?.currentScene?.descendants.find(
        (n) => n.name === name,
      );
    if (!n) return {};
    return {
      x: n.absolutePosition.x,
      y: n.absolutePosition.y,
      width: n.size.width,
      height: n.size.height,
    };
  }, name);
}
async function blueAt(page, x, y) {
  // Actual canvas pixels, independent of reported node geometry and SVG guides.
  const png = PNG.sync.read(await page.locator("#m2c2kit-canvas").screenshot());
  const i = (y * png.width + x) * 4;
  expect(png.data[i + 2]).toBeGreaterThan(150);
  expect(png.data[i]).toBeLessThan(100);
}
test("Modes move rendered followers from 25% to 75%, begin and end", async ({
  page,
}) => {
  await running(page, "guideline-placement-modes");
  await expect(page.locator("#layout-guides line")).toHaveCount(2);
  const guides = PNG.sync.read(
    await page.locator("#layout-guides").screenshot(),
  );
  for (const column of [100, 300]) {
    let green = 0;
    for (let y = 100; y < 400; y++)
      for (const x of [column - 1, column]) {
        const i = (y * guides.width + x) * 4,
          [r, g, b] = guides.data.subarray(i, i + 3);
        if (g > r + 20 && g > b + 10) green++;
      }
    expect(green).toBeGreaterThan(100);
  }
  expect(await position(page, "guide-follower")).toEqual({
    x: 110,
    y: 200,
    width: 20,
    height: 20,
  });
  await blueAt(page, 110, 200);
  await action(page, "Use 75 percent");
  await expect
    .poll(async () => (await position(page, "guide-follower")).x)
    .toBe(310);
  await blueAt(page, 310, 200);
  await action(page, "Use begin 40");
  await expect
    .poll(async () => (await position(page, "guide-follower")).x)
    .toBe(50);
  await action(page, "Use end 40");
  await expect
    .poll(async () => (await position(page, "guide-follower")).x)
    .toBe(370);
  await action(page, "Reset fixture");
  await expect
    .poll(async () => (await position(page, "guide-follower")).x)
    .toBe(110);
});
test("Nested scaled bounds and parent resizing change percent geometry", async ({
  page,
}) => {
  await running(page, "guideline-parent-resize");
  expect(await position(page, "nested-follower")).toEqual({
    x: 130,
    y: 290,
    width: 20,
    height: 20,
  });
  await blueAt(page, 130, 290);
  await action(page, "Resize parent to 160");
  await expect
    .poll(async () => (await position(page, "nested-follower")).x)
    .toBe(150);
  await blueAt(page, 150, 290);
});
test("Record/replay preserves edited mode and copies keep independent placement", async ({
  page,
}) => {
  await running(page, "guideline-replay-and-copy");
  await action(page, "Use 75 percent");
  await expect
    .poll(async () => (await position(page, "guide-follower")).x)
    .toBe(310);
  await action(page, "Replay guideline edits");
  await expect
    .poll(() =>
      page.evaluate(
        () => window.m2c2kitSession.currentActivity.currentScene.name,
      ),
    )
    .toBe("guideline-replay");
  await expect
    .poll(async () => (await position(page, "guide-follower")).x)
    .toBe(310);
  await blueAt(page, 310, 200);
  await action(page, "Show independent copy");
  await expect
    .poll(async () => (await position(page, "copy-guide")).x)
    .toBe(40);
  await blueAt(page, 50, 200);
});
test("Parent measurement pending removes follower pixels until font completion", async ({
  page,
}) => {
  await running(page, "guideline-pending-parent");
  await action(page, "Hold parent font");
  await expect
    .poll(
      async () => (await page.locator("#m2c2kit-canvas").screenshot()).length,
    )
    .toBeGreaterThan(0);
  const before = PNG.sync.read(
    await page.locator("#m2c2kit-canvas").screenshot(),
  );
  // No blue follower anywhere while its parent's extent is unavailable.
  const blue = (image) => {
    let count = 0;
    for (let i = 0; i < image.data.length; i += 4)
      if (
        image.data[i] < 100 &&
        image.data[i + 2] > 150 &&
        image.data[i + 1] < 160
      )
        count++;
    return count;
  };
  await expect
    .poll(async () =>
      blue(PNG.sync.read(await page.locator("#m2c2kit-canvas").screenshot())),
    )
    .toBe(0);
  expect(before.width).toBe(400);
  await action(page, "Release parent font");
  await expect
    .poll(async () =>
      blue(PNG.sync.read(await page.locator("#m2c2kit-canvas").screenshot())),
    )
    .toBeGreaterThan(100);
});
for (const [id, diagnostic] of [
  ["guideline-private-target", /private descendant/],
  ["guideline-physics-parent", /guideline.*physicsBody/],
  ["guideline-parent-cycle", /cycle.*guideline/],
  ["guideline-invalid-offset", /Guideline.*placement/],
]) {
  test(`${id} reports the expected rejection`, async ({ page }) => {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Fixture error");
    await expect(page.locator("#layout-diagnostic")).toHaveText(diagnostic);
  });
}
