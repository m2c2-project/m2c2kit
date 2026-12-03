import { Button, ButtonOptions } from "@m2c2kit/addons";
import {
  Dimensions,
  Game,
  Guideline,
  Layout,
  M2EventType,
  M2NodeNewEvent,
  M2NodePropertyChangeEvent,
  RgbaColor,
  Scene,
  Shape,
  WebColors,
} from "@m2c2kit/core";
import {
  buttonParts,
  expectCenteredPair,
  horizontalBounds,
  imageButtonParts,
  useButtonFixture,
} from "./button-fixture";

const fixtures = useButtonFixture();

function nodeChanges(game: Game, node: Button) {
  return game.eventStore
    .getEvents()
    .filter(
      (event): event is M2NodePropertyChangeEvent =>
        event.type === M2EventType.NodePropertyChange &&
        (event as M2NodePropertyChangeEvent).uuid === node.uuid,
    );
}

async function replayByTimestamp(game: Game) {
  const { game: replay } = await fixtures.game();
  replay.eventStore.replay(
    JSON.parse(JSON.stringify(game.eventStore.getEvents())),
  );
  const recorded = replay.eventStore.dequeueEvents(Infinity);
  return function materialize(timestamp: number): Scene {
    replay.eventMaterializer.materialize(
      recorded.filter((event) => event.timestamp === timestamp),
    );
    const current = replay.scenes[0];
    current.update();
    return current;
  };
}

test("owns frozen authored layouts, leaves target nodes live and ignores equivalent replacements", async () => {
  const { game, scene } = await fixtures.scene({ recordEvents: true });
  const guide = new Guideline({
    orientation: "vertical",
    placement: { begin: 180 },
  });
  const textLayout = { marginEnd: 10, constraints: { endToStartOf: "$image" } };
  const imageLayout = { marginEnd: 2, constraints: { endToStartOf: guide } };
  const button = new Button({
    text: "Begin",
    imageName: "arrow",
    textLayout,
    imageLayout,
  });
  textLayout.marginEnd = 60;
  textLayout.constraints.endToStartOf = "$button";
  imageLayout.marginEnd = 50;
  expect(Object.isFrozen(textLayout)).toBe(false);
  expect(Object.isFrozen(imageLayout.constraints)).toBe(false);
  expect(Object.isFrozen(button.textLayout)).toBe(true);
  expect(Object.isFrozen(button.textLayout?.constraints)).toBe(true);
  expect(Object.isFrozen(button.imageLayout)).toBe(true);
  expect(Object.isFrozen(button.imageLayout?.constraints)).toBe(true);
  expect(() =>
    Object.assign(button.textLayout ?? {}, { marginEnd: 0 }),
  ).toThrow(TypeError);
  expect(() =>
    Object.assign(button.imageLayout?.constraints ?? {}, {
      endToStartOf: "$button",
    }),
  ).toThrow(TypeError);
  expect(Object.isFrozen(guide)).toBe(false);

  scene.addChild(guide);
  scene.addChild(button);
  scene.update();
  const { label, image } = imageButtonParts(button);
  expect(horizontalBounds(label)[1]).toBe(144);
  expect(horizontalBounds(image)[1]).toBe(178);
  expect(button.imageLayout?.constraints?.endToStartOf).toBe(guide);
  const changes = nodeChanges(game, button).length;
  button.text = "Begin";
  button.imageName = "arrow";
  button.textLayout = {
    constraints: { endToStartOf: "$image" },
    marginEnd: 10,
  };
  button.imageLayout = { constraints: { endToStartOf: guide }, marginEnd: 2 };
  expect(button.needsInitialization).toBe(false);
  guide.placement = { begin: 210 };
  scene.update();
  expect(imageButtonParts(button).image).toBe(image);
  expect(horizontalBounds(image)[1]).toBe(208);
  expect(nodeChanges(game, button)).toHaveLength(changes);
});

