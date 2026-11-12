/// <reference path="./global-augmentation.d.ts" />
import { TestHelpers } from "./TestHelpers";
import {
  Game,
  GameOptions,
  ActivityLifecycleEvent,
  ActivityResultsEvent,
  Action,
  Scene,
  Shape,
  TrialSchema,
  Label,
  GameParameters,
  FontManager,
  ImageManager,
  M2Error,
  Uuid,
} from "..";
import { ActionContainer } from "../ActionContainer";
import { RepeatingActionContainer } from "../RepeatingActionContainer";

TestHelpers.createM2c2KitMock();

class Game1 extends Game {
  constructor() {
    const gameOptions: GameOptions = {
      name: "game1",
      id: "game1",
      publishUuid: "00000000-0000-0000-0000-000000000000",
      version: "0.1",
      showFps: true,
      width: 400,
      height: 800,
    };

    super(gameOptions);
  }

  async initialize() {
    await super.initialize();
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    const s = new Scene({
      name: "game1FirstScene",
    });
    game.addScene(s);
    game.entryScene = s;

    const rect1 = new Shape({
      rect: { size: { width: 100, height: 100 } },
      name: "myRect1",
      position: { x: 200, y: 200 },
    });
    s.addChild(rect1);
  }
}

class Game2 extends Game {
  constructor() {
    const gameOptions: GameOptions = {
      name: "game2",
      id: "game2",
      // different publishUuid than Game1
      publishUuid: "00000000-9999-0000-0000-000000000000",
      version: "0.1",
      showFps: true,
      width: 400,
      height: 800,
      stretch: true,
    };

    super(gameOptions);
  }

  async initialize() {
    await super.initialize();
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    const s = new Scene({
      name: "game2FirstScene",
    });
    game.addScene(s);
    game.entryScene = s;
  }
}

let g1: Game1;
let g2: Game2;

describe("GameOptions", () => {
  class Game3 extends Game {
    constructor() {
      // @ts-expect-error purposely missing id
      const gameOptions: GameOptions = {
        name: "game2",
        version: "0.1",
      };

      super(gameOptions);
    }
  }

  it("throws error if id is not provided", () => {
    const t = () => new Game3();
    expect(t).toThrow();
  });
});

describe("FontManager", () => {
  beforeEach(async () => {
    g1 = new Game1();
    TestHelpers.setupDomAndGlobals();
    await g1.initialize();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g1] });
    g1 = null!;
  });

  it("creates a FontManager", () => {
    expect(g1.fontManager).toBeInstanceOf(FontManager);
  });
});

describe("ImageManager", () => {
  beforeEach(async () => {
    g1 = new Game1();
    TestHelpers.setupDomAndGlobals();
    await g1.initialize();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g1] });
    g1 = null!;
  });

  it("creates an ImageManager", () => {
    expect(g1.imageManager).toBeInstanceOf(ImageManager);
  });
});

describe("parameters", () => {
  class Game4 extends Game {
    constructor() {
      const defaultParameters: GameParameters = {
        number_of_trials: {
          type: "integer",
          default: 5,
          description: "How many trials to run.",
        },
        show_fps: {
          type: "boolean",
          default: false,
          description: "Should the FPS be shown?",
        },
      };

      const gameOptions: GameOptions = {
        name: "game4",
        id: "game4",
        publishUuid: "00000000-0000-0000-0000-000000000000",
        version: "0.1",
        width: 400,
        height: 800,
        parameters: defaultParameters,
      };

      super(gameOptions);
    }
  }

  let g4: Game;
  beforeEach(async () => {
    g4 = new Game4();
    TestHelpers.setupDomAndGlobals();
    await g4.initialize();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g4] });
    g4 = null!;
  });

  it("setParameters sets a game parameter", () => {
    g4.setParameters({ number_of_trials: 10 });
    expect(g4.getParameter("number_of_trials")).toEqual(10);
  });

  it("setParameters warns to console when setting non-existent game parameter", () => {
    console.warn = jest.fn();
    g4.setParameters({ number_of_puppies: 10 });
    expect(console.warn).toHaveBeenCalled();
  });

  it("getParameter gets a game parameter", () => {
    const trials = g4.getParameter("number_of_trials");
    expect(trials).toEqual(5);
  });

  it("getParameter throws error when getting a non-existent game parameter", () => {
    const t = () => g4.getParameter("number_of_puppies");
    expect(t).toThrow();
  });

  it("getParameterOrFallback gets an existing game parameter", () => {
    const trials = g4.getParameterOrFallback("number_of_trials", 10);
    expect(trials).toEqual(5);
  });

  it("getParameterOrFallback gets fallback for non-existent game parameter", () => {
    const trials = g4.getParameterOrFallback("number_of_puppies", 10);
    expect(trials).toEqual(10);
  });

  it("hasParameter returns true for existing parameter", () => {
    expect(g4.hasParameter("number_of_trials")).toEqual(true);
  });

  it("hasParameter returns false for non-existing parameter", () => {
    expect(g4.hasParameter("number_of_puppies")).toEqual(false);
  });
});

describe("scene add/remove", () => {
  beforeEach(async () => {
    g1 = new Game1();
    await g1.initialize();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g1] });
    g1 = null!;
  });

  it("addScene adds a scene", () => {
    const addedScene = new Scene({
      name: "addedScene",
    });
    g1.addScene(addedScene);
    expect(g1.scenes).toContain(addedScene);
  });

  it("addScenes adds multiple scenes", () => {
    const addedScene = new Scene({
      name: "addedScene",
    });
    const addedScene2 = new Scene({
      name: "addedScene2",
    });

    g1.addScenes([addedScene, addedScene2]);
    expect(g1.scenes).toContain(addedScene);
    expect(g1.scenes).toContain(addedScene2);
  });

  it("removeScene removes a scene by object", () => {
    const addedScene = new Scene({
      name: "addedScene",
    });
    g1.addScene(addedScene);
    g1.removeScene(addedScene);
    expect(g1.scenes).not.toContain(addedScene);
  });

  it("removeScene removes a scene by name", () => {
    const addedScene = new Scene({
      name: "addedScene",
    });
    g1.addScene(addedScene);
    g1.removeScene("addedScene");
    expect(g1.scenes).not.toContain(addedScene);
  });

  it("removeScene throws error when removing a non-added scene by object", () => {
    const nonAddedScene = new Scene({
      name: "addedScene",
    });
    const t = () => g1.removeScene(nonAddedScene);
    expect(t).toThrow();
  });

  it("removeScene throws error when removing a non-added scene by name", () => {
    const t = () => g1.removeScene("not added scene");
    expect(t).toThrow();
  });
});

