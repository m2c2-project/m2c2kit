// Gallery scenes for TextLine glyph advances, explicit widths, and horizontal anchors.
// They also exercise localization, font readiness, pointer bounds, copies, and replay.
import {
  EventStoreMode,
  Scene,
  Shape,
  TextLine,
  WebColors,
} from "@m2c2kit/core";
import { Button } from "@m2c2kit/addons";
import { Physics, PhysicsBody } from "@m2c2kit/physics";
import type { FixtureContent, LayoutFixture } from "./layout-gallery";

export const textLineTranslation = {
  configuration: { baseLocale: "en" },
  en: { LINE: "{{value}}" },
  es: {
    LINE: { text: "Árbol  café", fontSize: 28, overrideFontName: "Roboto" },
  },
  fr: { LINE: "" },
  de: { LINE: { text: "Deferred  text", overrideFontName: "Deferred Roboto" } },
};
const scene = (name: string) =>
  new Scene({ name, backgroundColor: WebColors.White });
const panel = (name: string, x = 0, y = 0, scale = 1) =>
  new Shape({ name, rect: { width: 0, height: 0 }, position: { x, y }, scale });
function text(
  s: Scene | Shape,
  name: string,
  value: string,
  y: number,
  width?: number,
) {
  const n = new TextLine({
    name,
    text: value,
    fontName: "Roboto",
    fontSize: 24,
    localize: false,
    position: { x: 50, y },
    width,
    isUserInteractionEnabled: true,
  });
  s.addChild(n);
  return n;
}
function follower(s: Scene, n: TextLine, name = "advance-follower") {
  const f = new Shape({
    name,
    rect: { width: 16, height: 16 },
    fillColor: WebColors.RoyalBlue,
    layout: { marginStart: 8, constraints: { startToEndOf: n, topToTopOf: n } },
  });
  s.addChild(f);
  return f;
}
function independent(s: Scene, hit: () => void) {
  const control = new Button({
    name: "text-control",
    text: "Tap",
    fontName: "Roboto",
    localize: false,
    size: { width: 80, height: 40 },
    position: { x: 320, y: 60 },
    isUserInteractionEnabled: true,
  });
  control.onTapDown(hit);
  s.addChild(control);
}
const fixture = (
  id: string,
  title: string,
  notes: string,
  create: LayoutFixture["create"],
  rejected = false,
): LayoutFixture => ({
  id,
  title,
  notes,
  create,
  state: rejected ? "Unsupported" : "Baseline",
});

