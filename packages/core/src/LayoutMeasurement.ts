/** A temporary intrinsic measurement, committed only when the pass succeeds. */
export interface LayoutMeasurement {
  /** Internal first-line metric in local logical units, absent without a line. */
  readonly firstLineBaseline?: number;
  readonly width: number;
  readonly height: number;
  publish(): void;
  discard(): void;
}
