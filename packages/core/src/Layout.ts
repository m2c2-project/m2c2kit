import { Constraints } from "./Constraints";

/**
 * Relative positioning and Label wrapping within an attached scene.
 * Eligible references may cross ordinary parents when their geometry tasks
 * are acyclic. Composite descendants remain private. See the core README
 * for resource readiness, physics exclusions and supported sizing modes.
 *
 * Constraints position unrotated layout rectangles using drawable anchors,
 * a top-left Scene origin, and centered anchors for non-drawable containers.
 * Rotation remains a rendering transform outside those rectangles. Scales of
 * participating nodes and their transform ancestors must be positive and finite.
 * Margins use the focal parent's logical units. An unconstrained axis uses
 * ordinary parent-relative position; empty constraints use position on both axes.
 * Opposing-edge bias interpolates from start/top to end/bottom even when a
 * fixed-size node overflows the available interval.
 */

export interface Layout {
  /** Reserved; any defined layout.height currently throws. Use authored dimensions. */
  height?: number;
  /**
   * Label-only paragraph wrapping: 0 (Dimensions.MatchConstraint) uses the exact
   * interval between opposing horizontal targets after margins. Positive widths
   * are unsupported; use Label.preferredMaxLayoutWidth for a wrapping maximum.
   * Any defined width on another node type throws, including 0. Previously
   * ignored dimension requests now produce diagnostics instead of being ignored.
   */
  width?: number;
  marginStart?: number;
  marginEnd?: number;
  marginTop?: number;
  marginBottom?: number;
  constraints?: Constraints;
}
