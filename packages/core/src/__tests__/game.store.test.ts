/// <reference path="./global-augmentation.d.ts" />

import { TestHelpers } from "./TestHelpers";
import {
  Game,
  GameOptions,
  IKeyValueStore,
  ResolvedKeyValueStoreScope,
  Scene,
  SetStoreItemOptions,
  Shape,
  StoreValue,
} from "..";

TestHelpers.createM2c2KitMock();

class TestKeyValueStore implements IKeyValueStore {
  private records = new Map<
    string,
    { value: StoreValue; scope: ResolvedKeyValueStoreScope }
  >();

  async setItem(options: SetStoreItemOptions): Promise<void> {
    this.records.set(options.key, {
      value: options.value,
      scope: options.scope,
    });
  }

  async getItem<T extends StoreValue>(key: string): Promise<T | undefined> {
    return this.records.get(key)?.value as T | undefined;
  }

  async deleteItem(key: string): Promise<void> {
    this.records.delete(key);
  }

  async clearItemsByScope(scope: ResolvedKeyValueStoreScope): Promise<void> {
    for (const [key, record] of this.records.entries()) {
      if (
        record.scope.scope === scope.scope &&
        (record.scope.study_uuid ?? null) === (scope.study_uuid ?? null) &&
        (record.scope.activity_publish_uuid ?? null) ===
          (scope.activity_publish_uuid ?? null)
      ) {
        this.records.delete(key);
      }
    }
  }

  async itemKeysByScope(scope: ResolvedKeyValueStoreScope): Promise<string[]> {
    return [...this.records.entries()]
      .filter(
        ([, record]) =>
          record.scope.scope === scope.scope &&
          (record.scope.study_uuid ?? null) === (scope.study_uuid ?? null) &&
          (record.scope.activity_publish_uuid ?? null) ===
            (scope.activity_publish_uuid ?? null),
      )
      .map(([key]) => key);
  }

  async itemExists(key: string): Promise<boolean> {
    return this.records.has(key);
  }
}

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
    const game = this;
    const s = new Scene({
      name: "game2FirstScene",
    });
    game.addScene(s);
    game.entryScene = s;
  }
}

