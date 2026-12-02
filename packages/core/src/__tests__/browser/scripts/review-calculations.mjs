// Compare the captured gallery states with independent coordinates, font
// metrics, and CanvasKit pixels.
import { PNG } from "pngjs";
import { readFile, writeFile } from "node:fs/promises";
const root = process.env.LAYOUT_REVIEW_DIR ?? "build/layout-review";
const entries = JSON.parse(await readFile(`${root}/observed.json`));
// Independently calculated visible rectangles, not imported from the gallery,
// not generated from its guides, and not obtained from a production bounds API.
const expected = {
  "edge-top-to-top": [[90, 180, 20, 10]],
  "edge-top-to-bottom": [[90, 220, 20, 10]],
  "edge-bottom-to-top": [[90, 170, 20, 10]],
  "edge-bottom-to-bottom": [[90, 210, 20, 10]],
  "edge-start-to-start": [[60, 195, 20, 10]],
  "edge-start-to-end": [[140, 195, 20, 10]],
  "edge-end-to-start": [[40, 195, 20, 10]],
  "edge-end-to-end": [[120, 195, 20, 10]],
  "positive-edge-margins": [
    [90, 192, 20, 10],
    [90, 198, 20, 10],
    [72, 195, 20, 10],
    [108, 195, 20, 10],
  ],
  "negative-edge-margins": [
    [90, 168, 20, 10],
    [90, 222, 20, 10],
    [48, 195, 20, 10],
    [132, 195, 20, 10],
  ],
  "opposing-edge-bias": [
    [20, 100, 40, 20],
    [180, 180, 40, 20],
    [340, 260, 40, 20],
  ],
  "translated-scaled-scene": [[187.5, 293.75, 25, 12.5]],
  "corner-anchors": [[110, 200, 20, 10]],
  "independently-scaled-nodes": [[130, 230, 40, 40]],
  "nested-anchors-with-moving-parent": [[340.5, 309.5, 15, 7.5]],
  "unconstrained-x-follows-parent": [[60, 0, 20, 20]],
  "unconstrained-y-follows-parent": [[0, 80, 20, 20]],
  "empty-constraints": [[60, 80, 20, 20]],
  "fixed-size-overflow-bias": [
    [0, 100, 600, 20],
    [-100, 180, 600, 20],
    [-200, 260, 600, 20],
  ],
  "dependency-chain": [
    [90, 190, 20, 20],
    [110, 210, 20, 20],
  ],
  "dependency-diamond": [
    [110, 190, 20, 20],
    [90, 190, 20, 20],
    [90, 170, 20, 20],
  ],
  "shared-target-on-both-axes": [[90, 190, 20, 20]],
  "independent-axis-dependencies": [[40, 60, 20, 20]],
  "cross-parent-cousin-alignment": [
    [90, 170, 40, 60],
    [130, 230, 20, 20],
  ],
  "nested-parent-and-sibling-targets": [
    [140, 260, 40, 20],
    [180, 280, 20, 10],
  ],
  "scene-target-by-name": [[0, 0, 20, 10]],
  "scene-target-by-uuid": [[0, 0, 20, 10]],
  "replay-constraint-targets": [
    [147, 220, 20, 10],
    [147, 300, 20, 10],
    [147, 380, 20, 10],
    [100, 520, 40, 20],
    [100, 580, 40, 20],
    [100, 640, 40, 20],
  ],
  "button-hit-regions": [[140, 280, 120, 60]],
  "copy-unconstrained-layout": [
    [147, 220, 20, 10],
    [147, 300, 20, 10],
    [147, 380, 20, 10],
    [100, 520, 40, 20],
    [100, 580, 40, 20],
    [100, 640, 40, 20],
  ],
};
const baseline = new Set([
  "guideline-placement-modes",
  "guideline-parent-resize",
  "guideline-replay-and-copy",
  "edge-top-to-top",
  "edge-top-to-bottom",
  "edge-bottom-to-top",
  "edge-bottom-to-bottom",
  "edge-start-to-start",
  "edge-start-to-end",
  "edge-end-to-start",
  "edge-end-to-end",
  "positive-edge-margins",
  "negative-edge-margins",
  "opposing-edge-bias",
  "translated-scaled-scene",
  "corner-anchors",
  "independently-scaled-nodes",
  "nested-anchors-with-moving-parent",
  "unconstrained-x-follows-parent",
  "unconstrained-y-follows-parent",
  "empty-constraints",
  "fixed-size-overflow-bias",
  "dependency-chain",
  "dependency-diamond",
  "shared-target-on-both-axes",
  "independent-axis-dependencies",
  "cross-parent-cousin-alignment",
  "nested-parent-and-sibling-targets",
  "scene-target-by-name",
  "scene-target-by-uuid",
  "replay-constraint-targets",
  "copy-unconstrained-layout",
  "button-hit-regions",
]);
const eligibilityRejections = new Set([
  "physics-focal",
  "physics-target-object",
  "physics-target-name",
  "physics-target-uuid",
  "physics-target-ancestor",
  "physics-focal-descendant",
  "physics-label-interval",
  "physics-label-parent-width",
  "physics-label-descendant-body",
  "composite-private-button-child",
  "composite-private-grid-content",
  "composite-private-nested-button",
  "draggable-focal-one-axis",
  "draggable-focal-both-axes",
  "resource-font-load-error",
  "resource-image-load-error",
  "resource-pending-font-cycle",
  "textline-physics-body",
  "textline-physics-ancestor",
  "textline-invalid-width",
  "textline-font-load-error",
  "guideline-private-target",
  "guideline-physics-parent",
  "guideline-parent-cycle",
  "guideline-invalid-offset",
]);
const wrappingCases = new Set([
  "label-parent-width",
  "label-margin-reflow",
  "label-text-and-font-size",
  "label-deferred-assets",
  "label-target-interval",
]);
const inside = (x, y, [l, t, w, h], padding = 0) =>
  x >= l - padding &&
  x < l + w + padding &&
  y >= t - padding &&
  y < t + h + padding;
