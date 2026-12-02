import { ConstraintType } from "./ConstraintType";
import { LayoutConstraint } from "./LayoutConstraint";
import { isConstraintObject } from "./LayoutSnapshot";
import { M2Error } from "./M2Error";
import { M2Node } from "./M2Node";
import { M2NodeType } from "./M2NodeType";
import type { Label } from "./Label";

type LayoutEdge = "top" | "bottom" | "start" | "end" | "baseline";

/** Internal resolved input to scene task compilation and validation. */
export class ResolvedLayoutConstraint extends LayoutConstraint {
  readonly axis: "x" | "y";
  readonly focalEdge: LayoutEdge;
  readonly targetEdge: LayoutEdge;

  constructor(
    readonly focalNode: M2Node,
    type: ConstraintType,
    target: M2Node,
  ) {
    super(type, target);
    if (type === ConstraintType.baselineToBaselineOf) {
      this.axis = "y";
      this.focalEdge = this.targetEdge = "baseline";
      return;
    }
    this.axis = this.verticalConstraint ? "y" : "x";
    this.focalEdge = this.verticalConstraint
      ? this.focalNodeMinimum
        ? "top"
        : "bottom"
      : this.focalNodeMinimum
        ? "start"
        : "end";
    this.targetEdge = this.verticalConstraint
      ? this.alterNodeMinimum
        ? "top"
        : "bottom"
      : this.alterNodeMinimum
        ? "start"
        : "end";
  }
}

const constraintTypes = Object.values(ConstraintType);
const biases = ["horizontalBias", "verticalBias"] as const;
const margins = [
  "marginTop",
  "marginBottom",
  "marginStart",
  "marginEnd",
] as const;
const knownKeys = new Set<string>([...constraintTypes, ...biases]);

function identity(node: M2Node): string {
  return `"${node.name}" (${node.uuid})`;
}

function sceneOf(node: M2Node): M2Node | undefined {
  let root = node;
  while (root.parent) root = root.parent;
  return root.type === M2NodeType.Scene ? root : undefined;
}

/**
 * A short-lived index for a live layout operation. No constructor-time
 * resolution: replay must apply structural events before update() validates
 * attachment. Rebuild on the next operation to observe reparenting/renaming.
 */
export class LayoutResolver {
  private readonly byUuid = new Map<string, M2Node>();
  private readonly byName = new Map<string, M2Node[]>();
  private readonly byParentName = new Map<
    M2Node | undefined,
    Map<string, M2Node[]>
  >();
  private replayIndex?: {
    byUuid: Map<string, M2Node>;
    byName: Map<string, M2Node[]>;
  };

  constructor(
    private readonly scene: M2Node,
    nodes: readonly M2Node[] = [scene, ...scene.descendants],
  ) {
    for (const node of nodes) {
      this.byUuid.set(node.uuid, node);
      const matches = this.byName.get(node.name) ?? [];
      matches.push(node);
      this.byName.set(node.name, matches);
      const siblings =
        this.byParentName.get(node.parent) ?? new Map<string, M2Node[]>();
      const local = siblings.get(node.name) ?? [];
      local.push(node);
      siblings.set(node.name, local);
      this.byParentName.set(node.parent, siblings);
    }
  }

  private error(focal: M2Node, key: string, detail: string): M2Error {
    return new M2Error(
      `Layout ${identity(focal)} constraint "${key}": ${detail}`,
    );
  }

  /** Also validate margins on ordinary positioned nodes. */
  static validateInputs(focal: M2Node): void {
    for (const field of ["width", "height"] as const) {
      const value = focal.layout?.[field];
      if (value === undefined) continue;
      if (
        field === "height" ||
        focal.type !== M2NodeType.Label ||
        value !== 0
      ) {
        throw new M2Error(
          `Layout ${identity(focal)} input "layout.${field}": unsupported dimension request; only Label layout.width: 0 is supported (use preferredMaxLayoutWidth for a wrapping maximum)`,
        );
      }
    }
    if (focal.type === M2NodeType.Label) {
      const maximum = (focal as Label).preferredMaxLayoutWidth;
      if (
        maximum !== undefined &&
        !(
          typeof maximum === "number" &&
          Number.isFinite(maximum) &&
          maximum >= 0
        )
      ) {
        throw new M2Error(
          `Layout ${identity(focal)} input "preferredMaxLayoutWidth": must be finite and nonnegative`,
        );
      }
    }
    for (const key of margins) {
      const value = focal.layout?.[key];
      if (value !== undefined && !Number.isFinite(value)) {
        throw new M2Error(
          `Layout ${identity(focal)} input "${key}": must be finite`,
        );
      }
    }
    const constraints = focal.layout?.constraints;
    if (constraints === undefined) return;
    if (!isConstraintObject(constraints)) {
      throw new M2Error(
        `Layout ${identity(focal)} input "layout.constraints": must be a non-null, non-array object`,
      );
    }
    for (const key of Object.keys(constraints)) {
      if (!knownKeys.has(key)) {
        throw new M2Error(
          `Layout ${identity(focal)} constraint "${key}": unknown key`,
        );
      }
    }
    for (const key of biases) {
      const value = constraints[key];
      if (
        value !== undefined &&
        (!Number.isFinite(value) || value < 0 || value > 1)
      ) {
        throw new M2Error(
          `Layout ${identity(focal)} constraint "${key}": must be finite and in [0,1]`,
        );
      }
    }
  }

