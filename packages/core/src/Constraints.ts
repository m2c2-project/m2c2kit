import { M2Node } from "./M2Node";

/**
 * Constraints for defining relative layouts.
 *
 * Targets must be attached in the same scene. Eligible targets may be under
 * different ordinary parents; actual geometry cycles throw. Composite outer
 * bounds are public, while their descendants are private to that composite.
 * Draggable nodes may be targets but cannot own positional relationships.
 * Strings resolve by UUID first, then by an
 * unambiguous parent/sibling name, then by an unambiguous scene-wide name.
 * Ambiguous names and unsupported target relationships throw on update.
 * Start/end mean physical left/right; no RTL mirroring is performed.
 * Each focal edge accepts one relationship; opposing edges are allowed.
 * Bias values must be finite and in [0,1]. Unknown constraint keys throw.
 */
export interface Constraints {
  /**
   * Align this Label's measured first-line alphabetic baseline with another
   * Label's baseline. Fonts and wrapping determine the baseline automatically.
   * Cannot be combined with top/bottom constraints on this Label. Top/bottom
   * margins and verticalBias do not offset baseline alignment. Pending fonts
   * defer placement; a ready paragraph without a first line (including empty
   * or formatting-only text), or zero wrapping width, has no usable baseline
   * and throws when participating in this relationship. TextLine is unsupported.
   */
  baselineToBaselineOf?: M2Node | string;
  /** Constrain the top (vertical axis) of this node to the top of the specified node. The tops of both will appear at the same vertical location */
  topToTopOf?: M2Node | string;
  /** Constrain the top (vertical axis) of this node to the bottom of the specified node. This node will appear immediately below the specified node */
  topToBottomOf?: M2Node | string;
  /** Constrain the bottom (vertical axis) of this node to the top of the specified node. This node will appear immediately above of the specified node */
  bottomToTopOf?: M2Node | string;
  /** Constrain the bottom (vertical axis) of this node to the bottom of the specified node. The bottoms of both will appear at the same vertical location */
  bottomToBottomOf?: M2Node | string;
  /** Constrain the start (horizontal axis) of this node to the start of the specified node. The start of both will appear at the same horizontal location */
  startToStartOf?: M2Node | string;
  /** Constrain the start (horizontal axis) of this node to the end of the specified node. This node will appear immediately to the right of the specified node */
  startToEndOf?: M2Node | string;
  /** Constrain the end (horizontal axis) of this node to the end of the specified node. The end of both will appear at the same horizontal location */
  endToEndOf?: M2Node | string;
  /** Constrain the end (horizontal axis) of this node to the start of the specified node. This node will appear immediately to the left of the specified node */
  endToStartOf?: M2Node | string;
  /** When opposing horizontal constraints are applied, the default is to center the node within the constraints (horizontalBias = .5). Setting horizontalBias less than .5 will pull the node towards the start (to the left). Setting horizontalBias greater than .5 will pull the node towards the end (to the right)  */
  horizontalBias?: number;
  /** When opposing vertical constraints are applied, the default is to center the node within the constraints (verticalBias = .5). Setting verticalBias less than .5 will pull the node towards the top. Setting verticalBias greater than .5 will pull the node towards the bottom */
  verticalBias?: number;
  // the following allows access to properties using a string key
  [key: string]: M2Node | string | number | undefined;
}
