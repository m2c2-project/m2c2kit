// Catalogue of interactive browser fixtures for core layout.
// Each fixture pairs its scene with a description and, where applicable, independent expected guides.
import {
  Constraints,
  EventStoreMode,
  Game,
  Label,
  M2Node,
  Plugin,
  Scene,
  Shape,
  Sprite,
  WebColors,
} from "@m2c2kit/core";
import {
  Button,
  CountdownScene,
  CountdownTimer,
  Grid,
  Instructions,
} from "@m2c2kit/addons";

import { eligibilityAndReadinessFixtures } from "./eligibility-and-readiness-fixtures";
import { guidelineFixtures } from "./guideline-fixtures";
import { barrierFixtures } from "./barrier-fixtures";
import { labelBaselineFixtures } from "./label-baseline-fixtures";
import { labelWrappingFixtures } from "./label-wrapping-fixtures";
import {
  layoutMutationFixtures,
  layoutMutationTranslation,
} from "./layout-mutation-fixtures";

import {
  textLineMeasurementFixtures,
  textLineTranslation,
} from "./textline-measurement-fixtures";

export const logicalSize = { width: 400, height: 800 };
export interface Guide {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface FixtureContent {
  scenes: Scene[];
  plugins?: Plugin[];
  guides?: Guide[];
  guidesForScene?: (index: number) => Guide[];
  actions?: { label: string; run: () => void }[];
  rootTransform?: { x: number; y: number; scale: number };
}
export interface LayoutFixture {
  id: string;
  title: string;
  state: "Baseline" | "Unsupported";
  notes: string;
  create: (onHit: () => void, game: Game) => FixtureContent;
}

// These are authored, hand-calculated scene-coordinate rectangles. Never derive
// guides from absolutePosition, a production bounds helper, or measured output.
const rect = (name: string, x: number, y: number, width = 20, height = 10) =>
  new Shape({
    name,
    position: { x, y },
    rect: { width, height },
    fillColor: WebColors.RoyalBlue,
  });
const scene = () =>
  new Scene({ name: "layout-fixture", backgroundColor: WebColors.White });
const target = () =>
  new Shape({
    name: "target",
    position: { x: 100, y: 200 },
    rect: { width: 80, height: 40 },
    fillColor: WebColors.LightGray,
  });
const edgeCases: [
  string,
  keyof Constraints & string,
  string,
  number,
  number,
][] = [
  ["edge-top-to-top", "topToTopOf", "Top to top", 100, 185],
  ["edge-top-to-bottom", "topToBottomOf", "Top to bottom", 100, 225],
  ["edge-bottom-to-top", "bottomToTopOf", "Bottom to top", 100, 175],
  ["edge-bottom-to-bottom", "bottomToBottomOf", "Bottom to bottom", 100, 215],
  ["edge-start-to-start", "startToStartOf", "Start to start", 70, 200],
  ["edge-start-to-end", "startToEndOf", "Start to end", 150, 200],
  ["edge-end-to-start", "endToStartOf", "End to start", 50, 200],
  ["edge-end-to-end", "endToEndOf", "End to end", 130, 200],
];
export const layoutFixtures: LayoutFixture[] = edgeCases.map(
  ([id, key, title, x, y]) => ({
    id,
    title,
    state: "Baseline",
    notes: `The blue rectangle uses ${key} to align with the gray target. It is centered on the other axis. The green rectangle shows the independently calculated bounds.`,
    create: () => {
      const s = scene();
      const t = target();
      const f = rect("focal", 0, 0);
      const constraints: Constraints =
        key.startsWith("top") || key.startsWith("bottom")
          ? { startToStartOf: t, endToEndOf: t, [key]: t }
          : { topToTopOf: t, bottomToBottomOf: t, [key]: t };
      f.layout = { constraints };
      s.addChild(t);
      s.addChild(f);
      return {
        scenes: [s],
        guides: [{ x: x - 10, y: y - 5, width: 20, height: 10 }],
      };
    },
  }),
);

function add(fixture: LayoutFixture) {
  layoutFixtures.push(fixture);
}
function simple(
  id: string,
  title: string,
  state: LayoutFixture["state"],
  notes: string,
  build: (s: Scene) => Omit<FixtureContent, "scenes">,
) {
  add({
    id,
    title,
    state,
    notes,
    create: () => {
      const s = scene();
      return { scenes: [s], ...build(s) };
    },
  });
}

for (const [id, margin] of [
  ["positive-edge-margins", 12],
  ["negative-edge-margins", -12],
] as const) {
  simple(
    id,
    `${margin > 0 ? "Positive" : "Negative"} margins, all four edges`,
    "Baseline",
    "Four blue nodes follow the gray target's top, bottom, start, and end with signed margins. Green rectangles are independent expected bounds.",
    (s) => {
      const t = target();
      s.addChild(t);
      const keys = [
        "topToTopOf",
        "bottomToBottomOf",
        "startToStartOf",
        "endToEndOf",
      ];
      keys.forEach((key) => {
        const f = rect(key, 0, 0);
        f.layout = {
          marginTop: margin,
          marginBottom: margin,
          marginStart: margin,
          marginEnd: margin,
          constraints:
            key.startsWith("top") || key.startsWith("bottom")
              ? { startToStartOf: t, endToEndOf: t, [key]: t }
              : { topToTopOf: t, bottomToBottomOf: t, [key]: t },
        };
        s.addChild(f);
      });
      return {
        guides: [
          { x: 90, y: 180 + margin, width: 20, height: 10 },
          { x: 90, y: 210 - margin, width: 20, height: 10 },
          { x: 60 + margin, y: 195, width: 20, height: 10 },
          { x: 120 - margin, y: 195, width: 20, height: 10 },
        ],
      };
    },
  );
}
simple(
  "opposing-edge-bias",
  "Opposing-edge bias 0 / 0.5 / 1",
  "Baseline",
  "Rows use horizontal bias 0, 0.5, and 1 between the scene edges, with 20-unit start/end margins.",
  (s) => {
    [0, 0.5, 1].forEach((bias, i) => {
      const f = rect(`bias-${bias}`, 0, 0, 40, 20);
      f.layout = {
        marginStart: 20,
        marginEnd: 20,
        marginTop: 100 + 80 * i,
        constraints: {
          startToStartOf: s,
          endToEndOf: s,
          topToTopOf: s,
          horizontalBias: bias,
        },
      };
      s.addChild(f);
    });
    return {
      guides: [20, 180, 340].map((x, i) => ({
        x,
        y: 100 + 80 * i,
        width: 40,
        height: 20,
      })),
    };
  },
);
simple(
  "translated-scaled-scene",
  "Translated, uniformly scaled root",
  "Baseline",
  "Root position (10, 15), scale = viewport root scale × 1.25. The scene origin is (12.5, 18.75) before viewport scaling. Target and focal use equal inherited scale. Resize/reset to compare.",
  (s) => {
    const t = target();
    const f = rect("focal", 0, 0);
    f.layout = { constraints: { startToEndOf: t, topToBottomOf: t } };
    s.addChild(t);
    s.addChild(f);
    return {
      rootTransform: { x: 10, y: 15, scale: 1.25 },
      guides: [{ x: 187.5, y: 293.75, width: 25, height: 12.5 }],
    };
  },
);
simple(
  "corner-anchors",
  "Noncentral target and focal anchors",
  "Baseline",
  "Target anchor (0, 0), focal anchor (0, 0). Target starts at (110, 200); focal should start there too. Both actual bounds must coincide with the green guide.",
  (s) => {
    const t = rect("target", 110, 200, 80, 40);
    t.anchorPoint = { x: 0, y: 0 };
    t.fillColor = WebColors.LightGray;
    const f = rect("focal", 0, 0);
    f.anchorPoint = { x: 0, y: 0 };
    f.layout = { constraints: { startToStartOf: t, topToTopOf: t } };
    s.addChild(t);
    s.addChild(f);
    return { guides: [{ x: 110, y: 200, width: 20, height: 10 }] };
  },
);
simple(
  "independently-scaled-nodes",
  "Independent target/focal scales",
  "Baseline",
  "The target and follower are both 20 × 20 before scaling. The target's scale 3 places its right and bottom edges at (130, 230). The follower's scale 2 places its anchor at (150, 250) when its left and top align with those edges.",
  (s) => {
    const t = rect("target", 100, 200, 20, 20);
    t.scale = 3;
    t.fillColor = WebColors.LightGray;
    const f = rect("focal", 0, 0, 20, 20);
    f.scale = 2;
    f.layout = { constraints: { startToEndOf: t, topToBottomOf: t } };
    s.addChild(t);
    s.addChild(f);
    return { guides: [{ x: 130, y: 230, width: 40, height: 40 }] };
  },
);
for (const axis of ["x", "y"] as const) {
  simple(
    axis === "x"
      ? "unconstrained-x-follows-parent"
      : "unconstrained-y-follows-parent",
    `Missing ${axis.toUpperCase()} constraint`,
    "Baseline",
    "Authored position (70, 90); unconstrained axis should retain ordinary parent-relative positioning. Move root to verify the missing axis follows it after frame one.",
    (s) => {
      const f = rect("focal", 70, 90, 20, 20);
      f.layout = {
        constraints: axis === "x" ? { topToTopOf: s } : { startToStartOf: s },
      };
      s.addChild(f);
      return {
        guides: [
          {
            x: axis === "x" ? 60 : 0,
            y: axis === "y" ? 80 : 0,
            width: 20,
            height: 20,
          },
        ],
        actions: [
          {
            label: "Move root +40 on missing axis (guides show initial frame)",
            run: () => {
              s.position[axis] += 40;
            },
          },
        ],
      };
    },
  );
}
simple(
  "empty-constraints",
  "Empty constraints",
  "Baseline",
  "Constraints {} should behave like ordinary positioning at (70, 90), on both axes.",
  (s) => {
    const f = rect("focal", 70, 90, 20, 20);
    f.layout = { constraints: {} };
    s.addChild(f);
    return { guides: [{ x: 60, y: 80, width: 20, height: 20 }] };
  },
);
simple(
  "fixed-size-overflow-bias",
  "Crossed bias candidates / fixed-size overflow",
  "Baseline",
  "The 600-unit rectangles overflow the 400-unit scene. Biases 0, 0.5, and 1 place their left edges at 0, −100, and −200. Black anchor markers make the position visible even where the rectangles are clipped.",
  (s) => {
    [0, 0.5, 1].forEach((bias, i) => {
      const f = rect(`bias-${bias}`, 0, 0, 600, 20);
      f.layout = {
        marginTop: 100 + 80 * i,
        constraints: {
          startToStartOf: s,
          endToEndOf: s,
          topToTopOf: s,
          horizontalBias: bias,
        },
      };
      const marker = rect("anchor-marker", 0, 0, 4, 20);
      marker.fillColor = WebColors.Black;
      f.addChild(marker);
      s.addChild(f);
    });
    return {
      guides: [0, -100, -200].reduce<Guide[]>(
        (all, x, i) =>
          all.concat([
            { x, y: 100 + 80 * i, width: 600, height: 20 },
            { x: x + 299, y: 94 + 80 * i, width: 2, height: 32 },
          ]),
        [],
      ),
    };
  },
);

simple(
  "nested-anchors-with-moving-parent",
  "Asymmetric anchors and moving/scaled parent",
  "Baseline",
  "Parent (60,140), scale 1.5; target (60,80), scale 2, anchor (.25,.75); focal scale .5, anchor (.8,.2), start/top margins 7/13. Initial blue bounds (340.5,309.5), 15 × 7.5. Action moves parent to (40,170), scale .75: bounds (180.25,254.75), 7.5 × 3.75. Guides show initial inputs.",
  (s) => {
    const parent = rect("parent", 60, 140, 120, 80);
    parent.fillColor = WebColors.LightGray;
    parent.scale = 1.5;
    const t = rect("target", 60, 80, 80, 40);
    t.fillColor = WebColors.LightGray;
    t.anchorPoint = { x: 0.25, y: 0.75 };
    t.scale = 2;
    const f = rect("focal", 0, 0, 20, 10);
    f.scale = 0.5;
    f.anchorPoint = { x: 0.8, y: 0.2 };
    f.layout = {
      marginStart: 7,
      marginTop: 13,
      constraints: { startToEndOf: t, topToBottomOf: t },
    };
    s.addChild(parent);
    parent.addChild(t);
    parent.addChild(f);
    return {
      guides: [{ x: 340.5, y: 309.5, width: 15, height: 7.5 }],
      actions: [
        {
          label: "Move and scale parent (guides show initial inputs)",
          run: () => {
            parent.position = { x: 40, y: 170 };
            parent.scale = 0.75;
          },
        },
      ],
    };
  },
);
simple(
  "invalid-target-scale",
  "Invalid participating scale",
  "Unsupported",
  "Target scale -1 is unsupported for constraints. Error identifies focal/key/target and invalid scale; unrelated unconstrained negative scales remain allowed.",
  (s) => {
    const t = target();
    t.scale = -1;
    const f = rect("focal", 0, 0);
    f.layout = { constraints: { startToEndOf: t } };
    s.addChild(t);
    s.addChild(f);
    return {};
  },
);
// Build these in traversal order to exercise the layout task graph.
const dependencyCases = [
  [
    "dependency-chain",
    "Constraint dependency chain",
    "Baseline",
    "B follows A and C follows B. The two blue rectangles should match the green guides on the first frame.",
  ],
  [
    "dependency-diamond",
    "Constraint dependency diamond",
    "Baseline",
    "B and C both follow A. D is added first, then uses B for its horizontal position and C for its vertical position.",
  ],
  [
    "shared-target-on-both-axes",
    "Shared target on both axes",
    "Baseline",
    "B follows the right and bottom edges of A. Each axis independently reads the same target's bounds.",
  ],
  [
    "self-dependency-cycle",
    "Self-dependency cycle",
    "Unsupported",
    "A follows itself. The diagnostic identifies the self-cycle and no geometry is published.",
  ],
  [
    "two-node-dependency-cycle",
    "Two-node dependency cycle",
    "Unsupported",
    "A and B follow each other on the same axes. The diagnostic identifies both nodes in a closed cycle.",
  ],
  [
    "disconnected-dependency-cycle",
    "Disconnected dependency cycle",
    "Unsupported",
    "A and B follow each other. C is independent. The cycle diagnostic names A and B and the failed layout pass publishes no geometry.",
  ],
  [
    "dependency-cycle-with-followers",
    "Cycle with a dependent and a child",
    "Unsupported",
    "A and B follow each other. C follows A, and A has a child. The diagnostic names the cycle itself, while none of the affected geometry is published.",
  ],
  [
    "independent-axis-dependencies",
    "Independent X and Y dependencies",
    "Baseline",
    "A reads B's X position, and B reads A's Y position. The first frame resolves A at (70, 50) and B at (50, 70) because the two axes are independent.",
  ],
] as const;
for (const [id, title, state, notes] of dependencyCases) {
  simple(id, title, state, notes, (s) => {
    const a = rect("A", 80, 180, 20, 20);
    a.fillColor = WebColors.LightGray;
    const b = rect("B", 0, 0, 20, 20);
    const c = rect("C", 0, 0, 20, 20);
    const follows = (f: M2Node, t: M2Node) => {
      f.layout = { constraints: { startToEndOf: t, topToBottomOf: t } };
    };
    follows(b, a);
    if (id === "dependency-chain") follows(c, b);
    if (id === "dependency-diamond") {
      c.layout = { constraints: { startToEndOf: a, topToTopOf: a } };
      const d = rect("D", 0, 0, 20, 20);
      d.layout = { constraints: { startToEndOf: b, topToBottomOf: c } };
      s.addChild(d);
    }
    if (id === "self-dependency-cycle") follows(a, a);
    if (
      [
        "two-node-dependency-cycle",
        "disconnected-dependency-cycle",
        "dependency-cycle-with-followers",
      ].includes(id)
    )
      follows(a, b);
    if (id === "dependency-cycle-with-followers") {
      follows(c, a);
      a.addChild(rect("cyclic-child", 30, 30));
    }
    if (id === "independent-axis-dependencies") {
      a.layout = {
        marginTop: 40,
        constraints: { startToEndOf: b, topToTopOf: s },
      };
      b.layout = {
        marginStart: 40,
        constraints: { startToStartOf: s, topToBottomOf: a },
      };
    }
    s.addChild(a);
    s.addChild(b);
    if (
      [
        "dependency-chain",
        "dependency-diamond",
        "disconnected-dependency-cycle",
        "dependency-cycle-with-followers",
      ].includes(id)
    ) {
      if (id === "disconnected-dependency-cycle")
        c.position = { x: 200, y: 300 };
      s.addChild(c);
    }
    return id === "independent-axis-dependencies"
      ? {
          guides: [
            { x: 60, y: 40, width: 20, height: 20 },
            { x: 40, y: 60, width: 20, height: 20 },
          ],
        }
      : id === "dependency-chain"
        ? {
            guides: [
              { x: 90, y: 190, width: 20, height: 20 },
              { x: 110, y: 210, width: 20, height: 20 },
            ],
          }
        : {};
  });
}
simple(
  "competing-edge-constraints",
  "Competing constraints on one edge",
  "Unsupported",
  "Two start-edge relationships are invalid. The diagnostic identifies the focal node, both keys, and the scene target.",
  (s) => {
    const f = rect("focal", 0, 0);
    f.layout = {
      constraints: { startToStartOf: s, startToEndOf: s, topToTopOf: s },
    };
    s.addChild(f);
    return {};
  },
);
simple(
  "missing-constraint-target",
  "Missing target diagnostic",
  "Unsupported",
  "The diagnostic identifies focal, startToEndOf, and missing-target. Switch to a valid fixture to recover.",
  (s) => {
    const f = rect("focal", 0, 0);
    f.layout = { constraints: { startToEndOf: "missing-target" } };
    s.addChild(f);
    return {};
  },
);
for (const form of ["name", "uuid"] as const)
  simple(
    form === "name" ? "scene-target-by-name" : "scene-target-by-uuid",
    `Scene ${form} reference`,
    "Baseline",
    `The scene root resolves by ${form}, just as an object target does. Blue bounds match the green rectangle at (0, 0), 20 × 10.`,
    (s) => {
      const f = rect("focal", 0, 0);
      const reference = form === "name" ? s.name : s.uuid;
      f.layout = {
        constraints: { startToStartOf: reference, topToTopOf: reference },
      };
      s.addChild(f);
      return { guides: [{ x: 0, y: 0, width: 20, height: 10 }] };
    },
  );
for (const [id, title, layout, key] of [
  [
    "unknown-constraint-key",
    "Unknown constraint key",
    { constraints: { strtToStartOf: "layout-fixture" } },
    "strtToStartOf",
  ],
  [
    "nonfinite-margin",
    "Nonfinite margin",
    { marginStart: Infinity },
    "marginStart",
  ],
  [
    "bias-out-of-range",
    "Bias outside [0,1]",
    { constraints: { horizontalBias: 1.1 } },
    "horizontalBias",
  ],
] as const)
  simple(
    id,
    title,
    "Unsupported",
    `The diagnostic must identify focal and ${key}. This input has no valid layout.`,
    (s) => {
      const f = rect("focal", 0, 0);
      f.layout = layout;
      s.addChild(f);
      return {};
    },
  );
simple(
  "ambiguous-target-name",
  "Ambiguous parent / sibling name",
  "Unsupported",
  "The scene and sibling share a name. The diagnostic must list both UUIDs instead of choosing one target.",
  (s) => {
    s.addChild(rect(s.name, 100, 200));
    const f = rect("focal", 0, 0);
    f.layout = { constraints: { startToEndOf: s.name } };
    s.addChild(f);
    return {};
  },
);
simple(
  "cross-parent-cousin-alignment",
  "Cousins under translated/scaled parents",
  "Baseline",
  "Eligible cousins align in common scene coordinates despite different parent scales/translations. Move the target to check current-frame following.",
  (s) => {
    const left = rect("left-panel", 50, 100, 100, 100);
    left.scale = 2;
    left.fillColor = WebColors.LightGray;
    const right = rect("right-panel", 260, 300, 100, 100);
    right.scale = 0.5;
    right.fillColor = WebColors.LightGray;
    const t = rect("target", 30, 50, 20, 30);
    left.addChild(t);
    const f = rect("focal", 0, 0, 40, 40);
    right.addChild(f);
    f.layout = { constraints: { startToEndOf: t, topToBottomOf: t } };
    s.addChild(left);
    s.addChild(right);
    return {
      guides: [{ x: 130, y: 230, width: 20, height: 20 }],
      actions: [
        {
          label: "Move cousin target",
          run: () => {
            t.position.x = 50;
            t.position.y = 65;
          },
        },
      ],
    };
  },
);
simple(
  "nested-parent-and-sibling-targets",
  "Nested immediate parent / sibling references",
  "Baseline",
  "Nested layout already supports immediate parent and sibling references. Gray parent at (200, 300), 160 × 120. Blue focal follows its sibling; this is distinct from cross-parent cousin support.",
  (s) => {
    const parent = rect("parent", 200, 300, 160, 120);
    parent.fillColor = WebColors.LightGray;
    const t = rect("target", 0, 0, 40, 20);
    t.layout = {
      marginStart: 20,
      marginTop: 20,
      constraints: { startToStartOf: parent, topToTopOf: parent },
    };
    const f = rect("focal", 0, 0);
    f.layout = { constraints: { startToEndOf: t, topToBottomOf: t } };
    parent.addChild(t);
    parent.addChild(f);
    s.addChild(parent);
    return { guides: [{ x: 180, y: 280, width: 20, height: 10 }] };
  },
);

simple(
  "label-parent-width",
  "Real-font scene-width wrapping",
  "Baseline",
  "Roboto is loaded locally. Parent-width shorthand: 400 − 48 − 48 = 304 logical units. Image sits 12 units below measured text; its vertical position depends on real CanvasKit wrapping.",
  (s) => {
    const text = new Label({
      name: "body",
      text: "Read this text carefully. Real font wrapping determines the height and the position of the image below it. ".repeat(
        3,
      ),
      fontSize: 20,
      preferredMaxLayoutWidth: 0,
      layout: {
        marginStart: 48,
        marginEnd: 48,
        marginTop: 100,
        constraints: { startToStartOf: s, endToEndOf: s, topToTopOf: s },
      },
    });
    const image = new Sprite({
      name: "image",
      imageName: "reference",
      layout: {
        marginTop: 12,
        constraints: { startToStartOf: s, endToEndOf: s, topToBottomOf: text },
      },
    });
    s.addChild(text);
    s.addChild(image);
    return {
      actions: [
        {
          label: "Replace text (existing reinitialization behavior)",
          run: () => {
            text.text = "A shorter real-font paragraph.";
          },
        },
      ],
    };
  },
);
simple(
  "label-margin-reflow",
  "Margin / parent-width reflow",
  "Baseline",
  "Start width is 304. Increasing both margins to 90 rewraps to 220 in the same geometry pass. Reset restores original inputs.",
  (s) => {
    const text = new Label({
      name: "body",
      text: "A real paragraph should rewrap when its available width changes. ".repeat(
        5,
      ),
      fontSize: 20,
      preferredMaxLayoutWidth: 0,
      layout: {
        marginStart: 48,
        marginEnd: 48,
        marginTop: 100,
        constraints: { startToStartOf: s, endToEndOf: s, topToTopOf: s },
      },
    });
    s.addChild(text);
    return {
      actions: [
        {
          label: "Set start/end margins to 90",
          run: () => {
            text.layout.marginStart = 90;
            text.layout.marginEnd = 90;
          },
        },
      ],
    };
  },
);
simple(
  "label-text-and-font-size",
  "Text / font-size changes",
  "Baseline",
  "Use the actions to replace text and increase font size. These existing setters reinitialize the real paragraph. The image should follow the new measured height. Reset to repeat either edit independently.",
  (s) => {
    const text = new Label({
      name: "body",
      text: "Text and font changes should update the paragraph and its following image.",
      fontSize: 20,
      preferredMaxLayoutWidth: 0,
      layout: {
        marginStart: 48,
        marginEnd: 48,
        marginTop: 100,
        constraints: { startToStartOf: s, endToEndOf: s, topToTopOf: s },
      },
    });
    const image = new Sprite({
      name: "image",
      imageName: "reference",
      layout: {
        marginTop: 12,
        constraints: { startToStartOf: s, endToEndOf: s, topToBottomOf: text },
      },
    });
    s.addChild(text);
    s.addChild(image);
    return {
      actions: [
        {
          label: "Use long text",
          run: () => {
            text.text =
              "Real text should reflow and move the following image. ".repeat(
                8,
              );
          },
        },
        {
          label: "Increase font size to 28",
          run: () => {
            text.fontSize = 28;
          },
        },
      ],
    };
  },
);
simple(
  "label-deferred-assets",
  "Deferred local font / image readiness",
  "Baseline",
  "The action attaches a label using a lazy font and a lazy image below it. Both load from local URLs on demand. Use Network throttling to inspect readiness; no artificial zero-size layout is asserted as a successful fit.",
  (s) => {
    let added = false;
    return {
      actions: [
        {
          label: "Add deferred text and image",
          run: () => {
            if (added) return;
            added = true;
            const text = new Label({
              name: "deferred-body",
              text: "This paragraph loads its local font on demand. ".repeat(4),
              fontName: "Deferred Roboto",
              fontSize: 20,
              preferredMaxLayoutWidth: 0,
              layout: {
                marginStart: 48,
                marginEnd: 48,
                marginTop: 100,
                constraints: {
                  startToStartOf: s,
                  endToEndOf: s,
                  topToTopOf: s,
                },
              },
            });
            const image = new Sprite({
              name: "deferred-image",
              imageName: "deferred-reference",
              layout: {
                marginTop: 12,
                constraints: {
                  startToStartOf: s,
                  endToEndOf: s,
                  topToBottomOf: text,
                },
              },
            });
            s.addChild(text);
            s.addChild(image);
          },
        },
      ],
    };
  },
);
simple(
  "label-target-interval",
  "Measurement between actual targets",
  "Baseline",
  "Gray targets leave an exact interval x=100…300 (200 wide). Moving the right target left rewraps to 160 and moves the image below the measured text in the same frame.",
  (s) => {
    const a = rect("left-target", 90, 120, 20, 40);
    const b = rect("right-target", 310, 120, 20, 40);
    a.fillColor = b.fillColor = WebColors.LightGray;
    const text = new Label({
      name: "body",
      text: "Text should wrap inside the actual interval between these two targets. ".repeat(
        4,
      ),
      fontSize: 20,
      layout: {
        width: 0,
        marginTop: 160,
        constraints: { startToEndOf: a, endToStartOf: b, topToTopOf: s },
      },
    });
    const image = new Sprite({
      name: "image",
      imageName: "reference",
      layout: {
        marginTop: 12,
        constraints: { startToStartOf: s, endToEndOf: s, topToBottomOf: text },
      },
    });
    s.addChild(a);
    s.addChild(b);
    s.addChild(text);
    s.addChild(image);
    return {
      guides: [{ x: 100, y: 100, width: 200, height: 40 }],
      actions: [
        {
          label: "Move right target left by 40 (guides show initial interval)",
          run: () => {
            b.position.x -= 40;
          },
        },
      ],
    };
  },
);
add({
  id: "instructions-content-and-navigation",
  title: "Instructions baseline / combinations / both slide directions",
  state: "Baseline",
  notes:
    "Eight title/text/image combinations, followed by image-below-text. Use Next/Back for both slide directions. Layout follows the moving scene during each slide. Green guides mark expected navigation bounds.",
  create: () => {
    const specs = Array.from({ length: 8 }, (_, i) => ({
      title: i & 4 ? "Instructions" : undefined,
      text:
        i & 2
          ? "Find the matching symbol. Tap the blue button to continue."
          : undefined,
      imageName: i & 1 ? "reference" : undefined,
    }));
    // Begin with all content visible; retain all eight combinations.
    const last = specs.pop();
    if (last === undefined) {
      throw new Error("specs should never be empty");
    }    
    specs.unshift(last);
    const scenes = Instructions.create({
      instructionScenes: [
        ...specs,
        {
          title: "Image below text",
          text: "The image follows the measured paragraph with a 12-unit gap.",
          imageName: "reference",
          imageAboveText: false,
          imageMarginTop: 12,
        },
      ],
      postInstructionsScene: "done",
    });
    const done = new Scene({ name: "done" });
    done.addChild(
      new Label({
        text: "End of Instructions. Reset to repeat.",
        position: { x: 200, y: 300 },
        fontSize: 20,
      }),
    );
    return {
      scenes: [...scenes, done],
      guidesForScene: (index) =>
        index === 9
          ? []
          : index === 0
            ? [{ x: 243, y: 670, width: 125, height: 50 }]
            : [
                { x: 243, y: 670, width: 125, height: 50 },
                { x: 32, y: 670, width: 125, height: 50 },
              ],
    };
  },
});
add({
  id: "countdown-scene",
  title: "CountdownScene",
  state: "Baseline",
  notes:
    "Real 3-second countdown, GET READY label, then a following scene. Reset to repeat. Circle occupies (100, 300)…(300, 500).",
  create: () => {
    const s = new CountdownScene({ name: "countdown", milliseconds: 3000 });
    const done = new Scene({ name: "done" });
    done.addChild(
      new Label({
        text: "Countdown complete",
        position: { x: 200, y: 400 },
        fontSize: 24,
      }),
    );
    return {
      scenes: [s, done],
      guidesForScene: (index) =>
        index === 0 ? [{ x: 100, y: 300, width: 200, height: 200 }] : [],
    };
  },
});
add({
  id: "instructions-slide-timing",
  title: "Left / right slide timing",
  state: "Baseline",
  notes:
    "Use Next/Back for left/right slides. Constraints consume current-frame scene motion, keeping text, image, buttons and hit regions aligned.",
  create: () => ({
    scenes: Instructions.create({
      instructionScenes: [
        {
          title: "Slide left",
          text: "Tap Next. Text and image should move together.",
          imageName: "reference",
        },
        {
          title: "Slide right",
          text: "Tap Back to inspect the opposite direction.",
          imageName: "reference",
        },
      ],
    }),
  }),
});
simple(
  "nested-countdown-timer",
  "Nested CountdownTimer",
  "Baseline",
  "CountdownTimer creates its own shape/label during initialization. Start the real 3-second timer with the action button; reset to recreate it.",
  (s) => {
    const timer = new CountdownTimer({
      name: "timer",
      position: { x: 200, y: 400 },
      milliseconds: 3000,
    });
    s.addChild(timer);
    return {
      guides: [{ x: 100, y: 300, width: 200, height: 200 }],
      actions: [
        {
          label: "Start timer",
          run: () => {
            timer.start();
          },
        },
      ],
    };
  },
);
add({
  id: "button-hit-regions",
  title: "Button hit regions: corners / center",
  state: "Baseline",
  notes:
    "Click the four inside corners and center of the visible blue button. Each tap increments the HTML counter. Green outline is the hand-calculated expected 120 × 60 hit region.",
  create: (onHit) => {
    const s = scene();
    const button = new Button({
      name: "hit-button",
      text: "Tap me",
      position: { x: 200, y: 310 },
      size: { width: 120, height: 60 },
      cornerRadius: 0,
      isUserInteractionEnabled: true,
      backgroundColor: WebColors.RoyalBlue,
      fontColor: WebColors.White,
      fontSize: 20,
    });
    button.onTapDown(onHit);
    s.addChild(button);
    return {
      scenes: [s],
      guides: [{ x: 140, y: 280, width: 120, height: 60 }],
    };
  },
});

add({
  id: "replay-constraint-targets",
  title: "Record/replay: object, name, and UUID targets",
  state: "Baseline",
  notes:
    "Switch between the recorded live scene and its replay. The three upper blue followers use object/name/UUID sibling targets at (157,225), (157,305), (157,385). The lower three use scene targets and bias 0.25 at (120,530), (120,590), (120,650). All six must match the same green guides in both scenes. Observed geometry displays the final positions.",
  create: (_onHit, game) => {
    game.eventStore.record();
    game.eventStore.clearEvents();
    const live = scene();
    game.addScene(live);
    const t = target();
    live.addChild(t);
    (["object", "name", "uuid"] as const).forEach((form, i) => {
      const reference =
        form === "object" ? t : form === "name" ? t.name : t.uuid;
      const f = new Shape({
        name: `sibling-${form}`,
        rect: { width: 20, height: 10 },
        fillColor: WebColors.RoyalBlue,
        layout: {
          marginStart: 7,
          marginTop: i * 80,
          constraints: { startToEndOf: reference, topToBottomOf: reference },
        },
      });
      live.addChild(f);
      const sceneReference =
        form === "object" ? live : form === "name" ? live.name : live.uuid;
      const rootFollower = new Shape({
        name: `scene-${form}`,
        rect: { width: 40, height: 20 },
        fillColor: WebColors.RoyalBlue,
        layout: {
          marginStart: 20,
          marginEnd: 20,
          marginTop: 520 + i * 60,
          constraints: {
            startToStartOf: sceneReference,
            endToEndOf: sceneReference,
            topToTopOf: sceneReference,
            horizontalBias: 0.25,
          },
        },
      });
      live.addChild(rootFollower);
    });
    // Use the public store and materializer, with the original recorded UUIDs.
    // These are live/replayed identities in separate scenes, not duplicated nodes.
    const events = JSON.parse(JSON.stringify(game.eventStore.getEvents()));
    game.removeScene(live);
    game.eventStore.replay(events);
    game.eventMaterializer.materialize(game.eventStore.dequeueEvents(Infinity));
    game.eventStore.mode = EventStoreMode.Disabled;
    const replay = game.scenes[game.scenes.length - 1];
    game.removeScene(replay);
    for (const [s, text] of [
      [live, "Recorded live layout"],
      [replay, "Replayed layout"],
    ] as const) {
      s.addChild(
        new Label({
          name: "recording-title",
          text,
          fontName: "Roboto",
          fontSize: 22,
          position: { x: 200, y: 80 },
        }),
      );
    }
    return {
      scenes: [live, replay],
      guides: [
        ...[220, 300, 380].map((y) => ({ x: 147, y, width: 20, height: 10 })),
        ...[520, 580, 640].map((y) => ({ x: 100, y, width: 40, height: 20 })),
      ],
      actions: [
        { label: "Show replayed layout", run: () => game.presentScene(replay) },
        {
          label: "Show recorded live layout",
          run: () => game.presentScene(live),
        },
      ],
    };
  },
});

add({
  id: "copy-unconstrained-layout",
  title: "Narrow duplication: independent unconstrained copies",
  state: "Baseline",
  notes:
    "Original and copy contain six ordinary positioned rectangles and a nested Grid/Button, with fresh UUIDs and independent layout options. Show the copy, edit its first node, then return to the original. The edit moves only the copied rectangle 40 units right and changes only its margin option; margins without constraints do not control position. Green guides show initial positions. Reset restores both scenes.",
  create: (onHit, game) => {
    const original = scene();
    original.game = game;
    original.addChild(target());
    const boxes = [
      [157, 225, 20, 10],
      [120, 530, 40, 20],
      [157, 305, 20, 10],
      [120, 590, 40, 20],
      [157, 385, 20, 10],
      [120, 650, 40, 20],
    ];
    boxes.forEach(([x, y, width, height], i) => {
      const box = rect(`box-${i}`, x, y, width, height);
      box.layout = { marginStart: 7, constraints: {} };
      original.addChild(box);
    });
    const grid = new Grid({
      name: "grid",
      rows: 1,
      columns: 1,
      size: { width: 240, height: 70 },
      position: { x: 200, y: 720 },
      backgroundColor: WebColors.LightGray,
      gridLineColor: WebColors.Gray,
    });
    const button = new Button({
      name: "nested-button",
      text: "Nested Button",
      fontName: "Roboto",
      size: { width: 180, height: 40 },
    });
    grid.addAtCell(button, 0, 0);
    original.addChild(grid);
    grid.initialize();
    button.initialize();
    const copy = original.duplicate("copied-layout");
    for (const [s, text] of [
      [original, "Original layout"],
      [copy, "Copied layout"],
    ] as const) {
      s.addChild(
        new Label({
          name: "duplication-title",
          text,
          fontName: "Roboto",
          fontSize: 22,
          position: { x: 200, y: 80 },
        }),
      );
      const nested = (s.children[7] as Grid).gridChildren[0].node;
      nested.isUserInteractionEnabled = true;
      nested.onTapDown(onHit);
    }
    return {
      scenes: [original, copy],
      guides: boxes.map(([x, y, width, height]) => ({
        x: x - width / 2,
        y: y - height / 2,
        width,
        height,
      })),
      actions: [
        { label: "Show copied layout", run: () => game.presentScene(copy) },
        {
          label: "Edit copied node",
          run: () => {
            copy.children[1].position.x = 197;
            copy.children[1].layout.marginStart = 47;
            game.presentScene(copy);
          },
        },
        {
          label: "Show original layout",
          run: () => game.presentScene(original),
        },
      ],
    };
  },
});

add({
  id: "copy-with-positional-constraint",
  title: "Narrow duplication: positional constraints are unsupported",
  state: "Unsupported",
  notes:
    "A positional relationship prevents duplication even when the target is an immediate parent. Object, name, UUID, internal, and external targets all use the same boundary. The error identifies the node and constraint key; no reference resolution or remapping is attempted.",
  create: () => {
    const original = scene();
    const focal = rect("constrained-focal", 0, 0);
    focal.layout = { constraints: { startToEndOf: original } };
    original.addChild(focal);
    return { scenes: [original.duplicate("unsupported-copy")] };
  },
});

add({
  id: "copy-with-constrained-composite-child",
  title: "Narrow duplication: constraints inside composites are unsupported",
  state: "Unsupported",
  notes:
    "The guard also checks generated composite children. A positional relationship on the Button background prevents duplication of the Button and its enclosing subtree. Grid cell content is checked before initialization too.",
  create: () => {
    const original = scene();
    const button = new Button({
      name: "button",
      text: "Generated",
      fontName: "Roboto",
    });
    original.addChild(button);
    button.initialize();
    button.children[0].layout = { constraints: { topToTopOf: button } };
    return { scenes: [original.duplicate("unsupported-copy")] };
  },
});

layoutFixtures.push(
  ...eligibilityAndReadinessFixtures,
  ...labelWrappingFixtures,
  ...layoutMutationFixtures,
  ...textLineMeasurementFixtures,
  ...guidelineFixtures,
  ...barrierFixtures,
  ...labelBaselineFixtures,
);

export class LayoutGalleryGame extends Game {
  content?: FixtureContent;
  constructor(
    private fixture: LayoutFixture,
    private onHit: () => void,
  ) {
    super({
      name: "Layout gallery",
      id: "layout-gallery",
      publishUuid: "4746a176-294f-42b9-9a78-af50a60a1e72",
      version: "0.0.1",
      ...logicalSize,
      ...(["replay-layout-edits", "resource-locale-font-replay"].includes(
        fixture.id,
      )
        ? { locale: "en", translation: layoutMutationTranslation }
        : {}),
      ...(["textline-reactive-width", "textline-pending-font"].includes(
        fixture.id,
      )
        ? { locale: "en", translation: textLineTranslation }
        : {}),
      ...(fixture.id === "label-scaled-localization"
        ? {
            locale: "es",
            translation: {
              configuration: { baseLocale: "es" },
              es: {
                BODY: "Este texto traducido conserva el tamaño de letra y cambia de altura cuando se mueve el destino. ".repeat(
                  2,
                ),
              },
            },
          }
        : {}),
      fonts: [
        { fontName: "Roboto", url: "fonts/Roboto-Regular.ttf" },
        { fontName: "Noto Sans JP", url: "fonts/NotoSansJP-Regular.ttf" },
        {
          fontName: "Deferred Roboto",
          url: "fonts/Deferred-Roboto.ttf",
          lazy: true,
        },
      ],
      images: [
        {
          imageName: "reference",
          url: "images/reference.svg",
          width: 60,
          height: 30,
        },
        {
          imageName: "deferred-reference",
          url: "images/deferred.svg",
          width: 60,
          height: 30,
          lazy: true,
        },
      ],
    });
  }
  override async initialize() {
    await super.initialize();
    this.content = this.fixture.create(this.onHit, this);
    for (const plugin of this.content.plugins ?? [])
      await this.registerPlugin(plugin);
    this.addScenes(this.content.scenes);
  }
}
