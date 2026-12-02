import type { M2Node } from "./M2Node";
import type { LayoutMeasurement } from "./LayoutMeasurement";
import type { LayoutValue } from "./LayoutTask";
import { M2Error } from "./M2Error";

const measurers = new WeakMap<M2Node, () => LayoutMeasurement | LayoutValue>();

/** The adapter consumes prepared inputs; it never runs node lifecycle work. */
export function registerTextLineMeasurement(
  node: M2Node,
  measure: () => LayoutMeasurement | LayoutValue,
): void {
  measurers.set(node, measure);
}

export function measureTextLine(node: M2Node): LayoutMeasurement | LayoutValue {
  const measurer = measurers.get(node);

  if (measurer === undefined) {
    throw new M2Error(
      `No text line measurement registered for node ${node.toString()}`,
    );
  }

  return measurer();
}