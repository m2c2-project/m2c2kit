import type { M2Node } from "./M2Node";
import type { M2NodeOptions } from "./M2NodeOptions";

/** Start/end currently mean physical left/right; top/bottom are physical edges. */
export type BarrierEdge = "top" | "bottom" | "start" | "end";

export interface BarrierOptions extends M2NodeOptions {
  /** Fixed at construction. Start/top use the minimum edge; end/bottom the maximum. */
  edge: BarrierEdge;
  /**
   * Nonempty membership, resolved by the same rules as positional constraints.
   * Every member contributes regardless of rendering visibility, including
   * empty text with ready geometry. Pending necessary geometry delays reduction.
   * Replace the whole list to edit membership; array snapshots are immutable.
   */
  references: readonly (M2Node | string)[];
  /**
   * Finite signed translation in parent logical units, default 0. Always added
   * to the reduced edge: positive moves right/down, negative moves left/up.
   * Independent of margins on nodes constrained to this barrier.
   */
  offset?: number;
}
