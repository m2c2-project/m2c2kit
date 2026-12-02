import { M2Error } from "./M2Error";
import type { M2Node } from "./M2Node";
import type { LayoutMeasurement } from "./LayoutMeasurement";

/** Internal geometry state. Zero is a ready value, never a loading sentinel. */
export type LayoutValue =
  | { readonly status: "ready"; readonly value: number }
  | { readonly status: "pending" };

/** Supplied by measurement/resource adapters, independently for each axis. */
export interface LayoutSizeInput {
  width: LayoutValue;
  height: LayoutValue;
}

export type LayoutTaskKind =
  "scale" | "width" | "height" | "x" | "y" | "wrapWidth" | "paragraph";
export type LayoutGeometry = Readonly<
  Record<"scale" | "width" | "height" | "x" | "y", LayoutValue>
>;

export interface LayoutTaskDependency {
  readonly taskId: string;
  readonly reason: string;
}

export function requireLayoutValue(
  values: ReadonlyMap<string, number>,
  dependency: LayoutTaskDependency,
): number {
  const value = values.get(dependency.taskId);
  if (value === undefined) {
    throw new M2Error(
      `Missing layout value for ${dependency.taskId} (${dependency.reason})`,
    );
  }
  return value;
}

/** Edges point from each listed prerequisite to this task. */
export interface LayoutTask {
  readonly id: string;
  readonly node: M2Node;
  readonly kind: LayoutTaskKind;
  readonly dependencies: readonly LayoutTaskDependency[];
  readonly calculate: (
    values: ReadonlyMap<string, number>,
    measurements: ReadonlyMap<M2Node, LayoutMeasurement>,
  ) => number | LayoutValue | LayoutMeasurement;
}

export interface LayoutProgram {
  readonly tasks: ReadonlyMap<string, LayoutTask>;
  readonly order: readonly LayoutTask[];
  readonly nodes: readonly M2Node[];
}