test("duplicates independent child layouts before initialization and rejects constrained subtrees afterward", async () => {
  const { scene } = await fixtures.scene();
  const original = new Button({
    name: "original",
    text: "Begin",
    imageName: "arrow",
    position: { x: 100, y: 50 },
    textLayout: { marginStart: 10, constraints: { startToEndOf: "$image" } },
    imageLayout: {
      marginStart: 12,
      constraints: { startToStartOf: "$background" },
    },
  });
  scene.addChild(original);
  const copy = original.duplicate("copy");
  expect(copy.uuid).not.toBe(original.uuid);
  expect(copy.imageName).toBe(original.imageName);
  for (const property of ["textLayout", "imageLayout"] as const) {
    expect(copy[property]).toEqual(original[property]);
    expect(copy[property]).not.toBe(original[property]);
    expect(copy[property]?.constraints).not.toBe(
      original[property]?.constraints,
    );
    expect(Object.isFrozen(copy[property])).toBe(true);
  }
  const sceneCopy = scene.duplicate("scene-copy");
  expect(sceneCopy.children).toHaveLength(1);
  expect(sceneCopy.children[0]).toBeInstanceOf(Button);
  expect(sceneCopy.children[0].uuid).not.toBe(original.uuid);
  expect(copy.children).toHaveLength(0);
  copy.position.y = 120;
  copy.imageLayout = {
    marginStart: 24,
    constraints: { startToStartOf: "$background" },
  };
  scene.addChild(copy);
  scene.update();
  const originalParts = imageButtonParts(original);
  const copyParts = imageButtonParts(copy);
  expect(horizontalBounds(originalParts.image)).toEqual([12, 36]);
  expect(horizontalBounds(copyParts.image)).toEqual([24, 48]);
  expect(copyParts.image.uuid).not.toBe(originalParts.image.uuid);
  expect(copyParts.label.layout.constraints?.startToEndOf).toBe(
    copyParts.image,
  );
  expect(originalParts.label.layout.constraints?.startToEndOf).toBe(
    originalParts.image,
  );
  expect(() => original.duplicate()).toThrow(
    /Cannot duplicate.*positional constraint/,
  );
  expect(() => scene.duplicate()).toThrow(
    /Cannot duplicate.*positional constraint/,
  );
});

test("preserves legacy duplication and the guard for an authored outer relationship", async () => {
  const { scene } = await fixtures.scene();
  const legacy = new Button({ name: "legacy", text: "Begin" });
  const earlyCopy = legacy.duplicate("early");
  scene.addChild(legacy);
  scene.addChild(earlyCopy);
  scene.update();
  const lateCopy = legacy.duplicate("late");
  scene.addChild(lateCopy);
  scene.update();
  for (const copy of [earlyCopy, lateCopy]) {
    const { label, image } = buttonParts(copy);
    expect(label.text).toBe("Begin");
    expect(label.layout).toEqual({});
    expect(label.uuid).not.toBe(buttonParts(legacy).label.uuid);
    expect(image).toBeUndefined();
  }
  expect(() => scene.duplicate()).not.toThrow();

  const constrained = new Button({
    name: "constrained",
    imageName: "arrow",
    layout: { constraints: { startToStartOf: scene } },
  });
  expect(() => constrained.duplicate()).toThrow(
    /positional constraint "startToStartOf"/,
  );
});

test("duplicates the Button and its scene after image removal while retaining the image layout", async () => {
  const { game, scene } = await fixtures.scene();
  const button = new Button({
    name: "removable-image",
    text: "Begin",
    imageName: "arrow",
    imageLayout: { marginStart: 10 },
    position: { x: 100, y: 50 },
  });
  scene.addChild(button);
  scene.update();
  expect(() => scene.duplicate()).toThrow(/positional constraint/);

  button.imageName = undefined;
  scene.update();
  const copy = button.duplicate("button-copy");
  const sceneCopy = scene.duplicate("scene-copy");
  game.addScene(sceneCopy);
  sceneCopy.update();
  const [copiedButton] = sceneCopy.children;
  if (!(copiedButton instanceof Button))
    throw new Error("Missing copied Button");
  expect(buttonParts(copiedButton).label.layout).toEqual({});
  expect(buttonParts(copiedButton).image).toBeUndefined();
  expect(copiedButton.imageLayout).toEqual({ marginStart: 10 });

  scene.addChild(copy);
  copy.imageName = "arrow";
  scene.update();
  expectCenteredPair(copy, 10);
  expect(buttonParts(button).image).toBeUndefined();
});