describe("presentScene", () => {
  beforeEach(async () => {
    g1 = new Game1();
    await g1.initialize();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g1] });
    g1 = null!;
  });

  it("presentScene throws error if non-added scene is presented by name", () => {
    const t = () => g1.presentScene("not added scene");
    expect(t).toThrow();
  });

  it("presentScene throws error if non-added scene is presented by object", () => {
    const addedScene = new Scene({
      name: "nonAddedScene",
    });
    const t = () => g1.presentScene(addedScene);
    expect(t).toThrow();
  });
});

describe("actions", () => {
  beforeEach(async () => {
    g1 = new Game1();
    g2 = new Game2();
    TestHelpers.setupDomAndGlobals();
    await g1.initialize();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g1, g2] });
    g1 = null!;
    g2 = null!;
  });

  it("shape completes move from 200, 200 to 50, 50", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 66;
    const rect1 = g1.nodes.filter((e) => e.name === "myRect1").find(Boolean);
    if (!rect1) {
      throw new Error("rect1 undefined");
    }
    rect1.run(Action.move({ point: { x: 50, y: 50 }, duration: 1000 }));
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    expect(rect1.position).toEqual({ x: 50, y: 50 });
  });

  it("shape is exactly midway halfway through move from 200, 200 to 50, 50", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    /**
     * Why 35 frames? The game loop begins and 4 preliminary frames are done:
     * 3 to warm up shaders, and 1 to hide the loader elements. For these
     * first 4 frames, game time is NOT updated.
     *
     * The next loop call is the first true frame that is part of the game
     * presented to the user. This is frame 5. During this first true frame
     * loop call, the action is queued to run. It will begin movement on the
     * next loop pass. Thus, we need 30 MORE frames (frames 6 to 35) to get
     * halfway through the 1000 ms action. This is a total of 35 frames.
     */
    TestHelpers.maxRequestedFrames = 35;
    const rect1 = g1.nodes.filter((e) => e.name === "myRect1").find(Boolean);
    if (!rect1) {
      throw new Error("rect1 undefined");
    }

    rect1.run(Action.move({ point: { x: 50, y: 50 }, duration: 1000 }));
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    expect(Math.round(rect1.position.x)).toEqual(125);
    expect(Math.round(rect1.position.y)).toEqual(125);
  });

  it("shape scales from .8 to .5", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 66;
    const rect1 = g1.nodes.filter((e) => e.name === "myRect1").find(Boolean);
    if (!rect1) {
      throw new Error("rect1 undefined");
    }
    rect1.scale = 0.8;
    rect1.run(Action.scale({ scale: 0.5, duration: 1000 }));
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    expect(rect1.scale).toEqual(0.5);
  });

  it("shape scales from .8 to .5 and inherits parent scale", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 66;
    const rect1 = g1.nodes.filter((e) => e.name === "myRect1").find(Boolean);
    if (!rect1) {
      throw new Error("rect1 undefined");
    }
    rect1.scale = 0.6;

    const newRect = new Shape({
      rect: { size: { width: 100, height: 100 } },
      name: "newRect",
      position: { x: 200, y: 200 },
      scale: 0.8,
    });
    rect1.addChild(newRect);

    newRect.run(Action.scale({ scale: 0.5, duration: 1000 }));
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    /**
     * .6 parent scale * child scale to . 5 = .3
     * may be some rounding error, so use toBeCloseTo 6 digits
     */
    expect(newRect.absoluteScale).toBeCloseTo(0.3, 6);
  });

  it("shape alpha fades from .5 to .1", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 66;
    const rect1 = g1.nodes.filter((e) => e.name === "myRect1").find(Boolean);
    if (!rect1) {
      throw new Error("rect1 undefined");
    }
    rect1.alpha = 0.5;
    rect1.run(Action.fadeAlpha({ alpha: 0.1, duration: 1000 }));
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    expect(rect1.alpha).toEqual(0.1);
  });

  it("shape alpha fades from .5 to .1 and inherits parent alpha", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 66;
    const rect1 = g1.nodes.filter((e) => e.name === "myRect1").find(Boolean);
    if (!rect1) {
      throw new Error("rect1 undefined");
    }
    rect1.alpha = 0.8;

    const newRect = new Shape({
      rect: { size: { width: 100, height: 100 } },
      name: "newRect",
      position: { x: 200, y: 200 },
      alpha: 0.5,
    });
    rect1.addChild(newRect);

    newRect.run(Action.fadeAlpha({ alpha: 0.1, duration: 1000 }));
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    /**
     * .8 parent alpha * child fadeAlpha to . 1 = .08
     * may be some rounding error, so use toBeCloseTo 6 digits
     */
    expect(newRect.absoluteAlpha).toBeCloseTo(0.08, 6);
  });

  it("shape rotates from pi/2 to 0 (toAngle)", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 66;
    const rect1 = g1.nodes.filter((e) => e.name === "myRect1").find(Boolean);
    if (!rect1) {
      throw new Error("rect1 undefined");
    }
    rect1.zRotation = Math.PI / 2;
    rect1.run(Action.rotate({ toAngle: 0, duration: 1000 }));
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    expect(rect1.zRotation).toBeCloseTo(0, 6);
  });

  it("shape rotates additional pi/2 radians (byAngle)", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 66;
    const rect1 = g1.nodes.filter((e) => e.name === "myRect1").find(Boolean);
    if (!rect1) {
      throw new Error("rect1 undefined");
    }
    rect1.zRotation = Math.PI / 2;
    rect1.run(Action.rotate({ byAngle: Math.PI / 2, duration: 1000 }));
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    expect(rect1.zRotation).toBeCloseTo(Math.PI, 6);
  });

  it("action are reusable", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 70;
    const rect1 = g1.nodes.filter((e) => e.name === "myRect1").find(Boolean);
    if (!rect1) {
      throw new Error("rect1 undefined");
    }
    const scene1 = g1.scenes[0];
    const rect2 = new Shape({
      rect: { size: { width: 10, height: 10 } },
      name: "myRect2",
      position: { x: 300, y: 300 },
    });
    scene1.addChild(rect2);
    const moveAction = Action.move({ point: { x: 50, y: 50 }, duration: 1000 });

    rect1.run(moveAction);
    rect2.run(moveAction);
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );

    // when action is reused, it is cloned, so the actions are not the same object
    expect(rect1.actions[0]).not.toBe(rect2.actions[0]);
    // but the results are the same
    expect(rect1.position).toEqual({ x: 50, y: 50 });
    expect(rect2.position).toEqual({ x: 50, y: 50 });
  });

  it("reused actions run independently", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 30;
    const rect1 = g1.nodes.filter((e) => e.name === "myRect1").find(Boolean);
    if (!rect1) {
      throw new Error("rect1 undefined");
    }
    const scene1 = g1.scenes[0];
    const rect2 = new Shape({
      rect: { size: { width: 10, height: 10 } },
      name: "myRect2",
      position: { x: 300, y: 300 },
    });
    scene1.addChild(rect2);
    const moveAction = Action.move({ point: { x: 50, y: 50 }, duration: 1000 });

    rect1.run(moveAction);
    rect2.run(moveAction);
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );

    /**
     * The two rects reuse the same action, but are starting from different
     * positions. Thus, when we don't allow the actions to run to completion
     * (duration is 1000ms or 60 frames, but we only run for 30 frames since we
     * set TestHelpers.maxRequestedFrames = 30), the rects should be in
     * different positions midway through the action (although they will end up
     * in the same position at the end of the action).
     */
    expect(rect1.position.x).not.toEqual(rect2.position.x);
    expect(rect1.position.y).not.toEqual(rect2.position.y);
  });

  it("custom action calls callback", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 10;
    const scene1 = g1.scenes[0];
    const callbackFunction = jest.fn();

    scene1.run(
      Action.custom({
        callback: () => {
          callbackFunction();
        },
      }),
    );
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    expect(callbackFunction).toHaveBeenCalled();
  });

  it("wait action waits", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 500;
    const scene1 = g1.scenes[0];
    let startTime = 0;
    let endTime = 0;
    scene1.run(
      Action.sequence([
        Action.custom({
          callback: () => {
            startTime = performance.now();
          },
        }),
        Action.wait({ duration: 1000 }),
        Action.custom({
          callback: () => {
            endTime = performance.now();
          },
        }),
      ]),
    );
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    TestHelpers.expectValueToBeWithinTolerance(
      endTime - startTime,
      1000,
      Math.round(TestHelpers.FRAME_DURATION_MS),
    );
  });

  it("sequence action does actions in sequence", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 500;
    const scene1 = g1.scenes[0];
    let startTime = 0;
    let endTime = 0;
    scene1.run(
      Action.sequence([
        Action.custom({
          callback: () => {
            startTime = performance.now();
          },
        }),
        Action.wait({ duration: 1000 }),
        Action.wait({ duration: 500 }),
        Action.wait({ duration: 200 }),
        Action.custom({
          callback: () => {
            endTime = performance.now();
          },
        }),
      ]),
    );
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    TestHelpers.expectValueToBeWithinTolerance(
      endTime - startTime,
      1700,
      Math.round(TestHelpers.FRAME_DURATION_MS),
    );
    expect(scene1.actions[0].completed).toBe(true);
  });

  it("group action does actions in parallel", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 500;
    const scene1 = g1.scenes[0];
    let startTime = 0;
    let endTime1 = 0;
    let endTime2 = 0;
    let overallEndTime = 0;
    scene1.run(
      Action.sequence([
        Action.custom({
          callback: () => {
            startTime = performance.now();
          },
        }),
        Action.group([
          Action.sequence([
            Action.wait({ duration: 500 }),
            Action.custom({
              callback: () => {
                endTime1 = performance.now();
              },
            }),
          ]),
          Action.sequence([
            Action.wait({ duration: 1200 }),
            Action.custom({
              callback: () => {
                endTime2 = performance.now();
              },
            }),
          ]),
        ]),
        Action.custom({
          callback: () => {
            overallEndTime = performance.now();
          },
        }),
      ]),
    );
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    TestHelpers.expectValueToBeWithinTolerance(
      endTime1 - startTime,
      500,
      Math.round(TestHelpers.FRAME_DURATION_MS),
    );
    TestHelpers.expectValueToBeWithinTolerance(
      endTime2 - startTime,
      1200,
      Math.round(TestHelpers.FRAME_DURATION_MS),
    );
    TestHelpers.expectValueToBeWithinTolerance(
      overallEndTime - startTime,
      1200,
      Math.round(TestHelpers.FRAME_DURATION_MS),
    );
    expect(scene1.actions[0].completed).toBe(true);
  });

  it("repeat action executes wait action multiple times", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 500;
    const scene1 = g1.scenes[0];
    let startTime = 0;
    let endTime = 0;

    scene1.run(
      Action.sequence([
        Action.custom({
          callback: () => {
            startTime = performance.now();
          },
        }),
        Action.repeat({ count: 3, action: Action.wait({ duration: 500 }) }),
        Action.custom({
          callback: () => {
            endTime = performance.now();
          },
        }),
      ]),
    );
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    TestHelpers.expectValueToBeWithinTolerance(
      endTime - startTime,
      1500,
      Math.round(TestHelpers.FRAME_DURATION_MS),
    );
    expect(scene1.actions[0].completed).toBe(true);
    expect(
      (
        (scene1.actions[0] as ActionContainer)
          .children[1] as RepeatingActionContainer
      ).completedRepetitions,
    ).toBe(3);
  });

  it("repeat action calls custom action multiple times", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 100;
    const scene1 = g1.scenes[0];
    const callbackFunction = jest.fn();
    scene1.run(
      Action.repeat({
        count: 5,
        action: Action.custom({ callback: callbackFunction }),
      }),
    );
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    expect(callbackFunction).toHaveBeenCalledTimes(5);
  });

  it("repeat forever action does not complete", async () => {
    TestHelpers.perfCounter = 0;
    TestHelpers.requestedFrames = 0;
    TestHelpers.maxRequestedFrames = 1000;
    const scene1 = g1.scenes[0];
    scene1.run(
      Action.repeatForever({ action: Action.wait({ duration: 500 }) }),
    );
    await g1.start();
    console.debug(
      `frames requested: ${TestHelpers.requestedFrames}, elapsed virtual milliseconds: ${TestHelpers.perfCounter}`,
    );
    expect(scene1.actions[0].completed).toBe(false);
    // run for 1000 frames (16,666 ms), with a 500 ms wait each time, we'd expect at least 30 repetitions
    expect(
      (scene1.actions[0] as RepeatingActionContainer).completedRepetitions,
    ).toBeGreaterThan(30);
  });
});

