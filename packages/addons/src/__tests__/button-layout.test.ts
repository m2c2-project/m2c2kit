import { Button, Instructions } from "@m2c2kit/addons";
import {
  Dimensions,
  Guideline,
  Label,
  M2ImageStatus,
  Scene,
  Shape,
  Transition,
  WebColors,
} from "@m2c2kit/core";
import {
  buttonParts,
  canvasDouble,
  controlDeferredImageLoad,
  expectCenteredPair,
  horizontalBounds,
  imageButtonParts,
  tap,
  useButtonFixture,
} from "./button-fixture";

const fixtures = useButtonFixture();
const position = { x: 100, y: 50 };

test.each([undefined, 10, 2.5, -6])(
  "centers the label and trailing image with a margin of %s",
  async (marginStart) => {
    const { scene } = await fixtures.scene();
    const button = new Button({
      text: "Begin",
      position,
      fontSize: 22.4,
      imageName: "arrow",
      imageLayout: marginStart === undefined ? undefined : { marginStart },
    });
    scene.addChild(button);
    scene.update();

    const { label, image } = imageButtonParts(button);
    const gap = marginStart ?? 0;
    expect(horizontalBounds(label)).toEqual([60 - gap / 2, 116 - gap / 2]);
    expect(horizontalBounds(image)).toEqual([116 + gap / 2, 140 + gap / 2]);
    expect(label.size.height).not.toBe(image.size.height);
    expectCenteredPair(button, gap);
  },
);

test.each(["trailing", "leading"] as const)(
  "centers the union of the label and %s image when they overlap",
  async (side) => {
    const { game, scene } = await fixtures.scene({
      locale: "en-US",
      translation: { "en-US": { begin: "Begin" }, "es-ES": { begin: "Ir" } },
    });
    const gap = -40;
    const button = new Button({
      text: "begin",
      position,
      fontSize: 22.4,
      imageName: "arrow",
      imageLayout:
        side === "trailing"
          ? { marginStart: gap }
          : { marginEnd: gap, constraints: { endToStartOf: "$text" } },
    });
    scene.addChild(button);
    scene.update();
    const initial = imageButtonParts(button);
    expectCenteredPair(button, gap, side);
    expect(horizontalBounds(initial.label)).toEqual([72, 128]);
    expect(horizontalBounds(initial.image)).toEqual([88, 112]);

    const { i18n } = game;
    if (!i18n) throw new Error("Missing test translations");
    i18n.locale = "es-ES";
    scene.update();
    const { label, image } = imageButtonParts(button);
    expect(label.size.width).toBe(23);
    expectCenteredPair(button, gap, side);
    expect(horizontalBounds(label)).toEqual(
      side === "trailing" ? [97, 120] : [80, 103],
    );
    expect(horizontalBounds(image)).toEqual(
      side === "trailing" ? [80, 104] : [96, 120],
    );
  },
);

test("preserves authored label margins around an image that protrudes on both sides", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({
    text: "Hi",
    position,
    textLayout: { marginStart: 12, marginEnd: 4 },
    imageName: "wide-arrow",
    imageLayout: { marginStart: -35 },
  });
  scene.addChild(button);
  scene.update();

  const { label, image } = imageButtonParts(button);
  expect(horizontalBounds(label)).toEqual([99, 119]);
  expect(horizontalBounds(image)).toEqual([84, 124]);
  expect(button.textLayout).toEqual({ marginStart: 12, marginEnd: 4 });
});

test("switches a centered pair from trailing to leading and reflows on text and image changes", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({
    text: "Begin",
    position,
    fontSize: 22.4,
    imageName: "arrow",
    imageLayout: { marginStart: 10 },
  });
  scene.addChild(button);
  scene.update();
  expectCenteredPair(button, 10);

  button.imageLayout = {
    marginEnd: 10,
    constraints: { endToStartOf: "$text" },
  };
  scene.update();
  const { label, image } = imageButtonParts(button);
  expect(horizontalBounds(image)).toEqual([55, 79]);
  expect(horizontalBounds(label)).toEqual([89, 145]);
  expectCenteredPair(button, 10, "leading");

  button.text = "Continue";
  scene.update();
  expect(imageButtonParts(button).label.size.width).toBeGreaterThan(56);
  expectCenteredPair(button, 10, "leading");

  button.imageName = "wide-arrow";
  scene.update();
  expect(imageButtonParts(button).image.size.width).toBe(40);
  expectCenteredPair(button, 10, "leading");
});

