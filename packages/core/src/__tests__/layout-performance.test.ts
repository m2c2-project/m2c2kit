import { Action, M2Node } from "..";
import { compileLayout, evaluateLayout } from "../LayoutEngine";
import { LayoutResolver } from "../LayoutResolver";
import { LayoutNode, useLayoutTestLifecycle } from "./LayoutTestHelpers";

const fixtures = useLayoutTestLifecycle();

describe("scene pass operation controls (no timing assertions)", () => {
  test.each([8, 128])(
    "%s duplicate names in separate parents use scoped indexes rather than repeated scene-wide filtering",
    (count) => {
      const scene = fixtures.scene();
      let parentReads = 0;
      const pairs = Array.from({ length: count }, (_, i) => {
        const parent = new LayoutNode({ name: `parent-${i}` });
        const target = new LayoutNode({ name: "shared-target" });
        const focal = new LayoutNode({
          layout: { constraints: { startToEndOf: "shared-target" } },
        });
        scene.addChild(parent);
        parent.addChild(target);
        parent.addChild(focal);
        let attachment = target.parent;
        Object.defineProperty(target, "parent", {
          configurable: true,
          get: () => {
            parentReads++;
            return attachment;
          },
          set: (node) => {
            attachment = node;
          },
        });
        return { target, focal };
      });
      const resolver = new LayoutResolver(scene);
      parentReads = 0;
      for (const { target, focal } of pairs)
        expect(resolver.resolve(focal)[0].alterNode).toBe(target);
      expect(parentReads).toBeLessThanOrEqual(4 * count);
    },
  );

  test.each([8, 128])(
    "%s named relationships index replay identities once per pass and observe later edits",
    (count) => {
      const scene = fixtures.scene();
      const target = new LayoutNode({ name: "target" });
      scene.addChild(target);
      const followers = Array.from({ length: count }, (_, i) => {
        const node = new LayoutNode({
          name: `follower-${i}`,
          layout: { constraints: { startToEndOf: "target" } },
        });
        scene.addChild(node);
        return node;
      });
      let uuidReads = 0;
      // Real replay registry entries; only observe identity reads, not lookup
      // results. They remain detached and cannot authorize a reference.
      const replay = Array.from({ length: count }, () => new LayoutNode());
      for (const node of replay) {
        const uuid = node.uuid;
        Object.defineProperty(node, "uuid", {
          configurable: true,
          get: () => {
            uuidReads++;
            return uuid;
          },
        });
      }
      scene.game.materializedNodes = replay;
      const descendants = jest.spyOn(scene, "descendants", "get");
      const resolver = new LayoutResolver(scene);
      for (const node of followers)
        expect(resolver.resolve(node)[0].alterNode).toBe(target);
      expect(descendants).toHaveBeenCalledTimes(1);
      expect(uuidReads).toBeLessThanOrEqual(count);

      // A new pass must observe rename, registry replacement and detachment.
      target.name = "renamed";
      expect(() => new LayoutResolver(scene).resolve(followers[0])).toThrow(
        /missing target "target"/,
      );
      scene.game.materializedNodes = [target];
      if (!followers[0].layout?.constraints?.startToEndOf) throw new Error("Missing constraint");
      followers[0].layout.constraints.startToEndOf = target.uuid;
      expect(new LayoutResolver(scene).resolve(followers[0])[0].alterNode).toBe(
        target,
      );
      scene.removeChild(target);
      expect(() => new LayoutResolver(scene).resolve(followers[0])).toThrow(
        /detached target/,
      );
    },
  );

  test.each([8, 128])(
    "%s-node frames run lifecycle/actions once and geometry twice without per-node scene scans",
    async (count) => {
      const game = fixtures.game();
      await game.initialize();
      game.canvasCssWidth = 400;
      game.canvasCssHeight = 800;
      const scene = fixtures.scene(game);
      scene._active = true;
      let actions = 0;
      const nodes = Array.from({ length: count }, (_, i) => {
        const node = new LayoutNode({ name: `node-${i}` });
        node.run(Action.custom({ callback: () => actions++ }));
        scene.addChild(node);
        return node;
      });
      const validate = jest.spyOn(scene.game, "validateLayout");
      const descendants = jest.spyOn(scene, "descendants", "get");
      (scene.game as unknown as { update(): void }).update();
      expect(actions).toBe(count);
      expect(nodes.map((n) => [n.initializationCount, n.updateCount])).toEqual(
        nodes.map(() => [1, 1]),
      );
      expect(
        validate.mock.calls.filter(([c]) => c.scene === scene),
      ).toHaveLength(2);
      expect(descendants).toHaveBeenCalledTimes(2);

      const all: M2Node[] = [scene, ...nodes];
      const program = compileLayout(
        scene,
        new Map(
          all.map((n) => [
            n,
            {
              width: { status: "ready", value: n.size.width },
              height: { status: "ready", value: n.size.height },
            },
          ]),
        ),
      );
      expect(program.tasks.size).toBe(5 * all.length);
      expect(evaluateLayout(program).size).toBe(all.length);
      expect(actions).toBe(count);
      expect(nodes.map((n) => n.updateCount)).toEqual(nodes.map(() => 1));
    },
  );
});
