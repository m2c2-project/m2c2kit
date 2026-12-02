// Profile ordinary scenes in Chromium using a copy of the core bundle that
// exposes layout internals. Use --counts to collect call counts in a separate run.
import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { cpus } from "node:os";
const require = createRequire(import.meta.url);
const wasm = require.resolve("canvaskit-wasm/bin/canvaskit.wasm");
const label = process.argv[2] ?? "current";
const countOnly = process.argv.includes("--counts");
const original = await readFile(
  process.argv[3] && process.argv[3] !== "--counts"
    ? process.argv[3]
    : "dist/index.js",
  "utf8",
);
for (const name of ["compileLayout", "evaluateLayout", "resolveSceneLayout"])
  if (!original.includes(`function ${name}(`)) throw Error(`Missing ${name}`);
const functions = [
  "compileLayout",
  "evaluateLayout",
  "resolveSceneLayout",
  "validateLayoutEligibility",
  "measureLabel",
  "measureTextLine",
  "addGuidelineTasks",
  "guidelineRelationship",
  "addBarrierTasks",
  "barrierRelationships",
];
let instrumented = original;
if (countOnly) {
  for (const name of functions) {
    const pattern = new RegExp(`function ${name}\\([^)]*\\) \\{`);
    if (!pattern.test(instrumented)) throw Error(`Cannot instrument ${name}`);
    instrumented = instrumented.replace(
      pattern,
      (signature) =>
        `${signature}\nglobalThis.__layoutProfileCalls[${JSON.stringify(name)}]++;`,
    );
  }
  // Count actual snapshot-parent reads, independently of task evaluation.
  const marker = "const resolver = new LayoutResolver(scene, nodes);";
  if (!instrumented.includes(marker))
    throw Error("Cannot instrument ancestry reads");
  instrumented = instrumented.replace(
    marker,
    `
    const parentGet = parents.get.bind(parents);
    parents.get = (node) => {
      globalThis.__layoutProfileCalls.parentMapReads++;
      return parentGet(node);
    };
    ${marker}`,
  );
}
const code = `${countOnly ? instrumented : original}\nexport { compileLayout, evaluateLayout, resolveSceneLayout${countOnly ? ", LayoutResolver" : ""} };`;
const server = createServer(async (req, res) => {
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  try {
    if (req.url === "/") {
      res.setHeader("Content-Type", "text/html");
      res.end(
        '<!doctype html><canvas id="m2c2kit-canvas" width="400" height="800"></canvas>',
      );
    } else if (req.url === "/core.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(code);
    } else if (req.url.endsWith(".wasm")) {
      res.setHeader("Content-Type", "application/wasm");
      res.end(await readFile(wasm));
    } else if (req.url.endsWith(".ttf")) {
      res.end(await readFile("src/__tests__/Roboto-Regular.ttf"));
    } else {
      res.statusCode = 404;
      res.end();
    }
  } catch (e) {
    res.statusCode = 500;
    res.end(String(e));
  }
});
await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
let browser;
try {
  browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1000, height: 1000 },
    deviceScaleFactor: 1,
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(
    async ({ countOnly, functions }) => {
      globalThis.__layoutProfileCalls = Object.fromEntries(
        [
          ...functions,
          "parentMapReads",
          "nodeUpdates",
          "nodeInitializations",
          "actionEvaluations",
          "resolveReferences",
          "paragraphBuilds",
          "glyphAdvanceReads",
        ].map((name) => [name, 0]),
      );
      const c = await import("/core.js");
      if (countOnly) {
        for (const [owner, key, counter] of [
          [c.M2Node.prototype, "update", "nodeUpdates"],
          [c.Action, "evaluateAction", "actionEvaluations"],
          [c.LayoutResolver.prototype, "resolveReference", "resolveReferences"],
        ]) {
          const actual = owner[key];
          owner[key] = function (...args) {
            globalThis.__layoutProfileCalls[counter]++;
            return actual.apply(this, args);
          };
        }
      }
      Object.assign(window.m2c2Globals, {
        canvasScale: 1,
        rootScale: 1,
        canvasCssWidth: 400,
        canvasCssHeight: 800,
        now: 0,
        deltaTime: 16,
      });
      const g = new c.Game({
        name: "helper benchmark",
        id: "layout-gallery",
        version: "0.0.1",
        publishUuid: "00000000-0000-0000-0000-000000000000",
        width: 400,
        height: 800,
        fonts: [{ fontName: "Roboto", url: "fonts/Roboto-Regular.ttf" }],
      });
      await g.initialize();
      g.canvasCssWidth = 400;
      g.canvasCssHeight = 800;
      if (countOnly) {
        const actual = g.canvasKit.ParagraphBuilder.MakeFromFontProvider;
        g.canvasKit.ParagraphBuilder.MakeFromFontProvider = (...args) => {
          globalThis.__layoutProfileCalls.paragraphBuilds++;
          return actual(...args);
        };
        const widths = g.canvasKit.Font.prototype.getGlyphWidths;
        g.canvasKit.Font.prototype.getGlyphWidths = function (...args) {
          globalThis.__layoutProfileCalls.glyphAdvanceReads++;
          return widths.apply(this, args);
        };
      }
      const output = [];
      for (const count of [8, 128]) {
        const s = new c.Scene({ name: `ordinary-${count}` });
        g.addScene(s);
        s._active = true;
        g.sceneManager.currentScene = s;
        let previous;
        for (let i = 0; i < count; i++) {
          const n = new c.Shape({
            name: `box-${i}`,
            rect: { width: 20, height: 10 },
            position: { x: 20 + (i % 10) * 30, y: 30 + (i % 20) * 30 },
            ...(i % 4 === 1
              ? { layout: { constraints: { startToEndOf: previous } } }
              : {}),
          });
          s.addChild(n);
          previous = n;
        }
        s.addChild(
          new c.Label({
            text: "Ready measured paragraph",
            fontName: "Roboto",
            fontSize: 20,
            preferredMaxLayoutWidth: 120,
            position: { x: 200, y: 200 },
          }),
        );
        s.addChild(
          new c.TextLine({
            text: "Ready advances ",
            fontName: "Roboto",
            fontSize: 20,
            position: { x: 200, y: 400 },
          }),
        );
        g.update();
        const sizes = new Map(
          [s, ...s.descendants].map((n) => [
            n,
            {
              width: { status: "ready", value: n.size.width },
              height: { status: "ready", value: n.size.height },
            },
          ]),
        );
        const p = c.compileLayout(s, sizes);
        let evaluated = 0,
          helperEvaluated = 0;
        const order = p.order.map((task) => ({
          ...task,
          calculate(...args) {
            evaluated++;
            if (
              task.dependencies.some((d) => /guideline|barrier/i.test(d.reason))
            )
              helperEvaluated++;
            return task.calculate(...args);
          },
        }));
        c.evaluateLayout({ ...p, order });
        const counters = {
          nodes: p.nodes.length,
          tasks: p.tasks.size,
          dependencies: [...p.tasks.values()].reduce(
            (n, t) => n + t.dependencies.length,
            0,
          ),
          evaluated,
          helperTasks: p.order.filter((t) =>
            t.dependencies.some((d) => /guideline|barrier/i.test(d.reason)),
          ).length,
          helperEvaluated,
        };
        if (countOnly) {
          // A ready ordinary frame: each rectangle has a real perpetual action.
          // Warmup/compilation counters above are excluded from this snapshot.
          let actionCallbacks = 0;
          for (const node of [
            s,
            ...s.descendants,
            g.sceneManager.freeNodesScene,
          ]) {
            const initialize = node.initialize;
            node.initialize = function (...args) {
              globalThis.__layoutProfileCalls.nodeInitializations++;
              return initialize.apply(this, args);
            };
          }
          for (const node of s.children.filter((n) => n.type === "Shape"))
            node.run(
              c.Action.repeatForever({
                action: c.Action.custom({ callback: () => actionCallbacks++ }),
              }),
            );
          for (const key of Object.keys(globalThis.__layoutProfileCalls))
            globalThis.__layoutProfileCalls[key] = 0;
          g.update();
          const frameCalls = {
            ...globalThis.__layoutProfileCalls,
            actionCallbacks,
          };
          output.push({ count, counters, frameCalls });
          s._active = false;
          s.dispose();
          g.sceneManager.remove(s);
          continue;
        }
        for (const changes of [false, true]) {
          const trials = [];
          for (let trial = 0; trial < 5; trial++) {
            const samples = { geometry: [], update: [] };
            for (const kind of ["geometry", "update"]) {
              const run =
                kind === "geometry"
                  ? () => c.resolveSceneLayout(s)
                  : () => g.update();
              for (let i = -150; i < 600; i++) {
                window.m2c2Globals.now += 16;
                if (changes) s.children[0].position.x = 20 + (i & 1) * 5;
                const start = performance.now();
                run();
                const elapsed = performance.now() - start;
                if (i >= 0) samples[kind].push(elapsed);
              }
            }
            trials.push(samples);
          }
          output.push({ count, changes, counters, trials });
        }
        s._active = false;
        s.dispose();
        g.sceneManager.remove(s);
      }
      return {
        isolated: crossOriginIsolated,
        userAgent: navigator.userAgent,
        output,
      };
    },
    { countOnly, functions },
  );
  const summary = result.output.map((r) => ({
    count: r.count,
    changes: r.changes,
    counters: r.counters,
    ...(r.frameCalls ? { frameCalls: r.frameCalls } : {}),
    trials: r.trials?.map((t) =>
      Object.fromEntries(
        Object.entries(t).map(([k, a]) => [
          k,
          { median: quantile(a, 0.5), p95: quantile(a, 0.95) },
        ]),
      ),
    ),
  }));
  await mkdir("build/layout-performance", { recursive: true });
  const reportPath = `build/layout-performance/${label}.json`;
  await writeFile(
    reportPath,
    JSON.stringify(
      {
        label,
        digest: createHash("sha256").update(original).digest("hex"),
        cpu: cpus()[0].model,
        config: {
          warmup: 150,
          samples: 600,
          repetitions: 5,
          viewport: [1000, 1000],
          dpr: 1,
          instrumentedTiming: false,
          countOnly,
        },
        ...result,
        summary,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ label, summary }, null, 2));
  if (countOnly) {
    printFrameCounts(summary);
  } else {
    printTimings(result.output);
  }
  console.log(`Full JSON report saved to ${reportPath}.`);
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}