test("recenters the existing pair when an image is loaded again under the same name", async () => {
  const { game, scene } = await fixtures.scene();
  const button = new Button({
    text: "Begin",
    position,
    fontSize: 22.4,
    imageName: "arrow",
    imageLayout: { marginStart: 10 },
  });
  scene.addChild(button);
  scene.update();
  const { label, image } = imageButtonParts(button);
  expect(horizontalBounds(label)).toEqual([55, 111]);
  expect(horizontalBounds(image)).toEqual([121, 145]);

  // Supply the browser's image load and rasterization while exercising the
  // actual ImageManager replacement and Sprite invalidation path.
  jest
    .spyOn(HTMLImageElement.prototype, "src", "set")
    .mockImplementation(function (this: HTMLImageElement) {
      queueMicrotask(() => this.dispatchEvent(new Event("load")));
    });
  jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    clearRect: jest.fn(),
    drawImage: jest.fn(),
    scale: jest.fn(),
  } as unknown as ReturnType<HTMLCanvasElement["getContext"]>);
  jest
    .spyOn(HTMLCanvasElement.prototype, "toBlob")
    .mockImplementation((done) => {
      done({
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      } as Blob);
    });
  const svgString =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 16"/>';
  await game.imageManager.loadImages([
    { imageName: "arrow", width: 40, height: 16, svgString },
  ]);
  scene.update();

  expect(imageButtonParts(button).label).toBe(label);
  expect(imageButtonParts(button).image).toBe(image);
  expect(image.size.width).toBe(40);
  expectCenteredPair(button, 10);
  expect(horizontalBounds(label)).toEqual([47, 103]);
  expect(horizontalBounds(image)).toEqual([113, 153]);
  scene.update();
  expectCenteredPair(button, 10);
});

test.each([
  {
    name: "a centered pair",
    options: { text: "Begin", imageLayout: { marginStart: 10 } },
    height: 20,
    center: { x: 130, y: 50 },
  },
  {
    name: "a pinned icon",
    options: {
      text: "Begin",
      imageLayout: {
        marginEnd: 10,
        constraints: { endToEndOf: "$background", topToTopOf: "$background" },
      },
    },
    height: 20,
    center: { x: 178, y: 35 },
  },
  {
    name: "an image-only Button with identical dimensions",
    options: {},
    height: 12,
    center: position,
  },
])(
  "rebinds $name to a same-name lazy replacement on the next update",
  async ({ options, height, center }) => {
    const { game, scene } = await fixtures.scene();
    const button = new Button({ ...options, position, imageName: "arrow" });
    scene.addChild(button);
    scene.update();
    const { image } = imageButtonParts(button);
    expect(image.size).toEqual({ width: 24, height: 12 });
    const original = game.imageManager.getImage("arrow");
    const { canvas, drawImage } = canvasDouble();
    button.draw(canvas);
    expect(drawImage.mock.calls[0][0]).toBe(original.canvaskitImage);
    drawImage.mockClear();

    const svgString = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 ${height}"/>`;
    await game.imageManager.loadImages([
      { imageName: "arrow", width: 24, height, svgString, lazy: true },
    ]);
    const replacement = game.imageManager.getImage("arrow");
    const deferredLoad = controlDeferredImageLoad(game);
    scene.update();

    expect(imageButtonParts(button).image).toBe(image);
    expect(image.size).toEqual({ width: 24, height });
    expect(image.absolutePosition).toEqual(center);
    expect(deferredLoad.prepare).toHaveBeenCalledTimes(1);
    expect(deferredLoad.prepare).toHaveBeenCalledWith(replacement);
    button.draw(canvas);
    expect(drawImage).not.toHaveBeenCalled();

    await deferredLoad.finish();
    scene.update();
    button.draw(canvas);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(drawImage.mock.calls[0][0]).toBe(deferredLoad.pixels);
    expect(deferredLoad.prepare).toHaveBeenCalledTimes(1);
  },
);

