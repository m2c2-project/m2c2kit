// Runs one gallery fixture in a real Session and displays its guides,
// interactive controls, observed geometry, and layout diagnostics.
import { Session } from "@m2c2kit/session";
import {
  LayoutGalleryGame,
  layoutFixtures,
  logicalSize,
} from "./layout-gallery";

const buildRevision = "__LAYOUT_BUILD_REVISION__";

const params = new URLSearchParams(location.search);
const requestedCase = params.get("case") ?? layoutFixtures[0].id;
const fixture = layoutFixtures.find((entry) => entry.id === requestedCase);

document.title = "m2c2kit layout gallery";
const style = document.createElement("style");
style.textContent = `
  body { margin: 0; font: 15px/1.45 system-ui, sans-serif; color: #162335; background: #edf0f4; }
  #m2c2kit { margin: 16px; width: fit-content; }
  #m2c2kit-canvas-div { position: relative; width: fit-content; height: auto; align-items: start; justify-content: start; }
  #m2c2kit-canvas { display: block; }
  #m2c2kit-canvas-overlay-div { inset: 0; width: 100%; height: 100%; }
  #layout-panel { position: absolute; top: 16px; left: 440px; width: min(500px, calc(100vw - 472px)); padding: 16px; box-sizing: border-box; background: white; border-radius: 8px; }
  #layout-panel h1 { font-size: 22px; margin: 0 0 12px; }
  #layout-panel select { width: 100%; margin: 6px 0 12px; }
  #layout-panel button { margin: 4px 8px 8px 0; }
  #layout-panel button, #layout-panel select { font: inherit; padding: 6px; }
  #layout-panel pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
  #layout-diagnostic { color: #a42323; }
  #layout-guides { position: absolute; left: 0; top: 0; pointer-events: none; z-index: 2; overflow: hidden; }
  #layout-guides[hidden] { display: none; }
  #layout-guides rect, #layout-guides line { fill: none; stroke: #008248; stroke-width: 1; stroke-dasharray: 4 2; }
  @media (max-width: 780px) { #layout-panel { position: relative; top: auto; left: auto; margin: 16px; width: auto; max-width: 500px; } }
`;
document.head.appendChild(style);
const panel = document.createElement("aside");
panel.id = "layout-panel";
panel.innerHTML = `
  <h1>Layout gallery</h1>
  <label for="layout-case">Fixture</label><select id="layout-case"></select>
  <button id="layout-reset" type="button">Reset fixture</button>
  <label><input id="layout-show-guides" type="checkbox" checked> Show expected guides</label>
  <p id="layout-notes"></p><p id="layout-first-frame"></p><div id="layout-actions"></div>
  <p id="layout-hits">Hits: 0</p>
  <p id="layout-status" role="status">Loading local assets…</p>
  <pre id="layout-diagnostic" role="alert"></pre>
  <p id="layout-viewport"></p><pre id="layout-revision"></pre>
  <details><summary>Observed node geometry</summary><pre id="layout-geometry"></pre></details>
  <p>Green dashed bounds are authored expectations. Gray shapes are targets; blue shapes are followers. Invalid combinations and deferred features are labeled.</p>
`;
document.body.appendChild(panel);
function element<T extends HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
const selector = element<HTMLSelectElement>("layout-case");
for (const entry of layoutFixtures) {
  const option = document.createElement("option");
  option.value = entry.id;
  option.textContent = `${entry.title} [${entry.state}]`;
  selector.appendChild(option);
}
selector.value = fixture?.id ?? "";
selector.addEventListener("change", () => {
  // A complete reload also recovers from a failed CanvasKit RAF callback,
  // disposes the previous document, and resets actions, assets, and globals.
  const url = new URL(location.href);
  url.searchParams.set("case", selector.value);
  location.assign(url);
});
element("layout-reset").addEventListener("click", () => location.reload());
element("layout-revision").textContent = buildRevision;
function viewportScale() {
  return (
    (document.getElementById("m2c2kit-canvas")?.getBoundingClientRect().width ??
      logicalSize.width) / logicalSize.width
  );
}
let failed = false;
function reportError(error: unknown) {
  failed = true;
  element("layout-status").textContent = "Fixture error";
  element("layout-diagnostic").textContent =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
// Boundary for engine errors thrown from CanvasKit's asynchronous RAF callback.
// Preserve propagation and console errors; do not modify production update().
window.addEventListener("error", (event) =>
  reportError(event.error ?? event.message),
);
window.addEventListener("unhandledrejection", (event) =>
  reportError(event.reason),
);

async function run() {
  if (!fixture)
    throw new Error(
      `Unknown fixture "${requestedCase}". Select a fixture from the catalogue.`,
    );
  element("layout-notes").textContent = `${fixture.state}. ${fixture.notes}`;
  let hits = 0;
  const game = new LayoutGalleryGame(fixture, () => {
    element("layout-hits").textContent = `Hits: ${++hits}`;
  });
  const session = new Session({
    activities: [game],
    autoStartAfterInit: false,
    diagnostics: false,
  });
  await session.initialize();
  if (!game.content) throw new Error("Fixture was not initialized");
  for (const action of game.content.actions ?? []) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      try {
        action.run();
      } catch (error) {
        reportError(error);
      }
    });
    element("layout-actions").appendChild(button);
  }
  const guides = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  guides.id = "layout-guides";
  guides.setAttribute(
    "viewBox",
    `0 0 ${logicalSize.width} ${logicalSize.height}`,
  );
  guides.setAttribute("aria-label", "Independent expected layout bounds");
  let guideSceneIndex: number | undefined;
  function refreshGuides() {
    const content = game.content;
    if (!content) throw new Error("Fixture was not initialized");
    const index = game.currentScene
      ? content.scenes.indexOf(game.currentScene)
      : 0;
    if (index === guideSceneIndex) return;
    guideSceneIndex = index;
    guides.replaceChildren();
    for (const bounds of content.guidesForScene?.(index) ??
      content.guides ??
      []) {
      const line = bounds.width === 0 || bounds.height === 0;
      const outline = document.createElementNS(
        guides.namespaceURI,
        line ? "line" : "rect",
      );
      const attributes = line
        ? {
            x1: bounds.x,
            y1: bounds.y,
            x2: bounds.x + bounds.width,
            y2: bounds.y + bounds.height,
          }
        : bounds;
      for (const [key, value] of Object.entries(attributes))
        outline.setAttribute(key, String(value));
      guides.appendChild(outline);
    }
  }
  refreshGuides();
  element<HTMLInputElement>("layout-show-guides").addEventListener(
    "change",
    (event) => {
      guides.toggleAttribute(
        "hidden",
        !(event.target as HTMLInputElement).checked,
      );
    },
  );
  let lastReport = 0;
  let warmedUp = false;
  let recordedFirstFrame = false;
  game.onWarmupEnd(() => {
    warmedUp = true;
  });
  await game.registerPlugin({
    id: "layout-gallery-observer",
    type: "Game",
    beforeUpdate: () => {
      const transform = game.content?.rootTransform;
      if (transform && game.currentScene) {
        game.currentScene.position = { x: transform.x, y: transform.y };
        game.currentScene.scale = viewportScale() * transform.scale;
      }
    },
    afterUpdate: () => {
      if (
        fixture?.id === "independent-axis-dependencies" &&
        !recordedFirstFrame &&
        game.currentScene
      ) {
        recordedFirstFrame = true;
        element("layout-first-frame").textContent =
          "First frame: " +
          game.currentScene.children
            .map(
              (node) =>
                `${node.name}=(${node.absolutePosition.x.toFixed(2)}, ${node.absolutePosition.y.toFixed(2)})`,
            )
            .join("; ");
      }
      if (!failed && warmedUp) element("layout-status").textContent = "Running";
      if (performance.now() - lastReport < 200) return;
      lastReport = performance.now();
      element("layout-geometry").textContent =
        game.currentScene?.descendants
          .map(
            (node) =>
              `${node.name}: (${node.absolutePosition.x.toFixed(2)}, ${node.absolutePosition.y.toFixed(2)}) size ${node.size.width.toFixed(2)} × ${node.size.height.toFixed(2)}, scale ${node.absoluteScale.toFixed(3)}`,
          )
          .join("\n") ?? "";
    },
  });
  // Separate DOM refresh continues even when a fixture throws during update.
  const refreshViewport = () => {
    refreshGuides();
    const canvas = document.getElementById(
      "m2c2kit-canvas",
    ) as HTMLCanvasElement | null;
    if (canvas) {
      if (!guides.parentElement) canvas.parentElement?.appendChild(guides);
      const bounds = canvas.getBoundingClientRect();
      guides.style.width = `${bounds.width}px`;
      guides.style.height = `${bounds.height}px`;
      element("layout-viewport").textContent =
        `Logical ${logicalSize.width} × ${logicalSize.height}; browser ${innerWidth} × ${innerHeight}; canvas CSS ${bounds.width} × ${bounds.height}; backing ${canvas.width} × ${canvas.height}; DPR ${devicePixelRatio}; root scale ${viewportScale()}; scene scale ${game.currentScene?.scale ?? "pending"}`;
    }
    requestAnimationFrame(refreshViewport);
  };
  requestAnimationFrame(refreshViewport);
  await session.start();
}
void run().catch(reportError);
