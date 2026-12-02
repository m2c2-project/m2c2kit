import type { M2NodeOptions } from "./M2NodeOptions";

/** Exactly one mode: finite nonnegative offsets in parent logical units, or percent in [0,1]. */
export type GuidelinePlacement =
  | { begin: number; end?: never; percent?: never }
  | { end: number; begin?: never; percent?: never }
  | { percent: number; begin?: never; end?: never };

export interface GuidelineOptions extends M2NodeOptions {
  /** Fixed at construction. Vertical is a zero-width line; horizontal is a zero-height line. */
  orientation: "vertical" | "horizontal";
  /** Begin/end currently mean physical left/right or top/bottom. */
  placement: GuidelinePlacement;
}