test("uses both pinned edges as an exact wrapping interval when the locale changes", async () => {
  const { game, scene, calls } = await fixtures.scene({
    locale: "en-US",
    translation: {
      "en-US": { begin_instructions: "Begin" },
      "es-ES": { begin_instructions: "Pulsa el botón para empezar" },
    },
  });
  const button = new Button({
    text: "begin_instructions",
    position,
    imageName: "arrow",
    size: { width: 200, height: 96 },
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
  scene.addChild(button);
  scene.update();
  const { label, image } = imageButtonParts(button);
  expect(horizontalBounds(image)).toEqual([160, 184]);
  expect(horizontalBounds(label)).toEqual([16, 150]);
  expect(label.size.height).toBe(20);

  if (!game.i18n) throw new Error("Missing test translations");
  game.i18n.locale = "es-ES";
  scene.update();
  const translated = imageButtonParts(button);
  expect(calls[calls.length - 1]).toEqual({
    text: "Pulsa el botón para empezar",
    width: 134,
    fontSize: 20,
  });
  expect(translated.label.size.height).toBeGreaterThan(20);
  expect(horizontalBounds(translated.label)).toEqual([16, 150]);
  expect(horizontalBounds(translated.image)).toEqual([160, 184]);
  expect(button.size.height).toBe(96);
});

test("centers the image when the text follows it and lets core diagnose an explicit cycle", async () => {
  const { scene } = await fixtures.scene();
  const textLayout = {
    marginStart: 10,
    constraints: { startToEndOf: "$image" },
  };
  const button = new Button({
    text: "Begin",
    position,
    imageName: "arrow",
    textLayout,
  });
  scene.addChild(button);
  scene.update();
  const { label, image } = imageButtonParts(button);
  expect(horizontalBounds(image)).toEqual([88, 112]);
  expect(horizontalBounds(label)[0]).toBe(122);

  button.textLayout = undefined;
  scene.update();
  expectCenteredPair(button, 0);

  button.textLayout = textLayout;
  button.imageLayout = { constraints: { startToEndOf: "$text" } };
  expect(() => scene.update()).toThrow(/layout.*cycle/i);
});

test("aligns two different images to a shared scene Guideline and follows its moves", async () => {
  const { scene } = await fixtures.scene();
  const guide = new Guideline({
    orientation: "vertical",
    placement: { begin: 180 },
  });
  const buttons = [
    new Button({
      text: "Begin",
      imageName: "arrow",
      position,
      imageLayout: { constraints: { endToStartOf: guide } },
      textLayout: { marginEnd: 10, constraints: { endToStartOf: "$image" } },
    }),
    new Button({
      text: "Continue",
      imageName: "wide-arrow",
      position: { x: 114, y: 124 },
      imageLayout: { constraints: { endToStartOf: guide } },
      textLayout: { marginEnd: 10, constraints: { endToStartOf: "$image" } },
    }),
  ];
  scene.addChild(guide);
  buttons.forEach((button) => scene.addChild(button));

  for (const guideX of [180, 206]) {
    guide.placement = { begin: guideX };
    scene.update();
    buttons.forEach((button, index) => {
      const { label, image } = imageButtonParts(button);
      const imageStart = guideX - [24, 40][index];
      expect(horizontalBounds(image)).toEqual([imageStart, guideX]);
      expect(horizontalBounds(label)[1]).toBe(imageStart - 10);
    });
  }
});

test("binds aliases to each Button and forwards ordinary names and UUIDs", async () => {
  const { scene } = await fixtures.scene();
  const first = new Button({
    name: "first",
    text: "Begin",
    position,
    imageName: "arrow",
    textLayout: {
      marginStart: 34,
      constraints: { startToStartOf: "$button" },
    },
    imageLayout: {
      marginEnd: 10,
      constraints: { endToStartOf: "$text" },
    },
  });
  const second = new Button({
    name: "second",
    text: "Next",
    imageName: "wide-arrow",
    position: { x: 120, y: 100 },
  });
  const ordinaryText = new Shape({
    name: "text",
    position: { x: 240, y: 300 },
    rect: { width: 10, height: 10 },
  });
  const ordinaryImage = new Shape({
    name: "image",
    position: { x: 260, y: 320 },
    rect: { width: 10, height: 10 },
  });
  const ordinaryAlias = new Shape({
    name: "$button",
    position: { x: 100, y: 70 },
    rect: { width: 10, height: 10 },
  });
  for (const node of [
    first,
    second,
    ordinaryText,
    ordinaryImage,
    ordinaryAlias,
  ]) {
    scene.addChild(node);
  }
  first.layout = { constraints: { topToBottomOf: "$button" } };
  scene.update();
  const original = imageButtonParts(first);
  expect(horizontalBounds(original.image)).toEqual([0, 24]);
  expect(horizontalBounds(original.label)[0]).toBe(34);
  expect(first.absolutePosition.y).toBe(100);
  expectCenteredPair(second, 0);

  first.text = "Start";
  second.textLayout = { constraints: { startToEndOf: "text" } };
  second.imageLayout = {
    constraints: { endToStartOf: ordinaryImage.uuid, topToBottomOf: "image" },
  };
  scene.update();
  const regenerated = imageButtonParts(first);
  expect(regenerated.image.layout.constraints?.endToStartOf).toBe(
    regenerated.label,
  );
  expect(regenerated.label).not.toBe(original.label);
  expect(horizontalBounds(regenerated.image)).toEqual([0, 24]);
  const overridden = imageButtonParts(second);
  expect(horizontalBounds(overridden.label)[0]).toBe(245);
  expect(horizontalBounds(overridden.image)[1]).toBe(255);
  expect(overridden.image.absolutePosition.y).toBe(333);
});

test("distinguishes the visible rectangle from the Button's custom anchor", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({
    text: "Begin",
    position,
    anchorPoint: { x: 0.25, y: 0.5 },
    imageName: "arrow",
    textLayout: { constraints: { startToStartOf: "$button" } },
    imageLayout: { constraints: { endToEndOf: "$background" } },
  });
  scene.addChild(button);
  scene.update();
  const { background, label, image } = imageButtonParts(button);
  expect(horizontalBounds(button)).toEqual([50, 250]);
  expect(horizontalBounds(background)).toEqual([0, 200]);
  expect(horizontalBounds(label)[0]).toBe(50);
  expect(horizontalBounds(image)).toEqual([176, 200]);
});

test("reports the Button, child layout and constraint when an image target is absent", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({
    name: "missing-part",
    text: "Begin",
    imageName: "arrow",
    textLayout: { constraints: { startToEndOf: "$image" } },
  });
  scene.addChild(button);
  scene.update();
  button.imageName = undefined;
  expect(() => scene.update()).toThrow(
    `Layout Button "missing-part" (${button.uuid}) textLayout constraint "startToEndOf": missing target "$image"`,
  );
  button.textLayout = undefined;
  scene.update();
  expect(buttonParts(button).image).toBeUndefined();
});