describe("Game start", () => {
  beforeEach(async () => {
    g1 = new Game1();
    g2 = new Game2();
    TestHelpers.setupDomAndGlobals();
    await g1.initialize();
    await g2.initialize();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g1, g2] });
    g1 = null!;
    g2 = null!;
  });

  it("throws error if entryScene as object has not been added to game", async () => {
    g1.entryScene = new Scene();
    await expect(g1.start()).rejects.toThrow();
  });

  it("throws error if entryScene as name has not been added to game", async () => {
    g1.entryScene = "not added scene";
    await expect(g1.start()).rejects.toThrow();
  });

  it("scales down on smaller screen that is half the size", async () => {
    global.window.innerWidth = 200;
    global.window.innerHeight = 400;
    await g1.start();
    expect(m2c2Globals.rootScale).toBe(0.5);
  });

  it("scales down on smaller screen with different aspect ratio", async () => {
    global.window.innerWidth = 400;
    global.window.innerHeight = 200;
    await g1.start();
    expect(m2c2Globals.rootScale).toBe(0.25);
  });

  it("scales up on larger screen that is double the size when stretch is true", async () => {
    global.window.innerWidth = 800;
    global.window.innerHeight = 1600;
    await g1.start();
    g1.stop();
    await g2.start();
    expect(m2c2Globals.rootScale).toBe(2);
  });

  it("scales up on larger screen with different aspect ratio when stretch is true", async () => {
    global.window.innerWidth = 1200;
    global.window.innerHeight = 1200;
    await g1.start();
    g1.stop();
    await g2.start();
    expect(m2c2Globals.rootScale).toBe(1.5);
  });

  it("registers dynamic sizing resize listeners by default", async () => {
    const addEventListenerSpy = jest.spyOn(window, "addEventListener");
    const removeDpiListener = jest.fn();
    (window.matchMedia as jest.Mock).mockImplementationOnce((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: removeDpiListener,
      dispatchEvent: jest.fn(),
    }));

    await g1.start();

    expect(addEventListenerSpy).toHaveBeenCalledWith(
      "resize",
      expect.any(Function),
    );
    expect(window.matchMedia).toHaveBeenCalledWith(
      `(resolution: ${window.devicePixelRatio}dppx)`,
    );

    g1.stop();

    expect(removeDpiListener).toHaveBeenCalledWith(
      "change",
      expect.any(Function),
    );

    addEventListenerSpy.mockRestore();
  });

  it("does not register dynamic sizing resize listeners when disabled", async () => {
    class StaticSizingGame extends Game {
      constructor() {
        const gameOptions: GameOptions = {
          name: "staticSizingGame",
          id: "staticSizingGame",
          publishUuid: "00000000-0000-0000-0000-000000000000",
          version: "0.1",
          width: 400,
          height: 800,
          dynamicSizing: false,
        };

        super(gameOptions);
      }

      async initialize() {
        await super.initialize();
        const scene = new Scene({
          name: "staticSizingScene",
        });
        this.addScene(scene);
        this.entryScene = scene;
      }
    }

    const addEventListenerSpy = jest.spyOn(window, "addEventListener");
    const staticSizingGame = new StaticSizingGame();

    try {
      await staticSizingGame.initialize();
      await staticSizingGame.start();

      expect(addEventListenerSpy).not.toHaveBeenCalledWith(
        "resize",
        expect.any(Function),
      );
      expect(window.matchMedia).not.toHaveBeenCalled();
    } finally {
      staticSizingGame.stop();
      addEventListenerSpy.mockRestore();
    }
  });

  it("does not register dynamic sizing resize listeners when disabled by parameter", async () => {
    const addEventListenerSpy = jest.spyOn(window, "addEventListener");

    try {
      g1.setParameters({ dynamic_sizing: false });
      await g1.start();

      expect(addEventListenerSpy).not.toHaveBeenCalledWith(
        "resize",
        expect.any(Function),
      );
      expect(window.matchMedia).not.toHaveBeenCalled();
    } finally {
      addEventListenerSpy.mockRestore();
    }
  });
});

