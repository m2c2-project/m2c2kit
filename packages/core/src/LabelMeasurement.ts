import type { M2Node } from "./M2Node";
import type { LayoutValue } from "./LayoutTask";
import type { LayoutMeasurement } from "./LayoutMeasurement";
import { M2Error } from "./M2Error";

/** Internal paragraph result, committed only after the entire pass succeeds. */
export type LabelMeasurement = LayoutMeasurement;
const measurers = new WeakMap<
  M2Node,
  (width: number, exact: boolean) => LabelMeasurement | LayoutValue
>();
export function registerLabelMeasurement(
  node: M2Node,
  measure: (width: number, exact: boolean) => LabelMeasurement | LayoutValue,
): void {
  measurers.set(node, measure);
}
export function measureLabel(
  node: M2Node,
  width: number,
  exact: boolean,
): LabelMeasurement | LayoutValue {
  const measurer = measurers.get(node);

  if (measurer === undefined) {
    throw new M2Error(
      `No label measurement registered for node ${node.toString()}`,
    );
  }

  return measurer(width, exact);
}