test("recovers when an unknown constraint key with an undefined value is removed", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({
    text: "Begin",
    position,
    imageName: "arrow",
    textLayout: { constraints: { typo: undefined } },
  });
  scene.addChild(button);
  expect(() => scene.update()).toThrow(/constraint "typo": unknown key/);

  button.textLayout = { constraints: {} };
  expect(() => scene.update()).not.toThrow();
  expectCenteredPair(button, 0);
});

test("preserves margins and zero biases on each independently defaulted axis", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({
    text: "Begin",
    position,
    imageName: "arrow",
    textLayout: {
      marginStart: 4,
      marginEnd: 8,
      marginTop: 6,
      constraints: { topToTopOf: "$background", horizontalBias: 0 },
    },
    imageLayout: {
      marginTop: 4,
      marginEnd: 6,
      constraints: { endToEndOf: "$background", verticalBias: 0 },
    },
  });
  scene.addChild(button);
  scene.update();
  const { label, image } = imageButtonParts(button);
  expect(horizontalBounds(label)).toEqual([4, 54]);
  expect(label.absolutePosition.y).toBe(41);
  expect(horizontalBounds(image)).toEqual([170, 194]);
  expect(image.absolutePosition.y).toBe(35);
  expect(label.layout.marginEnd).toBe(8);
});