describe("key-value store", () => {
  let g1: Game1;
  let g2: Game2;

  it("sets, gets, checks, deletes, and clears items with object options", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.keyValueStore = keyValueStore;

    await g1.storeSetItem({ key: "count", value: 1 });
    await g1.storeSetItem({
      key: "lastRan",
      value: "2026-06-14T16:36:13.338Z",
      scope: "global",
    });

    await expect(g1.storeGetItem<number>({ key: "count" })).resolves.toBe(1);
    await expect(
      g1.storeGetItem<string>({ key: "lastRan", scope: "global" }),
    ).resolves.toBe("2026-06-14T16:36:13.338Z");
    await expect(g1.storeItemExists({ key: "count" })).resolves.toBe(true);

    await g1.storeDeleteItem({ key: "count" });
    await expect(g1.storeItemExists({ key: "count" })).resolves.toBe(false);

    await g1.storeClearItems({ scope: "global" });
    await expect(
      g1.storeItemExists({ key: "lastRan", scope: "global" }),
    ).resolves.toBe(false);
  });

  it("returns caller keys from activity-scoped storeItemsKeys()", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.keyValueStore = keyValueStore;

    await g1.storeSetItem({ key: "count", value: 1 });
    await g1.storeSetItem({ key: "abc", value: 2, scope: "global" });

    await expect(g1.storeItemsKeys()).resolves.toEqual(["count"]);
  });

  it("returns caller keys from global storeItemsKeys()", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.keyValueStore = keyValueStore;

    await g1.storeSetItem({
      key: "lastRan",
      value: "2026-06-14T16:36:13.338Z",
      scope: "global",
    });
    await g1.storeSetItem({ key: "abc", value: 2 });

    await expect(g1.storeItemsKeys({ scope: "global" })).resolves.toEqual([
      "lastRan",
    ]);
  });

  it("returns caller keys from study-scoped storeItemsKeys()", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.studyUuid = "study-uuid";
    g1.keyValueStore = keyValueStore;

    await g1.storeSetItem({ key: "count", value: 1 });
    await g1.storeSetItem({
      key: "lastRan",
      value: "2026-06-14T16:36:13.338Z",
      scope: "global",
    });

    const otherStudyGame = new Game1();
    otherStudyGame.studyUuid = "study-uuid2";
    otherStudyGame.keyValueStore = keyValueStore;

    await otherStudyGame.storeSetItem({ key: "abc", value: 2 });
    await otherStudyGame.storeSetItem({
      key: "name",
      value: "nemo",
      scope: "global",
    });

    await expect(g1.storeItemsKeys()).resolves.toEqual(["count"]);
    await expect(g1.storeItemsKeys({ scope: "global" })).resolves.toEqual([
      "lastRan",
    ]);
  });

  it("does not return values from another study", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.studyUuid = "study-uuid";
    g1.keyValueStore = keyValueStore;
    const otherStudyGame = new Game1();
    otherStudyGame.studyUuid = "study-uuid-2";
    otherStudyGame.keyValueStore = keyValueStore;

    await g1.storeSetItem({ key: "count", value: 1 });
    await g1.storeSetItem({
      key: "lastRan",
      value: "2026-06-14T16:36:13.338Z",
      scope: "global",
    });

    await expect(
      otherStudyGame.storeGetItem<number>({ key: "count" }),
    ).resolves.toBeUndefined();
    await expect(
      otherStudyGame.storeGetItem<string>({
        key: "lastRan",
        scope: "global",
      }),
    ).resolves.toBeUndefined();
  });

  it("does not delete the same logical key from another study", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.studyUuid = "study-uuid";
    g1.keyValueStore = keyValueStore;
    const otherStudyGame = new Game1();
    otherStudyGame.studyUuid = "study-uuid-2";
    otherStudyGame.keyValueStore = keyValueStore;

    await g1.storeSetItem({ key: "count", value: 1 });
    await otherStudyGame.storeSetItem({ key: "count", value: 2 });
    await g1.storeSetItem({
      key: "lastRan",
      value: "2026-06-14T16:36:13.338Z",
      scope: "global",
    });
    await otherStudyGame.storeSetItem({
      key: "lastRan",
      value: "2026-06-14T16:36:13.339Z",
      scope: "global",
    });

    await g1.storeDeleteItem({ key: "count" });
    await g1.storeDeleteItem({ key: "lastRan", scope: "global" });

    await expect(g1.storeGetItem<number>({ key: "count" })).resolves.toBeUndefined();
    await expect(otherStudyGame.storeGetItem<number>({ key: "count" })).resolves.toBe(2);
    await expect(
      g1.storeGetItem<string>({ key: "lastRan", scope: "global" }),
    ).resolves.toBeUndefined();
    await expect(
      otherStudyGame.storeGetItem<string>({
        key: "lastRan",
        scope: "global",
      }),
    ).resolves.toBe("2026-06-14T16:36:13.339Z");
  });

  it("does not clear items from another study", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.studyUuid = "study-uuid";
    g1.keyValueStore = keyValueStore;
    const otherStudyGame = new Game1();
    otherStudyGame.studyUuid = "study-uuid-2";
    otherStudyGame.keyValueStore = keyValueStore;

    await g1.storeSetItem({ key: "count", value: 1 });
    await otherStudyGame.storeSetItem({ key: "count", value: 2 });
    await g1.storeSetItem({
      key: "lastRan",
      value: "2026-06-14T16:36:13.338Z",
      scope: "global",
    });
    await otherStudyGame.storeSetItem({
      key: "lastRan",
      value: "2026-06-14T16:36:13.339Z",
      scope: "global",
    });

    await g1.storeClearItems();
    await expect(g1.storeGetItem<number>({ key: "count" })).resolves.toBeUndefined();
    await expect(otherStudyGame.storeGetItem<number>({ key: "count" })).resolves.toBe(2);
    await expect(
      g1.storeGetItem<string>({ key: "lastRan", scope: "global" }),
    ).resolves.toBe("2026-06-14T16:36:13.338Z");
    await expect(
      otherStudyGame.storeGetItem<string>({
        key: "lastRan",
        scope: "global",
      }),
    ).resolves.toBe("2026-06-14T16:36:13.339Z");

    await g1.storeClearItems({ scope: "global" });
    await expect(
      g1.storeGetItem<string>({ key: "lastRan", scope: "global" }),
    ).resolves.toBeUndefined();
    await expect(
      otherStudyGame.storeGetItem<string>({
        key: "lastRan",
        scope: "global",
      }),
    ).resolves.toBe("2026-06-14T16:36:13.339Z");
  });

  it("keeps activity-scoped items isolated across publishUuids while sharing global-scoped items within a study", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.studyUuid = "study-uuid";
    g1.keyValueStore = keyValueStore;
    g2 = new Game2();
    g2.studyUuid = "study-uuid";
    g2.keyValueStore = keyValueStore;

    await expect(
      g1.storeSetItem({ key: "shared-key", value: "g1-activity-value" }),
    ).resolves.toBeUndefined();
    await expect(
      g1.storeSetItem({
        key: "shared-key",
        value: "g1-global-value",
        scope: "global",
      }),
    ).resolves.toBeUndefined();
    await g2.storeSetItem({ key: "shared-key", value: "g2-activity-value" });

    await expect(g1.storeGetItem<string>({ key: "shared-key" })).resolves.toBe(
      "g1-activity-value",
    );
    await expect(g2.storeGetItem<string>({ key: "shared-key" })).resolves.toBe(
      "g2-activity-value",
    );
    await expect(
      g2.storeGetItem<string>({ key: "shared-key", scope: "global" }),
    ).resolves.toBe("g1-global-value");
  });

  it("treats matching publishUuids as the same activity scope even when ids differ", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.studyUuid = "study-uuid";
    g1.keyValueStore = keyValueStore;

    class GameWithSamePublishUuidDifferentId extends Game {
      constructor() {
        const gameOptions: GameOptions = {
          name: "game-same-publish-uuid-different-id",
          id: "game-same-publish-uuid-different-id",
          publishUuid: "00000000-0000-0000-0000-000000000000",
          version: "0.1",
          width: 400,
          height: 800,
        };
        super(gameOptions);
      }
    }

    const g3 = new GameWithSamePublishUuidDifferentId();
    g3.studyUuid = "study-uuid";
    g3.keyValueStore = keyValueStore;

    await g1.storeSetItem({ key: "shared-key", value: "g1-activity-value" });

    await expect(g3.storeGetItem<string>({ key: "shared-key" })).resolves.toBe(
      "g1-activity-value",
    );
    await expect(g3.storeItemsKeys()).resolves.toEqual(["shared-key"]);
  });

  it("deletes only the requested scope when the same logical key exists in activity and global scopes", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.studyUuid = "study-uuid";
    g1.keyValueStore = keyValueStore;

    await g1.storeSetItem({ key: "shared-key", value: "activity-value" });
    await g1.storeSetItem({
      key: "shared-key",
      value: "global-value",
      scope: "global",
    });

    await g1.storeDeleteItem({ key: "shared-key" });
    await expect(
      g1.storeGetItem<string>({ key: "shared-key" }),
    ).resolves.toBeUndefined();
    await expect(
      g1.storeGetItem<string>({ key: "shared-key", scope: "global" }),
    ).resolves.toBe("global-value");

    await g1.storeDeleteItem({ key: "shared-key", scope: "global" });
    await expect(
      g1.storeGetItem<string>({ key: "shared-key", scope: "global" }),
    ).resolves.toBeUndefined();
  });

  it("clears only the requested scope", async () => {
    const keyValueStore = new TestKeyValueStore();
    g1 = new Game1();
    g1.studyUuid = "study-uuid";
    g1.keyValueStore = keyValueStore;

    await g1.storeSetItem({ key: "activity-only", value: 1 });
    await g1.storeSetItem({
      key: "global-only",
      value: 2,
      scope: "global",
    });

    await g1.storeClearItems();
    await expect(g1.storeItemExists({ key: "activity-only" })).resolves.toBe(false);
    await expect(
      g1.storeItemExists({ key: "global-only", scope: "global" }),
    ).resolves.toBe(true);

    await g1.storeClearItems({ scope: "global" });
    await expect(
      g1.storeItemExists({ key: "global-only", scope: "global" }),
    ).resolves.toBe(false);
  });
});