test("stores UUIDs in constructor metadata after the Button moves to a new scene", async () => {
  const { game, scene } = await fixtures.scene();
  const oldGuide = new Guideline({
    orientation: "vertical",
    placement: { begin: 80 },
  });
  const button = new Button({
    text: "Begin",
    imageName: "arrow",
    textLayout: { marginStart: 10, constraints: { startToStartOf: oldGuide } },
    imageLayout: { marginEnd: 6, constraints: { endToStartOf: oldGuide } },
  });
  const duplicate = button.duplicate();
  expect(duplicate.textLayout?.constraints?.startToStartOf).toBe(oldGuide);
  expect(duplicate.imageLayout?.constraints?.endToStartOf).toBe(oldGuide);
  scene.addChild(oldGuide);
  scene.addChild(button);
  scene.update();

  const newScene = new Scene({ name: "new-button-scene" });
  const newGuide = new Guideline({
    orientation: "vertical",
    placement: { begin: 180 },
  });
  game.addScene(newScene);
  newScene.addChild(newGuide);
  scene.removeChild(button);
  button.textLayout = {
    marginStart: 10,
    constraints: { startToStartOf: newGuide },
  };
  button.imageLayout = {
    marginEnd: 6,
    constraints: { endToStartOf: newGuide },
  };
  newScene.addChild(button);
  game.removeScene(scene);
  newScene.update();

  const { label, image } = imageButtonParts(button);
  expect(horizontalBounds(label)[0]).toBe(190);
  expect(horizontalBounds(image)[1]).toBe(174);
  expect(button.completeNodeOptions).toMatchObject({
    textLayout: { constraints: { startToStartOf: newGuide.uuid } },
    imageLayout: { constraints: { endToStartOf: newGuide.uuid } },
  });
  const storedOptions: ButtonOptions = button.options;
  const textTarget = storedOptions.textLayout?.constraints?.startToStartOf;
  const imageTarget = storedOptions.imageLayout?.constraints?.endToStartOf;
  expect(typeof textTarget).toBe("string");
  expect(typeof imageTarget).toBe("string");
  expect([textTarget, imageTarget]).toEqual([oldGuide.uuid, oldGuide.uuid]);
});