test("uses a baseline override without adding top or bottom constraints", async () => {
  const { scene } = await fixtures.scene();
  const reference = new Label({
    text: "Reference",
    fontSize: 20,
    position: { x: 320, y: 70 },
  });
  const button = new Button({
    text: "Begin",
    position,
    textLayout: { constraints: { baselineToBaselineOf: reference } },
  });
  scene.addChild(button);
  scene.addChild(reference);
  scene.update();
  const { label } = buttonParts(button);
  expect(label.absolutePosition).toEqual({ x: 100, y: 70 });
});

test("does not reserve an inset for an image with two authored horizontal edges", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({
    text: "Begin",
    position,
    imageName: "arrow",
    imageLayout: {
      marginStart: 10,
      constraints: { startToEndOf: "$text", endToEndOf: "$background" },
    },
  });
  scene.addChild(button);
  scene.update();
  const { label, image } = imageButtonParts(button);
  expect(horizontalBounds(label)).toEqual([75, 125]);
  expect(horizontalBounds(image)).toEqual([155.5, 179.5]);
});

test("reports a nonfinite gap on the image's authored margin", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({
    name: "invalid-gap",
    text: "Begin",
    position,
    imageName: "arrow",
    imageLayout: { marginStart: Infinity },
  });
  scene.addChild(button);
  expect(() => scene.update()).toThrow(
    /Layout "__invalid-gap-buttonImage" \(.+\) input "marginStart": must be finite/,
  );
});

test("converts the logical gap and outside spaces through moving scaled parents", async () => {
  const { scene } = await fixtures.scene();
  const parent = new Shape({
    position: { x: 15, y: 120 },
    rect: { width: 20, height: 20 },
    scale: 1.6,
  });
  const button = new Button({
    text: "Begin",
    position,
    scale: 1.25,
    imageName: "arrow",
    imageLayout: { marginStart: 2.5 },
  });
  scene.addChild(parent);
  parent.addChild(button);
  scene.update();
  expect(button.absoluteScale).toBe(2);
  expect(horizontalBounds(button)).toEqual([-25, 375]);
  expectCenteredPair(button, 2.5);

  parent.position = { x: 24, y: 100 };
  parent.scale = 2;
  scene.update();
  expect(button.absolutePosition).toEqual({ x: 224, y: 200 });
  expectCenteredPair(button, 2.5);
});

test("allows external references to the Button and rejects references to its private parts", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({ text: "Begin", position, imageName: "arrow" });
  const follower = new Shape({
    rect: { width: 20, height: 10 },
    layout: { marginStart: 6, constraints: { startToEndOf: button } },
  });
  scene.addChild(button);
  scene.addChild(follower);
  scene.update();
  expect(horizontalBounds(follower)[0]).toBe(206);

  const { background, label, image } = imageButtonParts(button);
  for (const part of [background, label, image]) {
    expect(part.isPartOfComposite).toBe(true);
    expect(part.isUserInteractionEnabled).toBe(false);
    follower.layout = { constraints: { startToEndOf: part } };
    expect(() => scene.update()).toThrow(/private descendant of composite/);
  }
});

