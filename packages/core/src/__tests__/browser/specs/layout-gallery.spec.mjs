// Exercises the layout gallery in Chromium using real CanvasKit and local assets.
// Checks edge geometry, diagnostics, replay, duplication, viewport scaling, and navigation.
import { test, expect } from "@playwright/test";

test("Narrow duplication keeps unconstrained copies independent", async ({
  page,
}) => {
  await page.goto("/?case=copy-unconstrained-layout");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  const positions = () =>
    page.evaluate(() =>
      window.m2c2kitSession.currentActivity.currentScene.children
        .slice(1, 7)
        .map((n) => [n.absolutePosition.x, n.absolutePosition.y]),
    );
  const expected = [
    [157, 225],
    [120, 530],
    [157, 305],
    [120, 590],
    [157, 385],
    [120, 650],
  ];
  await expect.poll(positions).toEqual(expected);
  const independent = await page.evaluate(() => {
    const [original, copy] = window.m2c2kitSession.currentActivity.scenes;
    const ids = new Set([original, ...original.descendants].map((n) => n.uuid));
    return (
      [copy, ...copy.descendants].every((n) => !ids.has(n.uuid)) &&
      copy.children
        .slice(1, 7)
        .every(
          (n, i) =>
            n.layout !== original.children[i + 1].layout &&
            n.layout.constraints !==
              original.children[i + 1].layout.constraints,
        )
    );
  });
  expect(independent).toBe(true);
  await page
    .getByRole("button", { name: "Show copied layout", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.m2c2kitSession.currentActivity.currentScene.descendant(
            "duplication-title",
          ).text,
      ),
    )
    .toBe("Copied layout");
  await expect.poll(positions).toEqual(expected);
  await page.screenshot({
    path: test.info().outputPath("copy-unconstrained-layout-copy.png"),
  });
  await page
    .getByRole("button", { name: "Edit copied node", exact: true })
    .click();
  await expect.poll(positions).toEqual([[197, 225], ...expected.slice(1)]);
  expect(
    await page.evaluate(() =>
      window.m2c2kitSession.currentActivity.scenes.map(
        (s) => s.children[1].layout.marginStart,
      ),
    ),
  ).toEqual([7, 47]);
  await page.screenshot({
    path: test.info().outputPath("copy-unconstrained-layout-edit.png"),
  });
  await page
    .getByRole("button", { name: "Show original layout", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.m2c2kitSession.currentActivity.currentScene.descendant(
            "duplication-title",
          ).text,
      ),
    )
    .toBe("Original layout");
  await expect.poll(positions).toEqual(expected);
  await page.getByRole("button", { name: "Reset fixture" }).click();
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect.poll(positions).toEqual(expected);
});

test("Positional constraints reject duplication and the gallery recovers", async ({
  page,
}) => {
  for (const [id, key] of [
    ["copy-with-positional-constraint", "startToEndOf"],
    ["copy-with-constrained-composite-child", "topToTopOf"],
  ]) {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Fixture error");
    await expect(page.locator("#layout-diagnostic")).toContainText(
      "Cannot duplicate",
    );
    await expect(page.locator("#layout-diagnostic")).toContainText(
      `positional constraint "${key}"`,
    );
    await page.selectOption("#layout-case", "copy-unconstrained-layout");
    await expect(page.locator("#layout-status")).toHaveText("Running");
    await expect(page.locator("#layout-diagnostic")).toBeEmpty();
  }
});

test("Recorded and replayed object/name/UUID layouts match", async ({
  page,
}) => {
  await page.goto("/?case=replay-constraint-targets");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  const positions = () =>
    page.evaluate(() =>
      window.m2c2kitSession.currentActivity.currentScene.children
        .filter(
          (n) => n.name.startsWith("sibling-") || n.name.startsWith("scene-"),
        )
        .map((n) => [n.name, n.absolutePosition.x, n.absolutePosition.y]),
    );
  const expected = [
    ["sibling-object", 157, 225],
    ["scene-object", 120, 530],
    ["sibling-name", 157, 305],
    ["scene-name", 120, 590],
    ["sibling-uuid", 157, 385],
    ["scene-uuid", 120, 650],
  ];
  await expect.poll(positions).toEqual(expected);
  await page.screenshot({
    path: test.info().outputPath("replay-constraint-targets-live.png"),
  });
  await page
    .getByRole("button", { name: "Show replayed layout", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.m2c2kitSession.currentActivity.currentScene.descendant(
            "recording-title",
          ).text,
      ),
    )
    .toBe("Replayed layout");
  await expect.poll(positions).toEqual(expected);
  await expect(page.locator("#layout-geometry")).toContainText(
    "scene-uuid: (120.00, 650.00)",
  );
  await page.screenshot({
    path: test.info().outputPath("replay-constraint-targets-replay.png"),
  });
  await page
    .getByRole("button", { name: "Show recorded live layout", exact: true })
    .click();
  await expect.poll(positions).toEqual(expected);
  await page.getByRole("button", { name: "Reset fixture" }).click();
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect.poll(positions).toEqual(expected);
});

