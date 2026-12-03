import { Button } from "@m2c2kit/addons";
import {
  Dimensions,
  Game,
  M2c2KitHelpers,
  Scene,
  WebColors,
} from "@m2c2kit/core";

function arrow(imageName, width) {
  return {
    imageName,
    width,
    height: 12,
    svgString: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 12">
      <path fill="#fff" d="M0 5H${width - 4}L${width - 8} 1L${width - 7} 0L${width} 6L${width - 7} 12L${width - 8} 11L${width - 4} 7H0Z"/>
    </svg>`,
  };
}

const game = new Game({
  name: "Button browser fixture",
  id: "button-fixture",
  version: "0.1",
  publishUuid: "32f8250a-34a1-4a43-8888-61e0a50267d2",
  width: 264,
  height: 256,
  dynamicSizing: false,
  locale: "en-US",
  translation: {
    "en-US": { begin_instructions: "Begin" },
    "es-ES": { begin_instructions: "Pulsa para empezar" },
  },
  fonts: [{ fontName: "Liberation Sans Bold", url: "LiberationSans-Bold.ttf" }],
  images: [arrow("arrow", 24), { ...arrow("wide-arrow", 40), lazy: true }],
});

const style = {
  cornerRadius: 32,
  backgroundColor: [45, 45, 45, 1],
  fontColor: WebColors.White,
  fontName: "Liberation Sans Bold",
  fontSize: 24,
};
const centered = new Button({
  ...style,
  name: "centered",
  size: { width: 200, height: 64 },
  position: { x: 132, y: 64 },
  text: "Begin",
  localize: false,
  imageName: "arrow",
  imageLayout: { marginStart: 10 },
  isUserInteractionEnabled: true,
});
const pinned = new Button({
  ...style,
  name: "pinned",
  size: { width: 200, height: 96 },
  position: { x: 132, y: 176 },
  text: "begin_instructions",
  imageName: "arrow",
  imageLayout: {
    marginEnd: 16,
    constraints: { endToEndOf: "$button" },
  },
  textLayout: {
    width: Dimensions.MatchConstraint,
    marginStart: 16,
    marginEnd: 10,
    constraints: { startToStartOf: "$button", endToStartOf: "$image" },
  },
});

let taps = 0;
centered.onTapUp(() => taps++);
const scene = new Scene({ backgroundColor: WebColors.White });
scene.addChild(centered);
scene.addChild(pinned);
game.addScene(scene);
await game.initialize();
await game.start(scene);

function bounds(node) {
  const { xMin, yMin, xMax, yMax } =
    M2c2KitHelpers.calculateNodeAbsoluteBoundingBox(node);
  return {
    left: xMin,
    top: yMin,
    right: xMax,
    bottom: yMax,
    x: node.absolutePosition.x,
    y: node.absolutePosition.y,
    width: node.size.width,
    height: node.size.height,
  };
}

window.buttonFixture = {
  bounds(name) {
    const button = scene.descendant(name);
    const [background] = button.children;
    const [label, image] = background?.children ?? [];
    if (!label || !image || label.size.height === 0) return undefined;
    return {
      background: bounds(background),
      label: bounds(label),
      image: bounds(image),
    };
  },
  get taps() {
    return taps;
  },
  setEnabled(enabled) {
    centered.isUserInteractionEnabled = enabled;
  },
  setOpacity(alpha) {
    centered.alpha = alpha;
  },
  enableOutline() {
    centered.strokeColor = WebColors.Blue;
    centered.lineWidth = 6;
  },
  setHeight(height) {
    centered.size = { width: centered.size.width, height };
  },
  setOutlineAlpha(alpha) {
    const color = centered.strokeColor;
    color[3] = alpha;
    centered.strokeColor = color;
  },
  useLongTranslation() {
    game.i18n.locale = "es-ES";
  },
  useWiderImage() {
    pinned.imageName = "wide-arrow";
  },
};
