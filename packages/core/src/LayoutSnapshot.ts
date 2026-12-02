import { ConstraintType } from "./ConstraintType";
import type { Constraints } from "./Constraints";
import { Equal } from "./Equal";
import type { Layout } from "./Layout";
import { M2Node } from "./M2Node";

type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const positionalConstraintKeys = new Set<string>(Object.values(ConstraintType));

function normalizeConstraint<T>(key: string, value: T): T | string {
  return value instanceof M2Node && positionalConstraintKeys.has(key)
    ? value.uuid
    : value;
}

export function isConstraintObject(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Detach invalid array contents using the recording's JSON representation. */
function copyConstraintArray(constraints: unknown[]): JsonValue[] | undefined {
  try {
    const json = JSON.stringify([...constraints], (_key, value: unknown) =>
      value instanceof M2Node ? value.uuid : value,
    );
    return JSON.parse(json) as JsonValue[];
  } catch {
    // Values outside the JSON format follow the existing serialization path.
    return undefined;
  }
}

/** Copy authored options only. Never traverse a target's scene/object graph. */
export function snapshotLayout(layout: Layout): Layout {
  const snapshot = { ...layout };
  const { constraints } = layout;
  if (Array.isArray(constraints)) {
    const copy = copyConstraintArray(constraints);
    if (copy !== undefined)
      snapshot.constraints = copy as unknown as Constraints;
  } else if (isConstraintObject(constraints)) {
    snapshot.constraints = { ...constraints };
    for (const key of positionalConstraintKeys) {
      const value = snapshot.constraints[key];
      const normalized = normalizeConstraint(key, value);
      if (!Object.is(value, normalized)) snapshot.constraints[key] = normalized;
    }
  }
  return snapshot;
}

function hasOwnEnumerableField(object: object, key: string): boolean {
  return Object.prototype.propertyIsEnumerable.call(object, key);
}

function sameFields(
  authored: object,
  snapshot: object,
  compareConstraints: boolean,
): boolean {
  const fields = authored as Record<string, unknown>;
  const savedFields = snapshot as Record<string, unknown>;
  for (const key in fields) {
    if (
      (!compareConstraints && key === "constraints") ||
      !hasOwnEnumerableField(fields, key)
    )
      continue;
    const value = fields[key];
    const normalized = compareConstraints
      ? normalizeConstraint(key, value)
      : value;
    if (!Object.is(normalized, savedFields[key])) return false;
  }

  // Compare removed fields against the value a spread into a plain object
  // would expose. For ordinary keys this is undefined.
  const defaults = Object.prototype as Record<string, unknown>;
  for (const key in savedFields) {
    if (
      (!compareConstraints && key === "constraints") ||
      !hasOwnEnumerableField(savedFields, key) ||
      hasOwnEnumerableField(fields, key)
    )
      continue;
    if (!Object.is(defaults[key], savedFields[key])) return false;
  }
  return true;
}

/** Compare live options with the canonical copy saved at the last boundary. */
export function matchesLayoutSnapshot(
  layout: Layout,
  snapshot: Layout,
): boolean {
  if (!sameFields(layout, snapshot, false)) return false;
  const constraints: unknown = layout.constraints;
  const saved: unknown = snapshot.constraints;
  if (constraints === undefined) return saved === undefined;
  if (isConstraintObject(constraints)) {
    return isConstraintObject(saved) && sameFields(constraints, saved, true);
  }
  if (Array.isArray(constraints)) {
    const copy = copyConstraintArray(constraints);
    if (copy !== undefined) {
      if (!Array.isArray(saved)) return false;
      const savedCopy = copyConstraintArray(saved);
      return savedCopy !== undefined && Equal.value(copy, savedCopy);
    }
  }
  // The snapshot spread retains malformed scalars and uncopyable arrays
  // when they are authored as own enumerable properties.
  const value = hasOwnEnumerableField(layout, "constraints")
    ? constraints
    : undefined;
  return Object.is(value, saved);
}
