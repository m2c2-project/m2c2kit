import type { M2Node } from "./M2Node";
import type { Label } from "./Label";
import type { Layout } from "./Layout";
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

export type LabelInsetProvider = (
  measuredWidth: number,
) => Pick<Layout, "marginStart" | "marginEnd">;

const insetProviders = new WeakMap<M2Node, LabelInsetProvider>();

export function registerIntrinsicLabelInsets(
  label: Label,
  provider: LabelInsetProvider,
): void {
  insetProviders.set(label, provider);
}

export function getIntrinsicLabelInsetProvider(node: M2Node) {
  return insetProviders.get(node);
}
