import { M2Error } from "./M2Error";
import { M2Node } from "./M2Node";
import { M2NodeType } from "./M2NodeType";
import type { LayoutRelationship } from "./Plugin";

/** Core policy only. Physics policy belongs to the plugin hook in Chunk 9. */
export function validateLayoutEligibility(
  relationships: readonly LayoutRelationship[],
  parents: ReadonlyMap<M2Node, M2Node | undefined>,
): void {
  for (const relationship of relationships) {
    const { focalNode: focal, targetNode: target, key: type } = relationship;
    const context = `Layout ${focal.toString()} constraint "${type}" target ${target.toString()}`;
    if (focal.draggable) {
      throw new M2Error(
        `${context}: draggable nodes cannot own positional constraints`,
      );
    }
    const focalAncestors = new Set<M2Node>([focal]);
    for (let node = parents.get(focal); node; node = parents.get(node)) {
      focalAncestors.add(node);
    }
    for (let node = parents.get(target); node; node = parents.get(node)) {
      if (node.type === M2NodeType.Composite && !focalAncestors.has(node)) {
        throw new M2Error(
          `${context}: private descendant of composite ${node.toString()}`,
        );
      }
    }
  }
}
