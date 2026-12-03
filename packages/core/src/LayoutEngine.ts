import { M2Node } from "./M2Node";
import { M2NodeType } from "./M2NodeType";
import { M2Error } from "./M2Error";
import { ConstraintType } from "./ConstraintType";
import {
  layoutAnchor,
  layoutAxisPosition,
  layoutCandidate,
} from "./LayoutGeometry";
import { LayoutResolver, ResolvedLayoutConstraint } from "./LayoutResolver";
import { validateLayoutEligibility } from "./LayoutEligibility";
import { orderLayoutTasks } from "./LayoutTaskGraph";
import type {
  LayoutRelationship,
  LayoutSizingRequest,
  LayoutValidationContext,
} from "./Plugin";
import type { Label } from "./Label";
import {
  getIntrinsicLabelInsetProvider,
  measureLabel,
} from "./LabelMeasurement";
import type { LayoutMeasurement } from "./LayoutMeasurement";
import type { TextLine } from "./TextLine";
import { measureTextLine } from "./TextLineMeasurement";
import type { Guideline } from "./Guideline";
import { addGuidelineTasks, guidelineRelationship } from "./GuidelineLayout";
import type { Barrier } from "./Barrier";
import { addBarrierTasks, barrierRelationships } from "./BarrierLayout";
import {
  LayoutGeometry,
  LayoutProgram,
  LayoutSizeInput,
  LayoutTask,
  LayoutTaskDependency,
  LayoutTaskKind,
  LayoutValue,
} from "./LayoutTask";

const pending: LayoutValue = Object.freeze({ status: "pending" });
const ready = (value: number): LayoutValue =>
  Object.freeze({ status: "ready", value });
const published = new WeakMap<M2Node, LayoutGeometry>();
const taskId = (node: M2Node, kind: LayoutTaskKind) => `${node.uuid}:${kind}`;

/**
 * Internal fixed/intrinsic-size evaluator used by the scene geometry pass.
 * The caller supplies current reliable unscaled dimensions or pending markers;
 * this module never initializes nodes, loads assets, or infers readiness from
 * needsInitialization. Resource adapters supply the current size inputs.
 */
