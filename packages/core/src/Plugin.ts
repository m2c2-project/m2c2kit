import { Game } from "./Game";
import type { M2Node } from "./M2Node";
import type { ConstraintType } from "./ConstraintType";

/** A resolved positional relationship, including implicit helper inputs, excluding inherited transform edges. */
export interface LayoutRelationship {
  readonly focalNode: M2Node;
  readonly targetNode: M2Node;
  readonly key: ConstraintType | "guideline" | "barrier";
}

/** Effective layout-owned Label wrapping or automatic TextLine advance width. */
export interface LayoutSizingRequest {
  readonly node: M2Node;
  readonly field: "layout.width" | "preferredMaxLayoutWidth" | "width";
  readonly mode: "target-interval" | "parent-width" | "text-advance";
}

/**
 * Read-only attached-scene snapshot for synchronous layout validation.
 * Validators may inspect actual node identities and their plugin extensions.
 * They must not mutate nodes, the snapshot, or geometry, or run simulation.
 */
export interface LayoutValidationContext {
  readonly scene: M2Node;
  readonly nodes: readonly M2Node[];
  readonly parents: {
    readonly get: (node: M2Node) => M2Node | undefined;
  };
  readonly relationships: readonly LayoutRelationship[];
  readonly sizingRequests: readonly LayoutSizingRequest[];
}

/**
 * A Plugin is code that can be registered to run at certain points in the game loop.
 */
export interface Plugin {
  /** Short identifier of the plugin. */
  id: string;
  /** What kind of m2c2kit object does the plugin work with? */
  type: "Game" | "Session" | "Survey";
  /** Initialization code run when the plugin is registered with the game. */
  initialize?: (game: Game) => Promise<void>;
  /** Is the plugin disabled and not to be run? Default is false. @remarks Disabled plugins will still be initialized. */
  disabled?: boolean;
  /** Plugin code run before the frame update, but before the frame draw. */
  beforeUpdate?: (game: Game, deltaTime: number) => void;
  /** Plugin code run after the frame update, but before the frame draw. */
  afterUpdate?: (game: Game, deltaTime: number) => void;
  /**
   * Validate resolved layout after lifecycle work and before any geometry is
   * published, including final reconciliation. Runs even when disabled.
   * Return undefined on success or throw M2Error to reject the pass.
   * Rejection preserves the last published geometry and any lifecycle or
   * simulation work already completed.
   */
  validateLayout?: (context: LayoutValidationContext) => undefined;
}
