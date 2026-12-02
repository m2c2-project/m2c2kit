import { M2Node } from "./M2Node";
import { M2NodeType } from "./M2NodeType";
import { M2Error } from "./M2Error";
import { ConstraintType } from "./ConstraintType";
import type { BarrierEdge, BarrierOptions } from "./BarrierOptions";
import type { Point } from "./Point";
import type { Size } from "./Size";
import type { LayoutValue } from "./LayoutTask";

/** Invisible, non-interactive reference derived from the outermost member edge. */
export class Barrier extends M2Node {
  readonly type = M2NodeType.Barrier;
  private readonly _edge: BarrierEdge;
  private _references: readonly (M2Node | string)[];
  private _offset: number;

  constructor(options: BarrierOptions) {
    super(options);
    this._edge = options.edge;
    if (!["top", "bottom", "start", "end"].includes(this.edge))
      this.error('edge must be "top", "bottom", "start", or "end"');
    if ("size" in options)
      this.error("size is derived from parent/member geometry");
    this._references = this.copyReferences(options.references);
    this._offset = this.copyOffset(
      options.offset === undefined ? 0 : options.offset,
    );
    this.saveNodeNewEvent();
  }

  private error(detail: string): never {
    throw new M2Error(`Barrier ${this.toString()}: ${detail}`);
  }

  private copyReferences(
    value: readonly (M2Node | string)[],
  ): readonly (M2Node | string)[] {
    if (!Array.isArray(value) || value.length === 0)
      this.error("references must be a nonempty list of nodes or strings");
    // Array.from also exposes sparse entries to validation.
    const copy = Array.from(value);
    if (
      copy.some(
        (reference) =>
          !(reference instanceof M2Node) && typeof reference !== "string",
      )
    )
      this.error("references must contain only nodes or strings");
    return Object.freeze(copy);
  }

  private copyOffset(value: number): number {
    if (typeof value !== "number" || !Number.isFinite(value))
      this.error(
        "offset must be a finite signed number in parent logical units",
      );
    return value;
  }

  get edge(): BarrierEdge {
    return this._edge;
  }
  get references(): readonly (M2Node | string)[] {
    return this._references;
  }
  set references(value: readonly (M2Node | string)[]) {
    const next = this.copyReferences(value);
    if (
      next.length === this._references.length &&
      next.every((v, i) => v === this._references[i])
    )
      return;
    this._references = next;
    this.savePropertyChangeEvent("references", this.referenceSnapshot());
  }
  get offset(): number {
    return this._offset;
  }
  set offset(value: number) {
    const next = this.copyOffset(value);
    if (next === this._offset) return;
    this._offset = next;
    this.savePropertyChangeEvent("offset", next);
  }

  private referenceSnapshot(): string[] {
    return this.references.map((reference) =>
      reference instanceof M2Node ? reference.uuid : reference,
    );
  }

  /** @internal Revalidate inherited mutable inputs at every geometry boundary. */
  validateBarrier(): void {
    if (
      Object.values(ConstraintType).some(
        (key) => this.layout.constraints?.[key] !== undefined,
      )
    )
      this.error(
        "positional layout constraints cannot override barrier placement",
      );
  }

  override initialize(): void {
    this.needsInitialization = false;
  }
  override get completeNodeOptions(): BarrierOptions {
    return {
      ...this.getNodeOptions(),
      edge: this.edge,
      references: this.referenceSnapshot(),
      offset: this.offset,
    };
  }
  override duplicate(newName?: string): Barrier;
  override duplicate(): Barrier {
    this.error("duplication of reference-bearing barriers is unsupported");
  }

  override get position(): Point {
    const reject = (v: number) => {
      if (v !== 0)
        this.error("position is controlled by member edges and offset");
    };
    return {
      get x() {
        return 0;
      },
      set x(v) {
        reject(v);
      },
      get y() {
        return 0;
      },
      set y(v) {
        reject(v);
      },
    };
  }
  override set position(value: Point) {
    if (value.x !== 0 || value.y !== 0)
      this.error("position is controlled by member edges and offset");
  }
  override get scale(): number {
    return 1;
  }
  override set scale(value: number) {
    if (value !== 1)
      this.error("own scale must be 1; parent scaling is inherited");
  }
  override get isUserInteractionEnabled(): boolean {
    return false;
  }
  override set isUserInteractionEnabled(value: boolean) {
    if (value !== false) this.error("user interaction is unsupported");
  }
  override get size(): Size {
    const readSize = () => this._size;
    const rejectResize = () =>
      this.error("size is derived from parent/member geometry");

    return {
      get width() {
        return readSize().width;
      },
      set width(_value) {
        rejectResize();
      },
      get height() {
        return readSize().height;
      },
      set height(_value) {
        rejectResize();
      },
    };
  }
  override set size(_value: Size) {
    this.error("size is derived from parent/member geometry");
  }
  /** @internal Derived bounds are never authored size events. */
  publishLayoutSize(width: LayoutValue, height: LayoutValue): void {
    if (width.status === "ready") this._size.width = width.value;
    if (height.status === "ready") this._size.height = height.value;
  }
}