export function compileLayout(
  scene: M2Node,
  sizes: ReadonlyMap<M2Node, LayoutSizeInput>,
  validate?: (context: LayoutValidationContext) => undefined,
): LayoutProgram {
  if (scene.type !== M2NodeType.Scene || scene.parent) {
    throw new M2Error(`Layout snapshot root ${scene.toString()} must be a scene`);
  }
  const nodes: M2Node[] = [];
  const parents = new Map<M2Node, M2Node | undefined>();
  const uuids = new Set<string>();
  const stack: { node: M2Node; parent?: M2Node }[] = [{ node: scene }];
  while (stack.length) {
    const { node, parent } = stack.pop()!;
    if (parents.has(node) || uuids.has(node.uuid) || node.parent !== parent) {
      throw new M2Error(
        `Layout snapshot: duplicate identity or inconsistent attachment of ${node.toString()}`,
      );
    }
    nodes.push(node);
    parents.set(node, parent);
    uuids.add(node.uuid);
    for (let i = node.children.length - 1; i >= 0; i--) {
      stack.push({ node: node.children[i], parent: node });
    }
  }
  const resolver = new LayoutResolver(scene, nodes);
  const constraints = new Map(
    nodes.map((node) => [node, resolver.resolve(node)]),
  );
  const relationships = [...constraints.values()].flat();
  const validationRelationships: LayoutRelationship[] = relationships.map((c) =>
    Object.freeze({
      focalNode: c.focalNode,
      targetNode: c.alterNode,
      key: c.type,
    }),
  );
  const sizingRequests: LayoutSizingRequest[] = [];
  const wrapping = new Map<M2Node, LayoutSizingRequest>();
  // Allocate membership storage only in scenes that actually contain barriers.
  let barriers: Map<M2Node, readonly LayoutRelationship[]> | undefined;
  for (const node of nodes) {
    if (node.type === M2NodeType.Guideline)
      validationRelationships.push(
        guidelineRelationship(node as Guideline, parents.get(node)),
      );
    if (node.type === M2NodeType.Barrier) {
      const inputs = barrierRelationships(
        node as Barrier,
        parents.get(node),
        resolver,
      );
      (barriers ??= new Map()).set(node, inputs);
      validationRelationships.push(...inputs);
    }
    if (
      node.type === M2NodeType.TextLine &&
      (node as TextLine).width === undefined
    ) {
      sizingRequests.push(
        Object.freeze({ node, field: "width", mode: "text-advance" }),
      );
    }
    if (node.type !== M2NodeType.Label) continue;
    let request: LayoutSizingRequest | undefined;
    if (node.layout.width === 0) {
      const horizontal = constraints.get(node)!.filter((c) => c.axis === "x");
      if (horizontal.length !== 2) {
        throw new M2Error(
          `Layout ${node.toString()} layout.width: 0 requires opposing start and end relationships`,
        );
      }
      request = Object.freeze({
        node,
        field: "layout.width",
        mode: "target-interval",
      });
    } else if ((node as Label).preferredMaxLayoutWidth === 0) {
      if (!parents.get(node))
        throw new M2Error(
          `Label ${node.toString()} preferredMaxLayoutWidth: 0 requires a parent`,
        );
      request = Object.freeze({
        node,
        field: "preferredMaxLayoutWidth",
        mode: "parent-width",
      });
    }
    if (request) {
      sizingRequests.push(request);
      wrapping.set(node, request);
    }
  }
  validateLayoutEligibility(validationRelationships, parents);
  validate?.(
    Object.freeze({
      scene,
      nodes: Object.freeze([...nodes]),
      parents: Object.freeze({ get: (node: M2Node) => parents.get(node) }),
      relationships: Object.freeze(validationRelationships),
      sizingRequests: Object.freeze(sizingRequests),
    }),
  );

  // Validate only constraint participants and their transform ancestors for
  // positive scale. Unrelated ordinary branches retain their scale semantics.
  const scaleContexts = new Map<M2Node, string>();
  function validateScales(participant: M2Node, context: string) {
    for (
      let node: M2Node | undefined = participant;
      node && !scaleContexts.has(node);
      node = parents.get(node)
    ) {
      if (!(node.scale > 0 && Number.isFinite(node.scale))) {
        throw new M2Error(
          `${context}: scale of ${node.toString()} must be positive and finite`,
        );
      }
      scaleContexts.set(node, context);
    }
  }
  for (const request of sizingRequests) {
    validateScales(
      request.node,
      `${request.node.type} ${request.node.toString()} ${request.field} ${request.mode} sizing`,
    );
  }
  let baselineRelationships: Map<M2Node, LayoutRelationship> | undefined;
  for (const constraint of validationRelationships) {
    const context = `Layout ${constraint.focalNode.toString()} constraint "${constraint.key}" target ${constraint.targetNode.toString()}`;
    const baselineEndpoints =
      constraint.key === ConstraintType.baselineToBaselineOf
        ? (baselineRelationships ??= new Map())
        : undefined;
    for (const participant of [constraint.focalNode, constraint.targetNode]) {
      validateScales(participant, context);
      if (baselineEndpoints && !baselineEndpoints.has(participant)) {
        baselineEndpoints.set(participant, constraint);
      }
    }
  }

  const tasks = new Map<string, LayoutTask>();
  function add(
    node: M2Node,
    kind: LayoutTaskKind,
    dependencies: LayoutTaskDependency[],
    calculate: LayoutTask["calculate"],
  ) {
    const id = taskId(node, kind);
    tasks.set(
      id,
      Object.freeze({
        id,
        node,
        kind,
        dependencies: Object.freeze(dependencies.map((d) => Object.freeze(d))),
        calculate,
      }),
    );
  }
  function dependency(
    node: M2Node,
    kind: LayoutTaskKind,
    reason: string,
  ): LayoutTaskDependency {
    return { taskId: taskId(node, kind), reason };
  }
  for (const node of nodes) {
    const parent = parents.get(node);
    const localScale = node.scale;
    const scaleContext = scaleContexts.get(node);
    add(
      node,
      "scale",
      parent ? [dependency(parent, "scale", "inherited scale")] : [],
      (values) => {
        const scale =
          localScale * (parent ? values.get(taskId(parent, "scale"))! : 1);
        if (scaleContext && !(scale > 0 && Number.isFinite(scale))) {
          throw new M2Error(
            `${scaleContext}: absolute scale of ${node.toString()} must be positive and finite`,
          );
        }
        return scale;
      },
    );
    const size = sizes.get(node);
    if (!size)
      throw new M2Error(`Layout ${node.toString()}: explicit current size input required`);
    if (node.type === M2NodeType.Guideline) {
      addGuidelineTasks(
        node as Guideline,
        parent!,
        (kind, dependencies, calculate) =>
          add(node, kind, dependencies, calculate),
        dependency,
      );
      continue;
    }
    if (node.type === M2NodeType.Barrier) {
      addBarrierTasks(
        node as Barrier,
        parent!,
        barriers!.get(node)!,
        (kind, dependencies, calculate) =>
          add(node, kind, dependencies, calculate),
        dependency,
      );
      continue;
    }
    if (node.type === M2NodeType.Label) {
      const request = wrapping.get(node);
      const exact = request !== undefined;
      const marginStart = node.layout.marginStart ?? 0;
      const marginEnd = node.layout.marginEnd ?? 0;
      const horizontal = constraints
        .get(node)!
        .filter((c) => c.axis === "x")
        .map(captureConstraint);
      const widthDependencies: LayoutTaskDependency[] = [];
      if (request) {
        widthDependencies.push(
          dependency(node, "scale", `${request.field} local width conversion`),
          dependency(parent!, "scale", `${request.field} margins`),
        );
        if (request.mode === "parent-width") {
          widthDependencies.push(
            dependency(parent!, "width", "parent-width wrapping"),
          );
        } else {
          for (const c of horizontal) {
            const reason = `layout.width constraint "${c.key}" target ${c.target}`;
            widthDependencies.push(
              dependency(c.target, "x", reason),
              dependency(c.target, "width", reason),
              dependency(c.target, "scale", reason),
            );
          }
        }
      }
      const preferred =
        (node as Label).preferredMaxLayoutWidth ?? m2c2Globals.canvasCssWidth;
      add(node, "wrapWidth", widthDependencies, (values) => {
        let width = preferred;
        let inputs = `preferredMaxLayoutWidth=${preferred}`;
        if (request) {
          const parentScale = values.get(taskId(parent!, "scale"))!;
          const focalScale = values.get(taskId(node, "scale"))!;
          let interval: number;
          if (request.mode === "parent-width") {
            const parentWidth = values.get(taskId(parent!, "width"))!;
            interval = parentWidth * parentScale;
            inputs = `parent ${parent!} width=${parentWidth}`;
          } else {
            let start = 0,
              end = 0;
            for (const c of horizontal) {
              const edge =
                values.get(taskId(c.target, "x"))! +
                (c.targetMinimum ? -c.targetAnchor : 1 - c.targetAnchor) *
                  values.get(taskId(c.target, "width"))! *
                  values.get(taskId(c.target, "scale"))!;
              if (c.focalMinimum) start = edge;
              else end = edge;
            }
            interval = end - start;
            inputs =
              horizontal.map((c) => `${c.key} target ${c.target.toString()}`).join(", ") +
              `; interval=${interval}`;
          }
          width =
            (interval - (marginStart + marginEnd) * parentScale) / focalScale;
          inputs += `; margins=${marginStart},${marginEnd}; parentScale=${parentScale}; focalScale=${focalScale}`;
        }
        if (!(Number.isFinite(width) && width >= 0)) {
          throw new M2Error(
            `Label ${node.toString()} wrapping width must be finite and nonnegative; local width=${width}; ${inputs}`,
          );
        }
        return width;
      });
      const baselineRelationship = baselineRelationships?.get(node);
      add(
        node,
        "paragraph",
        [dependency(node, "wrapWidth", "width -> paragraph reflow")],
        (values) => {
          const measured = measureLabel(
            node,
            values.get(taskId(node, "wrapWidth"))!,
            exact,
          );
          if (!baselineRelationship || !("publish" in measured))
            return measured;

          try {
            const firstLineBaseline = measured.firstLineBaseline;
            if (
              firstLineBaseline === undefined ||
              !Number.isFinite(firstLineBaseline)
            ) {
              const { key, focalNode, targetNode } = baselineRelationship;
              const reason = `Layout constraint "${key}" ${focalNode.toString()} -> ${targetNode.toString()}`;
              const detail =
                firstLineBaseline === undefined
                  ? `Label ${node.toString()} has no first-line baseline at its current wrapping width`
                  : `first-line baseline of ${node.toString()} must be finite`;
              throw new M2Error(`${reason}: ${detail}`);
            }
            return {
              width: measured.width,
              height: measured.height,
              firstLineBaseline,
              publish: () => measured.publish(),
              discard: () => measured.discard(),
            };
          } catch (error) {
            // The evaluator has not registered this measurement for cleanup yet.
            measured.discard();
            throw error;
          }
        },
      );
      add(
        node,
        "width",
        [
          dependency(
            node,
            exact ? "wrapWidth" : "paragraph",
            "measured paragraph width",
          ),
        ],
        (values, measurements) =>
          exact
            ? values.get(taskId(node, "wrapWidth"))!
            : measurements.get(node)!.width,
      );
      add(
        node,
        "height",
        [dependency(node, "paragraph", "paragraph reflow -> measured height")],
        (values) => values.get(taskId(node, "paragraph"))!,
      );
    } else
      for (const kind of ["width", "height"] as const) {
        if (
          kind === "width" &&
          node.type === M2NodeType.TextLine &&
          (node as TextLine).width === undefined
        ) {
          add(node, kind, [], () => measureTextLine(node));
          continue;
        }
        // Copy, rather than retaining the caller's mutable measurement input.
        const input = size[kind];
        if (
          !input ||
          (input.status !== "ready" && input.status !== "pending")
        ) {
          throw new M2Error(
            `Layout ${node.toString()} ${kind}: expected ready or pending size input`,
          );
        }
        const captured =
          input.status === "ready" ? ready(input.value) : pending;
        add(node, kind, [], () => {
          if (
            captured.status === "ready" &&
            !(Number.isFinite(captured.value) && captured.value >= 0)
          ) {
            throw new M2Error(
              `Layout ${node.toString()} ${kind}: must be finite and nonnegative`,
            );
          }
          return captured;
        });
      }
    for (const axis of ["x", "y"] as const) {
      const position = node.position[axis];
      const relevant = constraints.get(node)!.filter((c) => c.axis === axis);
      if (relevant.length === 0 && !Number.isFinite(position)) {
        throw new M2Error(`Layout ${node.toString()} position.${axis}: must be finite`);
      }
      if (!parent) {
        if (relevant.length)
          throw new M2Error(
            `Layout scene ${node.toString()}: root positional constraints are unsupported`,
          );
        add(
          node,
          axis,
          [dependency(node, "scale", "scene root coordinates")],
          (values) => position * values.get(taskId(node, "scale"))!,
        );
      } else if (relevant.length === 0) {
        add(
          node,
          axis,
          [
            dependency(parent, axis, "parent-relative position"),
            dependency(parent, "scale", "parent-relative position"),
          ],
          (values) =>
            values.get(taskId(parent, axis))! +
            position * values.get(taskId(parent, "scale"))!,
        );
      } else if (relevant[0].type === ConstraintType.baselineToBaselineOf) {
        const target = relevant[0].alterNode;
        const focalAnchor = layoutAnchor(node, "y");
        const targetAnchor = layoutAnchor(target, "y");
        const reason = `constraint "baselineToBaselineOf" ${node.toString()} -> ${target.toString()}`;
        if (!Number.isFinite(focalAnchor) || !Number.isFinite(targetAnchor))
          throw new M2Error(`Layout ${reason}: y anchors must be finite`);
        add(
          node,
          "y",
          [
            dependency(node, "paragraph", reason),
            dependency(node, "height", reason),
            dependency(node, "scale", reason),
            dependency(target, "paragraph", reason),
            dependency(target, "height", reason),
            dependency(target, "scale", reason),
            dependency(target, "y", reason),
          ],
          (values, measurements) => {
            const targetBaseline = measurements.get(target)?.firstLineBaseline;
            const focalBaseline = measurements.get(node)?.firstLineBaseline;
            if (targetBaseline === undefined || focalBaseline === undefined) {
              throw new M2Error(
                `Layout ${reason}: expected two validated baselines`,
              );
            }
            return (
              values.get(taskId(target, "y"))! +
              (targetBaseline -
                targetAnchor * values.get(taskId(target, "height"))!) *
                values.get(taskId(target, "scale"))! -
              (focalBaseline -
                focalAnchor * values.get(taskId(node, "height"))!) *
                values.get(taskId(node, "scale"))!
            );
          },
        );
      } else {
        const dimension = axis === "x" ? "width" : "height";
        const insetProvider =
          axis === "x" && node.type === M2NodeType.Label && !wrapping.has(node)
            ? getIntrinsicLabelInsetProvider(node)
            : undefined;
        const focalAnchor = layoutAnchor(node, axis);
        const bias =
          (axis === "x"
            ? node.layout.constraints?.horizontalBias
            : node.layout.constraints?.verticalBias) ?? 0.5;
        const captured = relevant.map((constraint) =>
          captureConstraint(constraint),
        );
        for (const c of captured) {
          if (
            !Number.isFinite(focalAnchor) ||
            !Number.isFinite(c.targetAnchor)
          ) {
            throw new M2Error(
              `Layout ${node.toString()} constraint "${c.key}" target ${c.target.toString()}: ${axis} anchors must be finite`,
            );
          }
        }
        const dependencies = captured.flatMap((c) => {
          const reason = `constraint "${c.key}" ${node.toString()} -> ${c.target.toString()}`;
          return [
            dependency(parent, "scale", reason),
            dependency(node, "scale", reason),
            dependency(node, dimension, reason),
            dependency(c.target, axis, reason),
            dependency(c.target, dimension, reason),
            dependency(c.target, "scale", reason),
          ];
        });
        add(node, axis, dependencies, (values) => {
          const focalSize = values.get(taskId(node, dimension))!;
          const insets = insetProvider?.(focalSize);
          let start: number | undefined;
          let end: number | undefined;
          for (const c of captured) {
            const inset = c.focalMinimum
              ? insets?.marginStart
              : insets?.marginEnd;
            const candidate = layoutCandidate({
              targetCoordinate: values.get(taskId(c.target, axis))!,
              targetSize: values.get(taskId(c.target, dimension))!,
              targetScale: values.get(taskId(c.target, "scale"))!,
              targetAnchor: c.targetAnchor,
              targetMinimum: c.targetMinimum,
              focalSize,
              focalScale: values.get(taskId(node, "scale"))!,
              focalAnchor,
              focalMinimum: c.focalMinimum,
              margin: c.margin + (inset ?? 0),
              parentScale: values.get(taskId(parent, "scale"))!,
            });
            if (!Number.isFinite(candidate))
              throw new M2Error(
                `Layout ${node.toString()} constraint "${c.key}": candidate must be finite`,
              );
            if (c.focalMinimum) start = candidate;
            else end = candidate;
          }
          return layoutAxisPosition(start, end, bias, 0);
        });
      }
    }
  }
  return Object.freeze({
    tasks,
    order: Object.freeze(orderLayoutTasks(tasks)),
    nodes: Object.freeze(nodes),
  });
}

