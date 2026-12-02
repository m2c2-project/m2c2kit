import type { M2Node } from "./M2Node";
import { M2NodeType } from "./M2NodeType";
import { getLayoutGeometry } from "./LayoutEngine";
import type { LayoutSizeInput } from "./LayoutTask";
import type { Shape } from "./Shape";
import { ShapeType } from "./ShapeType";

/** Internal adapters keep resource availability separate from geometry. */
const sizeProviders = new WeakMap<M2Node, () => LayoutSizeInput>();
const resourceProviders = new WeakMap<M2Node, () => boolean>();
export const pendingLayoutValue = Object.freeze({ status: "pending" as const });
export const readyLayoutValue = (value: number) => ({
  status: "ready" as const,
  value,
});

export function registerLayoutReadiness(
  node: M2Node,
  size: () => LayoutSizeInput,
  resources?: () => boolean,
): void {
  sizeProviders.set(node, size);
  if (resources) resourceProviders.set(node, resources);
}

export function readLayoutSize(node: M2Node): LayoutSizeInput {
  const provider = sizeProviders.get(node);
  if (provider) return provider();
  if (node.needsInitialization)
    return { width: pendingLayoutValue, height: pendingLayoutValue };
  return {
    width: readyLayoutValue(node.size.width),
    height: readyLayoutValue(node.size.height),
  };
}

export function isLayoutDrawable(node: M2Node): boolean {
  const geometry = getLayoutGeometry(node);
  if (
    !geometry ||
    node.needsInitialization ||
    resourceProviders.get(node)?.() === false
  )
    return false;
  return (
    geometry.scale.status === "ready" &&
    geometry.width.status === "ready" &&
    geometry.height.status === "ready" &&
    geometry.x.status === "ready" &&
    geometry.y.status === "ready"
  );
}

export function isLayoutHitTarget(node: M2Node): boolean {
  return (
    node.type !== M2NodeType.Guideline &&
    node.type !== M2NodeType.Barrier &&
    isLayoutDrawable(node) &&
    !(
      node.type === M2NodeType.Shape &&
      (node as Shape).shapeType === ShapeType.Circle &&
      (node as Shape).circleOfRadius === 0
    ) &&
    Number.isFinite(node.size.width) &&
    ((node.type !== M2NodeType.Label && node.type !== M2NodeType.TextLine) ||
      (node.size.width > 0 && node.size.height > 0))
  );
}

/** Clear stale gestures and return the eligibility checked for an active node. */
export function cancelLayoutIneligiblePointerState(
  node: M2Node,
): boolean | undefined {
  if (
    !node.pressed &&
    !node.pressedAndWithinHitArea &&
    !node.dragging &&
    !node.withinHitArea
  )
    return undefined;
  const hitTarget = isLayoutHitTarget(node);
  if (!hitTarget) {
    node.pressed = false;
    node.pressedAndWithinHitArea = false;
    node.dragging = false;
    node.withinHitArea = false;
  }
  return hitTarget;
}