describe("free nodes", () => {
  beforeEach(async () => {
    g1 = new Game1();
    g2 = new Game2();

    g1.addFreeNode(new Shape({ circleOfRadius: 10, name: "the-circle" }));
    TestHelpers.setupDomAndGlobals();
    await g1.initialize();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g1, g2] });
    g1 = null!;
    g2 = null!;
  });

  it("removes all free nodes", () => {
    const game = g1;
    const label = new Label({ text: "label text" });
    game.addFreeNode(label);
    game.removeAllFreeNodes();
    expect(game.freeNodes.length).toBe(0);
  });

  it("adds a free node", () => {
    const game = g1;
    const label = new Label({ text: "label text" });
    game.addFreeNode(label);
    expect(game.freeNodes.length).toBe(2);
  });

  it("adds a free node and removes free node by object", () => {
    const game = g1;
    const label = new Label({ text: "label text" });
    game.addFreeNode(label);
    game.removeFreeNode(label);
    expect(game.freeNodes.length).toBe(1);
  });

  it("adds a free node and removes free node by name", () => {
    const game = g1;
    const label = new Label({ text: "label text", name: "the-label" });
    game.addFreeNode(label);
    game.removeFreeNode("the-label");
    expect(game.freeNodes.length).toBe(1);
  });

  it("throws error when attempting to remove node object that has not been added as a free node", () => {
    const game = g1;
    const label = new Label({ text: "label text", name: "the-label" });
    const t = () => game.removeFreeNode(label);
    expect(t).toThrow();
  });

  it("throws error when attempting to remove node name that has not been added as a free node", () => {
    const game = g1;
    const t = () => game.removeFreeNode("some-node");
    expect(t).toThrow();
  });
});