function captureConstraint(c: ResolvedLayoutConstraint) {
  const marginKey =
    c.axis === "x"
      ? c.focalNodeMinimum
        ? "marginStart"
        : "marginEnd"
      : c.focalNodeMinimum
        ? "marginTop"
        : "marginBottom";
  return {
    key: c.type,
    target: c.alterNode,
    focalMinimum: c.focalNodeMinimum,
    targetMinimum: c.alterNodeMinimum,
    targetAnchor: layoutAnchor(c.alterNode, c.axis),
    margin: c.focalNode.layout[marginKey] ?? 0,
  };
}

/** Evaluate in temporary storage; errors leave the previous publication intact. */
export function evaluateLayout(
  program: LayoutProgram,
): ReadonlyMap<M2Node, LayoutGeometry> {
  const values = new Map<string, LayoutValue>();
  const numbers = new Map<string, number>();
  const measurements = new Map<M2Node, LayoutMeasurement>();
  try {
    for (const task of program.order) {
      // Validate graph completeness independently of readiness during compilation.
      // Only required pending inputs defer a calculation, never unrelated assets.
      if (
        task.dependencies.some(
          (d) => values.get(d.taskId)!.status === "pending",
        )
      ) {
        values.set(task.id, pending);
        continue;
      }
      const calculated = task.calculate(numbers, measurements);
      if (typeof calculated === "object" && "publish" in calculated) {
        measurements.set(task.node, calculated);
        if (
          ![calculated.width, calculated.height].every(
            (value) => Number.isFinite(value) && value >= 0,
          )
        ) {
          throw new M2Error(
            `${task.node.type} ${task.node.toString()}: measured dimensions must be finite and nonnegative`,
          );
        }
      }
      const result =
        typeof calculated === "number"
          ? ready(calculated)
          : "publish" in calculated
            ? ready(
                task.kind === "width" ? calculated.width : calculated.height,
              )
            : calculated;
      if (result.status === "ready") {
        if (!Number.isFinite(result.value))
          throw new M2Error(
            `Layout task ${task.node.toString()} [${task.id}]: result must be finite`,
          );
        numbers.set(task.id, result.value);
      }
      values.set(task.id, result);
    }
    const geometries = new Map<M2Node, LayoutGeometry>();
    for (const node of program.nodes) {
      const geometry: LayoutGeometry = Object.freeze({
        scale: values.get(taskId(node, "scale"))!,
        width: values.get(taskId(node, "width"))!,
        height: values.get(taskId(node, "height"))!,
        x: values.get(taskId(node, "x"))!,
        y: values.get(taskId(node, "y"))!,
      });
      geometries.set(node, geometry);
    }
    // Publication has no setters/events. Pending numbers may remain on the node;
    // consumers must use the published markers, never treat those numbers as ready.
    // Rendering/input consumers check these markers before using the numbers.
    for (const measured of measurements.values()) measured.publish();
    for (const [node, geometry] of geometries) {
      if (node.type === M2NodeType.Guideline)
        (node as Guideline).publishLayoutSize(geometry.width, geometry.height);
      if (node.type === M2NodeType.Barrier)
        (node as Barrier).publishLayoutSize(geometry.width, geometry.height);
      if (geometry.scale.status === "ready")
        node.absoluteScale = geometry.scale.value;
      if (geometry.x.status === "ready")
        node.absolutePosition.x = geometry.x.value;
      if (geometry.y.status === "ready")
        node.absolutePosition.y = geometry.y.value;
      published.set(node, geometry);
    }
    return geometries;
  } catch (error) {
    for (const measured of measurements.values()) measured.discard();
    throw error;
  }
}

/** Internal resolved geometry/readiness, distinct from authored visibility. */
export function getLayoutGeometry(node: M2Node): LayoutGeometry | undefined {
  return published.get(node);
}
