// Capture each fixture and its interactive states for the independent layout
// calculations and the gallery contact sheets.
import { chromium } from "@playwright/test";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import process from "node:process";
import { galleryUrl } from "../browser-servers.mjs";
const folder = process.env.LAYOUT_REVIEW_DIR ?? "build/layout-review";
const pageCount = Number(process.env.LAYOUT_REVIEW_PAGES ?? 2);
if (pageCount !== 1 && pageCount !== 2) {
  throw new Error("LAYOUT_REVIEW_PAGES must be 1 or 2.");
}
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  await runReview(browser);
} finally {
  await browser.close();
}

async function runReview(browser) {
  const catalogPage = await createReviewPage(browser);
  await catalogPage.goto(galleryUrl);
  await catalogPage.waitForFunction(
    () => document.querySelector("#layout-status")?.textContent === "Running",
  );
  const ids = await catalogPage
    .locator("#layout-case option")
    .evaluateAll((options) => options.map((o) => o.value));
  if (!ids.length || new Set(ids).size !== ids.length) {
    throw new Error(
      "Expected a nonempty gallery catalog with unique fixture IDs.",
    );
  }

  const pages = [catalogPage];
  if (pageCount === 2) pages.push(await createReviewPage(browser));
  const capturesByFixture = Array(ids.length).fill(null);
  let nextFixture = 0;
  await Promise.all(
    pages.map(async (page) => {
      while (nextFixture < ids.length) {
        // Claim the index before awaiting so each fixture runs once.
        const index = nextFixture++;
        const id = ids[index];
        try {
          capturesByFixture[index] = await reviewFixture(page, id);
        } catch (error) {
          throw new Error(`Could not capture fixture "${id}".`, {
            cause: error,
          });
        }
      }
    }),
  );
  await Promise.all(pages.map((page) => page.close()));

  const all = capturesByFixture.flatMap((captures, index) => {
    if (!captures?.length) {
      throw new Error(`No observations captured for fixture "${ids[index]}".`);
    }
    return captures;
  });
  if (new Set(all.map(({ id, suffix }) => id + suffix)).size !== all.length) {
    throw new Error("Duplicate gallery capture names.");
  }
  await writeFile(`${folder}/observed.json`, JSON.stringify(all, null, 2));
  await writeContactSheets(browser, all);
  console.log(`${ids.length} fixtures, ${all.length} captures`);
}

async function createReviewPage(browser) {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 1000 },
    deviceScaleFactor: 1,
  });
  // Observer records first-frame inputs/results without replacing node updates.
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      raf((time) => {
        const g = window.m2c2kitSession?.currentActivity;
        if (g?.content && !g.__auditFrames) {
          g.__auditFrames = [];
          void g.registerPlugin({
            id: "independent-review-observer",
            type: "Game",
            afterUpdate: () => {
              const s = g.currentScene;
              if (s && (g.__auditFrames.length < 4 || s._transitioning))
                g.__auditFrames.push({
                  scene: s.name,
                  position: { ...s.position },
                  absolutePosition: { ...s.absolutePosition },
                  children: s.children.map((n) => ({
                    name: n.name,
                    x: n.absolutePosition.x,
                    y: n.absolutePosition.y,
                    text: n.text,
                    authoredWidth: n.type === "TextLine" ? n.width : undefined,
                  })),
                });
            },
          });
        }
        callback(time);
      });
  });
  return page;
}