const report = [];
let failures = 0;
for (const e of entries) {
  const image = PNG.sync.read(
    await readFile(`${root}/${e.id}${e.suffix}-canvas.png`),
  );
  const rgb = (x, y) => [
    ...image.data.subarray(
      (y * image.width + x) * 4,
      (y * image.width + x) * 4 + 3,
    ),
  ];
  const flat = (n) => [n, ...n.children.flatMap(flat)];
  const nodes = e.scene ? flat(e.scene) : [];
  if (e.id.startsWith("baseline-")) {
    const checks = [];
    if (
      ![
        "baseline-mixed-fonts",
        "baseline-scaled-parents",
        "baseline-pending-font",
      ].includes(e.id)
    ) {
      const diagnostics = {
        "baseline-empty-label": /baselineToBaselineOf.*first.line baseline/i,
        "baseline-formatting-only-label":
          /baselineToBaselineOf.*first.line baseline/i,
        "baseline-zero-width-label":
          /baselineToBaselineOf.*first.line baseline/i,
        "baseline-private-target": /baselineToBaselineOf.*private descendant/i,
        "baseline-physics-target": /baselineToBaselineOf.*physicsBody/i,
        "baseline-draggable-focal": /baselineToBaselineOf.*draggable/i,
        "baseline-conflicting-constraints":
          /baselineToBaselineOf.*topToTopOf|topToTopOf.*baselineToBaselineOf/i,
        "baseline-textline-target": /baselineToBaselineOf.*Label/i,
        "baseline-cycle": /cycle.*baselineToBaselineOf/i,
        "baseline-duplication-rejected": /duplicat.*baselineToBaselineOf/i,
      };
      const ok =
        e.status === "Fixture error" && diagnostics[e.id].test(e.diagnostic);
      checks.push({ diagnostic: e.diagnostic, ok });
      if (!ok) failures++;
    } else if (e.status === "Running") {
      const pending =
        e.id === "baseline-pending-font" && e.suffix === "-state-1";
      let blue = 0;
      for (let i = 0; i < image.data.length; i += 4)
        if (
          image.data[i] === 65 &&
          image.data[i + 1] === 105 &&
          image.data[i + 2] === 225
        )
          blue++;
      const pixelsOk = pending ? blue === 0 : blue > 100;
      checks.push({ pending, bluePixels: blue, ok: pixelsOk });
      if (!pixelsOk) failures++;
      if (!pending) {
        const nested = e.id === "baseline-scaled-parents";
        const targetMetric = e.measurements["baseline-target"].baseline;
        const targetScale = nested ? (e.suffix ? 0.625 : 0.75) : 1;
        const targetY = nested ? (e.suffix ? 285 : 230) : 200;
        const expectedBaseline =
          targetY +
          (targetMetric.firstLineBaseline -
            (nested ? 0.25 : 0) * targetMetric.height) *
            targetScale;
        for (const n of nodes.filter(
          (n) => n.type === "Label" && n.name.startsWith("baseline-"),
        )) {
          const m = e.measurements[n.name].baseline;
          const scale =
            nested && n.name === "baseline-target" ? targetScale : 1;
          const expectedY =
            expectedBaseline +
            (n.anchorPoint.y * m.height - m.firstLineBaseline) * scale;
          const ok =
            Math.abs(n.absolutePosition.y - expectedY) < 0.001 &&
            Math.abs(n.size.height - m.height) < 0.001 &&
            Math.abs(n.size.width - m.width) < 0.001;
          checks.push({
            node: n.name,
            expectedBaseline,
            independentParagraph: m,
            expectedY,
            actualY: n.absolutePosition.y,
            ok,
          });
          if (!ok) failures++;
        }
      }
    } else {
      failures++;
      checks.push({ status: e.status, ok: false });
    }
    report.push({ case: e.id + e.suffix, checks });
  }
  if (e.id.startsWith("barrier-")) {
    const checks = [];
    if (
      [
        "barrier-membership-cycle",
        "barrier-private-member",
        "barrier-physics-member",
        "barrier-empty-membership",
        "barrier-duplication-rejected",
      ].includes(e.id)
    ) {
      const ok = e.status === "Fixture error" && !!e.diagnostic;
      checks.push({ rejection: e.diagnostic, ok });
      if (!ok) failures++;
    } else if (e.id === "barrier-scaled-members") {
      const b = nodes.find((n) => n.name === "barrier"),
        f = nodes.find((n) => n.name === "barrier-button");
      const ok =
        b.absolutePosition.x === 230 &&
        f.absolutePosition.x === 290 &&
        f.absolutePosition.y === 250;
      checks.push({
        expected: [230, 290, 250],
        actual: [
          b.absolutePosition.x,
          f.absolutePosition.x,
          f.absolutePosition.y,
        ],
        ok,
      });
      if (!ok) failures++;
    } else if (e.status === "Running") {
      const pending =
        e.id === "barrier-pending-member" && e.suffix === "-state-1";
      const a = e.measurements["member-a"].current,
        b = e.measurements["member-b"].current;
      const offset =
        e.id === "barrier-paragraphs" &&
        Number(e.suffix.match(/state-(\d+)/)?.[1] ?? 0) >= 3
          ? -20
          : 0;
      const bottom =
        e.id === "barrier-paragraphs" && e.suffix === "-state-4"
          ? 230 + a.height / 2
          : Math.max(230 + a.height / 2, 300 + b.height / 2);
      const n = nodes.find((n) => n.name === "barrier"),
        f = nodes.find((n) => n.name === "barrier-button");
      if (!pending) {
        const expectedY = bottom + offset + 12 + 20;
        const ok =
          Math.abs(n.absolutePosition.y - bottom - offset) < 0.02 &&
          Math.abs(f.absolutePosition.y - expectedY) < 0.02;
        checks.push({
          independentParagraphs: [a, b],
          expectedY,
          actualY: f.absolutePosition.y,
          ok,
        });
        if (!ok) failures++;
        const pixel = rgb(160, Math.round(expectedY + 12)),
          blue = pixel[0] === 65 && pixel[1] === 105 && pixel[2] === 225;
        checks.push({
          pixel: [160, Math.round(expectedY + 12)],
          rgb: pixel,
          ok: blue,
        });
        if (!blue) failures++;
      } else {
        let blue = 0;
        for (let y = 0; y < image.height; y++)
          for (let x = 0; x < image.width; x++) {
            const [r, g, b] = rgb(x, y);
            if (r === 65 && g === 105 && b === 225) blue++;
          }
        checks.push({ pendingMemberBluePixels: blue, ok: blue === 0 });
        if (blue) failures++;
      }
    } else {
      failures++;
      checks.push({ status: e.status, ok: false });
    }
    report.push({ case: e.id + e.suffix, checks });
  }
  if (e.id === "replay-layout-edits") {
    const index = +(
      e.suffix.match(/(?:edit|replay)-(\d+)/)?.[1] ??
      (e.suffix === "-live-again" ? 11 : 0)
    );
    const scale = index >= 6 ? 0.75 : 1;
    const margin = index === 0 ? 20 : index === 1 ? 40 : 30;
    const end = index >= 4 ? 280 : 360;
    const body = nodes.find((n) => n.name === "reactive-body");
    const imageNode = nodes.find((n) => n.name === "reactive-image");
    const badge = nodes.find((n) => n.name === "bias-badge");
    const size = e.measurements["reactive-body"].current;
    const checks = [
      {
        expected: [size.width, size.height, scale],
        actual: [body.size.width, body.size.height, body.absoluteScale],
      },
      {
        expected: [
          40 +
            margin * scale +
            (end - 40 - 2 * margin * scale - size.width * scale) / 2,
          140 * scale,
        ],
        actual: [body.absolutePosition.x, body.absolutePosition.y],
      },
      {
        expected: [200, 140 * scale + size.height * scale + 27],
        actual: [imageNode.absolutePosition.x, imageNode.absolutePosition.y],
      },
      {
        expected: [index >= 3 ? 40 : 200, 70, 40, 20],
        actual: [
          badge.absolutePosition.x,
          badge.absolutePosition.y,
          badge.size.width,
          badge.size.height,
        ],
      },
    ];
    for (const c of checks)
      if (c.expected.some((v, i) => Math.abs(v - c.actual[i]) > 0.001))
        failures++;
    report.push({ case: e.id + e.suffix, checks });
  }
  if (e.id === "resource-locale-font-replay") {
    const pending = ["-state-1", "-state-2"].includes(e.suffix);
    const body = nodes.find((n) => n.name === "locale-body");
    const checks = [
      {
        expected: [pending ? 1 : 0],
        actual: [body.needsInitialization ? 1 : 0],
      },
    ];
    if (!pending) {
      const size = e.measurements["locale-body"].current;
      const follower = nodes.find((n) => n.name === "locale-image");
      checks.push({
        expected: [280, size.height, 167 + size.height],
        actual: [
          body.size.width,
          body.size.height,
          follower.absolutePosition.y,
        ],
      });
    }
    let ink = 0;
    for (let y = 140; y < 650; y++)
      for (let x = 70; x < 330; x++) if (rgb(x, y).some((v) => v < 245)) ink++;
    checks.push({ inkPixels: ink });
    if (pending ? ink !== 0 : ink === 0) failures++;
    for (const c of checks.filter((c) => c.expected))
      if (c.expected.some((v, i) => Math.abs(v - c.actual[i]) > 0.001))
        failures++;
    report.push({ case: e.id + e.suffix, checks });
  }
  let rects = expected[e.id];
  if (e.id === "guideline-placement-modes") {
    const x = { "": 100, "-state-1": 300, "-state-2": 40, "-state-3": 360 }[
      e.suffix
    ];
    rects = [[x, 190, 20, 20]];
  }
  if (e.id === "guideline-parent-resize")
    rects = [[e.suffix ? 140 : 120, 280, 20, 20]];
  if (e.id === "guideline-replay-and-copy")
    rects = [
      [e.suffix === "-state-3" ? 40 : e.suffix ? 300 : 100, 190, 20, 20],
    ];
  if (e.id === "cross-parent-cousin-alignment" && e.suffix === "-after-action")
    rects = [
      [130, 200, 40, 60],
      [170, 260, 20, 20],
    ];
  if (e.id === "copy-unconstrained-layout" && e.suffix === "-copy-edit") {
    rects = [
      [187, 220, 20, 10],
      ...expected["copy-unconstrained-layout"].slice(1),
    ];
  }
  if (e.suffix === "-after-action" && e.id === "unconstrained-x-follows-parent")
    rects = [[100, 0, 20, 20]];
  if (e.suffix === "-after-action" && e.id === "unconstrained-y-follows-parent")
    rects = [[0, 120, 20, 20]];
  if (
    e.suffix === "-after-action" &&
    e.id === "nested-anchors-with-moving-parent"
  )
    rects = [[180.25, 254.75, 7.5, 3.75]];
  if (rects) {
    let missing = 0,
      outside = 0;
    for (let y = 0; y < image.height; y++)
      for (let x = 0; x < image.width; x++) {
        const [r, g, b] = rgb(x, y),
          blue = r === 65 && g === 105 && b === 225;
        if (blue && !rects.some((r) => inside(x + 0.5, y + 0.5, r, 1)))
          outside++;
        const interior = rects.some((r) => inside(x + 0.5, y + 0.5, r, -1));
        const edge = rects.some(
          ([l, t, w, h]) =>
            inside(x + 0.5, y + 0.5, [l, t, w, h], 1) &&
            ([l, l + w].some((v) => Math.abs(x + 0.5 - v) <= 1) ||
              [t, t + h].some((v) => Math.abs(y + 0.5 - v) <= 1)),
        );
        // The SVG guide overlay can cross a moved rectangle. Exclude its
        // one-pixel stroke, including blended edge colors, from ink checks.
        const guideEdge = e.guides.some(
          ({ x: l, y: t, width: w, height: h }) =>
            inside(x + 0.5, y + 0.5, [l, t, w, h], 1) &&
            ([l, l + w].some((v) => Math.abs(x + 0.5 - v) <= 1) ||
              [t, t + h].some((v) => Math.abs(y + 0.5 - v) <= 1)),
        );
        if (
          interior &&
          !edge &&
          !guideEdge &&
          !blue &&
          !(g > r && g > b) &&
          !(
            e.id === "button-hit-regions" &&
            inside(x + 0.5, y + 0.5, [160, 298, 80, 24]) &&
            r >= 65 &&
            g >= 105 &&
            b >= 225
          ) &&
          !(e.id === "fixed-size-overflow-bias" && r < 20 && g < 20 && b < 20)
        )
          missing++;
      }
    report.push({
      case: e.id + e.suffix,
      rectangles: rects,
      missingInteriorPixels: missing,
      outsideBluePixels: outside,
    });
    if (baseline.has(e.id) && (outside > 0 || missing > 0)) failures++;
  }
  if (
    /^(physics|composite|draggable|resource|textline|guideline)-/.test(e.id)
  ) {
    const checks = [];
    const find = (name) => nodes.find((n) => n.name === name);
    const check = (name, expected) => {
      const n = find(name);
      const actual = n && [
        n.absolutePosition.x,
        n.absolutePosition.y,
        n.size.width,
        n.size.height,
      ];
      const ok =
        !!actual && expected.every((v, i) => Math.abs(actual[i] - v) < 0.02);
      checks.push({ name, expected, actual, ok });
      if (!ok) failures++;
    };
    const pixel = (x, y, expected) => {
      const actual = rgb(Math.round(x), Math.round(y));
      const ok = actual.every((v, i) => Math.abs(v - expected[i]) <= 1);
      checks.push({ pixel: [x, y], expected, actual, ok });
      if (!ok) failures++;
    };
    const blue = [65, 105, 225],
      white = [255, 255, 255];
    const rejected =
      eligibilityRejections.has(e.id) ||
      (e.id === "physics-runtime-attachment" && e.suffix === "-rejected");
    if (rejected) {
      const ok = e.status === "Fixture error" && !!e.diagnostic;
      checks.push({ rejection: e.diagnostic, ok });
      if (!ok) failures++;
    } else {
      if (e.status !== "Running") failures++;
      if (e.id === "guideline-pending-parent") {
        const pending = e.suffix === "-state-1";
        const width = e.measurements["measured-parent"].intrinsic400.width;
        if (!pending) {
          check("guide-follower", [210 - width / 4, 400, 20, 20]);
          pixel(210 - width / 4, 400, blue);
        } else {
          const first = entries.find(
            (n) => n.id === "guideline-pending-parent" && !n.suffix,
          );
          pixel(
            210 - first.measurements["measured-parent"].intrinsic400.width / 4,
            400,
            white,
          );
        }
      }
      if (e.id === "physics-body-and-hud") {
        check("physics-body", [100, 200, 60, 40]);
        pixel(100, 200, blue);
        const n = find("physics-body");
        const ok =
          n.absolutePosition.x === n.simulatedPosition.x &&
          n.absolutePosition.y === n.simulatedPosition.y;
        checks.push({
          simulatedPosition: n.simulatedPosition,
          actual: n.absolutePosition,
          ok,
        });
        if (!ok) failures++;
      }
      if (e.id === "composite-public-bounds") {
        check("follower-public-button", [170, 210, 20, 10]);
        pixel(170, 210, blue);
        check("follower-public-grid", [260, 395, 20, 10]);
        pixel(260, 395, blue);
      }
      if (e.id === "draggable-target-and-slider") {
        const moved = e.suffix === "-dragged";
        check("drag-target", moved ? [140, 230, 40, 30] : [100, 200, 40, 30]);
        check("follower", moved ? [170, 250, 20, 10] : [130, 220, 20, 10]);
        pixel(moved ? 170 : 130, moved ? 250 : 220, blue);
      }
      if (e.id === "physics-runtime-attachment")
        check("runtime-follower", [120, 210, 20, 10]);
      if (e.id === "resource-pending-font-chain") {
        const h = e.measurements["pending-label"].at304.height;
        if (e.suffix === "-ready") {
          check("pending-label", [200, 100 + h / 2, 304, h]);
          check("dependent-image", [200, 100 + h + 27, 60, 30]);
          check("dependent-button", [200, 100 + h + 83, 120, 50]);
          pixel(200, 100 + h + 27, [215, 232, 255]);
        } else {
          pixel(200, 100 + h + 27, white);
          pixel(200, 100 + h + 83, white);
        }
      }
      if (e.id === "resource-pending-image-pixels") {
        check("pending-image", [100, 200, 60, 30]);
        check("follower", [140, 220, 20, 10]);
        check("ready-child", [100, 250, 20, 10]);
        pixel(140, 220, blue);
        pixel(100, 250, blue);
        pixel(100, 200, e.suffix === "-ready" ? [215, 232, 255] : white);
      }
      if (e.id === "resource-font-change") {
        const h = e.measurements["changing-label"].at304.height;
        if (e.suffix === "-pending") {
          const initial = entries.find(
            (n) => n.id === "resource-font-change" && !n.suffix,
          );
          pixel(
            200,
            120 + initial.measurements["changing-label"].at304.height + 27,
            white,
          );
        } else {
          check("changing-label", [200, 120 + h / 2, 304, h]);
          check("stale-follower", [200, 120 + h + 27, 80, 30]);
          pixel(200, 120 + h + 27, blue);
        }
      }
      if (e.id === "textline-automatic-width-vertical") {
        check("vertical-follower", [200, 155, 20, 10]);
        pixel(200, 155, blue);
      }
    }
    if (!rejected && e.id.startsWith("textline-")) {
      for (const n of nodes.filter(
        (n) => n.type === "TextLine" && !n.needsInitialization,
      )) {
        const metric = e.measurements[n.name];
        const expected = n.authoredWidth ?? metric.advance;
        const ok =
          Number.isFinite(expected) &&
          Math.abs(n.size.width - expected) < 0.002;
        checks.push({
          name: n.name,
          expectedAdvance: expected,
          actualWidth: n.size.width,
          ok,
        });
        if (!ok) failures++;
      }
      for (const n of nodes.filter(
        (n) => n.type === "TextLine" && !n.needsInitialization,
      )) {
        const suffix = n.name.match(/advance-(\d+)$/)?.[1];
        const followerName =
          suffix !== undefined
            ? `advance-follow-${suffix}`
            : n.name === "advance-text" || n.name === "hit-text"
              ? "advance-follower"
              : n.name === "fixed-text"
                ? "fixed-follower"
                : n.name.startsWith("reuse-")
                  ? `reuse-follow-${n.name === "reuse-text" ? "original" : n.name === "reuse-copy" ? "copy" : "fixed"}`
                  : n.name.startsWith("scaled-text-")
                    ? n.name.replace("scaled-text-", "scaled-follower-")
                    : undefined;
        if (!followerName) continue;
        const f = find(followerName);
        const expectedX =
          n.absolutePosition.x +
          (1 - n.anchorPoint.x) *
            (n.authoredWidth ?? e.measurements[n.name].advance) *
            n.absoluteScale +
          8 * e.scene.absoluteScale +
          8 * f.absoluteScale;
        const ok = Math.abs(f.absolutePosition.x - expectedX) < 0.02;
        checks.push({
          name: f.name,
          expectedX,
          actualX: f.absolutePosition.x,
          ok,
        });
        if (!ok) failures++;
        // Oversized text can put its follower beyond the canvas; no auto-fit.
        if (
          f.absolutePosition.x >= 0 &&
          f.absolutePosition.x < 400 &&
          f.absolutePosition.y >= 0 &&
          f.absolutePosition.y < 800
        )
          pixel(f.absolutePosition.x, f.absolutePosition.y, blue);
      }
      if (e.id === "textline-pending-font" && e.suffix === "-state-1") {
        pixel(186, 316, blue);
        const initial = entries.find(
          (n) => n.id === "textline-pending-font" && !n.suffix,
        );
        pixel(66 + initial.measurements["advance-text"].advance, 175, white);
      }
    }
    report.push({ case: e.id + e.suffix, checks });
  }
  if (
    e.id.startsWith("unsupported-dimension-") ||
    e.id === "label-negative-width" ||
    (e.id === "label-zero-width-readiness" && e.suffix.startsWith("-negative"))
  ) {
    const expected = e.id.startsWith("unsupported-dimension-")
      ? "unsupported dimension"
      : "nonnegative";
    const ok = e.status === "Fixture error" && e.diagnostic.includes(expected);
    report.push({ case: e.id + e.suffix, diagnostic: e.diagnostic, ok });
    if (!ok) failures++;
  }
  if (
    [
      "label-scaled-localization",
      "label-zero-width-readiness",
      "label-wrapping-modes",
    ].includes(e.id) &&
    e.status === "Running"
  ) {
    const checks = [];
    const rectangle = (n) => [
      n.absolutePosition.x - n.anchorPoint.x * n.size.width * n.absoluteScale,
      n.absolutePosition.y - n.anchorPoint.y * n.size.height * n.absoluteScale,
      n.size.width * n.absoluteScale,
      n.size.height * n.absoluteScale,
    ];
    if (e.id === "label-scaled-localization") {
      const width = e.suffix.includes("narrow") ? 80 : 120;
      const h = e.measurements["scaled-body"][`at${width}`].height;
      checks.push({
        expected: [150, 125, width * 1.25, h * 1.25],
        actual: rectangle(nodes.find((n) => n.name === "scaled-body")),
      });
      checks.push({
        expected: [187.5, 140 + h * 1.25, 75, 37.5],
        actual: rectangle(nodes.find((n) => n.name === "scaled-image")),
      });
    }
    if (e.id === "label-wrapping-modes") {
      const max = e.measurements["maximum-body"].intrinsic400;
      const exact = e.measurements["exact-body"].at200;
      const alias = e.measurements["alias-body"].at300;
      for (const [name, expected] of [
        [
          "maximum-body",
          [200 - max.width / 2, 100 - max.height / 2, max.width, max.height],
        ],
        ["exact-body", [100, 200, 200, exact.height]],
        ["alias-body", [50, 400 - alias.height / 2, 300, alias.height]],
      ]) {
        checks.push({
          expected,
          actual: rectangle(nodes.find((n) => n.name === name)),
        });
      }
    }
    if (e.id === "label-zero-width-readiness") {
      const pending = e.suffix === "-positive-pending";
      const positive = e.suffix === "-positive-ready";
      const h = positive ? e.measurements["zero-body"].at200.height : 0;
      if (!pending) {
        checks.push({
          expected: [positive ? 100 : 200, 120, positive ? 200 : 0, h],
          actual: rectangle(nodes.find((n) => n.name === "zero-body")),
        });
        checks.push({
          expected: [170, 132 + h, 60, 20],
          actual: rectangle(nodes.find((n) => n.name === "zero-follower")),
        });
      }
      let blue = 0,
        dark = 0;
      for (let y = 115; y < 650; y++)
        for (let x = 90; x < 310; x++) {
          const [r, g, b] = rgb(x, y);
          if (r === 65 && g === 105 && b === 225) blue++;
          if (r < 90 && g < 90 && b < 90) dark++;
        }
      checks.push({ bluePixels: blue, paragraphInkPixels: dark });
      if (
        pending
          ? blue !== 0 || dark !== 0
          : positive
            ? dark === 0 || blue < 1000
            : dark !== 0 || blue < 1000
      )
        failures++;
    }
    for (const c of checks.filter((c) => c.expected)) {
      if (c.expected.some((value, i) => Math.abs(value - c.actual[i]) > 0.001))
        failures++;
    }
    report.push({ case: e.id + e.suffix, checks });
  }
  if (wrappingCases.has(e.id) && e.measurements) {
    const body = nodes.find(
      (n) => n.name === "body" || n.name === "deferred-body",
    );
    if (!body) {
      report.push({ case: e.id + e.suffix, emptyScene: true });
      continue;
    }
    const width =
      e.id === "label-margin-reflow" && e.suffix === "-after-action"
        ? 220
        : e.id === "label-target-interval"
          ? e.suffix === "-after-action"
            ? 160
            : 200
          : 304;
    const measured = e.measurements[body.name][`at${width}`];
    const left = e.id === "label-target-interval" ? 100 : (400 - width) / 2;
    const top = e.id === "label-target-interval" ? 160 : 100;
    const expectedBody = [left, top, width, measured.height];
    const expectedImage = [170, top + measured.height + 12, 60, 30];
    const sprite = nodes.find(
      (n) => n.name === "image" || n.name === "deferred-image",
    );
    let bands = 0,
      inBand = false;
    for (let y = top; y < Math.min(top + measured.height, image.height); y++) {
      let dark = 0;
      for (let x = left; x < left + width; x++) {
        const [r, g, b] = rgb(x, y);
        if (r < 90 && g < 90 && b < 90) dark++;
      }
      if (dark > 0 && !inBand) bands++;
      inBand = dark > 0;
    }
    const actualImage = sprite
      ? [sprite.absolutePosition.x - 30, sprite.absolutePosition.y - 15, 60, 30]
      : undefined;
    const actualBody = [
      body.absolutePosition.x - body.size.width / 2,
      body.absolutePosition.y - body.size.height / 2,
      body.size.width,
      body.size.height,
    ];
    report.push({
      case: e.id + e.suffix,
      expectedBody,
      actualBody,
      expectedImage: sprite ? expectedImage : undefined,
      actualImage,
      independentLines: measured.lines,
      visibleInkBands: bands,
    });
    if (JSON.stringify(expectedBody) !== JSON.stringify(actualBody)) failures++;
    if (sprite && JSON.stringify(expectedImage) !== JSON.stringify(actualImage))
      failures++;
  }
  if (
    e.id === "instructions-content-and-navigation" ||
    e.id === "instructions-slide-timing"
  ) {
    const ns = e.scene.children;
    const body = ns.find(
      (n) =>
        n.type === "Label" &&
        n.text !== "Instructions" &&
        !n.text?.startsWith("Slide ") &&
        n.text !== "Image below text" &&
        !n.text?.startsWith("End of Instructions"),
    );
    const title = ns.find(
      (n) =>
        n.text === "Instructions" ||
        n.text?.startsWith("Slide ") ||
        n.text === "Image below text",
    );
    const sprite = ns.find((n) => n.type === "Sprite");
    const dx = e.scene.position.x; // Authored root position, not resolved geometry.
    const checks = [];
    const check = (n, x, y, w, h) => {
      const ok =
        Math.abs(n.absolutePosition.x - x) < 0.02 &&
        Math.abs(n.absolutePosition.y - y) < 0.02 &&
        n.size.width === w &&
        n.size.height === h;
      checks.push({
        text: n.text ?? n.name,
        expected: [x, y, w, h],
        actual: [
          n.absolutePosition.x,
          n.absolutePosition.y,
          n.size.width,
          n.size.height,
        ],
        ok,
      });
      if (!ok) failures++;
    };
    if (title) {
      const m = e.measurements[title.name].intrinsic400;
      check(title, dx + 200, 48 + m.height / 2, m.width, m.height);
    }
    if (body) {
      const m = e.measurements[body.name].at304;
      check(body, dx + 200, 400, 304, m.height);
    }
    if (sprite) {
      const bh = body ? e.measurements[body.name].at304.height : 0;
      const y = body
        ? e.suffix === "-scene9"
          ? 400 + bh / 2 + 12 + 15
          : 400 - bh / 2 - 15
        : 400;
      check(sprite, dx + 200, y, 60, 30);
    }
    for (const b of ns.filter(
      (n) => n.name === "backButton" || n.name === "nextButton",
    ))
      check(b, dx + (b.name === "backButton" ? 94.5 : 305.5), 695, 125, 50);
    for (const n of ns.filter((n) =>
      n.text?.startsWith("End of Instructions"),
    )) {
      const m = e.measurements[n.name].intrinsic400;
      check(n, 200, 300, m.width, m.height);
    }
    report.push({
      case: e.id + e.suffix,
      checks,
      desiredGuides:
        e.id === "instructions-content-and-navigation"
          ? e.scene.name === "done"
            ? 0
            : e.scene.name === "instructions-01"
              ? 1
              : 2
          : 0,
      actualGuides: e.guides.length,
    });
  }
  if (e.id === "countdown-scene" || e.id === "nested-countdown-timer") {
    const checks = [];
    if (e.suffix === "-done") {
      const label = e.scene.children[0],
        m = e.measurements[label.name].intrinsic400;
      checks.push({
        expected: [200, 400, m.width, m.height],
        actual: [
          label.absolutePosition.x,
          label.absolutePosition.y,
          label.size.width,
          label.size.height,
        ],
      });
    } else {
      const circle = nodes.find(
        (n) => n.type === "Shape" && n.size.width === 200,
      );
      checks.push({
        expected: [200, 400, 200, 200],
        actual: [
          circle.absolutePosition.x,
          circle.absolutePosition.y,
          circle.size.width,
          circle.size.height,
        ],
      });
      for (const n of nodes.filter((n) => n.type === "Label")) {
        const m = e.measurements[n.name].intrinsic400;
        const y = n.text === "GET READY" ? 532 + m.height / 2 : 400;
        checks.push({
          expected: [200, y, m.width, m.height],
          actual: [
            n.absolutePosition.x,
            n.absolutePosition.y,
            n.size.width,
            n.size.height,
          ],
        });
      }
      let outside = 0,
        insideBlue = 0;
      for (let y = 0; y < image.height; y++)
        for (let x = 0; x < image.width; x++) {
          const [r, g, b] = rgb(x, y);
          if (r === 65 && g === 105 && b === 225) {
            insideBlue++;
            if (Math.hypot(x + 0.5 - 200, y + 0.5 - 400) > 101) outside++;
          }
        }
      checks.push({
        circleBluePixels: insideBlue,
        outsideCirclePixels: outside,
      });
      if (outside || insideBlue < 30000) failures++;
    }
    for (const c of checks.filter((c) => c.expected))
      if (JSON.stringify(c.expected) !== JSON.stringify(c.actual)) failures++;
    report.push({ case: e.id + e.suffix, checks });
  }
}
await writeFile(
  `${root}/pixel-calculations.json`,
  JSON.stringify(report, null, 2),
);
console.log(
  `Saved ${report.length} independent geometry/pixel comparisons to ${root}/pixel-calculations.json`,
);
console.log("UNEXPLAINED BASELINE FAILURES", failures);
process.exitCode = failures ? 1 : 0;
