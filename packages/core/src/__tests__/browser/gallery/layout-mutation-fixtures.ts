// Interactive Label scenes for live layout edits, locale-dependent fonts, and replay.
// They expose both the live and recorded geometry after each edit.
import { Button } from "@m2c2kit/addons";
import {
  EventStoreMode,
  Game,
  Label,
  Scene,
  Shape,
  Sprite,
  WebColors,
} from "@m2c2kit/core";
import type { FixtureContent, LayoutFixture } from "./layout-gallery";

export const layoutMutationTranslation = {
  configuration: { baseLocale: "en" },
  en: { BODY: "{{value}}" },
  es: {
    BODY: "Este párrafo traducido conserva el tamaño de letra y cambia de altura con los márgenes. ".repeat(
      2,
    ),
  },
  fr: { BODY: "<b><i></i></b>" },
  de: {
    BODY: {
      text: "This translated paragraph waits for its real deferred font. ".repeat(
        3,
      ),
      overrideFontName: "Deferred Roboto",
    },
  },
};

const paragraph =
  "Layout edits preserve authored text, rewrap the paragraph, and move its blue image follower. ".repeat(
    2,
  );
export const layoutMutationFixtures: LayoutFixture[] = [
  {
    id: "replay-layout-edits",
    title: "Reactive layout edits and recorded replay",
    state: "Baseline",
    notes:
      "Edit nested margins, replace the layout, bias a fixed badge, change a target, change wrapping mode, and scale the parent. Locale and interpolation actions include empty/formatted-empty text. Replay edits reconstructs the final authored state through the public event store/materializer; blue image and text must match the live layout. Show live before further edits. Green badge guide shows initial geometry.",
    create: (hit, game) => {
      game.eventStore.record();
      game.eventStore.clearEvents();
      const live = new Scene({
        name: "reactive-live",
        backgroundColor: WebColors.White,
      });
      game.addScene(live);
      const left = new Shape({
        name: "left-edge",
        rect: { width: 40, height: 40 },
        position: { x: 20, y: 160 },
        fillColor: WebColors.LightGray,
      });
      const right = new Shape({
        name: "right-edge",
        rect: { width: 40, height: 40 },
        position: { x: 380, y: 160 },
        fillColor: WebColors.LightGray,
      });
      const nearer = new Shape({
        name: "nearer-edge",
        rect: { width: 40, height: 40 },
        position: { x: 300, y: 220 },
        fillColor: WebColors.LightGray,
      });
      const panel = new Shape({
        name: "text-parent",
        rect: { width: 0, height: 0 },
      });
      const label = new Label({
        name: "reactive-body",
        text: "BODY",
        interpolation: { value: paragraph },
        fontName: "Roboto",
        fontSize: 20,
        anchorPoint: { x: 0, y: 0 },
        isUserInteractionEnabled: true,
        layout: {
          width: 0,
          marginStart: 20,
          marginEnd: 20,
          marginTop: 140,
          constraints: {
            startToEndOf: left,
            endToStartOf: right,
            topToTopOf: live,
          },
        },
      });
      label.onTapDown(hit);
      panel.addChild(label);
      const image = new Sprite({
        name: "reactive-image",
        imageName: "reference",
        position: { x: 200, y: 0 },
        layout: { marginTop: 12, constraints: { topToBottomOf: label } },
      });
      const badge = new Shape({
        name: "bias-badge",
        rect: { width: 40, height: 20 },
        fillColor: WebColors.RoyalBlue,
        layout: {
          marginStart: 20,
          marginEnd: 20,
          marginTop: 60,
          constraints: {
            startToStartOf: live,
            endToEndOf: live,
            topToTopOf: live,
            horizontalBias: 0.5,
          },
        },
      });
      for (const n of [left, right, nearer, panel, image, badge])
        live.addChild(n);
      let previous: Scene | undefined;
      const content: FixtureContent = {
        scenes: [live],
        guides: [{ x: 180, y: 60, width: 40, height: 20 }],
        actions: [
          {
            label: "Set nested margins to 40",
            run: () => {
              label.layout.marginStart = 40;
              label.layout.marginEnd = 40;
            },
          },
          {
            label: "Replace layout with margins 30",
            run: () => {
              label.layout = {
                ...label.layout,
                marginStart: 30,
                marginEnd: 30,
              };
            },
          },
          {
            label: "Set badge bias to zero",
            run: () => {
              if (!badge.layout.constraints) throw new Error("Missing constraints");
              badge.layout.constraints.horizontalBias = 0;
            },
          },
          {
            label: "Use nearer target by name",
            run: () => {
            if (!label.layout.constraints) throw new Error("Missing constraints");              
            label.layout.constraints.endToStartOf = nearer.name;
            },
          },
          {
            label: "Use maximum wrapping 180",
            run: () => {
              delete label.layout.width;
              label.preferredMaxLayoutWidth = 180;
            },
          },
          {
            label: "Scale parent to 0.75",
            run: () => {
              panel.scale = 0.75;
            },
          },
          {
            label: "Use Spanish locale",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.locale = "es";
            },
          },
          {
            label: "Use formatting-only locale",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.switchToLocale("fr");
            },
          },
          {
            label: "Use empty interpolation",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.locale = "en";
              label.interpolation = { value: "" };
            },
          },
          {
            label: "Restore interpolated text",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");              
              game.i18n.locale = "en";
              label.interpolation = { value: paragraph };
            },
          },
          {
            label: "Use literal text",
            run: () => {
              label.localize = false;
              label.text =
                "Literal text also reflows and replays at the same font size.";
            },
          },
          {
            label: "Replay edits",
            run: () => {
              const recorded = JSON.parse(
                JSON.stringify(game.eventStore.getEvents()),
              );
              // The gallery's pre-existing free-node scene also initializes
              // after recording begins. Only replay nodes constructed here.
              const ids = new Set(
                recorded
                  .filter((e: { type: string }) => e.type === "NodeNew")
                  .map((e: { target: string }) => e.target),
              );
              const events = recorded.filter(
                (e: { type: string; uuid?: string }) =>
                  e.type === "NodeNew" ||
                  e.type === "I18nLocaleChange" ||
                  ([
                    "NodeAddChild",
                    "NodeRemoveChild",
                    "NodePropertyChange",
                  ].includes(e.type) &&
                    ids.has(e.uuid)),
              );
              game.eventStore.mode = EventStoreMode.Replay;
              if (!game.i18n) throw new Error("Missing i18n");              
              game.i18n.locale = "en";
              if (previous) {
                game.removeScene(previous);
                previous.dispose();
              }
              game.materializedNodes.length = 0;
              game.eventMaterializer.materialize(events);
              previous = game.scenes[game.scenes.length - 1];
              previous.name = "reactive-replay";
              game.eventStore.mode = EventStoreMode.Disabled;
              game.presentScene(previous);
            },
          },
          {
            label: "Show live",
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
  },
  {
    id: "resource-locale-font-replay",
    title: "Locale edits and replay wait for current font",
    state: "Baseline",
    notes:
      "Switch locale to the held real font: paragraph and blue image lose pixels/hits while independent Tap stays usable. Replay held locale repeats the pending transition through the event materializer. Release font resolves current geometry; English restores the original paragraph. No visibility or size is authored during these transitions.",
    create: (hit, game: Game) => {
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
      game.eventStore.record();
      game.eventStore.clearEvents();
      const s = new Scene({
        name: "locale-readiness",
        backgroundColor: WebColors.White,
      });
      const label = new Label({
        name: "locale-body",
        text: "BODY",
        interpolation: { value: paragraph },
        fontName: "Roboto",
        fontSize: 20,
        isUserInteractionEnabled: true,
        layout: {
          width: 0,
          marginStart: 60,
          marginEnd: 60,
          marginTop: 140,
          constraints: { startToStartOf: s, endToEndOf: s, topToTopOf: s },
        },
      });
      label.onTapDown(hit);
      const image = new Sprite({
        name: "locale-image",
        imageName: "reference",
        position: { x: 200, y: 0 },
        layout: { marginTop: 12, constraints: { topToBottomOf: label } },
      });
      const button = new Button({
        name: "locale-control",
        text: "Tap",
        fontName: "Roboto",
        localize: false,
        size: { width: 80, height: 40 },
        position: { x: 320, y: 60 },
        isUserInteractionEnabled: true,
      });
      button.onTapDown(hit);
      for (const n of [label, image, button]) s.addChild(n);
      return {
        scenes: [s],
        actions: [
          {
            label: "Use held locale",
            run: () => {
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.locale = "de";
            },
          },
          {
            label: "Replay held locale",
            run: () => {
              const event = game.eventStore
                .getEvents()
                .find((e) => e.type === "I18nLocaleChange");
              if (!event) throw new Error("Use held locale first");
              game.eventStore.mode = EventStoreMode.Replay;
              if (!game.i18n) throw new Error("Missing i18n");
              game.i18n.locale = "en";
              game.eventMaterializer.materialize([event]);
              game.eventStore.mode = EventStoreMode.Record;
            },
          },
          { label: "Release locale font", run: release },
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
  },
];