test("records detached layout snapshots and replays construction, edits, image removal and restoration", async () => {
  const { game, scene } = await fixtures.scene({ recordEvents: true });
  const guide = new Guideline({
    name: "guide",
    orientation: "vertical",
    placement: { begin: 190 },
  });
  const top = new Shape({
    name: "top",
    position: { x: 240, y: 32 },
    rect: { width: 10, height: 10 },
  });
  const textLayout = {
    width: Dimensions.MatchConstraint,
    marginStart: 16,
    marginEnd: 10,
    constraints: {
      startToStartOf: "$button",
      endToStartOf: "$image",
      topToTopOf: "$background",
    },
  };
  const imageLayout = {
    marginEnd: 6,
    constraints: { endToStartOf: guide, topToTopOf: top },
  };
  const button = new Button({
    name: "recorded-button",
    text: "Begin",
    imageName: "arrow",
    position: { x: 100, y: 50 },
    textLayout,
    imageLayout,
  });
  imageLayout.constraints.endToStartOf = new Guideline({
    orientation: "vertical",
    placement: { begin: 100 },
  });
  textLayout.constraints.endToStartOf = "$text";
  scene.addChild(guide);
  scene.addChild(top);
  scene.addChild(button);
  scene.update();

  const authored = button.completeNodeOptions;
  expect(authored.textLayout).toEqual({
    width: 0,
    marginStart: 16,
    marginEnd: 10,
    constraints: {
      startToStartOf: "$button",
      endToStartOf: "$image",
      topToTopOf: "$background",
    },
  });
  expect(authored.imageLayout).toEqual({
    marginEnd: 6,
    constraints: { endToStartOf: guide.uuid, topToTopOf: top.uuid },
  });
  expect(authored.textLayout?.constraints).not.toBe(
    button.textLayout?.constraints,
  );
  expect(authored.imageLayout?.constraints).not.toBe(
    button.imageLayout?.constraints,
  );
  expect(button.imageLayout?.constraints?.endToStartOf).toBe(guide);
  expect(horizontalBounds(imageButtonParts(button).label)).toEqual([16, 150]);
  expect(horizontalBounds(imageButtonParts(button).image)).toEqual([160, 184]);

  m2c2Globals.now = 16;
  const editedText: Layout = {
    marginStart: 12,
    constraints: { startToEndOf: "$image", bottomToBottomOf: top },
  };
  const editedImage = {
    marginStart: 10,
    constraints: { startToStartOf: "$background" },
  };
  button.textLayout = editedText;
  button.imageLayout = editedImage;
  button.imageName = "wide-arrow";
  editedText.marginStart = 100;
  editedImage.constraints.startToStartOf = "$button";
  scene.update();
  expect(horizontalBounds(imageButtonParts(button).image)).toEqual([10, 50]);
  expect(horizontalBounds(buttonParts(button).label)[0]).toBe(62);

  m2c2Globals.now = 32;
  button.textLayout = undefined;
  button.imageName = undefined;
  scene.update();
  expect(button.completeNodeOptions.imageName).toBeUndefined();
  expect(button.completeNodeOptions.textLayout).toBeUndefined();
  expect(buttonParts(button).image).toBeUndefined();
  expect(horizontalBounds(buttonParts(button).label)).toEqual([75, 125]);

  m2c2Globals.now = 48;
  button.imageName = "arrow";
  button.imageLayout = { marginStart: 10 };
  scene.update();
  expectCenteredPair(button, 10);

  const events = game.eventStore.getEvents();
  const created = events.filter(
    (event): event is M2NodeNewEvent => event.type === M2EventType.NodeNew,
  );
  expect(created.map((event) => event.nodeOptions.name)).toEqual([
    scene.name,
    guide.name,
    top.name,
    button.name,
  ]);
  const options = created.find(
    (event) => event.nodeOptions.name === button.name,
  )?.nodeOptions as ButtonOptions;
  expect(options.textLayout).toEqual(authored.textLayout);
  expect(options.imageLayout).toEqual(authored.imageLayout);
  expect(options.imageName).toBe("arrow");
  expect(nodeChanges(game, button)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        timestamp: 16,
        property: "textLayout",
        value: {
          marginStart: 12,
          constraints: { startToEndOf: "$image", bottomToBottomOf: top.uuid },
        },
      }),
      expect.objectContaining({
        timestamp: 16,
        property: "imageLayout",
        value: {
          marginStart: 10,
          constraints: { startToStartOf: "$background" },
        },
      }),
      expect.objectContaining({ timestamp: 32, property: "imageName" }),
    ]),
  );

  const materialize = await replayByTimestamp(game);
  const replayScene = materialize(0);
  const recreated = replayScene.descendant(button.name);
  if (!(recreated instanceof Button))
    throw new Error("Missing replayed Button");
  expect(recreated.uuid).toBe(button.uuid);
  const first = imageButtonParts(recreated);
  expect(first.label.layout.constraints?.endToStartOf).toBe(first.image);
  expect(first.label.layout.constraints?.topToTopOf).toBe(first.background);
  expect(recreated.textLayout?.constraints?.endToStartOf).toBe("$image");
  expect(recreated.imageLayout?.constraints?.endToStartOf).toBe(guide.uuid);
  expect(horizontalBounds(first.image)).toEqual([160, 184]);
  expect(horizontalBounds(first.label)).toEqual([16, 150]);

  materialize(16);
  const edited = imageButtonParts(recreated);
  expect(edited.image).not.toBe(first.image);
  expect(edited.label.layout.constraints?.startToEndOf).toBe(edited.image);
  expect(edited.image.layout.constraints?.startToStartOf).toBe(
    edited.background,
  );
  expect(horizontalBounds(edited.image)).toEqual([10, 50]);
  expect(horizontalBounds(edited.label)[0]).toBe(62);

  materialize(32);
  expect(recreated.imageName).toBeUndefined();
  expect(recreated.textLayout).toBeUndefined();
  expect(recreated.imageLayout?.constraints?.startToStartOf).toBe(
    "$background",
  );
  expect(buttonParts(recreated).image).toBeUndefined();
  expect(horizontalBounds(buttonParts(recreated).label)).toEqual([75, 125]);

  materialize(48);
  expectCenteredPair(recreated, 10);
});

