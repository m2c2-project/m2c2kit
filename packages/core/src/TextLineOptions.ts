import { DrawableOptions } from "./DrawableOptions";
import { M2NodeOptions } from "./M2NodeOptions";
import { TextOptions } from "./TextOptions";

export interface TextLineOptions
  extends M2NodeOptions, DrawableOptions, TextOptions {
  /**
   * Horizontal layout and pointer bounds in local units. Omitted width measures
   * the prepared draw string's glyph advances, including spaces. A prepared
   * empty string supplies zero width while its font loads. An explicit finite,
   * nonnegative width (including zero) overrides measurement without wrapping
   * or clipping text. At runtime, assigning
   * TextLine.width = undefined restores automatic measurement; finite size.width
   * or whole-size writes select explicit width. Horizontal anchors apply to
   * these bounds for drawing, layout, and input. Height/baseline stay unchanged.
   */
  width?: number;
}