class Game3 extends Game {
  constructor() {
    const trialSchema: TrialSchema = {
      boolean_data: {
        type: "boolean",
      },
      string_data: {
        type: "string",
      },
      integer_data: {
        type: "integer",
      },
      number_data: {
        type: "number",
      },
      object_data: {
        type: "object",
      },
      array_data: {
        type: "array",
      },
      null_data: {
        type: "null",
      },
      string_or_null_data: {
        type: ["string", "null"],
      },
    };

    const gameOptions: GameOptions = {
      name: "game3",
      id: "game3",
      publishUuid: "00000000-0000-0000-0000-000000000000",
      version: "0.1",
      width: 400,
      height: 800,
      trialSchema: trialSchema,
    };

    super(gameOptions);
  }

  async initialize() {
    await super.initialize();
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const game = this;
    const s = new Scene({
      name: "game1FirstScene",
    });
    game.addScene(s);
    game.entryScene = s;
  }
}

let g3: Game3;

describe("addTrialData", () => {
  beforeEach(async () => {
    g3 = new Game3();
    TestHelpers.setupDomAndGlobals();
    await g3.initialize();
    await g3.start();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g3] });
    g3 = null!;
  });

  it("adds boolean data", () => {
    g3.addTrialData("boolean_data", true);
    expect(g3.data.trials[0].boolean_data).toBe(true);
  });

  it("adds string data", () => {
    g3.addTrialData("string_data", "hello");
    expect(g3.data.trials[0].string_data).toBe("hello");
  });

  it("adds integer data", () => {
    g3.addTrialData("integer_data", 10);
    expect(g3.data.trials[0].integer_data).toBe(10);
  });

  it("adds number data", () => {
    g3.addTrialData("number_data", 5.5);
    expect(g3.data.trials[0].number_data).toBeCloseTo(5.5);
  });

  it("adds object data", () => {
    g3.addTrialData("object_data", { a: 1, b: 2 });
    expect(g3.data.trials[0].object_data).toEqual({ a: 1, b: 2 });
  });

  it("adds array data", () => {
    g3.addTrialData("array_data", [1, 2, 3]);
    expect(g3.data.trials[0].array_data).toEqual([1, 2, 3]);
  });

  it("adds null data", () => {
    g3.addTrialData("null_data", null);
    expect(g3.data.trials[0].null_data).toBe(null);
  });

  it("adds undefined data", () => {
    g3.addTrialData("null_data", undefined);
    expect(g3.data.trials[0].null_data).toBe(undefined);
  });

  it("adds string data to string | null schema", () => {
    g3.addTrialData("string_or_null_data", "hello");
    expect(g3.data.trials[0].string_or_null_data).toBe("hello");
  });

  it("throws error when adding string data to boolean schema", () => {
    const t = () => g3.addTrialData("boolean_data", "hello");
    expect(t).toThrow(Error);
  });

  it("throws error when adding null data to boolean schema", () => {
    const t = () => g3.addTrialData("boolean_data", null);
    expect(t).toThrow();
  });

  it("throws error when adding non-integer number to integer schema", () => {
    const t = () => g3.addTrialData("integer_data", 5.5);
    expect(t).toThrow();
  });

  it("throws error when adding to non-existent variable", () => {
    const t = () => g3.addTrialData("pizzas_eaten", 2);
    expect(t).toThrow();
  });
});

