import type { Guideline } from "./Guideline";
import type { M2Node } from "./M2Node";
import type { LayoutRelationship } from "./Plugin";
import {
  requireLayoutValue,
  type LayoutTask,
  type LayoutTaskDependency,
  type LayoutTaskKind,
} from "./LayoutTask";
import { layoutAnchor } from "./LayoutGeometry";
import { M2Error } from "./M2Error";

/** Called only for actual helpers in the existing compilation traversal. */
export function guidelineRelationship(
  node: Guideline,
  parent?: M2Node,
): LayoutRelationship {
  node.validateGuideline();
  if (!parent)
    throw new M2Error(
      `Guideline ${node.toString()} requires an attached parent`,
    );
  return Object.freeze({
    focalNode: node,
    targetNode: parent,
    key: "guideline",
  });
}

function guidelineCoordinate(
  origin: number,
  extent: number,
  scale: number,
  anchor: number,
  offset: number,
): number {
  return origin + (offset - anchor * extent) * scale;
}

export function addGuidelineTasks(
  node: Guideline,
  parent: M2Node,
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
  const vertical = node.orientation === "vertical";
  const placement = node.placement;
  for (const dimension of ["width", "height"] as const) {
    const zero = vertical ? dimension === "width" : dimension === "height";
    if (zero) {
      add(dimension, [], () => 0);
      continue;
    }
    const parentSpan = dependency(parent, dimension, "guideline parent span");
    add(dimension, [parentSpan], (values) =>
      requireLayoutValue(values, parentSpan),
    );
  }
  const parentScale = dependency(parent, "scale", "guideline parent scale");
  for (const axis of ["x", "y"] as const) {
    const dimension = axis === "x" ? "width" : "height";
    const positioned = vertical ? axis === "x" : axis === "y";
    const anchor = layoutAnchor(parent, axis);
    if (!Number.isFinite(anchor))
      throw new M2Error(
        `Guideline ${node.toString()}: parent ${parent.toString()} ${axis} anchor must be finite`,
      );
    const parentOrigin = dependency(parent, axis, "guideline parent origin");
    const parentExtent = dependency(
      parent,
      dimension,
      "guideline parent extent",
    );
    add(axis, [parentOrigin, parentExtent, parentScale], (values) => {
      const extent = requireLayoutValue(values, parentExtent);
      const offset = !positioned
        ? extent / 2
        : placement.begin !== undefined
          ? placement.begin
          : placement.end !== undefined
            ? extent - placement.end
            : extent * placement.percent;
      return guidelineCoordinate(
        requireLayoutValue(values, parentOrigin),
        extent,
        requireLayoutValue(values, parentScale),
        anchor,
        offset,
      );
    });
  }
}