  resolve(focal: M2Node): ResolvedLayoutConstraint[] {
    LayoutResolver.validateInputs(focal);
    const constraints = focal.layout?.constraints;
    if (constraints === undefined) return [];
    const resolved: ResolvedLayoutConstraint[] = [];
    const focalEdges = new Map<LayoutEdge, ResolvedLayoutConstraint>();
    for (const key of constraintTypes) {
      const reference = constraints[key];
      if (reference === undefined) continue;
      const target = this.resolveReference(focal, key, reference);
      if (
        key === ConstraintType.baselineToBaselineOf &&
        (focal.type !== M2NodeType.Label || target.type !== M2NodeType.Label)
      ) {
        throw this.error(
          focal,
          key,
          `target ${identity(target)}: both baseline endpoints must be Labels`,
        );
      }
      const constraint = new ResolvedLayoutConstraint(focal, key, target);
      const previous = focalEdges.get(constraint.focalEdge);
      if (previous) {
        throw this.error(
          focal,
          key,
          `target ${identity(target)} conflicts with "${previous.type}" target ${identity(previous.alterNode)} on focal edge "${constraint.focalEdge}"`,
        );
      }
      focalEdges.set(constraint.focalEdge, constraint);
      resolved.push(constraint);
    }
    const baseline = focalEdges.get("baseline");
    const competing = focalEdges.get("top") ?? focalEdges.get("bottom");
    if (baseline && competing) {
      throw this.error(
        focal,
        baseline.type,
        `target ${identity(baseline.alterNode)} conflicts with "${competing.type}" target ${identity(competing.alterNode)}; baseline alignment cannot be combined with top/bottom constraints`,
      );
    }
    return resolved;
  }

  /** Shared object/string scope checks for constraints and helper membership. */
  resolveReference(focal: M2Node, key: string, reference: unknown): M2Node {
    if (!(reference instanceof M2Node) && typeof reference !== "string")
      throw this.error(focal, key, "target must be a non-null node or string");
    const target =
      typeof reference === "string"
        ? this.resolveString(focal, key, reference)
        : reference;
    const targetScene = sceneOf(target);
    if (!targetScene)
      throw this.error(focal, key, `detached target ${identity(target)}`);
    if (targetScene !== this.scene)
      throw this.error(focal, key, `cross-scene target ${identity(target)}`);
    if (
      this.byUuid.get(target.uuid) !== target ||
      sceneOf(focal) !== this.scene
    )
      throw this.error(
        focal,
        key,
        `target ${identity(target)} must be attached in the same scene`,
      );
    return target;
  }

  private resolveString(focal: M2Node, key: string, reference: string): M2Node {
    const uuidMatch = this.byUuid.get(reference);
    if (uuidMatch) return uuidMatch;

    // Replay fallback remains available, but cannot authorize detached or
    // cross-scene targets. resolve() performs final attachment/scope checks.
    if (this.replayIndex === undefined) {
      const byUuid = new Map<string, M2Node>();
      const byName = new Map<string, M2Node[]>();
      for (const node of this.scene._game?.materializedNodes ?? []) {
        const uuid = node.uuid;
        // Preserve the former first UUID match and ambiguous-name diagnostics.
        if (!byUuid.has(uuid)) byUuid.set(uuid, node);
        const named = byName.get(node.name) ?? [];
        named.push(node);
        byName.set(node.name, named);
      }
      this.replayIndex = { byUuid, byName };
    }
    const replayIndex = this.replayIndex;
    const replayUuid = replayIndex.byUuid.get(reference);
    if (replayUuid) return replayUuid;

    const named = this.byName.get(reference) ?? [];
    const parent = focal.parent;
    const local: M2Node[] = parent?.name === reference ? [parent] : [];
    for (const child of this.byParentName.get(parent)?.get(reference) ?? []) {
      if (child !== focal) local.push(child);
    }
    // A unique scene-wide self-match must reach relationship validation.
    const candidates = local.length > 0 ? local : named;
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1) {
      throw this.error(
        focal,
        key,
        `ambiguous target "${reference}"; candidates: ${candidates.map(identity).join(", ")}`,
      );
    }
    const replayNames = replayIndex.byName.get(reference) ?? [];
    if (replayNames.length === 1) return replayNames[0];
    if (replayNames.length > 1) {
      throw this.error(
        focal,
        key,
        `ambiguous target "${reference}"; candidates: ${replayNames.map(identity).join(", ")}`,
      );
    }
    throw this.error(focal, key, `missing target "${reference}"`);
  }
}