describe("DataManager.addTrialFile", () => {
  beforeEach(async () => {
    g3 = new Game3();
    TestHelpers.setupDomAndGlobals();
    await g3.initialize();
    await g3.start();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g3] });
    g3 = null!;
  });

  it("stores the original File reference and creates a current trial", () => {
    const file = new File(["audio"], "response.webm", {
      type: "audio/webm",
      lastModified: 123,
    });

    g3.dataManager.addTrialFile(file);

    expect(g3.dataManager.files).toHaveLength(1);
    expect(g3.dataManager.files[0].file).toBe(file);
    expect(g3.data.trials).toHaveLength(1);
    expect(g3.data.trials[0].document_uuid).toEqual(
      g3.dataManager.files[0].documentUuid,
    );
    expect(g3.data.trials[0].boolean_data).toBeNull();
  });

  it("generates a unique attachment UUID after validation and preserves it across snapshots and trials", () => {
    const file = new File(["bytes"], "response.bin", {
      type: "application/octet-stream",
    });
    const generate = jest.spyOn(Uuid, "generate");
    expect(() =>
      g3.addTrialFile(new File([], "", { type: "text/plain" })),
    ).toThrow();
    expect(generate).not.toHaveBeenCalled();
    const events: ActivityResultsEvent[] = [];
    g3.onData((event) => events.push(event));
    g3.addTrialFile(file);
    const attachment = g3.dataManager.files[0];
    expect(Uuid.isValid(attachment.fileUuid)).toBe(true);
    expect(() => g3.addTrialFile(file)).toThrow();
    expect(g3.dataManager.files).toHaveLength(1);
    g3.trialComplete();
    expect(events[0].newFiles[0]).toBe(attachment);
    expect(events[0].files[0].fileUuid).toBe(attachment.fileUuid);
    g3.addTrialFile(file);
    g3.trialComplete();
    expect(events[1].newFiles[0].fileUuid).not.toBe(attachment.fileUuid);
    expect(events[1].newFiles[0].file).toBe(file);
    expect(events[0].newFiles[0].fileUuid).toBe(attachment.fileUuid);
    expect(g3.dataManager.getFilesForDocument(attachment.documentUuid)[0]).toBe(
      attachment,
    );
    generate.mockRestore();
  });

  it("adds later trial data to the trial created by a file", () => {
    const file = new File(["audio"], "response.webm", {
      type: "audio/webm",
    });

    g3.dataManager.addTrialFile(file);
    const documentUuid = g3.data.trials[0].document_uuid;
    g3.dataManager.addTrialData("string_data", "response");

    expect(g3.data.trials).toHaveLength(1);
    expect(g3.data.trials[0].document_uuid).toBe(documentUuid);
    expect(g3.data.trials[0].string_data).toBe("response");
  });

  it("creates a file-only trial when no trial schema is configured", () => {
    g3.options.trialSchema = undefined;
    const file = new File(["audio"], "response.webm", {
      type: "audio/webm",
    });

    g3.dataManager.addTrialFile(file);

    expect(g3.data.trials).toHaveLength(1);
    expect(g3.data.trials[0].data_type).toBe("trial");
    expect(g3.data.trials[0].document_uuid).toBe(
      g3.dataManager.files[0].documentUuid,
    );
  });

  it("allows zero-byte files and preserves file order", () => {
    const firstFile = new File([], "first.txt", { type: "text/plain" });
    const secondFile = new File(["second"], "second.txt", {
      type: "text/plain",
    });

    g3.dataManager.addTrialFile(firstFile);
    g3.dataManager.addTrialFile(secondFile);

    expect(g3.dataManager.files.map(({ file }) => file)).toEqual([
      firstFile,
      secondFile,
    ]);
    expect(firstFile.size).toBe(0);
  });

  it("rejects non-Files, empty names, empty types, and exact duplicates", () => {
    expect(() =>
      g3.dataManager.addTrialFile({ name: "not-a-file" } as File),
    ).toThrow(M2Error);
    expect(() =>
      g3.dataManager.addTrialFile(
        new File(["value"], "", { type: "text/plain" }),
      ),
    ).toThrow(M2Error);
    expect(() =>
      g3.dataManager.addTrialFile(new File(["value"], "value.txt")),
    ).toThrow(M2Error);

    const file = new File(["first"], "value.txt", { type: "text/plain" });
    g3.dataManager.addTrialFile(file);
    expect(() =>
      g3.dataManager.addTrialFile(
        new File(["second"], "value.txt", { type: "text/plain" }),
      ),
    ).toThrow(M2Error);
  });

  it("uses exact, case-sensitive filename matching and allows the name in another trial", () => {
    g3.dataManager.addTrialFile(
      new File(["first"], "Photo.jpg", { type: "image/jpeg" }),
    );
    g3.dataManager.addTrialFile(
      new File(["second"], "photo.jpg", { type: "image/jpeg" }),
    );
    g3.dataManager.incrementTrialIndex();
    g3.dataManager.addTrialFile(
      new File(["third"], "Photo.jpg", { type: "image/jpeg" }),
    );

    expect(g3.dataManager.files).toHaveLength(3);
  });

  it("returns a stable, insertion-ordered document snapshot", () => {
    const firstFile = new File(["first"], "first.txt", { type: "text/plain" });
    const secondFile = new File(["second"], "second.txt", {
      type: "text/plain",
    });
    g3.dataManager.addTrialFile(firstFile);
    const documentUuid = g3.dataManager.files[0].documentUuid;
    const snapshot = g3.dataManager.getFilesForDocument(documentUuid);

    g3.dataManager.addTrialFile(secondFile);

    expect(snapshot.map(({ file }) => file)).toEqual([firstFile]);
    expect(g3.dataManager.getFilesForDocument(documentUuid)).toEqual([
      {
        fileUuid: g3.dataManager.files[0].fileUuid,
        documentUuid,
        file: firstFile,
      },
      {
        fileUuid: g3.dataManager.files[1].fileUuid,
        documentUuid,
        file: secondFile,
      },
    ]);
  });

  it("clears files when data is initialized", () => {
    g3.dataManager.addTrialFile(
      new File(["value"], "value.txt", { type: "text/plain" }),
    );

    g3.dataManager.initializeData();

    expect(g3.dataManager.files).toEqual([]);
    expect(g3.dataManager.trialIndex).toBe(0);
    expect(g3.dataManager.data.trials).toEqual([]);
  });
});