function quantile(samples, fraction) {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * fraction)];
}

function printTimings(output) {
  const workloads = output.map(({ count, changes, trials }) => {
    const geometry = trials.flatMap((trial) => trial.geometry);
    const update = trials.flatMap((trial) => trial.update);
    return {
      count,
      positions: changes ? "one moving rectangle" : "fixed positions",
      layoutMedian: quantile(geometry, 0.5),
      layoutP95: quantile(geometry, 0.95),
      updateMedian: quantile(update, 0.5),
      updateP95: quantile(update, 0.95),
    };
  });
  const milliseconds = (value) => Number(value.toFixed(3));

  console.log("\nTiming interpretation (milliseconds per call)");
  console.log("Each row combines the timed calls from all five trials.");
  console.table(
    workloads.map((workload) => ({
      Rectangles: workload.count,
      Positions: workload.positions,
      "Layout median": milliseconds(workload.layoutMedian),
      "Layout p95": milliseconds(workload.layoutP95),
      "Update median": milliseconds(workload.updateMedian),
      "Update p95": milliseconds(workload.updateP95),
    })),
  );

  const highestP95 = workloads.reduce((highest, workload) =>
    workload.updateP95 > highest.updateP95 ? workload : highest,
  );
  console.log(
    `The highest update p95 was ${highestP95.updateP95.toFixed(3)} ms for ${highestP95.count} rectangles (${highestP95.positions}). About 95% of updates in that workload finished within this time.`,
  );
  console.log(
    "Layout times are for one standalone scene layout pass. Update timing ends when Game.update() returns, before the frame is drawn.",
  );
}

function printFrameCounts(summary) {
  console.log("\nCall count interpretation (one frame update per scene size)");
  console.log(
    "The game is already initialized, with one repeating action per rectangle.",
  );
  for (const { count, counters, frameCalls } of summary) {
    console.log(`\n${count} rectangles`);
    console.log(
      `  The update resolved layout ${frameCalls.resolveSceneLayout} times across the active and free-node scenes.`,
    );
    console.log(
      `  It recorded ${frameCalls.nodeUpdates} node updates, ${frameCalls.nodeInitializations} initializations, and ${frameCalls.actionCallbacks} action callbacks.`,
    );
    console.log(
      `  One layout pass on the active scene evaluated ${counters.evaluated} of ${counters.tasks} tasks. Of those evaluations, ${counters.helperEvaluated} involved guideline or barrier dependencies.`,
    );
    console.log(
      `  Text measurement during the update created ${frameCalls.paragraphBuilds} paragraph builders and read glyph widths ${frameCalls.glyphAdvanceReads} times.`,
    );
  }
}
