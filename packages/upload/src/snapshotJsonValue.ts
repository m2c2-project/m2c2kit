import { M2Error } from "@m2c2kit/core";

type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;
interface JsonObject {
  [key: string]: JsonValue;
}

export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Validate and copy JSON without silently coercing unsupported values. */
export function snapshotJsonValue(
  value: unknown,
  path: string,
): JsonValue | undefined {
  const ancestors = new WeakSet<object>();
  const copy = (input: unknown, location: string): JsonValue | undefined => {
    const invalid = (reason: string): never => {
      throw new M2Error(`Invalid JSON value at ${location}: ${reason}`);
    };
    if (
      input === undefined ||
      input === null ||
      typeof input === "string" ||
      typeof input === "boolean"
    )
      return input;
    if (typeof input === "number") {
      if (!Number.isFinite(input)) invalid("number must be finite");
      return input;
    }
    if (typeof input !== "object")
      return invalid(`${typeof input} is not supported`);
    if (!Array.isArray(input) && !isPlainObject(input)) {
      return invalid(
        "only plain objects and arrays are supported; File/Blob attachments belong in newFiles",
      );
    }
    if (ancestors.has(input)) return invalid("cyclic reference");
    if (
      Object.getOwnPropertySymbols(input).some((key) =>
        Object.prototype.propertyIsEnumerable.call(input, key),
      )
    ) {
      return invalid("symbol property keys are not supported");
    }
    ancestors.add(input);
    try {
      if (Array.isArray(input)) {
        return Array.from(
          { length: input.length },
          (_, i) => copy(input[i], `${location}[${i}]`) ?? null,
        );
      }
      const result: JsonObject = {};
      for (const key of Object.keys(input)) {
        const entry = copy(input[key], `${location}[${JSON.stringify(key)}]`);
        if (entry !== undefined) {
          Object.defineProperty(result, key, {
            value: entry,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
      }
      return result;
    } finally {
      ancestors.delete(input);
    }
  };
  return copy(value, path);
}