describe("Game trial files in result events", () => {
  beforeEach(async () => {
    g3 = new Game3();
    TestHelpers.setupDomAndGlobals();
    await g3.initialize();
    await g3.start();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g3] });
    g3 = null!;
  });

  it("emits stable explicit trial/scoring identities matching serialized content", () => {
    const events: ActivityResultsEvent[] = [];
    g3.onData((event) => events.push(event));
    g3.trialComplete();
    g3.trialComplete();
    g3.options.scoringSchema = { score: { type: "number" } };
    g3.addScoringData("score", 42);
    const scoringId = g3.data.scoring.document_uuid;
    g3.scoringComplete();
    g3.scoringComplete();
    expect(events.map((event) => event.documentUuid)).toEqual([
      g3.data.trials[0].document_uuid,
      g3.data.trials[1].document_uuid,
      scoringId,
      scoringId,
    ]);
    expect(events[0].documentUuid).not.toBe(events[1].documentUuid);
    for (const event of events) {
      expect(Uuid.isValid(event.documentUuid)).toBe(true);
      expect(event.documentUuid).toBe(event.newData.document_uuid);
      expect(event.newData).not.toHaveProperty("documentUuid");
    }
  });

  it("rejects reserved identity schemas and setters before changing capture", () => {
    expect(
      () =>
        new Game({
          ...g3.options,
          trialSchema: { document_uuid: { type: "string" } },
        }),
    ).toThrow(/reserved/);
    expect(
      () =>
        new Game({
          ...g3.options,
          scoringSchema: { document_uuid: { type: "string" } },
        }),
    ).toThrow(/reserved/);
    expect(() =>
      g3.addTrialSchema({
        safe_variable: { type: "number" },
        document_uuid: { type: "string" },
      }),
    ).toThrow(/reserved/);
    expect(g3.options.trialSchema).not.toHaveProperty("safe_variable");
    expect(() => g3.addTrialData("document_uuid", "replacement")).toThrow(
      /reserved/,
    );
    expect(() => g3.addStaticTrialData("document_uuid", "replacement")).toThrow(
      /reserved/,
    );
    expect(g3.data.trials).toEqual([]);
    expect(g3.dataManager.staticTrialSchema).toEqual({});
    g3.options.scoringSchema = { score: { type: "number" } };
    expect(() =>
      g3.addScoringData({ score: 42, document_uuid: "replacement" }),
    ).toThrow(/reserved/);
    expect(g3.data.scoring).toEqual({});
    expect(() => g3.addScoringData("document_uuid", "replacement")).toThrow(
      /reserved/,
    );
    expect(g3.data.scoring).toEqual({});
  });

  it("rejects identity collisions from subsequently modified schemas before resetting existing data", () => {
    g3.addTrialData("string_data", "saved");
    const data = g3.data;
    const originalTrial = { ...data.trials[0] };
    g3.options.trialSchema!.document_uuid = { type: "string" };
    expect(() => g3.dataManager.initializeData()).toThrow(/reserved/);
    expect(g3.data).toBe(data);
    expect(g3.data.trials).toEqual([originalTrial]);
    expect(() => g3.addTrialData("string_data", "replacement")).toThrow(
      /reserved/,
    );
    expect(g3.data.trials).toEqual([originalTrial]);
    delete g3.options.trialSchema!.document_uuid;
    g3.options.scoringSchema = {
      score: { type: "number" },
      document_uuid: { type: "string" },
    };
    expect(() => g3.addScoringData("score", 42)).toThrow(/reserved/);
    expect(g3.data.scoring).toEqual({});
  });

  it("emits current and cumulative file collections for trial events", () => {
    const events: ActivityResultsEvent[] = [];
    g3.onData((event) => events.push(event));
    const firstFile = new File(["first"], "first.txt", {
      type: "text/plain",
    });
    const secondFile = new File(["second"], "second.txt", {
      type: "text/plain",
    });

    g3.addTrialFile(firstFile);
    g3.addTrialData("string_data", "first");
    g3.trialComplete();

    const firstEvent = events[0];
    expect(firstEvent.newData).toBe(g3.data.trials[0]);
    expect(firstEvent.newFiles).toHaveLength(1);
    expect(firstEvent.newFiles[0].documentUuid).toBe(
      firstEvent.newData.document_uuid,
    );
    expect(firstEvent.newFiles[0].file).toBe(firstFile);
    expect(firstEvent.files).toBe(g3.dataManager.files);
    expect(firstEvent.data).toBe(g3.data);

    g3.addTrialFile(secondFile);
    g3.addTrialData("string_data", "second");
    g3.trialComplete();

    const secondEvent = events[1];
    expect(secondEvent.newData).toBe(g3.data.trials[1]);
    expect(secondEvent.newFiles).toHaveLength(1);
    expect(secondEvent.newFiles[0].file).toBe(secondFile);
    expect(secondEvent.newFiles[0].documentUuid).toBe(
      secondEvent.newData.document_uuid,
    );
    expect(secondEvent.files).toBe(firstEvent.files);
    expect(secondEvent.files).toHaveLength(2);
    expect(firstEvent.newFiles).toHaveLength(1);
  });

  it("completes a file-only trial", () => {
    const events: ActivityResultsEvent[] = [];
    g3.onData((event) => events.push(event));
    const file = new File(["audio"], "response.webm", {
      type: "audio/webm",
    });

    g3.addTrialFile(file);
    g3.trialComplete();

    expect(events).toHaveLength(1);
    expect(events[0].newData).toBe(g3.data.trials[0]);
    expect(events[0].newFiles[0].file).toBe(file);
  });

  it("keeps scoring result file collections empty", () => {
    let scoringEvent: ActivityResultsEvent | undefined;
    g3.onData((event) => {
      if (event.dataType === "Scoring") {
        scoringEvent = event;
      }
    });

    g3.addTrialFile(
      new File(["audio"], "response.webm", { type: "audio/webm" }),
    );
    g3.trialComplete();
    g3.scoringComplete();

    expect(scoringEvent).toBeDefined();
    expect(scoringEvent?.newFiles).toEqual([]);
    expect(scoringEvent?.files).toEqual([]);
  });

  it("includes cumulative files in end and cancel results", () => {
    let endEvent: ActivityLifecycleEvent | undefined;
    let cancelEvent: ActivityLifecycleEvent | undefined;
    g3.onEnd((event) => {
      endEvent = event;
    });
    g3.onCancel((event) => {
      cancelEvent = event;
    });
    const firstFile = new File(["first"], "first.webm", {
      type: "audio/webm",
    });
    const secondFile = new File(["second"], "second.webm", {
      type: "audio/webm",
    });

    g3.addTrialFile(firstFile);
    g3.trialComplete();
    g3.addTrialFile(secondFile);
    g3.trialComplete();

    g3.end();
    g3.cancel();

    expect(endEvent?.results?.files).toBe(g3.dataManager.files);
    expect(cancelEvent?.results?.files).toBe(g3.dataManager.files);
    expect(endEvent?.results?.files).toEqual([
      {
        fileUuid: g3.dataManager.files[0].fileUuid,
        documentUuid: g3.data.trials[0].document_uuid,
        file: firstFile,
      },
      {
        fileUuid: g3.dataManager.files[1].fileUuid,
        documentUuid: g3.data.trials[1].document_uuid,
        file: secondFile,
      },
    ]);
    expect(cancelEvent?.results?.files).toBe(endEvent?.results?.files);
    expect(endEvent?.results?.data).toBe(g3.data);
    expect(cancelEvent?.results?.data).toBe(g3.data);
    expect(endEvent?.results?.dataSchema).toEqual(
      g3.dataManager.makeGameDataSchema(),
    );
    expect(cancelEvent?.results?.dataSchema).toEqual(
      g3.dataManager.makeGameDataSchema(),
    );
    expect(endEvent).not.toHaveProperty("files");
    expect(cancelEvent).not.toHaveProperty("files");
  });

  it("keeps GameData, trial JSON, and JSON Schemas file-free", () => {
    const file = new File(["audio"], "response.webm", {
      type: "audio/webm",
    });
    g3.addTrialFile(file);
    g3.addTrialData("string_data", "response");

    expect(Object.prototype.hasOwnProperty.call(g3.data, "files")).toBe(false);
    expect(
      Object.values(g3.data.trials[0]).some((value) => value instanceof File),
    ).toBe(false);
    expect(
      JSON.stringify(g3.dataManager.makeNewGameDataSchema()),
    ).not.toContain('"file');
    expect(JSON.stringify(g3.dataManager.makeGameDataSchema())).not.toContain(
      '"file',
    );
  });
});