test("scans the game's nodes once when rebuilding a Button after a gap change", async () => {
  const { game, scene } = await fixtures.scene();
  const button = new Button({
    text: "Begin",
    position,
    imageName: "arrow",
    imageLayout: { marginStart: 10 },
  });
  scene.addChild(button);
  scene.update();
  const scans = jest.spyOn(game, "nodes", "get");

  button.imageLayout = { marginStart: 16 };
  scene.update();

  expect(scans).toHaveBeenCalledTimes(1);
  const { background, label, image } = imageButtonParts(button);
  expect(background.children).toEqual([label, image]);
  expectCenteredPair(button, 16);
});

test("warmup and reinitialization release replaced parts and preserve localized Label options", async () => {
  const { game, scene, calls } = await fixtures.scene({
    locale: "en-US",
    translation: { "en-US": { begin: "Hi, {{name}}" } },
  });
  const button = new Button({
    text: "begin",
    position,
    interpolation: { name: "Jo" },
    fontName: "test",
    fontColor: WebColors.Yellow,
    imageName: "arrow",
    imageLayout: { marginStart: 10 },
  });
  scene.addChild(button);
  const { canvas, drawImage } = canvasDouble();
  button.warmup(canvas);
  expect(drawImage).toHaveBeenCalledTimes(1);
  expect(drawImage).toHaveBeenCalledWith(
    game.imageManager.getImage("arrow").canvaskitImage,
    0,
    0,
  );
  scene.update();
  const old = imageButtonParts(button);
  const parts = [old.background, old.label, old.image];
  const disposals = parts.map((part) => jest.spyOn(part, "dispose"));
  const pixels = game.imageManager.getImage("arrow").canvaskitImage;
  if (!pixels) throw new Error("Missing fixture pixels");
  const disposePixels = jest.spyOn(pixels, "delete");
  expect(calls[calls.length - 1].text).toBe("Hi, Jo");
  expectCenteredPair(button, 10);

  button.fontSize = 16;
  button.fontName = undefined;
  button.fontNames = ["test"];
  button.interpolation = { name: "Milo" };
  button.imageName = "wide-arrow";
  scene.update();
  for (const disposal of disposals) expect(disposal).toHaveBeenCalledTimes(1);
  expect(disposePixels).not.toHaveBeenCalled();
  expect(calls[calls.length - 1]).toMatchObject({
    text: "Hi, Milo",
    fontSize: 16,
  });
  const { label, image } = imageButtonParts(button);
  expect(label.fontName).toBeUndefined();
  expect(label.fontNames).toEqual(["test"]);
  expect(label.fontColor).toEqual(WebColors.Yellow);
  expect(image.size.width).toBe(40);
  expectCenteredPair(button, 10);

  button.localize = false;
  button.warmup(canvas);
  scene.update();
  expect(calls[calls.length - 1].text).toBe("begin");
  expect(button.children).toHaveLength(1);
  expect(button.children[0].children).toEqual([
    imageButtonParts(button).label,
    imageButtonParts(button).image,
  ]);
  expectCenteredPair(button, 10);
});

test("centers image-only content, honors its overrides and retains the layout through removal", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({ position, imageName: "arrow" });
  scene.addChild(button);
  scene.update();
  expect(horizontalBounds(imageButtonParts(button).image)).toEqual([88, 112]);
  expect(buttonParts(button).label.size.width).toBe(0);

  button.text = "Begin";
  scene.update();
  expectCenteredPair(button, 0);
  button.text = "";
  scene.update();
  expect(horizontalBounds(imageButtonParts(button).image)).toEqual([88, 112]);

  button.imageLayout = {
    marginEnd: 10,
    constraints: { endToEndOf: "$background" },
  };
  scene.update();
  expect(horizontalBounds(imageButtonParts(button).image)).toEqual([166, 190]);

  button.text = "Begin";
  button.imageLayout = { marginStart: 10 };
  const authored = button.imageLayout;
  scene.update();
  expectCenteredPair(button, 10);
  button.imageName = undefined;
  scene.update();
  expect(button.imageLayout).toBe(authored);
  expect(buttonParts(button).image).toBeUndefined();
  expect(horizontalBounds(buttonParts(button).label)).toEqual([75, 125]);
  button.imageName = "wide-arrow";
  scene.update();
  expectCenteredPair(button, 10);
});