test("duplicates and replays partial, enabled, and cleared outlines", async () => {
  const { game, scene } = await fixtures.scene({ recordEvents: true });
  const button = new Button({
    name: "recorded-outline",
    text: "Begin",
    strokeColor: WebColors.Red,
    lineWidth: Infinity,
  });
  scene.addChild(button);
  scene.update();
  const creation = game.eventStore
    .getEvents()
    .find(
      (event): event is M2NodeNewEvent =>
        event.type === M2EventType.NodeNew && event.target === button.uuid,
    );
  expect(creation?.nodeOptions).toMatchObject({ strokeColor: WebColors.Red });
  expect(creation?.nodeOptions).not.toHaveProperty("lineWidth");

  m2c2Globals.now = 16;
  const strokeColor = WebColors.Blue;
  button.strokeColor = strokeColor;
  button.lineWidth = 6;
  scene.update();
  expect(button.completeNodeOptions).toMatchObject({
    strokeColor,
    lineWidth: 6,
  });
  const outlinedCopy = button.duplicate();
  expect(outlinedCopy.strokeColor).toEqual(strokeColor);
  expect(outlinedCopy.strokeColor).not.toBe(button.strokeColor);
  expect(outlinedCopy.lineWidth).toBe(6);

  const enabledChangeCount = nodeChanges(game, button).length;
  button.strokeColor = [...strokeColor];
  button.lineWidth = 6;
  expect(button.needsInitialization).toBe(false);
  expect(nodeChanges(game, button)).toHaveLength(enabledChangeCount);

  m2c2Globals.now = 32;
  button.strokeColor = undefined;
  scene.update();
  expect(button.completeNodeOptions).toMatchObject({
    strokeColor: undefined,
    lineWidth: 6,
  });
  const widthOnlyCopy = button.duplicate();
  expect(widthOnlyCopy.strokeColor).toBeUndefined();
  expect(widthOnlyCopy.lineWidth).toBe(6);
  const clearedChangeCount = nodeChanges(game, button).length;
  button.strokeColor = undefined;
  expect(button.needsInitialization).toBe(false);
  expect(nodeChanges(game, button)).toHaveLength(clearedChangeCount);

  m2c2Globals.now = 48;
  button.strokeColor = strokeColor;
  button.lineWidth = Infinity;
  scene.update();
  const widthClear = nodeChanges(game, button).find(
    (event) => event.timestamp === 48 && event.property === "lineWidth",
  );
  expect(widthClear).toBeDefined();
  expect(widthClear).not.toHaveProperty("value");
  const normalizedChangeCount = nodeChanges(game, button).length;
  button.lineWidth = undefined;
  expect(button.needsInitialization).toBe(false);
  expect(nodeChanges(game, button)).toHaveLength(normalizedChangeCount);

  const materialize = await replayByTimestamp(game);
  for (const { timestamp, color, width, outlined } of [
    { timestamp: 0, color: WebColors.Red },
    { timestamp: 16, color: strokeColor, width: 6, outlined: true },
    { timestamp: 32, width: 6 },
    { timestamp: 48, color: strokeColor },
  ]) {
    const recreated = materialize(timestamp).descendant(button.name);
    if (!(recreated instanceof Button))
      throw new Error("Missing replayed Button");
    expect(recreated.uuid).toBe(button.uuid);
    expect(recreated.strokeColor).toEqual(color);
    expect(recreated.lineWidth).toBe(width);
    const { background } = buttonParts(recreated);
    expect(background.strokeColor).toEqual(outlined ? color : undefined);
    expect(background.lineWidth).toBe(outlined ? width : undefined);
  }
});

