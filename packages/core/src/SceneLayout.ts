import type { Scene } from "./Scene";
import { compileLayout, evaluateLayout } from "./LayoutEngine";
import {
  cancelLayoutIneligiblePointerState,
  readLayoutSize,
} from "./LayoutReadiness";

/** Resolves layout and updates hit eligibility without running lifecycle work. */
export function resolveSceneLayout(scene: Scene): void {
  const nodes = [scene, ...scene.descendants];
  // Observe authored edits even if validation rejects their geometry. A replay
  // must encounter the same error, rather than silently retain the old layout.
  for (const node of nodes) node.observeLayout();
  const sizes = new Map(nodes.map((node) => [node, readLayoutSize(node)]));
  const program = compileLayout(scene, sizes, (context) =>
    scene.game.validateLayout(context),
  );
  // Snapshots record author edits; they never gate reference resolution,
  // eligibility validation, or geometry. These are rebuilt on every pass,
  // including final reconciliation after plugins and pending-resource passes.
  evaluateLayout(program);

  // A node could recover before it receives another pointer event.
  for (const node of nodes) cancelLayoutIneligiblePointerState(node);
}