test("uses declared image dimensions while pixels are pending and draws after recovery", async () => {
  const { game, scene } = await fixtures.scene();
  const asset = game.imageManager.getImage("arrow");
  const pixels = asset.canvaskitImage;
  asset.canvaskitImage = undefined;
  asset.status = M2ImageStatus.Deferred;
  const deferredLoad = controlDeferredImageLoad(game, pixels);
  const button = new Button({
    text: "Begin",
    position,
    imageName: "arrow",
    imageLayout: { marginStart: 10 },
  });
  scene.addChild(button);
  scene.update();
  expect(deferredLoad.prepare).toHaveBeenCalledTimes(1);
  expect(deferredLoad.prepare).toHaveBeenCalledWith(asset);
  expectCenteredPair(button, 10);
  const { canvas, drawImage } = canvasDouble();
  button.draw(canvas);
  expect(drawImage).not.toHaveBeenCalled();

  await deferredLoad.finish();
  scene.update();
  expectCenteredPair(button, 10);
  button.draw(canvas);
  expect(drawImage).toHaveBeenCalledTimes(1);
});

test("lets Sprite report missing and failed images", async () => {
  const { game, scene } = await fixtures.scene();
  const button = new Button({ text: "Begin", position, imageName: "missing" });
  scene.addChild(button);
  expect(() => scene.update()).toThrow(
    /could not create sprite.*image named missing has not been loaded/,
  );
  game.imageManager.getImage("arrow").status = M2ImageStatus.Error;
  button.imageName = "arrow";
  expect(() => scene.update()).toThrow(/Sprite .*image "arrow" failed to load/);
  button.imageName = "wide-arrow";
  scene.update();
  expectCenteredPair(button, 0);
});

test("keeps the text-only defaults, names and unconstrained hierarchy", async () => {
  const { scene } = await fixtures.scene();
  const button = new Button({ name: "legacy", text: "Begin", position });
  scene.addChild(button);
  scene.update();
  const { background, label, image } = buttonParts(button);
  expect(button.children).toEqual([background]);
  expect(background.children).toEqual([label]);
  expect(image).toBeUndefined();
  expect(background.name).toBe("__legacy-buttonRectangle");
  expect(label.name).toBe("__legacy-buttonLabel");
  expect(background.size).toEqual({ width: 200, height: 50 });
  expect(background.cornerRadius).toBe(9);
  expect(background.fillColor).toEqual(WebColors.Black);
  expect(label.fontColor).toEqual(WebColors.White);
  expect(label.fontSize).toBe(20);
  expect(background.layout).toEqual({});
  expect(label.layout).toEqual({});
  expect(label.absolutePosition).toEqual(position);
});

test("keeps existing Instructions next and back navigation on the text-only Buttons", async () => {
  const { game } = await fixtures.game();
  const scenes = Instructions.create({
    instructionScenes: [{ text: "Introduction" }, { text: "One more step" }],
    nextSceneTransition: Transition.none(),
    backSceneTransition: Transition.none(),
    postInstructionsScene: "after-instructions",
  });
  const after = new Scene({ name: "after-instructions" });
  game.addScenes([...scenes, after]);
  await game.start(scenes[0]);
  const canvas = document.querySelector("canvas#m2c2kit-canvas");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing canvas");

  const go = (buttonName: string, expectedScene: Scene) => {
    game.sceneManager.handleIncomingSceneTransitions();
    const current = game.currentScene;
    if (!current) throw new Error("Missing current scene");
    current.update();
    const button = current.descendant(buttonName);
    expect(button).toBeInstanceOf(Button);
    const { x, y } = button.absolutePosition;
    tap(canvas, x, y);
    game.sceneManager.handleIncomingSceneTransitions();
    expect(game.currentScene).toBe(expectedScene);
  };

  go("nextButton", scenes[1]);
  go("backButton", scenes[0]);
  go("nextButton", scenes[1]);
  go("nextButton", after);
});