async function captureState(page, id, suffix) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  const entry = await page.evaluate(() => {
    // Constructor-time clone diagnostics can occur before a Session is ready.
    const game = window.m2c2kitSession?.currentActivity;
    const copy = (n) => ({
      name: n.name,
      type: n.type,
      kind: n.constructor.name,
      text: n.text,
      authoredWidth: n.type === "TextLine" ? n.width : undefined,
      position: { ...n.position },
      absolutePosition: { ...n.absolutePosition },
      size: { ...n.size },
      anchorPoint: n.anchorPoint ? { ...n.anchorPoint } : undefined,
      scale: n.scale,
      absoluteScale: n.absoluteScale,
      needsInitialization: n.needsInitialization,
      hidden: n.hidden,
      simulatedPosition: n.physicsBody?._body
        ? { ...n.physicsBody._body.position }
        : undefined,
      children: n.children.map(copy),
    });
    const measure = (
      text,
      fontSize,
      width,
      intrinsic = false,
      fontName = "Roboto",
    ) => {
      const ck = game.canvasKit;
      const builder = ck.ParagraphBuilder.MakeFromFontProvider(
        new ck.ParagraphStyle({
          textStyle: {},
          textAlign: ck.TextAlign.Center,
        }),
        game.fontManager.provider,
      );
      builder.pushStyle({
        fontFamilies: [fontName],
        fontSize,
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
      const result = {
        width: p.getMaxWidth(),
        height: p.getHeight(),
        lines: p.getLineMetrics().length,
        firstLineBaseline: p.getLineMetricsAt(0)?.baseline,
      };
      p.delete();
      builder.delete();
      return result;
    };
    const measurements = {};
    const s = game?.currentScene;
    for (const n of s?.descendants ?? [])
      if (typeof n.text === "string") {
        // Only Label parses these tags; TextLine renders them literally.
        const plain = (text) =>
          n.type === "Label" ? text.replace(/<\/?(?:b|i|u|s|o)>/g, "") : text;
        const text = plain(n.text);
        const localizedText = plain(
          game.i18n && n.localize !== false
            ? game.i18n.getTextLocalization(n.text, n.interpolation ?? {}).text
            : n.text,
        );
        if (n.type === "TextLine") {
          const prepared =
            game.i18n && n.localize !== false
              ? game.i18n.getTextLocalization(n.text, n.interpolation ?? {})
              : { text: n.text };
          const name =
            prepared.fontName ??
            prepared.fontNames?.[0] ??
            n.fontName ??
            game.fontManager.getDefaultFont().fontName;
          const ready = game.fontManager.fonts[name].status === "Ready";
          let advance;
          if (ready) {
            const f = new game.canvasKit.Font(
              game.fontManager.getTypeface(name),
              (prepared.fontSize ?? n.fontSize) *
                window.m2c2Globals.canvasScale,
            );
            advance =
              Array.from(f.getGlyphWidths(f.getGlyphIDs(prepared.text))).reduce(
                (a, b) => a + b,
                0,
              ) / window.m2c2Globals.canvasScale;
            f.delete();
          }
          measurements[n.name] = {
            advance,
            preparedText: prepared.text,
            ready,
          };
          continue;
        }
        measurements[n.name] = {
          ...(n.name.startsWith("baseline-")
            ? {
                baseline: measure(
                  localizedText,
                  n.fontSize,
                  n.preferredMaxLayoutWidth,
                  true,
                  n.fontName,
                ),
              }
            : {}),
          at304: measure(text, n.fontSize, 304),
          at80: measure(localizedText, n.fontSize, 80),
          at120: measure(localizedText, n.fontSize, 120),
          at300: measure(text, n.fontSize, 300),
          at220: measure(text, n.fontSize, 220),
          at200: measure(text, n.fontSize, 200),
          at160: measure(text, n.fontSize, 160),
          intrinsic400: measure(text, n.fontSize, 400, true),
          current: measure(
            localizedText,
            n.fontSize,
            n.name === "reactive-body"
              ? n.preferredMaxLayoutWidth === 180
                ? 180
                : (s.descendant("nearer-edge").name ===
                  n.layout.constraints.endToStartOf
                    ? 280
                    : 360) -
                  40 -
                  (n.layout.marginStart + n.layout.marginEnd)
              : n.name === "member-a" || n.name === "member-b"
                ? n.preferredMaxLayoutWidth
                : 280,
            (n.name === "reactive-body" && n.layout.width === undefined) ||
              n.name === "member-a" ||
              n.name === "member-b",
          ),
        };
      }
    return {
      status: document.querySelector("#layout-status").textContent,
      diagnostic: document.querySelector("#layout-diagnostic").textContent,
      notes: document.querySelector("#layout-notes").textContent,
      revision: document.querySelector("#layout-revision").textContent,
      guides: [...document.querySelectorAll("#layout-guides rect")].map((r) =>
        Object.fromEntries(
          ["x", "y", "width", "height"].map((k) => [k, +r.getAttribute(k)]),
        ),
      ),
      scene: s ? copy(s) : undefined,
      measurements,
      frames: game?.__auditFrames,
    };
  });
  entry.id = id;
  entry.suffix = suffix;
  // Capture every canvas and its notes/error panel, not just a sample.
  await page
    .locator("#m2c2kit-canvas")
    .screenshot({ path: `${folder}/${id}${suffix}-canvas.png` });
  await page.screenshot({
    path: `${folder}/${id}${suffix}-page.png`,
    fullPage: true,
  });
  console.log(
    id + suffix,
    entry.status,
    entry.scene?.children
      .map(
        (n) =>
          `${n.name} ${n.absolutePosition.x.toFixed(1)},${n.absolutePosition.y.toFixed(1)} ${n.size.width}x${n.size.height}`,
      )
      .join(";"),
    entry.diagnostic,
  );
  return entry;
}

async function reviewFixture(page, id) {
  const captures = [];
  async function capture(suffix = "") {
    captures.push(await captureState(page, id, suffix));
  }

  await page.goto(`${galleryUrl}/?case=${id}`);
  await page.waitForFunction(() =>
    ["Running", "Fixture error"].includes(
      document.querySelector("#layout-status")?.textContent,
    ),
  );
  await capture();
  if (
    [
      "baseline-mixed-fonts",
      "baseline-scaled-parents",
      "baseline-pending-font",
    ].includes(id)
  ) {
    const actions = {
      "baseline-mixed-fonts": [
        "Increase target font",
        "Change multiline wrapping",
        "Replay baseline edits",
      ],
      "baseline-scaled-parents": ["Move and scale target parent"],
      "baseline-pending-font": ["Hold target font", "Release target font"],
    };
    for (const [i, name] of actions[id].entries()) {
      await page.getByRole("button", { name, exact: true }).click();
      if (name === "Release target font")
        await page.waitForFunction(
          () =>
            !window.m2c2kitSession.currentActivity.currentScene.descendant(
              "baseline-target",
            ).needsInitialization,
        );
      if (name === "Replay baseline edits")
        await page.waitForFunction(
          () =>
            window.m2c2kitSession.currentActivity.currentScene.name ===
            "baseline-replay",
        );
      await capture(`-state-${i + 1}`);
    }
  }
  if (
    [
      "barrier-paragraphs",
      "barrier-empty-and-hidden-members",
      "barrier-pending-member",
    ].includes(id)
  ) {
    const actions = {
      "barrier-paragraphs": [
        "Lengthen first label",
        "Lengthen second label",
        "Offset minus 20",
        "Use first member only",
        "Use both members",
        "Replay barrier edits",
      ],
      "barrier-empty-and-hidden-members": [
        "Empty first label",
        "Formatting only second label",
        "Restore hidden second label",
        "Restore both labels",
      ],
      "barrier-pending-member": ["Hold member font", "Release member font"],
    };
    for (const [i, name] of actions[id].entries()) {
      await page.getByRole("button", { name, exact: true }).click();
      if (id === "barrier-pending-member" && i === 1)
        await page.waitForFunction(
          () =>
            !window.m2c2kitSession.currentActivity.currentScene.descendant(
              "member-b",
            ).needsInitialization,
        );
      if (name === "Replay barrier edits")
        await page.waitForFunction(
          () =>
            window.m2c2kitSession.currentActivity.currentScene.name ===
            "barrier-replay",
        );
      await capture(`-state-${i + 1}`);
    }
  }
  if (
    [
      "guideline-placement-modes",
      "guideline-parent-resize",
      "guideline-replay-and-copy",
      "guideline-pending-parent",
    ].includes(id)
  ) {
    const actions = {
      "guideline-placement-modes": [
        "Use 75 percent",
        "Use begin 40",
        "Use end 40",
      ],
      "guideline-parent-resize": ["Resize parent to 160"],
      "guideline-replay-and-copy": [
        "Use 75 percent",
        "Replay guideline edits",
        "Show independent copy",
      ],
      "guideline-pending-parent": ["Hold parent font", "Release parent font"],
    };
    for (const [i, name] of actions[id].entries()) {
      await page.getByRole("button", { name, exact: true }).click();
      if (id === "guideline-pending-parent" && i === 1)
        await page.waitForFunction(
          () =>
            !window.m2c2kitSession.currentActivity.currentScene.descendant(
              "measured-parent",
            ).needsInitialization,
        );
      await capture(`-state-${i + 1}`);
    }
  }
  if (
    [
      "textline-reactive-width",
      "textline-pending-font",
      "textline-copy-and-replay",
      "textline-pointer-bounds",
    ].includes(id)
  ) {
    const sequences = {
      "textline-reactive-width": [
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
      ],
      "textline-pending-font": [
        "Use held font",
        "Release text font",
        "Return to English",
      ],
      "textline-copy-and-replay": [
        "Edit original text",
        "Edit copy font",
        "Fix equal measured width",
        "Remeasure original",
        "Make fixed automatic",
      ],
      "textline-pointer-bounds": [
        "Set zero bounds",
        "Set empty automatic",
        "Restore pointer text",
      ],
    };
    if (id === "textline-copy-and-replay") {
      await page
        .getByRole("button", { name: "Replay TextLines", exact: true })
        .click();
      await capture("-replay-0");
      await page
        .getByRole("button", { name: "Show live TextLines", exact: true })
        .click();
    }
    for (const [i, action] of sequences[id].entries()) {
      await page.getByRole("button", { name: action, exact: true }).click();
      if (id === "textline-pending-font" && i >= 1)
        await page.waitForFunction(
          () =>
            !window.m2c2kitSession.currentActivity.currentScene.descendant(
              "advance-text",
            ).needsInitialization,
        );
      await capture(`-state-${i + 1}`);
      if (id === "textline-copy-and-replay") {
        await page
          .getByRole("button", { name: "Replay TextLines", exact: true })
          .click();
        await capture(`-replay-${i + 1}`);
        await page
          .getByRole("button", { name: "Show live TextLines", exact: true })
          .click();
      }
    }
  }
  if (id === "replay-layout-edits") {
    const actions = [
      "Set nested margins to 40",
      "Replace layout with margins 30",
      "Set badge bias to zero",
      "Use nearer target by name",
      "Use maximum wrapping 180",
      "Scale parent to 0.75",
      "Use Spanish locale",
      "Use formatting-only locale",
      "Use empty interpolation",
      "Restore interpolated text",
      "Use literal text",
    ];
    for (const [i, action] of actions.entries()) {
      await page.getByRole("button", { name: action, exact: true }).click();
      await capture(`-edit-${i + 1}`);
      await page
        .getByRole("button", { name: "Replay edits", exact: true })
        .click();
      await page.waitForFunction(
        () =>
          window.m2c2kitSession.currentActivity.currentScene.name ===
          "reactive-replay",
      );
      await capture(`-replay-${i + 1}`);
      await page
        .getByRole("button", { name: "Show live", exact: true })
        .click();
      await page.waitForFunction(
        () =>
          window.m2c2kitSession.currentActivity.currentScene.name ===
          "reactive-live",
      );
    }
    await capture("-live-again");
    await page
      .getByRole("button", { name: "Reset fixture", exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelector("#layout-status")?.textContent === "Running",
    );
    await capture("-reset");
  }
  if (id === "resource-locale-font-replay") {
    for (const [i, action] of [
      "Use held locale",
      "Replay held locale",
      "Release locale font",
      "Return to English",
    ].entries()) {
      await page.getByRole("button", { name: action, exact: true }).click();
      if (i >= 2)
        await page.waitForFunction(
          () =>
            !window.m2c2kitSession.currentActivity.currentScene.descendant(
              "locale-body",
            ).needsInitialization,
        );
      await capture(`-state-${i + 1}`);
    }
  }
  if (id === "label-scaled-localization") {
    for (const [action, suffix] of [
      ["Narrow cousin interval", "-narrow"],
      ["Use large font", "-narrow-large"],
    ]) {
      await page.getByRole("button", { name: action, exact: true }).click();
      await capture(suffix);
    }
    await page
      .getByRole("button", { name: "Reset fixture", exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelector("#layout-status")?.textContent === "Running",
    );
    await page
      .getByRole("button", { name: "Use large font", exact: true })
      .click();
    await capture("-wide-large");
  }
  if (id === "label-zero-width-readiness") {
    await page
      .getByRole("button", { name: "Open interval", exact: true })
      .click();
    await capture("-positive-pending");
    await page
      .getByRole("button", { name: "Release font", exact: true })
      .click();
    await page.waitForFunction(
      () =>
        !window.m2c2kitSession.currentActivity.currentScene.descendant(
          "zero-body",
        ).needsInitialization,
    );
    await capture("-positive-ready");
    await page
      .getByRole("button", { name: "Return to zero", exact: true })
      .click();
    await capture("-zero-ready");
    await page
      .getByRole("button", { name: "Make interval negative", exact: true })
      .click();
    await page.waitForFunction(
      () =>
        document.querySelector("#layout-status")?.textContent ===
        "Fixture error",
    );
    await capture("-negative-ready");
    await page
      .getByRole("button", { name: "Reset fixture", exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelector("#layout-status")?.textContent === "Running",
    );
    await page
      .getByRole("button", { name: "Make interval negative", exact: true })
      .click();
    await page.waitForFunction(
      () =>
        document.querySelector("#layout-status")?.textContent ===
        "Fixture error",
    );
    await capture("-negative-pending");
  }
  if (id === "cross-parent-cousin-alignment") {
    await page
      .getByRole("button", { name: "Move cousin target", exact: true })
      .click();
    await capture("-after-action");
  }
  if (id === "physics-runtime-attachment") {
    await page
      .getByRole("button", { name: "Attach physics body", exact: true })
      .click();
    await page.waitForFunction(
      () =>
        document.querySelector("#layout-status").textContent ===
        "Fixture error",
    );
    await capture("-rejected");
  }
  if (id === "draggable-target-and-slider") {
    const canvas = await page.locator("#m2c2kit-canvas").boundingBox();
    await page.mouse.move(canvas.x + 100, canvas.y + 200);
    await page.mouse.down();
    await page.mouse.move(canvas.x + 140, canvas.y + 230, { steps: 5 });
    await page.mouse.up();
    await capture("-dragged");
  }
  if (
    id === "resource-pending-font-chain" ||
    id === "resource-pending-image-pixels"
  ) {
    await page
      .getByRole("button", {
        name:
          id === "resource-pending-font-chain"
            ? "Release font"
            : "Release image pixels",
        exact: true,
      })
      .click();
    await page.waitForFunction((id) => {
      const g = window.m2c2kitSession.currentActivity;
      return id === "resource-pending-font-chain"
        ? !g.currentScene.descendant("pending-label").needsInitialization
        : g.imageManager.getImage("deferred-reference").status === "Ready";
    }, id);
    await capture("-ready");
  }
  if (id === "resource-font-change") {
    await page
      .getByRole("button", { name: "Change to pending font", exact: true })
      .click();
    await page.waitForFunction(
      () =>
        window.m2c2kitSession.currentActivity.fontManager.fonts[
          "Deferred Roboto"
        ].status === "Loading",
    );
    await capture("-pending");
    await page
      .getByRole("button", { name: "Release font", exact: true })
      .click();
    await page.waitForFunction(
      () =>
        !window.m2c2kitSession.currentActivity.currentScene.descendant(
          "changing-label",
        ).needsInitialization,
    );
    await capture("-ready");
  }
  if (id === "copy-unconstrained-layout") {
    for (const [label, suffix, title] of [
      ["Show copied layout", "-copy", "Copied layout"],
      ["Edit copied node", "-copy-edit", "Copied layout"],
      ["Show original layout", "-original-again", "Original layout"],
    ]) {
      await page.getByRole("button", { name: label, exact: true }).click();
      await page.waitForFunction(
        (text) =>
          window.m2c2kitSession.currentActivity.currentScene.descendant(
            "duplication-title",
          ).text === text,
        title,
      );
      await capture(suffix);
    }
    await page.getByRole("button", { name: "Reset fixture" }).click();
    await page.waitForFunction(
      () => document.querySelector("#layout-status")?.textContent === "Running",
    );
    await capture("-reset");
  }
  if (id === "replay-constraint-targets") {
    await page
      .getByRole("button", { name: "Show replayed layout", exact: true })
      .click();
    await page.waitForFunction(
      () =>
        window.m2c2kitSession.currentActivity.currentScene.descendant(
          "recording-title",
        ).text === "Replayed layout",
    );
    await capture("-replay");
    await page
      .getByRole("button", { name: "Show recorded live layout", exact: true })
      .click();
    await page.waitForFunction(
      () =>
        window.m2c2kitSession.currentActivity.currentScene.descendant(
          "recording-title",
        ).text === "Recorded live layout",
    );
    await capture("-live-again");
    await page.getByRole("button", { name: "Reset fixture" }).click();
    await page.waitForFunction(
      () => document.querySelector("#layout-status")?.textContent === "Running",
    );
    await capture("-reset");
  }
  if (
    [
      "unconstrained-x-follows-parent",
      "unconstrained-y-follows-parent",
      "nested-anchors-with-moving-parent",
      "label-parent-width",
      "label-margin-reflow",
      "label-deferred-assets",
      "label-target-interval",
    ].includes(id)
  ) {
    await page.locator("#layout-actions button").first().click();
    if (id === "label-deferred-assets")
      await page.waitForFunction(() =>
        window.m2c2kitSession.currentActivity.currentScene.descendants.every(
          (n) => !n.needsInitialization,
        ),
      );
    await capture("-after-action");
    await page.getByRole("button", { name: "Reset fixture" }).click();
    await page.waitForFunction(
      () => document.querySelector("#layout-status")?.textContent === "Running",
    );
    await capture("-reset");
  }
  if (id === "label-text-and-font-size") {
    await page
      .getByRole("button", { name: "Increase font size to 28", exact: true })
      .click();
    await capture("-font-first");
    await page.getByRole("button", { name: "Reset fixture" }).click();
    await page.waitForFunction(
      () => document.querySelector("#layout-status")?.textContent === "Running",
    );
    await page
      .getByRole("button", { name: "Use long text", exact: true })
      .click();
    await capture("-long");
    await page
      .getByRole("button", { name: "Increase font size to 28", exact: true })
      .click();
    await capture("-font28");
  }
  if (id === "instructions-content-and-navigation") {
    for (let i = 2; i <= 10; i++) {
      await page.evaluate(() => {
        const game = window.m2c2kitSession.currentActivity;
        game.presentScene(
          game.scenes[game.scenes.indexOf(game.currentScene) + 1],
        );
      });
      await page.waitForFunction(
        (i) =>
          window.m2c2kitSession.currentActivity.currentScene.name ===
          (i === 10 ? "done" : `instructions-${String(i).padStart(2, "0")}`),
        i,
      );
      await capture(`-scene${i}`);
    }
  }
  if (id === "countdown-scene") {
    await page.waitForFunction(() => {
      const s = window.m2c2kitSession.currentActivity.currentScene;
      return s.name === "done" && !s._transitioning && s.position.x === 0;
    });
    await capture("-done");
  }
  if (id === "instructions-slide-timing") {
    const canvas = await page.locator("#m2c2kit-canvas").boundingBox();
    await page.mouse.click(canvas.x + 305.5, canvas.y + 695);
    await page.waitForFunction(
      () => window.m2c2kitSession.currentActivity.currentScene._transitioning,
    );
    await capture("-left-moving");
    await page.waitForFunction(() => {
      const s = window.m2c2kitSession.currentActivity.currentScene;
      return s.name === "instructions-02" && !s._transitioning;
    });
    await capture("-left-settled");
    await page.mouse.click(canvas.x + 94.5, canvas.y + 695);
    await page.waitForFunction(
      () => window.m2c2kitSession.currentActivity.currentScene._transitioning,
    );
    await capture("-right-moving");
    await page.waitForFunction(() => {
      const s = window.m2c2kitSession.currentActivity.currentScene;
      return s.name === "instructions-01" && !s._transitioning;
    });
    await capture("-right-settled");
  }
  if (id === "nested-countdown-timer") {
    await page
      .getByRole("button", { name: "Start timer", exact: true })
      .click();
    await page.waitForFunction(() =>
      window.m2c2kitSession.currentActivity.currentScene.descendants.some(
        (n) => n.text === "2",
      ),
    );
    await capture("-two");
    await page.waitForFunction(() =>
      window.m2c2kitSession.currentActivity.currentScene.descendants.some(
        (n) => n.text === "0",
      ),
    );
    await capture("-zero");
  }
  return captures;
}

async function writeContactSheets(browser, all) {
  const sheet = await browser.newPage({
    viewport: { width: 1200, height: 900 },
    deviceScaleFactor: 1,
  });
  let sheetIndex = 0;
  const groups = [
    all.filter((e) => !e.suffix),
    all.filter((e) => e.suffix && e.id.startsWith("label-")),
    all.filter(
      (e) =>
        e.suffix && /^(instructions|countdown|nested-countdown)-/.test(e.id),
    ),
    all.filter(
      (e) =>
        e.suffix &&
        !/^(label|instructions|countdown|nested-countdown)-/.test(e.id),
    ),
  ];
  for (let gi = 0; gi < groups.length; gi++)
    for (let i = 0; i < groups[gi].length; i += gi === 0 ? 4 : 3) {
      const chunk = groups[gi].slice(i, i + (gi === 0 ? 4 : 3));
      const figures = await Promise.all(
        chunk.map(
          async (e) =>
            `<figure><figcaption>${e.id}${e.suffix}</figcaption><div><img src="data:image/png;base64,${(await readFile(`${folder}/${e.id}${e.suffix}-canvas.png`)).toString("base64")}"></div></figure>`,
        ),
      );
      await sheet.setViewportSize({
        width: 1200,
        height: gi === 0 ? 366 : 828,
      });
      await sheet.setContent(
        `<style>body{margin:0;display:flex;font:14px sans-serif}figure{margin:0;width:${gi === 0 ? 300 : 400}px}figcaption{height:28px;overflow-wrap:anywhere;background:#eee}figure div{height:${gi === 0 ? 337.5 : 800}px;overflow:hidden}img{width:100%}</style>${figures.join("")}`,
      );
      await sheet.screenshot({
        path: `${folder}/sheet-${String(++sheetIndex).padStart(2, "0")}.png`,
        fullPage: true,
      });
    }
}
