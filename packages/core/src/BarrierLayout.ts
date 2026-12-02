import type { Barrier } from "./Barrier";
import type { M2Node } from "./M2Node";
import type { LayoutResolver } from "./LayoutResolver";
import type { LayoutRelationship } from "./Plugin";
import {
  requireLayoutValue,
  type LayoutTask,
  type LayoutTaskDependency,
  type LayoutTaskKind,
} from "./LayoutTask";
import { layoutAnchor } from "./LayoutGeometry";
import { M2Error } from "./M2Error";

/** Only actual barriers resolve membership during the existing compile traversal. */
export function barrierRelationships(
  node: Barrier,
  parent: M2Node | undefined,
  resolver: LayoutResolver,
): readonly LayoutRelationship[] {
  node.validateBarrier();
  if (!parent)
    throw new M2Error(`Barrier ${node.toString()} requires an attached parent`);
  return Object.freeze(
    [
      parent,
      ...node.references.map((reference) => {
        const member = resolver.resolveReference(node, "barrier", reference);
        if (member === node)
          throw new M2Error(
            `Barrier ${node.toString()}: self-reference in references is unsupported`,
          );
        return member;
      }),
    ].map((targetNode) =>
      Object.freeze({ focalNode: node, targetNode, key: "barrier" as const }),
    ),
  );
}

export function addBarrierTasks(
  node: Barrier,
  parent: M2Node,
  relationships: readonly LayoutRelationship[],
  add: (
    kind: LayoutTaskKind,
    dependencies: LayoutTaskDependency[],
    calculate: LayoutTask["calculate"],
  ) => void,
  dependency: (
    node: M2Node,
    kind: LayoutTaskKind,
    reason: string,
  ) => LayoutTaskDependency,
): void {
  const vertical = node.edge === "start" || node.edge === "end";
  const axis = vertical ? "x" : "y";
  const dimension = vertical ? "width" : "height";
  const otherAxis = vertical ? "y" : "x";
  const span = vertical ? "height" : "width";
  const minimum = node.edge === "start" || node.edge === "top";
  const offset = node.offset;
  const parentAnchor = layoutAnchor(parent, otherAxis);
  if (!Number.isFinite(parentAnchor))
    throw new M2Error(
      `Barrier ${node.toString()}: parent ${parent.toString()} ${otherAxis} anchor must be finite`,
    );
  const members = relationships.slice(1).map(({ targetNode: member }) => {
    const anchor = layoutAnchor(member, axis);
    if (!Number.isFinite(anchor)) {
      throw new M2Error(
        `Barrier ${node.toString()}: member ${member.toString()} ${axis} anchor must be finite`,
      );
    }

    const reason = `barrier ${node.toString()} member ${member.toString()} ${node.edge} edge`;
    return {
      anchor,
      coordinate: dependency(member, axis, reason),
      size: dependency(member, dimension, reason),
      scale: dependency(member, "scale", reason),
    };
  });

  const parentSpan = dependency(parent, span, "barrier parent span");
  const parentOrigin = dependency(parent, otherAxis, "barrier parent origin");
  const parentScale = dependency(parent, "scale", "barrier parent scale");
  const offsetScale = dependency(parent, "scale", "barrier offset units");

  add(dimension, [], () => 0);
  add(span, [parentSpan], (values) => requireLayoutValue(values, parentSpan));
  add(
    otherAxis,
    [parentOrigin, parentSpan, parentScale],
    (values) =>
      requireLayoutValue(values, parentOrigin) +
      (0.5 - parentAnchor) *
        requireLayoutValue(values, parentSpan) *
        requireLayoutValue(values, parentScale),
  );
  add(
    axis,
    [
      offsetScale,
      ...members.flatMap(({ coordinate, size, scale }) => [
        coordinate,
        size,
        scale,
      ]),
    ],
    (values) => {
      let edge = minimum ? Infinity : -Infinity;
      for (const { anchor, coordinate, size, scale } of members) {
        const current =
          requireLayoutValue(values, coordinate) +
          (minimum ? -anchor : 1 - anchor) *
            requireLayoutValue(values, size) *
            requireLayoutValue(values, scale);
        edge = minimum ? Math.min(edge, current) : Math.max(edge, current);
      }
      return edge + offset * requireLayoutValue(values, offsetScale);
    },
  );
}
