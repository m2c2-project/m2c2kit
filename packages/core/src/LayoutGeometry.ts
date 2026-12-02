import { IDrawable } from "./IDrawable";
import { M2Node } from "./M2Node";
import { M2NodeType } from "./M2NodeType";

type Axis = "x" | "y";

export function layoutAnchor(node: M2Node, axis: Axis): number {
  if (node.type === M2NodeType.Scene) return 0;
  return node.isDrawable
    ? (node as unknown as IDrawable).anchorPoint[axis]
    : 0.5;
}

/** Unrotated edge arithmetic for scene task evaluation. */
export function layoutCandidate(input: {
  targetCoordinate: number;
  targetSize: number;
  targetScale: number;
  targetAnchor: number;
  targetMinimum: boolean;
  focalSize: number;
  focalScale: number;
  focalAnchor: number;
  focalMinimum: boolean;
  margin: number;
  parentScale: number;
}): number {
  const targetExtent = input.targetSize * input.targetScale;
  const targetEdge =
    input.targetCoordinate +
    (input.targetMinimum ? -input.targetAnchor : 1 - input.targetAnchor) *
      targetExtent;
  const margin = input.margin * input.parentScale;
  const focalExtent = input.focalSize * input.focalScale;
  return (
    targetEdge +
    (input.focalMinimum
      ? margin + input.focalAnchor * focalExtent
      : -margin - (1 - input.focalAnchor) * focalExtent)
  );
}

export function layoutAxisPosition(
  start: number | undefined,
  end: number | undefined,
  bias: number,
  ordinary: number,
): number {
  if (start === undefined) return end ?? ordinary;
  if (end === undefined) return start;
  return start + bias * (end - start);
}