describe("time stepping", () => {
  class Game5 extends Game {
    constructor() {
      const gameOptions: GameOptions = {
        name: "game5",
        id: "game5",
        publishUuid: "00000000-0000-0000-0000-000000000000",
        version: "0.1",
        showFps: true,
        width: 400,
        height: 800,
        timeStepping: true,
      };

      super(gameOptions);
    }

    async initialize() {
      await super.initialize();
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      const game = this;
      const s = new Scene({
        name: "game1FirstScene",
      });
      game.addScene(s);
      game.entryScene = s;

      const rect1 = new Shape({
        rect: { size: { width: 100, height: 100 } },
        name: "myRect1",
        position: { x: 200, y: 200 },
      });
      s.addChild(rect1);
    }
  }

  let g5: Game5;
  beforeEach(async () => {
    g5 = new Game5();
    TestHelpers.setupDomAndGlobals();
    await g5.initialize();
    await g5.start();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g3, g5] });
    g3 = null!;
    g5 = null!;
  });

  it("adds time stepping controls", () => {
    expect(document.getElementById("m2c2kit-time-stepping-div")).not.toBeNull();
  });

  it("removes time stepping controls", () => {
    // @ts-expect-error calling private method for testing
    g5.removeTimeSteppingControlsFromDom();
    expect(document.getElementById("m2c2kit-time-stepping-div")).toBeNull();
  });
});

describe("custom trial schema", () => {
  beforeEach(async () => {
    g3 = new Game3();
    TestHelpers.setupDomAndGlobals();
  });
  afterEach(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g3] });
    g3 = null!;
  });

  it("addTrialSchema adds custom trial schema", async () => {
    g3.addTrialSchema({
      dog_name: {
        type: "string",
        description: "Name of dog",
      },
      dog_age: {
        type: "integer",
        description: "Age of dog",
      },
    });
    await g3.initialize();
    await g3.start();
    if (!g3.options.trialSchema) {
      throw new Error("trialSchema is null");
    }
    expect(Object.keys(g3.options.trialSchema)).toContain("dog_name");
    expect(Object.keys(g3.options.trialSchema)).toContain("dog_age");
  });

  it("addTrialData adds data to custom trial schema", async () => {
    g3.addTrialSchema({
      dog_name: {
        type: "string",
        description: "Name of dog",
      },
      dog_age: {
        type: "integer",
        description: "Age of dog",
      },
    });
    await g3.initialize();
    await g3.start();
    g3.addTrialData("dog_name", "Fido");
    expect(g3.data.trials[0].dog_name).toBe("Fido");
    g3.addTrialData("dog_age", 13);
    expect(g3.data.trials[0].dog_age).toBe(13);
  });

  it("addStaticTrialData adds custom static data", async () => {
    g3.addTrialSchema({
      dog_name: {
        type: "string",
        description: "Name of dog",
      },
      dog_age: {
        type: "integer",
        description: "Age of dog",
      },
    });

    await g3.initialize();
    await g3.start();
    g3.addStaticTrialData("dog_name", "Fido");
    g3.addStaticTrialData("dog_age", 13);
    g3.trialComplete();
    expect(g3.data.trials[0].dog_name).toBe("Fido");
    expect(g3.data.trials[0].dog_age).toBe(13);
    g3.trialComplete();
    expect(g3.data.trials[1].dog_name).toBe("Fido");
    expect(g3.data.trials[1].dog_age).toBe(13);
  });
});

describe("getImportedModuleBaseUrl", () => {
  let g1: Game1;

  beforeAll(() => {
    g1 = new Game1();
  });
  afterAll(() => {
    TestHelpers.teardownDomAndGlobals({ games: [g1] });
    g1 = null!;
  });

  const testCases = [
    {
      description: "Scoped package with version suffix",
      packageName: "@m2c2kit/assessment-symbol-search",
      moduleUrl:
        "https://cdn.jsdelivr.net/npm/@m2c2kit/assessment-symbol-search@0.8.13/dist/index.js",
      expected:
        "https://cdn.jsdelivr.net/npm/@m2c2kit/assessment-symbol-search@0.8.13",
    },
    {
      description: "Scoped package without version",
      packageName: "@scope/abc-def",
      moduleUrl: "https://cdn.com/libs/@scope/abc-def/index.js",
      expected: "https://cdn.com/libs/@scope/abc-def",
    },
    {
      description: "Unscoped package with version suffix",
      packageName: "abc",
      moduleUrl: "https://cdn.com/libs/abc@2.1.0/index.js",
      expected: "https://cdn.com/libs/abc@2.1.0",
    },
    {
      description: "Unscoped package exact match",
      packageName: "abc",
      moduleUrl: "https://cdn.com/libs/abc/index.js",
      expected: "https://cdn.com/libs/abc",
    },
    {
      description: "Scoped package not present",
      packageName: "@ghost/pkg",
      moduleUrl: "https://cdn.com/libs/@scope/abc/index.js",
      expected: "[error]",
    },
    {
      description: "Unscoped package not present",
      packageName: "puppy",
      moduleUrl: "https://cdn.com/libs/@scope/abc/index.js",
      expected: "[error]",
    },
    {
      description: "Scoped package similar but not a match",
      packageName: "@foo/bar",
      moduleUrl: "https://cdn.com/libs/@foo/bar-extra@1.0/dist/index.js",
      expected: "[error]",
    },
  ];

  test.each(testCases)(
    "$description",
    ({ packageName, moduleUrl, expected }) => {
      if (expected === "[error]") {
        expect(() =>
          // @ts-expect-error accessing private method for testing
          g1.getImportedModuleBaseUrl(packageName, moduleUrl),
        ).toThrow();
      } else {
        expect(
          // @ts-expect-error accessing private method for testing
          g1.getImportedModuleBaseUrl(packageName, moduleUrl),
        ).toBe(expected);
      }
    },
  );
});