test("records and replays independent size snapshots for a detached Button and later resizes", async () => {
  const { game, scene } = await fixtures.scene({ recordEvents: true });
  const authoredSize = { width: 200, height: 50 };
  const button = new Button({
    name: "recorded-size",
    text: "Begin",
    size: authoredSize,
  });
  const originalOptions = button.completeNodeOptions;

  m2c2Globals.now = 16;
  button.size.height = 60;
  authoredSize.width = 250;
  scene.addChild(button);
  scene.update();
  const creation = game.eventStore
    .getEvents()
    .find(
      (event): event is M2NodeNewEvent =>
        event.type === M2EventType.NodeNew && event.target === button.uuid,
    );
  expect(creation?.nodeOptions).toMatchObject({
    size: { width: 200, height: 50 },
  });
  expect(originalOptions.size).toEqual({ width: 200, height: 50 });
  expect(buttonParts(button).background.size).toEqual({
    width: 200,
    height: 60,
  });

  m2c2Globals.now = 32;
  const resized = { width: 200, height: 80 };
  button.size = resized;
  resized.height = 90;
  expect(button.size).toEqual({ width: 200, height: 80 });
  const changes = nodeChanges(game, button);
  expect(
    changes
      .filter((event) => event.property === "size" && event.timestamp > 0)
      .map(({ timestamp, value }) => ({ timestamp, value })),
  ).toEqual([
    { timestamp: 16, value: { width: 200, height: 60 } },
    { timestamp: 32, value: { width: 200, height: 80 } },
  ]);
  button.size = { width: 200, height: 80 };
  button.size.width = 200;
  button.size.height = 80;
  expect(nodeChanges(game, button)).toHaveLength(changes.length);

  const materialize = await replayByTimestamp(game);
  const recreated = materialize(0).game.materializedNodes.find(
    (node) => node.uuid === button.uuid,
  );
  if (!(recreated instanceof Button))
    throw new Error("Missing replayed Button");
  expect(recreated.size).toEqual({ width: 200, height: 50 });
  materialize(16);
  expect(buttonParts(recreated).background.size).toEqual({
    width: 200,
    height: 60,
  });
  materialize(32);
  expect(buttonParts(recreated).background.size).toEqual({
    width: 200,
    height: 80,
  });
});

test("owns stroke colors and replays an explicitly assigned channel edit", async () => {
  const { game, scene } = await fixtures.scene({ recordEvents: true });
  const source: RgbaColor = [0, 0, 255, 1];
  const button = new Button({
    name: "recorded-stroke-color",
    text: "Begin",
    strokeColor: source,
    lineWidth: 6,
  });
  source[3] = 0;
  expect(button.strokeColor).toEqual(WebColors.Blue);
  scene.addChild(button);
  scene.update();

  const edited = button.strokeColor;
  if (edited === undefined) throw new Error("Missing stroke color");
  edited[3] = 0;
  expect(button.strokeColor).toEqual(WebColors.Blue);

  const originalChangeCount = nodeChanges(game, button).length;
  const transparent: RgbaColor = [0, 0, 255, 0];
  m2c2Globals.now = 16;
  button.strokeColor = edited;
  edited[3] = 0.5;
  scene.update();
  expect(button.strokeColor).toEqual(transparent);
  expect(buttonParts(button).background.strokeColor).toEqual(transparent);
  expect(nodeChanges(game, button).slice(originalChangeCount)).toEqual([
    expect.objectContaining({ property: "strokeColor", value: transparent }),
  ]);
  button.strokeColor = [...transparent];
  expect(button.needsInitialization).toBe(false);
  expect(nodeChanges(game, button)).toHaveLength(originalChangeCount + 1);

  const materialize = await replayByTimestamp(game);
  const recreated = materialize(0).descendant(button.name);
  if (!(recreated instanceof Button))
    throw new Error("Missing replayed Button");
  expect(recreated.strokeColor).toEqual(WebColors.Blue);
  expect(buttonParts(recreated).background.strokeColor).toEqual(WebColors.Blue);
  materialize(16);
  expect(recreated.strokeColor).toEqual(transparent);
  const { background } = buttonParts(recreated);
  expect(background.strokeColor).toEqual(transparent);
  expect(background.lineWidth).toBe(6);
});
