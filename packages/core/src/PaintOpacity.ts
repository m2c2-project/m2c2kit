import type { Paint } from "canvaskit-wasm";

const paintOpacities = new WeakMap<
  Paint,
  { authoredAlpha: number; appliedAlpha: number }
>();

/**
 * Multiplies the paint's authored alpha by the node's resolved opacity,
 * including ancestor opacity. It saves the authored alpha on the first draw
 * at nondefault opacity so each draw uses the same base and full opacity
 * restores it. Caching the last applied alpha avoids redundant CanvasKit writes.
 */
export function applyPaintOpacity(
  paint: Paint | undefined,
  absoluteAlpha: number,
): void {
  if (!paint) return;

  let opacity = paintOpacities.get(paint);
  if (!opacity) {
    // Fresh paints already have the correct alpha at full node opacity.
    if (absoluteAlpha === 1) return;
    const authoredAlpha = paint.getColor()[3];
    opacity = { authoredAlpha, appliedAlpha: authoredAlpha };
    paintOpacities.set(paint, opacity);
  }

  const alpha = opacity.authoredAlpha * absoluteAlpha;
  if (opacity.appliedAlpha !== alpha) {
    paint.setAlphaf(alpha);
    opacity.appliedAlpha = alpha;
  }
}