test("Audit: guides follow scene presence and overflow exposes anchor positions", async ({
  page,
}) => {
  await page.goto("/?case=instructions-content-and-navigation");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect(page.locator("#layout-guides rect")).toHaveCount(1);
  await page.evaluate(() => {
    const game = window.m2c2kitSession.currentActivity;
    game.presentScene(game.scenes[1]);
  });
  await expect(page.locator("#layout-guides rect")).toHaveCount(2);
  await page.evaluate(() => {
    const game = window.m2c2kitSession.currentActivity;
    game.presentScene(game.scenes[9]);
  });
  await expect(page.locator("#layout-guides rect")).toHaveCount(0);
  await page.goto("/?case=fixed-size-overflow-bias");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  const markers = await page.evaluate(
    () =>
      window.m2c2kitSession.currentActivity.currentScene.descendants.filter(
        (n) => n.name === "anchor-marker",
      ).length,
  );
  expect(markers).toBe(3);
  await expect(page.locator("#layout-guides rect")).toHaveCount(6);
});

test("Task cycles reject geometry after lifecycle and recover", async ({
  page,
}) => {
  for (const id of [
    "self-dependency-cycle",
    "two-node-dependency-cycle",
    "disconnected-dependency-cycle",
    "dependency-cycle-with-followers",
  ]) {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Fixture error");
    const diagnostic = page.locator("#layout-diagnostic");
    await expect(diagnostic).toContainText("Layout task dependency cycle");
    await expect(diagnostic).toContainText("A (");
    await expect(diagnostic).toContainText("--");
    await expect(diagnostic).toContainText("startToEndOf");
    if (id !== "self-dependency-cycle")
      await expect(diagnostic).toContainText("B (");
    await expect(diagnostic).not.toContainText("C (");
    await expect(diagnostic).not.toContainText("cyclic-child");
    const positions = await page.evaluate(() =>
      window.m2c2kitSession.currentActivity.currentScene.descendants.map(
        (n) => ({ ...n.absolutePosition }),
      ),
    );
    expect(positions.every((p) => p.x === 0 && p.y === 0)).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`${id}.png`) });
  }
  await page
    .locator("#layout-case")
    .selectOption("instructions-content-and-navigation");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect(page.locator("#layout-diagnostic")).toBeEmpty();
});
test("The gallery loads real local assets, displays viewport/revision, and toggles independent guides", async ({
  page,
  baseURL,
}) => {
  const requests = [];
  const failed = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("response", (response) => {
    if (!response.ok()) failed.push(`${response.status()} ${response.url()}`);
  });
  await page.goto("/");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect(page.locator("#layout-case")).toHaveValue("edge-top-to-top");
  await expect(page.locator("#layout-revision")).toHaveText(
    /core [a-f0-9]{12} \| fixtures [a-f0-9]{12}$/,
  );
  await expect(page.locator("#layout-viewport")).toContainText("400 × 800");
  await expect(page.locator("#layout-viewport")).toContainText("DPR 1");
  await expect(page.locator("#layout-viewport")).toContainText("root scale 1");
  await expect(page.locator("#layout-guides rect")).toHaveAttribute("x", "90");
  await expect(page.locator("#layout-guides rect")).toHaveAttribute("y", "180");
  await page.getByLabel("Show expected guides").uncheck();
  await expect(page.locator("#layout-guides")).toBeHidden();
  expect(failed).toEqual([]);
  expect(requests.some((url) => url.endsWith(".wasm"))).toBe(true);
  expect(requests.some((url) => url.endsWith("Roboto-Regular.ttf"))).toBe(true);
  expect(requests.some((url) => url.endsWith("reference.svg"))).toBe(true);
  expect(
    requests.every((url) => new URL(url).origin === new URL(baseURL).origin),
  ).toBe(true);
  await page.getByLabel("Show expected guides").check();
  await page.screenshot({
    path: test.info().outputPath("edge-top-to-top.png"),
  });
});