export const textLineMeasurementFixtures: LayoutFixture[] = [
  fixture(
    "textline-automatic-and-fixed-width",
    "Automatic advances and explicit bounds",
    "Rows: automatic AV with trailing spaces; explicit 30 and 180 (same glyphs, no clipping); automatic empty; explicit zero with visible glyphs; literal tags; Unicode. Blue squares follow layout extents, including spaces. Green guides are authored explicit widths; zero bounds have no hit padding.",
    (hit) => {
      const s = scene("advance-widths");
      for (const [i, value, width] of [
        [0, "AV   ", undefined],
        [1, "AV   ", 30],
        [2, "AV   ", 180],
        [3, "", undefined],
        [4, "Visible at zero", 0],
        [5, "<b></b>", undefined],
        [6, "é Ω 😀 e\u0301", undefined],
      ] as const) {
        const n = text(s, `advance-${i}`, value, 130 + i * 80, width);
        n.onTapDown(hit);
        follower(s, n, `advance-follow-${i}`);
      }
      return {
        scenes: [s],
        guides: [
          { x: 50, y: 198, width: 30, height: 24 },
          { x: 50, y: 278, width: 180, height: 24 },
        ],
      };
    },
  ),
  fixture(
    "textline-horizontal-relationships",
    "Horizontal TextLine relationships and anchors",
    "Four rows: start/start, start/end, end/start, end/end. Gray targets are centered at x=200 with width 80. Text has nondefault anchors under a translated parent scaled 0.5 and own scale 2. Each blue follower uses the same relationship to the text. Constraints and glyph starts must match the independent real-font checks.",
    () => {
      const s = scene("text-edges"),
        p = panel("edge-parent", 30, 20, 0.5);
      s.addChild(p);
      for (const [i, key] of (
        [
          "startToStartOf",
          "startToEndOf",
          "endToStartOf",
          "endToEndOf",
        ] as const
      ).entries()) {
        const target = new Shape({
          name: `edge-target-${i}`,
          zPosition: -1,
          rect: { width: 80, height: 12 },
          position: { x: 200, y: 140 + i * 150 },
          fillColor: WebColors.LightGray,
        });
        s.addChild(target);
        const n = text(p, `edge-text-${i}`, "AV ", (140 + i * 150 - 20) / 0.5);
        n.scale = 2;
        n.anchorPoint.x = i / 3;
        n.layout = {
          marginStart: 8,
          marginEnd: 12,
          constraints: { [key]: target },
        };
        const f = follower(s, n, `edge-follower-${i}`);
        f.layout.constraints = { [key]: n, topToBottomOf: n };
        f.layout.marginTop = 8;
        f.layout.marginStart = 0;
      }
      return {
        scenes: [s],
        guides: [0, 1, 2, 3].map((i) => ({
          x: 160,
          y: 134 + i * 150,
          width: 80,
          height: 12,
        })),
      };
    },
  ),
  fixture(
    "textline-reactive-width",
    "Reactive automatic and explicit width",
    "Edit text, localized font size, locale, interpolation, and authored mode without toggling initialization. Empty locale/interpolation produce zero width; literal tags remain text. Equal measured-width writes select fixed mode. Parent scaling changes rendered extent without changing intrinsic advance.",
    (hit, game) => {
      const s = scene("reactive-text"),
        p = panel("advance-parent", 20, 20, 1);
      s.addChild(p);
      const n = text(p, "advance-text", "LINE", 160);
      n.localize = true;
      n.interpolation = { value: "AV  café" };
      n.onTapDown(hit);
      follower(s, n);
      independent(s, hit);
      return {
        scenes: [s],
        actions: [
          {
            label: "Use Spanish",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.locale = "es";
            },
          },
          {
            label: "Use empty locale",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.locale = "fr";
            },
          },
          {
            label: "Use empty interpolation",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.locale = "en";
              n.interpolation = { value: "" };
            },
          },
          {
            label: "Restore text",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.locale = "en";
              n.interpolation = { value: "AV  café" };
              n.localize = true;
              n.text = "LINE";
            },
          },
          {
            label: "Fix current measured width",
            run: () => {
              // eslint-disable-next-line no-self-assign
              n.size.width = n.size.width;
            },
          },
          {
            label: "Change interpolation",
            run: () => {
              n.interpolation = { value: "Longer  automatic text" };
            },
          },
          {
            label: "Restore automatic width",
            run: () => {
              n.width = undefined;
            },
          },
          {
            label: "Use large font",
            run: () => {
              n.fontSize = 36;
            },
          },
          {
            label: "Scale parent",
            run: () => {
              p.scale = 0.75;
            },
          },
          {
            label: "Use fallback locale",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.fallbackLocale = "en";
              game.i18n.locale = "zz";
              n.localize = true;
              n.text = "LINE";
            },
          },
          {
            label: "Change fallback locale",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.fallbackLocale = "es";
            },
          },
          {
            label: "Use literal tags",
            run: () => {
              n.localize = false;
              n.text = "<b></b>";
            },
          },
        ],
      };
    },
  ),
  fixture(
    "textline-pending-font",
    "Current font readiness and independent control",
    "Start ready; switch to a held real deferred font. Automatic text/follower disappear from pixels and hits; explicit-width text waits for pixels but its blue follower stays. Tap remains usable. Release the font to measure current text; return to English clears localized overrides. No authored visibility changes.",
    (hit, game) => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const load = game.fontManager.prepareDeferredFont.bind(game.fontManager);
      game.fontManager.prepareDeferredFont = async (font) => {
        font.status = "Loading";
        await gate;
        await load(font);
      };
      const s = scene("pending-text");
      const n = text(s, "advance-text", "LINE", 180);
      n.localize = true;
      n.interpolation = { value: "Initially  ready" };
      n.onTapDown(hit);
      follower(s, n);
      const fixed = text(s, "fixed-text", "LINE", 320, 120);
      fixed.localize = true;
      fixed.interpolation = { value: "Fixed  bounds" };
      fixed.onTapDown(hit);
      const fixedFollower = follower(s, fixed, "fixed-follower");
      // This control consumes only the known horizontal extent while fonts wait.
      fixedFollower.layout.constraints = { startToEndOf: fixed };
      fixedFollower.position.y = 316;
      independent(s, hit);
      return {
        scenes: [s],
        guides: [{ x: 178, y: 308, width: 16, height: 16 }],
        actions: [
          {
            label: "Use held font",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.locale = "de";
            },
          },
          { label: "Release text font", run: release },
          {
            label: "Return to English",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.locale = "en";
            },
          },
        ],
      };
    },
  ),
  fixture(
    "textline-scaled-unicode",
    "Canvas scale, Unicode and preserved vertical placement",
    "Scene scale 0.8, translated parent scale 1.25, text scale 1.5. Intrinsic advances exclude all those transforms and DPR. Accents, combining marks and supplementary Unicode follow Canvas.drawText's current glyph path, without paragraph shaping. Anchors 0, 0.5, 1 share the authored left edge x=80; Y remains the existing font-size baseline calculation.",
    () => {
      const s = scene("scaled-text");

      const p = panel("scale-parent", 25, 30, 1.25);
      s.addChild(p);
      for (const [i, value] of [
        "AV   ",
        "é Ω 😀",
        "e\u0301 <b></b>",
      ].entries()) {
        const n = text(p, `scaled-text-${i}`, value, 100 + i * 160);
        n.scale = 1.5;
        n.anchorPoint.x = i / 2;
        n.layout = {
          marginStart: 80,
          constraints: { startToStartOf: s },
        };
        follower(s, n, `scaled-follower-${i}`);
      }
      return { scenes: [s], rootTransform: { x: 0, y: 0, scale: 0.8 } };
    },
  ),
  fixture(
    "textline-copy-and-replay",
    "Automatic intent survives copying and replay",
    "The rows show automatic width, an independent automatic copy, and a fixed width of 120. Edit the original and copy independently, switch width modes, then replay. Automatic construction options omit the measured width. Replay geometry and glyph pixels match the live scene.",
    (hit, game) => {
      game.eventStore.record();
      game.eventStore.clearEvents();
      const live = scene("text-live");
      game.addScene(live);
      const n = text(live, "reuse-text", "Original  AV", 150);
      n.onTapDown(hit);
      const clone = n.duplicate("reuse-copy");
      clone.position.y = 300;
      clone.text = "Independent  copy";
      live.addChild(clone);
      const fixed = text(live, "reuse-fixed", "Fixed  bounds", 450, 120);
      follower(live, n, "reuse-follow-original");
      follower(live, clone, "reuse-follow-copy");
      follower(live, fixed, "reuse-follow-fixed");
      let previous: Scene | undefined;
      const content: FixtureContent = {
        scenes: [live],
        actions: [
          {
            label: "Edit original text",
            run: () => {
              n.text = "Changed  original";
            },
          },
          {
            label: "Edit copy font",
            run: () => {
              clone.fontSize = 32;
            },
          },
          {
            label: "Fix equal measured width",
            run: () => {
              n.size = { width: n.size.width, height: n.size.height };
              n.text = "W";
            },
          },
          {
            label: "Remeasure original",
            run: () => {
              n.width = undefined;
            },
          },
          {
            label: "Make fixed automatic",
            run: () => {
              fixed.width = undefined;
            },
          },
          {
            label: "Replay TextLines",
            run: () => {
              const recorded = JSON.parse(
                JSON.stringify(game.eventStore.getEvents()),
              );
              const ids = new Set(
                recorded
                  .filter((e: { type: string }) => e.type === "NodeNew")
                  .map((e: { target: string }) => e.target),
              );
              const events = recorded.filter(
                (e: { type: string; uuid?: string }) =>
                  e.type === "NodeNew" ||
                  ([
                    "NodeAddChild",
                    "NodeRemoveChild",
                    "NodePropertyChange",
                  ].includes(e.type) &&
                    ids.has(e.uuid)),
              );
              game.eventStore.mode = EventStoreMode.Replay;
              if (previous) {
                game.removeScene(previous);
                previous.dispose();
              }
              game.materializedNodes.length = 0;
              game.eventMaterializer.materialize(events);
              previous = game.scenes[game.scenes.length - 1];
              previous.name = "text-replay";
              game.eventStore.mode = EventStoreMode.Disabled;
              game.presentScene(previous);
            },
          },
          {
            label: "Show live TextLines",
            run: () => {
              game.eventStore.record();
              game.presentScene(live);
            },
          },
        ],
      };
      game.removeScene(live);
      return content;
    },
  ),
  fixture(
    "textline-pointer-bounds",
    "Automatic pointer bounds with translated scaled parents",
    "Text anchor is centered under a translated parent scaled 1.25, with own scale 0.8. Its positive automatic advance receives hits; outside, zero, empty, and pending bounds do not. Explicit bounds do not clip glyphs. Blue follower is independently tappable.",
    (hit) => {
      const s = scene("text-pointer"),
        p = panel("hit-parent", 50, 50, 1.25);
      s.addChild(p);
      const n = text(p, "hit-text", "AV   ", 160);
      n.position.x = 120;
      n.scale = 0.8;
      n.anchorPoint.x = 0.5;
      n.onTapDown(hit);
      const f = follower(s, n);
      f.isUserInteractionEnabled = true;
      f.onTapDown(hit);
      return {
        scenes: [s],
        actions: [
          {
            label: "Set zero bounds",
            run: () => {
              n.width = 0;
            },
          },
          {
            label: "Set empty automatic",
            run: () => {
              n.width = undefined;
              n.text = "";
            },
          },
          {
            label: "Restore pointer text",
            run: () => {
              n.width = undefined;
              n.text = "AV   ";
            },
          },
        ],
      };
    },
  ),
  ...["body", "ancestor"].map((role) =>
    fixture(
      `textline-physics-${role}`,
      role === "body"
        ? "Automatic TextLine with a physics body"
        : "Automatic TextLine above a physics body",
      role === "body"
        ? "A TextLine with a physics body omits its width. The plugin rejects automatic sizing even with simulation disabled."
        : "A TextLine omits its width and has a child with a physics body. The plugin rejects automatic sizing on the ancestor.",
      () => {
        const physics = new Physics({ gravity: { dx: 0, dy: 0 } });
        (physics as Physics & { disabled?: boolean }).disabled = true;
        const s = scene("text-physics");
        const n = text(s, "automatic-physics-text", "Automatic", 180);
        const bodyNode = role === "body" ? n : panel("text-physics-child");
        if (bodyNode !== n) n.addChild(bodyNode);
        bodyNode.physicsBody = new PhysicsBody({
          rect: { width: 80, height: 24 },
        });
        return { scenes: [s], plugins: [physics] };
      },
      true,
    ),
  ),
  fixture(
    "textline-invalid-width",
    "Invalid explicit TextLine width",
    "A newly authored nonfinite explicit width is an error. Automatic mode is selected by omitted width or runtime width=undefined; no legacy recording normalization is supported.",
    () => {
      const s = scene("invalid-text-width");
      text(s, "invalid-text", "Invalid", 180, NaN);
      return { scenes: [s] };
    },
    true,
  ),
  fixture(
    "textline-font-load-error",
    "TextLine font load failure",
    "A genuine failed font request reports a useful error, never a zero automatic width or indefinite loading.",
    (_hit, game) => {
      game.fontManager.fonts["Deferred Roboto"].url =
        "assets/layout-gallery/fonts/intentionally-missing.ttf";
      const s = scene("text-font-error"),
        n = text(s, "failed-text", "Font failure", 180);
      n.fontName = "Deferred Roboto";
      return { scenes: [s] };
    },
    true,
  ),
];
