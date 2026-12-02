// Checks layout eligibility and geometry readiness with real rendering and pointer input.
// Covers physics, composite boundaries, dragging, independent axes, slide timing, and pending assets.
import { test, expect } from "@playwright/test";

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
    };
  }, name);
async function tap(page, x, y) {
  const canvas = await page.locator("#m2c2kit-canvas").boundingBox();
  await page.mouse.click(canvas.x + x, canvas.y + y);
}

test("Independent axes and scaled cousins resolve and follow motion", async ({
  page,
}) => {
  await running(page, "independent-axis-dependencies");
  expect(await node(page, "A")).toMatchObject({ x: 70, y: 50 });
  expect(await node(page, "B")).toMatchObject({ x: 50, y: 70 });
  await running(page, "cross-parent-cousin-alignment");
  expect(await node(page, "focal")).toMatchObject({ x: 140, y: 240 });
  await page
    .getByRole("button", { name: "Move cousin target", exact: true })
    .click();
  await expect
    .poll(() => node(page, "focal"))
    .toMatchObject({ x: 180, y: 270 });
});

test("Both slide directions consume current-frame action properties", async ({
  page,
}) => {
  await running(page, "instructions-slide-timing");
  await page.evaluate(async () => {
    const g = window.m2c2kitSession.currentActivity;
    window.layoutMotion = [];
    await g.registerPlugin({
      id: "motion-check",
      type: "Game",
      afterUpdate: () => {
        const s = g.currentScene;
        if (!s._transitioning) return;
        const title = s.children.find((n) => n.text?.startsWith("Slide "));
        window.layoutMotion.push(
          title.absolutePosition.x - (s.position.x * s.scale + 200 * s.scale),
        );
      },
    });
  });
  await tap(page, 305.5, 695);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.m2c2kitSession.currentActivity.currentScene.name,
      ),
    )
    .toBe("instructions-02");
  await page.waitForFunction(
    () => !window.m2c2kitSession.currentActivity.currentScene._transitioning,
  );
  await tap(page, 94.5, 695);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.m2c2kitSession.currentActivity.currentScene.name,
      ),
    )
    .toBe("instructions-01");
  await page.waitForFunction(
    () => !window.m2c2kitSession.currentActivity.currentScene._transitioning,
  );
  const offsets = await page.evaluate(() => window.layoutMotion);
  expect(offsets.length).toBeGreaterThan(4);
  expect(offsets.every((n) => Math.abs(n) < 0.001)).toBe(true);
});

test("Physics HUD renders with current physics coordinates and receives input", async ({
  page,
}) => {
  await running(page, "physics-body-and-hud");
  await tap(page, 320, 60);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await page
    .getByRole("button", { name: "Move physics body", exact: true })
    .click();
  await expect
    .poll(async () => (await node(page, "physics-body")).y)
    .toBeGreaterThan(200);
  const positions = await page.evaluate(() => {
    const n =
      window.m2c2kitSession.currentActivity.currentScene.descendant(
        "physics-body",
      );
    return {
      rendered: { ...n.absolutePosition },
      simulated: { ...n.physicsBody.body.position },
    };
  });
  expect(positions.rendered).toEqual(positions.simulated);
  await tap(page, positions.rendered.x, positions.rendered.y);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 2");
});

test("Rejected physics, composite and drag combinations have useful diagnostics", async ({
  page,
}) => {
  for (const [id, diagnostic] of [
    ["physics-focal", "physicsBody"],
    ["physics-target-object", "physicsBody"],
    ["physics-target-name", "physicsBody"],
    ["physics-target-uuid", "physicsBody"],
    ["physics-target-ancestor", "physicsBody"],
    ["physics-focal-descendant", "physicsBody"],
    ["composite-private-button-child", "private descendant"],
    ["composite-private-grid-content", "private descendant"],
    ["composite-private-nested-button", "private descendant"],
    ["draggable-focal-one-axis", "draggable"],
    ["draggable-focal-both-axes", "draggable"],
  ]) {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Fixture error");
    await expect(page.locator("#layout-diagnostic")).toContainText(diagnostic);
    await expect(page.locator("#layout-diagnostic")).toContainText(/To.*Of/);
    await page.screenshot({ path: test.info().outputPath(`${id}.png`) });
  }
});

