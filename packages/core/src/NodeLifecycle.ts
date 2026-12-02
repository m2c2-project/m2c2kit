import type { M2Node } from "./M2Node";

let visited: Set<M2Node> | undefined;

/** Share identity tracking across active scenes and the free-node traversal. */
export function runLifecycleTraversal(
  work: (visitedNodes: Set<M2Node>) => void,
): void {
  const root = visited === undefined;
  visited ??= new Set<M2Node>();
  try {
    work(visited);
  } finally {
    if (root) visited = undefined;
  }
}

export function wasLifecycleVisited(node: M2Node): boolean {
  return visited?.has(node) ?? false;
}

export function visitNodeLifecycle(node: M2Node, work: () => void): void {
  runLifecycleTraversal((visitedNodes) => {
    if (visitedNodes.has(node)) return;
    visitedNodes.add(node);
    work();
  });
}
