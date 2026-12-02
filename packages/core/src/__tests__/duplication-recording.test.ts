import { Button, Grid } from "@m2c2kit/addons";
import { Label, M2Node, Scene, Shape, Sprite, TextLine } from "..";
import { M2EventType, M2NodeNewEvent } from "../M2Event";
import {
  installParagraphDouble,
  useLayoutTestLifecycle,
} from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();
const rectangle = (name: string) =>
  new Shape({ name, rect: { width: 20, height: 10 } });

async function setup() {
  const game = fixtures.game();
  await game.initialize();
  game.canvasCssWidth = 400;
  game.canvasCssHeight = 800;
  installParagraphDouble(game);
  return game;
}

const primitiveFactories: Array<[string, () => M2Node]> = [
  [
    "TextLine",
    () => new TextLine({ text: "TEXT", fontName: "test", width: 80 }),
  ],
  ["Label", () => new Label({ text: "TEXT", fontName: "test" })],
  ["Shape", () => rectangle("shape")],
  ["Sprite", () => new Sprite({ imageName: "not-loaded-for-structural-test" })],
];

test.each(primitiveFactories)(
  "%s duplication records each constructor/attachment once and materializes a nested tree",
  async (_type, create) => {
    const game = await setup();
    game.eventStore.record();
    const scene = new Scene({ name: "recorded-scene" });
    game.addScene(scene);
    const original = create();
    const child = rectangle("child");
    child.addChild(rectangle("grandchild"));
    original.addChild(child);
    scene.addChild(original);
    const copy = original.duplicate("copy");
    scene.addChild(copy);

    const events = JSON.parse(JSON.stringify(game.eventStore.getEvents()));
    const constructorIds = events
      .filter((e: { type: string }) => e.type === M2EventType.NodeNew)
      .map((e: M2NodeNewEvent) => e.nodeOptions.uuid);
    expect(constructorIds).toHaveLength(7); // scene + two three-node subtrees
    expect(new Set(constructorIds).size).toBe(7);
    expect(
      events.filter(
        (e: { type: string }) => e.type === M2EventType.NodeAddChild,
      ),
    ).toHaveLength(6);

    const replayGame = await setup();
    replayGame.eventStore.replay(events);
    replayGame.eventMaterializer.materialize(
      replayGame.eventStore.dequeueEvents(Infinity),
    );
    const replay = replayGame.scenes.find((s) => s.uuid === scene.uuid);
    if (!replay) throw Error("missing restored scene");
    const replayCopy = replay.children.find((n) => n.uuid === copy.uuid);
    if (!replayCopy) throw Error("missing restored copy");
    expect(replayCopy.constructor.name).toBe(copy.constructor.name);
    expect(replayCopy.children).toHaveLength(1);
    expect(replayCopy.children[0].parent === replayCopy).toBe(true);
    expect(replayCopy.children[0].children).toHaveLength(1);
    expect(
      replayCopy.children[0].children[0].parent === replayCopy.children[0],
    ).toBe(true);
    expect(replayCopy.descendants.map((n) => n.uuid)).toEqual(
      copy.descendants.map((n) => n.uuid),
    );
    expect(new Set(replayGame.materializedNodes.map((n) => n.uuid)).size).toBe(
      7,
    );
    expect(replayGame.eventStore.eventQueueLength).toBe(0); // replay does not record its own attachments
    // This is a structural replay test; it deliberately does not initialize fonts/images.
  },
);

test.each(["Button", "uninitialized Grid", "initialized Grid"])(
  "%s scene copy records, materializes, and updates composite content",
  async (kind) => {
    const game = await setup();
    const scene = new Scene({ name: "source" });
    game.addScene(scene);
    const button = new Button({
      name: "button",
      text: "PRESS",
      fontName: "test",
    });
    if (kind === "Button") {
      scene.addChild(button);
    } else {
      const grid = new Grid({
        rows: 1,
        columns: 2,
        size: { width: 200, height: 100 },
      });
      const content = rectangle("content");
      content.addChild(rectangle("grandchild"));
      grid.addAtCell(content, 0, 0);
      grid.addAtCell(button, 0, 1);
      scene.addChild(grid);
      if (kind === "initialized Grid") scene.update();
    }

    game.eventStore.record();
    const copy = scene.duplicate("copy");
    game.addScene(copy);
    copy.update(); // complete normal generated-child creation before capturing the recording
    const events = JSON.parse(JSON.stringify(game.eventStore.getEvents()));
    const replayGame = await setup();
    replayGame.eventStore.replay(events);
    replayGame.eventMaterializer.materialize(
      replayGame.eventStore.dequeueEvents(Infinity),
    );
    const replay = replayGame.scenes.find((s) => s.uuid === copy.uuid);
    if (!replay) throw Error("missing restored scene");
    replay.update();
    expect(replay.children).toHaveLength(1);
    const text = replay.descendants
      .filter((n) => n instanceof Label)
      .map((n) => n.text);
    expect(text).toEqual(["PRESS"]);
    if (kind !== "Button") {
      const materialized = replayGame.materializedNodes;
      const content = materialized.find(
        (n) => n.uuid === (copy.children[0] as Grid).gridChildren[0].node.uuid,
      );
      if (!content) throw Error("missing restored content");
      expect(content.parent?.isPartOfComposite).toBe(true);
      expect(content.children).toHaveLength(1);
      expect(content.children[0].parent === content).toBe(true);
    }
    expect(replayGame.eventStore.eventQueueLength).toBe(0);
  },
);
