// Checks barrier placement against real Label measurements and scaled member edges.
// Covers member edits, offsets, replay, pending followers, and membership diagnostics.
import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";
const action = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
async function running(page, id) {
  await page.goto(`/?case=${id}`);
  await expect(page.locator("#layout-status")).toHaveText("Running");
}
async function geometry(page) {
  return page.evaluate(() => {
    const nodes =
      window.m2c2kitSession.currentActivity.currentScene.descendants;
    const get = (name) => nodes.find((n) => n.name === name);
    const bounds = (name) => {
      const n = get(name);
      return {
        x: n.absolutePosition.x,
        y: n.absolutePosition.y,
        width: n.size.width,
        height: n.size.height,
      };
    };
    return {
      a: bounds("member-a"),
      b: bounds("member-b"),
      barrier: bounds("barrier"),
      follower: bounds("barrier-button"),
    };
  });
}
async function followsBottom(page, offset = 0) {
  await expect
    .poll(async () => {
      const g = await geometry(page);
      return Math.abs(
        g.follower.y -
          20 -
          12 -
          offset -
          Math.max(g.a.y + g.a.height / 2, g.b.y + g.b.height / 2),
      );
    })
    .toBeLessThan(0.01);
  const g = await geometry(page);
  const png = PNG.sync.read(await page.locator("#m2c2kit-canvas").screenshot());
  const i = (Math.round(g.follower.y + 12) * png.width + 160) * 4;
  expect(png.data[i + 2]).toBeGreaterThan(150);
  expect(png.data[i]).toBeLessThan(100);
}
test("Two real paragraphs move a following button after either member changes, signed offsets and replay", async ({
  page,
}) => {
  await running(page, "barrier-paragraphs");
  await followsBottom(page);
  const initial = await geometry(page);
  await action(page, "Lengthen first label");
  await expect
    .poll(async () => (await geometry(page)).follower.y)
    .toBeGreaterThan(initial.follower.y);
  await followsBottom(page);
  await action(page, "Lengthen second label");
  await expect
    .poll(async () => (await geometry(page)).b.height)
    .toBeGreaterThan(initial.b.height);
  await followsBottom(page);
  await action(page, "Offset minus 20");
  await followsBottom(page, -20);
  await action(page, "Use first member only");
  await expect
    .poll(async () => {
      const g = await geometry(page);
      return Math.abs(g.follower.y - 32 - (g.a.y + g.a.height / 2 - 20));
    })
    .toBeLessThan(0.01);
  await action(page, "Use both members");
  await followsBottom(page, -20);
  const live = await geometry(page);
  await action(page, "Replay barrier edits");
  await expect
    .poll(() =>
      page.evaluate(
        () => window.m2c2kitSession.currentActivity.currentScene.name,
      ),
    )
    .toBe("barrier-replay");
  await expect
    .poll(async () => (await geometry(page)).follower.y)
    .toBeCloseTo(live.follower.y, 3);
  await followsBottom(page, -20);
});
test("Empty and formatting-only paragraphs remain members; invisible known geometry still controls the barrier", async ({
  page,
}) => {
  await running(page, "barrier-empty-and-hidden-members");
  await followsBottom(page);
  await action(page, "Empty first label");
  await expect.poll(async () => (await geometry(page)).a.width).toBe(0);
  await followsBottom(page);
  await action(page, "Formatting only second label");
  await expect.poll(async () => (await geometry(page)).b.width).toBe(0);
  await followsBottom(page);
  expect((await geometry(page)).b.height).toBeGreaterThan(0);
  await action(page, "Restore hidden second label");
  await expect
    .poll(async () => (await geometry(page)).b.height)
    .toBeGreaterThan(50);
  await followsBottom(page);
});
test("Pending member removes button pixels and hit region until geometry resolves", async ({
  page,
}) => {
  await running(page, "barrier-pending-member");
  await followsBottom(page);
  const before = await geometry(page),
    canvas = await page.locator("#m2c2kit-canvas").boundingBox();
  await page.mouse.click(
    canvas.x + before.follower.x,
    canvas.y + before.follower.y,
  );
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await action(page, "Hold member font");
  const blue = async () => {
    const png = PNG.sync.read(
      await page.locator("#m2c2kit-canvas").screenshot(),
    );
    let count = 0;
    for (let i = 0; i < png.data.length; i += 4)
      if (png.data[i] < 100 && png.data[i + 1] < 160 && png.data[i + 2] > 150)
        count++;
    return count;
  };
  await expect.poll(blue).toBe(0);
  await page.mouse.click(
    canvas.x + before.follower.x,
    canvas.y + before.follower.y,
  );
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await action(page, "Release member font");
  await expect.poll(blue).toBeGreaterThan(1000);
  await followsBottom(page);
  const after = await geometry(page);
  await page.mouse.click(
    canvas.x + after.follower.x,
    canvas.y + after.follower.y,
  );
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 2");
});
test("Nested scaled members drive signed offsets and repeated membership", async ({
  page,
}) => {
  await running(page, "barrier-scaled-members");
  await expect.poll(async () => (await geometry(page)).barrier.x).toBe(230);
  const png = PNG.sync.read(await page.locator("#m2c2kit-canvas").screenshot());
  const i = (250 * png.width + 250) * 4;
  expect(png.data[i + 2]).toBeGreaterThan(150);
  expect(png.data[i]).toBeLessThan(100);
});
for (const [id, diagnostic] of [
  ["barrier-membership-cycle", /cycle.*barrier/i],
  ["barrier-private-member", /barrier.*private descendant/i],
  ["barrier-physics-member", /barrier.*physicsBody/i],
  ["barrier-empty-membership", /barrier.*references/i],
  ["barrier-duplication-rejected", /duplicat.*barrier/i],
]) {
  test(`${id} reports the expected rejection`, async ({ page }) => {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Fixture error");
    await expect(page.locator("#layout-diagnostic")).toHaveText(diagnostic);
  });
}