test("Runtime body attachment is rejected on the next pass", async ({
  page,
}) => {
  await running(page, "physics-runtime-attachment");
  await page
    .getByRole("button", { name: "Attach physics body", exact: true })
    .click();
  await expect(page.locator("#layout-status")).toHaveText("Fixture error");
  await expect(page.locator("#layout-diagnostic")).toContainText("physicsBody");
});

test("Asset failures and a pending-input cycle report errors", async ({
  page,
}) => {
  for (const [id, diagnostic] of [
    ["resource-font-load-error", "font"],
    ["resource-image-load-error", "image"],
    ["resource-pending-font-cycle", "Layout task dependency cycle"],
  ]) {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Fixture error");
    await expect(page.locator("#layout-diagnostic")).toContainText(diagnostic);
    await page.screenshot({ path: test.info().outputPath(`${id}.png`) });
  }
});

test("Public composite bounds, draggable target/follower and widthless text remain usable", async ({
  page,
}) => {
  await running(page, "composite-public-bounds");
  await tap(page, 100, 180);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await running(page, "draggable-target-and-slider");
  const canvas = await page.locator("#m2c2kit-canvas").boundingBox();
  await page.mouse.move(canvas.x + 100, canvas.y + 200);
  await page.mouse.down();
  await page.mouse.move(canvas.x + 140, canvas.y + 230, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(() => node(page, "follower"))
    .toMatchObject({ x: 170, y: 250 });
  await tap(page, 170, 250);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await running(page, "textline-automatic-width-vertical");
  expect(await node(page, "widthless-text")).toMatchObject({ x: 60 });
  await expect(page.locator("#layout-diagnostic")).toBeEmpty();
});

test("Pending font chain resolves after releasing the bundled font", async ({
  page,
}) => {
  await running(page, "resource-pending-font-chain");
  const before = await node(page, "dependent-button");
  expect(before.y).toBe(0);
  await tap(page, 320, 60);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await page.screenshot({
    path: test.info().outputPath("resource-pending-font-chain-pending.png"),
  });
  await page.getByRole("button", { name: "Release font", exact: true }).click();
  await expect
    .poll(async () => (await node(page, "dependent-button")).y)
    .toBeGreaterThan(180);
  const label = await node(page, "pending-label");
  const image = await node(page, "dependent-image");
  const button = await node(page, "dependent-button");
  expect(image.y).toBeCloseTo(100 + label.height + 27);
  expect(button.y).toBeCloseTo(100 + label.height + 83);
  await tap(page, button.x, button.y);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 2");
  await page.screenshot({
    path: test.info().outputPath("resource-pending-font-chain-ready.png"),
  });
});

test("Declared image bounds are usable while pixels wait; children and followers receive hits", async ({
  page,
}) => {
  await running(page, "resource-pending-image-pixels");
  expect(await node(page, "follower")).toMatchObject({ x: 140, y: 220 });
  await tap(page, 100, 200);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 0");
  await tap(page, 140, 220);
  await tap(page, 100, 250);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 2");
  await page.screenshot({
    path: test.info().outputPath("resource-pending-image-pixels-pending.png"),
  });
  await page
    .getByRole("button", { name: "Release image pixels", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      window.m2c2kitSession.currentActivity.imageManager.getImage(
        "deferred-reference",
      ).status === "Ready",
  );
  await tap(page, 100, 200);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 3");
  await page.screenshot({
    path: test.info().outputPath("resource-pending-image-pixels-ready.png"),
  });
});

test("Changed font removes stale geometry until current measurement is ready", async ({
  page,
}) => {
  await running(page, "resource-font-change");
  const before = await node(page, "stale-follower");
  await tap(page, before.x, before.y);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  await page
    .getByRole("button", { name: "Change to pending font", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      window.m2c2kitSession.currentActivity.fontManager.fonts["Deferred Roboto"]
        .status === "Loading",
  );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await tap(page, before.x, before.y);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 1");
  expect(
    await page.evaluate(
      () =>
        window.m2c2kitSession.currentActivity.currentScene.descendant(
          "stale-follower",
        ).hidden,
    ),
  ).toBe(false);
  await page.screenshot({
    path: test.info().outputPath("resource-font-change-pending.png"),
  });
  await page.getByRole("button", { name: "Release font", exact: true }).click();
  await expect
    .poll(async () => (await node(page, "stale-follower")).y)
    .toBeGreaterThan(before.y);
  const after = await node(page, "stale-follower");
  await tap(page, after.x, after.y);
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 2");
  await page.screenshot({
    path: test.info().outputPath("resource-font-change-ready.png"),
  });
});