test("The corner-anchor fixture has a repeatable URL and independent desired bounds; reset restores fixture state", async ({
  page,
}) => {
  await page.goto("/?case=corner-anchors");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect(page.locator("#layout-notes")).toContainText("Baseline");
  await expect(page.locator("#layout-guides rect").first()).toHaveAttribute(
    "x",
    "110",
  );
  await page.getByRole("button", { name: "Reset fixture" }).click();
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect(page.locator("#layout-case")).toHaveValue("corner-anchors");
  await page.screenshot({ path: test.info().outputPath("corner-anchors.png") });
});

test("Corrected geometry, moving parents, and visible hit regions", async ({
  page,
}) => {
  for (const [id, x, y, left, top, width, height] of [
    ["corner-anchors", 110, 200, 110, 200, 20, 10],
    ["independently-scaled-nodes", 150, 250, 130, 230, 40, 40],
    ["unconstrained-x-follows-parent", 70, 10, 60, 0, 20, 20],
    ["unconstrained-y-follows-parent", 10, 90, 0, 80, 20, 20],
    ["empty-constraints", 70, 90, 60, 80, 20, 20],
    ["nested-anchors-with-moving-parent", 352.5, 311, 340.5, 309.5, 15, 7.5],
  ]) {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Running");
    const focal = () =>
      page.evaluate(() => {
        const n =
          window.m2c2kitSession.currentActivity.currentScene.descendants.find(
            (n) => n.name === "focal",
          );
        return { x: n.absolutePosition.x, y: n.absolutePosition.y };
      });
    await expect.poll(focal).toEqual({ x, y });
    // Register a real input listener; test the hand-calculated visible corners,
    // center, and outside points, independently of production bounds helpers.
    await page.evaluate(() => {
      window.__focalHits = 0;
      const n =
        window.m2c2kitSession.currentActivity.currentScene.descendants.find(
          (n) => n.name === "focal",
        );
      n.isUserInteractionEnabled = true;
      n.onTapDown(() => window.__focalHits++);
    });
    const box = await page.locator("#m2c2kit-canvas").boundingBox();
    for (const [px, py] of [
      [left + 1, top + 1],
      [left + width - 1, top + height - 1],
      [left + width / 2, top + height / 2],
    ])
      await page.mouse.click(box.x + px, box.y + py);
    expect(await page.evaluate(() => window.__focalHits)).toBe(3);
    for (const [px, py] of [
      [left + width + 2, top + height / 2],
      [left + width / 2, top + height + 2],
    ])
      await page.mouse.click(box.x + px, box.y + py);
    expect(await page.evaluate(() => window.__focalHits)).toBe(3);
    if (
      id === "unconstrained-x-follows-parent" ||
      id === "unconstrained-y-follows-parent"
    ) {
      await page.locator("#layout-actions button").first().click();
      await expect.poll(focal).toEqual({
        x: x + (id === "unconstrained-x-follows-parent" ? 40 : 0),
        y: y + (id === "unconstrained-y-follows-parent" ? 40 : 0),
      });
    }
    if (id === "nested-anchors-with-moving-parent") {
      await page.locator("#layout-actions button").first().click();
      await expect.poll(focal).toEqual({ x: 186.25, y: 255.5 });
      await page.mouse.click(box.x + 184, box.y + 256);
      expect(await page.evaluate(() => window.__focalHits)).toBe(4);
    }
    await page.screenshot({
      path: test.info().outputPath(`${id}-hit-bounds.png`),
    });
  }
  await page.goto("/?case=fixed-size-overflow-bias");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  expect(
    await page.evaluate(() =>
      window.m2c2kitSession.currentActivity.currentScene.children.map(
        (n) => n.absolutePosition.x,
      ),
    ),
  ).toEqual([300, 200, 100]);
});

test("Scene name and UUID resolve to the root and match the independent guide", async ({
  page,
}) => {
  for (const id of ["scene-target-by-name", "scene-target-by-uuid"]) {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Running");
    await expect(page.locator("#layout-diagnostic")).toBeEmpty();
    await expect(page.locator("#layout-geometry")).toContainText(
      "focal: (10.00, 5.00)",
    );
    await expect(page.locator("#layout-guides rect")).toHaveAttribute("x", "0");
    await expect(page.locator("#layout-guides rect")).toHaveAttribute("y", "0");
    await page.screenshot({ path: test.info().outputPath(`${id}.png`) });
  }
});

