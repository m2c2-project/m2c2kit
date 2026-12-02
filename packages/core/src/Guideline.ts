import { M2Node } from "./M2Node";
import { M2NodeType } from "./M2NodeType";
import { M2Error } from "./M2Error";
import type { GuidelineOptions, GuidelinePlacement } from "./GuidelineOptions";
import type { Point } from "./Point";
import type { Size } from "./Size";
import type { LayoutValue } from "./LayoutTask";
import { ConstraintType } from "./ConstraintType";

/** Invisible, non-interactive reference positioned within its parent's bounds. */
export class Guideline extends M2Node {
  readonly type = M2NodeType.Guideline;
  readonly orientation: "vertical" | "horizontal";
  private _placement: GuidelinePlacement;

  constructor(options: GuidelineOptions) {
    super(options);
    this.orientation = options?.orientation;
    this.validateOrientation();
    if ("size" in options) this.error("size is derived from the parent");
    this._placement = this.copyPlacement(options.placement);
    this.saveNodeNewEvent();
  }

  private error(detail: string): never {
    throw new M2Error(`Guideline ${this.toString()}: ${detail}`);
  }

  private validateOrientation(): void {
    if (this.orientation !== "vertical" && this.orientation !== "horizontal")
      this.error('orientation must be "vertical" or "horizontal"');
  }

  private copyPlacement(value: GuidelinePlacement): GuidelinePlacement {
    if (!value || typeof value !== "object" || Array.isArray(value))
      this.error("placement requires exactly one of begin, end, percent");
    const keys = Object.keys(value);
    const key = keys[0] as keyof GuidelinePlacement;
    const number = value[key];
    if (
      keys.length !== 1 ||
      !["begin", "end", "percent"].includes(key) ||
      typeof number !== "number" ||
      !Number.isFinite(number) ||
      number < 0 ||
      (key === "percent" && number > 1)
    )
      this.error(
        "placement requires exactly one finite nonnegative begin/end offset or percent in [0,1]",
      );
    return Object.freeze({ ...value });
  }

  get placement(): GuidelinePlacement {
    return this._placement;
  }
  set placement(value: GuidelinePlacement) {
    const next = this.copyPlacement(value);
    if (JSON.stringify(next) === JSON.stringify(this._placement)) return;
    this._placement = next;
    this.savePropertyChangeEvent("placement", next);
  }

  /** @internal Revalidate inherited mutable inputs at each geometry boundary. */
  validateGuideline(): void {
    this.validateOrientation();
    if (
      Object.values(ConstraintType).some(
        (key) => this.layout.constraints?.[key] !== undefined,
      )
    )
      this.error(
        "positional layout constraints cannot override guideline placement",
      );
    if (this.position.x !== 0 || this.position.y !== 0)
      this.error("position is controlled by placement");
    if (this.scale !== 1)
      this.error("own scale must be 1; parent scaling is inherited");
  }

  override initialize(): void {
    this.needsInitialization = false;
  }

  override get completeNodeOptions(): GuidelineOptions {
    return {
      ...this.getNodeOptions(),
      orientation: this.orientation,
      placement: { ...this.placement },
    };
  }

  override duplicate(newName?: string): Guideline {
    const copy = new Guideline({
      ...this.getDuplicateNodeOptions(),
      name: newName,
      orientation: this.orientation,
      placement: { ...this.placement },
    });
    for (const child of this.children) copy.addChild(child.duplicate());
    return copy;
  }

  override get position(): Point {
    const reject = (v: number) => {
      if (v !== 0) this.error("position is controlled by placement");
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
      this.error("position is controlled by placement");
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
    this.error("size is derived from the parent");
  }

  /** @internal Atomic geometry publication; derived bounds are never authored events. */
  publishLayoutSize(width: LayoutValue, height: LayoutValue): void {
    if (width.status === "ready") this._size.width = width.value;
    if (height.status === "ready") this._size.height = height.value;
  }
}