test("Invalid inputs report focal, key, and target where known", async ({
  page,
}) => {
  for (const [id, parts] of [
    ["competing-edge-constraints", ["focal", "startToEndOf", "layout-fixture"]],
    ["unknown-constraint-key", ["focal", "strtToStartOf"]],
    ["nonfinite-margin", ["focal", "marginStart"]],
    ["bias-out-of-range", ["focal", "horizontalBias"]],
    [
      "invalid-target-scale",
      ["focal", "startToEndOf", "target", "scale", "positive and finite"],
    ],
    ["missing-constraint-target", ["focal", "startToEndOf", "missing-target"]],
    [
      "ambiguous-target-name",
      ["focal", "startToEndOf", "ambiguous", "layout-fixture"],
    ],
  ]) {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status")).toHaveText("Fixture error");
    for (const part of parts)
      await expect(page.locator("#layout-diagnostic")).toContainText(part);
    await page.screenshot({ path: test.info().outputPath(`${id}.png`) });
  }
});

test("Visible button corners and center receive taps; reset clears the counter", async ({
  page,
}) => {
  await page.goto("/?case=button-hit-regions");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  const canvas = await page.locator("#m2c2kit-canvas").boundingBox();
  for (const [x, y] of [
    [141, 281],
    [259, 281],
    [141, 339],
    [259, 339],
    [200, 310],
  ]) {
    await page.mouse.click(canvas.x + x, canvas.y + y);
  }
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 5");
  await page.screenshot({
    path: test.info().outputPath("button-hit-regions-five-hits.png"),
  });
  await page.getByRole("button", { name: "Reset fixture" }).click();
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect(page.locator("#layout-hits")).toHaveText("Hits: 0");
});

test("The gallery loads deferred local font/image only after the fixture action", async ({
  page,
}) => {
  const requested = [];
  page.on("request", (request) => requested.push(request.url()));
  await page.goto("/?case=label-deferred-assets");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  expect(
    requested.some(
      (url) => url.includes("Deferred-Roboto") || url.endsWith("deferred.svg"),
    ),
  ).toBe(false);
  const font = page.waitForResponse((response) =>
    response.url().endsWith("Deferred-Roboto.ttf"),
  );
  const image = page.waitForResponse((response) =>
    response.url().endsWith("deferred.svg"),
  );
  await page
    .getByRole("button", { name: "Add deferred text and image" })
    .click();
  expect((await font).ok()).toBe(true);
  expect((await image).ok()).toBe(true);
  await expect(page.locator("#layout-geometry")).toContainText(
    "deferred-image:",
  );
  await expect(page.locator("#layout-diagnostic")).toBeEmpty();
});

test("Viewport scaling and left/right Instructions navigation remain inspectable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.goto("/?case=translated-scaled-scene");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect(page.locator("#layout-viewport")).toContainText(
    "root scale 0.75",
  );
  await expect(page.locator("#layout-viewport")).toContainText(
    "scene scale 0.9375",
  );
  await page.screenshot({
    path: test.info().outputPath("translated-scaled-scene-root-075.png"),
  });
  await page.setViewportSize({ width: 1000, height: 1000 });
  await page.goto("/?case=instructions-content-and-navigation");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  const canvas = await page.locator("#m2c2kit-canvas").boundingBox();
  await page.mouse.click(canvas.x + 305.5, canvas.y + 695);
  await expect(page.locator("#layout-geometry")).toContainText("backButton:");
  // Wait for the incoming scene to settle before using its Back button.
  await expect(page.locator("#layout-geometry")).toContainText(
    "backButton: (94.50, 695.00)",
  );
  await page.mouse.click(canvas.x + 94.5, canvas.y + 695);
  await expect(page.locator("#layout-geometry")).not.toContainText(
    "backButton:",
  );
  await expect(page.locator("#layout-diagnostic")).toBeEmpty();
});

test("Save real-font measurement baseline for inspection", async ({ page }) => {
  await page.goto("/?case=label-parent-width");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  await expect(page.locator("#layout-geometry")).toContainText("body:");
  await page.screenshot({
    path: test.info().outputPath("label-parent-width.png"),
  });
  await test.info().attach("measurement-and-revision.txt", {
    body: Buffer.from(
      await page
        .locator("#layout-geometry, #layout-revision, #layout-viewport")
        .allTextContents()
        .then((values) => values.join("\n")),
    ),
    contentType: "text/plain",
  });
});
