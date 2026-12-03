import { Canvas } from "canvaskit-wasm";
import {
  WebColors,
  Composite,
  CompositeOptions,
  Shape,
  Label,
  Sprite,
  Layout,
  Constraints,
  ConstraintType,
  M2Node,
  M2NodeType,
  M2Error,
  TextOptions,
  IText,
  RgbaColor,
  Size,
  IDrawable,
  StringInterpolationMap,
  Equal,
  M2c2KitHelpers,
  M2NodeConstructor,
  type M2Image,
} from "@m2c2kit/core";

export interface ButtonOptions extends CompositeOptions, TextOptions {
  /** Size of button. Default is 200 wide by 50 high. */
  size?: Size;
  /** Corner radius of button; can be used to make rounded corners. Default is 9 */
  cornerRadius?: number;
  /** Background color of button. Default is WebColors.Black */
  backgroundColor?: RgbaColor;
  /**
   * Outline color of the button. Default is undefined. The outline requires
   * a positive lineWidth.
   */
  strokeColor?: RgbaColor;
  /**
   * Outline width in logical units. Default is undefined. A positive width
   * draws an outline when strokeColor is set, and zero disables the outline.
   * Negative and nonfinite values are treated as undefined.
   */
  lineWidth?: number;
  /** Color of button text. Default is WebColors.White */
  fontColor?: RgbaColor;
  /** Names of multiple fonts to use for text. For example, if a text font and an emoji font are to be used together. Must have been previously loaded */
  fontNames?: Array<string>;
  // Already defined in TextOptions, but redefined here to change documentation
  /** Size of button text. Default is 20. */
  fontSize?: number;
  /**
   * Layout of the label within the button. Positional targets may use
   * "$button", "$background", "$text", or "$image" for this button's parts.
   */
  textLayout?: Layout;
  /** Name of an image registered with the game. */
  imageName?: string;
  /**
   * Layout of the image within the button, using the same targets as textLayout.
   * By default the image follows the label, with marginStart as their gap.
   * For a leading image, use endToStartOf: "$text" and set the gap on marginEnd.
   */
  imageLayout?: Layout;
}

const horizontalKeys = [
  ConstraintType.startToStartOf,
  ConstraintType.startToEndOf,
  ConstraintType.endToStartOf,
  ConstraintType.endToEndOf,
];
const verticalKeys = [
  ConstraintType.topToTopOf,
  ConstraintType.topToBottomOf,
  ConstraintType.bottomToTopOf,
  ConstraintType.bottomToBottomOf,
  ConstraintType.baselineToBaselineOf,
];
const positionalKeys = [...horizontalKeys, ...verticalKeys];

type ChildLayoutProperty = "textLayout" | "imageLayout";

interface ImageInset {
  layout: Layout;
  margin: "marginStart" | "marginEnd";
  authoredMargin: number | undefined;
  gap: number;
  intrinsicOverlap: boolean;
  width?: number;
}

interface ButtonImage {
  sprite: Sprite;
  record?: M2Image;
  inset?: ImageInset;
}

// Guard constraint map access and leave malformed values for core to validate.
function isConstraintObject(
  constraints: Constraints | undefined,
): constraints is Constraints {
  return (
    typeof constraints === "object" &&
    constraints !== null &&
    !Array.isArray(constraints)
  );
}

// Copy the layout and its constraint map while preserving live node targets.
// Setters freeze a copy, and initialization edits its own copy.
function copyLayout(layout: Layout): Layout {
  const copy = { ...layout };
  if (isConstraintObject(layout.constraints)) {
    copy.constraints = { ...layout.constraints };
  } else if (Array.isArray(layout.constraints)) {
    // Preserve malformed inputs for core's validation.
    copy.constraints = [...layout.constraints] as unknown as Constraints;
  }
  return copy;
}

// Use UUIDs for positional node targets in constructor metadata and recordings.
// The stored layouts stay serializable and avoid retaining live target nodes.
function snapshotLayout(layout: Layout | undefined): Layout | undefined {
  if (layout === undefined) return undefined;
  const snapshot = copyLayout(layout);
  if (isConstraintObject(snapshot.constraints)) {
    for (const key of positionalKeys) {
      const target = snapshot.constraints[key];
      if (target instanceof M2Node) snapshot.constraints[key] = target.uuid;
    }
  }
  return snapshot;
}

// Compare own keys as well as values because core validates which constraint
// keys are present, even when their values are undefined.
function sameFields(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        Object.is(a[key], b[key]),
    )
  );
}

// Let the layout setters skip rebuilds and events for equivalent layouts.
// Compare live node targets by identity.
function sameLayout(a: Layout | undefined, b: Layout | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  const { constraints: aConstraints, ...aFields } = a;
  const { constraints: bConstraints, ...bFields } = b;
  return (
    sameFields(aFields, bFields) &&
    (aConstraints === bConstraints ||
      (isConstraintObject(aConstraints) &&
        isConstraintObject(bConstraints) &&
        sameFields(aConstraints, bConstraints)))
  );
}

// During child layout preparation, apply defaults to each axis that lacks
// a supplied positional constraint so either axis can be placed independently.
function fillConstraintDefaults(
  layout: Layout,
  horizontal: Constraints,
  vertical: Constraints,
): void {
  const constraints =
    layout.constraints === undefined ? {} : layout.constraints;
  if (!isConstraintObject(constraints)) return;
  if (!horizontalKeys.some((key) => constraints[key] !== undefined)) {
    Object.assign(constraints, horizontal);
  }
  if (!verticalKeys.some((key) => constraints[key] !== undefined)) {
    Object.assign(constraints, vertical);
  }
  layout.constraints = constraints;
}

export class Button extends Composite implements IText, ButtonOptions {
  compositeType = "Button";
  isText = true;
  // Button options
  private _backgroundColor = WebColors.Black;
  private _strokeColor: RgbaColor | undefined;
  private _lineWidth: number | undefined;
  private _cornerRadius = 9;
  private _fontSize = 20;
  private _text = "";
  private _fontColor = WebColors.White;
  private _fontName: string | undefined;
  private _fontNames: Array<string> | undefined;
  private _interpolation: StringInterpolationMap = {};
  private _localize = true;
  private _textLayout: Layout | undefined;
  private _imageName: string | undefined;
  private _imageLayout: Layout | undefined;
  private background?: Shape;
  private image?: ButtonImage;

  // TODO: add default "behaviors" (?) like button click animation?

  /**
   * A rectangular button with text and an optional image.
   *
   * @remarks To respond to user taps, set isUserInteractionEnabled to true
   * and register a tap callback on the Button.
   * The outline is centered on the perimeter. Taps use the button's
   * rectangular bounds.
   *
   * @param options - {@link ButtonOptions}
   *
   * @example
   * ```ts
   * import { Button } from "@m2c2kit/addons";
   *
   * const button = new Button({
   *   text: "Continue",
   *   strokeColor: [255, 255, 255, 1],
   *   lineWidth: 2,
   * });
   * ```
   */
  constructor(options: ButtonOptions) {
    const nodeOptions: ButtonOptions = {
      ...options,
      textLayout: snapshotLayout(options.textLayout),
      imageLayout: snapshotLayout(options.imageLayout),
    };
    super(nodeOptions);
    if (options.text) {
      this.text = options.text;
    }
    if (options.size) {
      this.size = options.size;
    } else {
      this.size = { width: 200, height: 50 };
    }
    if (options.cornerRadius !== undefined) {
      this.cornerRadius = options.cornerRadius;
    }
    if (options.fontName) {
      this.fontName = options.fontName;
    }
    if (options.fontNames) {
      this.fontNames = options.fontNames;
    }
    if (options.fontSize !== undefined) {
      this.fontSize = options.fontSize;
    }
    if (options.fontColor) {
      this.fontColor = options.fontColor;
    }
    if (options.backgroundColor) {
      this.backgroundColor = options.backgroundColor;
    }
    if (options.strokeColor !== undefined) {
      this.strokeColor = options.strokeColor;
    }
    if (options.lineWidth !== undefined) {
      this.lineWidth = options.lineWidth;
    }
    if (options.interpolation) {
      this.interpolation = options.interpolation;
    }
    if (options.localize !== undefined) {
      this.localize = options.localize;
    }
    this.textLayout = options.textLayout;
    this.imageName = options.imageName;
    this.imageLayout = options.imageLayout;

    this.saveNodeNewEvent();
  }

  override get completeNodeOptions() {
    return {
      ...this.options,
      ...this.getNodeOptions(),
      ...this.getDrawableOptions(),
      ...this.getTextOptions(),
      size: { ...this.size },
      cornerRadius: this.cornerRadius,
      backgroundColor: this.backgroundColor,
      strokeColor: this.strokeColor,
      lineWidth: this.lineWidth,
      fontNames: this.fontNames,
      textLayout: snapshotLayout(this.textLayout),
      imageName: this.imageName,
      imageLayout: snapshotLayout(this.imageLayout),
    };
  }

  override initialize(): void {
    const { strokeColor, lineWidth } = this;
    const strokeOptions =
      strokeColor !== undefined && lineWidth !== undefined && lineWidth > 0
        ? { strokeColor, lineWidth }
        : {};
    const buttonRectangle = new Shape({
      name: "__" + this.name + "-buttonRectangle",
      rect: { size: this.size },
      cornerRadius: this.cornerRadius,
      fillColor: this._backgroundColor,
      ...strokeOptions,
      isPartOfComposite: true,
    });
    const buttonLabel = new Label({
      name: "__" + this.name + "-buttonLabel",
      text: this.text,
      localize: this.localize,
      interpolation: this.interpolation,
      fontName: this.fontName,
      fontNames: this.fontNames,
      fontSize: this.fontSize,
      fontColor: this.fontColor,
      isPartOfComposite: true,
    });
    const buttonImage =
      this.imageName === undefined
        ? undefined
        : new Sprite({
            name: "__" + this.name + "-buttonImage",
            imageName: this.imageName,
            isPartOfComposite: true,
          });

    const imageInset =
      buttonImage !== undefined || this.textLayout !== undefined
        ? this.prepareChildLayouts(buttonRectangle, buttonLabel, buttonImage)
        : undefined;
    buttonRectangle.addChild(buttonLabel);
    let image: ButtonImage | undefined;
    if (buttonImage) {
      const scene = this.ancestors.find(
        (ancestor) => ancestor.type === M2NodeType.Scene,
      );
      const record = scene?._game?.imageManager.getImage(buttonImage.imageName);
      image = { sprite: buttonImage, record, inset: imageInset };
      if (imageInset) this.refreshImageInset(imageInset, record?.width);
      buttonRectangle.addChild(buttonImage);
    }

    if (this.background?.parent === this) this.background.dispose();
    this.removeAllChildren();
    this.addChild(buttonRectangle);
    this.background = buttonRectangle;
    this.image = image;

    this.needsInitialization = false;
  }

  // Build the label and image layouts as Button creates its children.
  // For automatically centered pairs, return the inset details needed to
  // adjust the label margin when the image width changes.
  private prepareChildLayouts(
    background: Shape,
    label: Label,
    image: Sprite | undefined,
  ): ImageInset | undefined {
    const targets = new Map<string, M2Node | undefined>([
      ["$button", this],
      ["$text", label],
      ["$image", image],
      ["$background", background],
    ]);
    const textLayout = this.resolveChildLayout("textLayout", targets);
    const centeredHorizontally = {
      startToStartOf: background,
      endToEndOf: background,
    };
    const centeredVertically = {
      topToTopOf: background,
      bottomToBottomOf: background,
    };
    const textEdges = horizontalKeys.filter(
      (key) => textLayout.constraints?.[key] !== undefined,
    );
    fillConstraintDefaults(
      textLayout,
      centeredHorizontally,
      centeredVertically,
    );
    label.layout = textLayout;
    if (!image) return;

    const imageLayout = this.resolveChildLayout("imageLayout", targets);
    const imageFollowsText =
      this.text !== "" &&
      !textEdges.some((key) => textLayout.constraints?.[key] === image);
    fillConstraintDefaults(
      imageLayout,
      imageFollowsText ? { startToEndOf: label } : centeredHorizontally,
      centeredVertically,
    );
    image.layout = imageLayout;

    if (this.text === "" || textEdges.length !== 0) return;
    const imageEdges = horizontalKeys.filter(
      (key) => imageLayout.constraints?.[key] !== undefined,
    );
    const [edge] = imageEdges;
    if (imageEdges.length !== 1 || imageLayout.constraints?.[edge] !== label) {
      return;
    }
    if (
      edge !== ConstraintType.startToEndOf &&
      edge !== ConstraintType.endToStartOf
    ) {
      return;
    }
    const trailing = edge === ConstraintType.startToEndOf;
    const gap =
      (trailing ? imageLayout.marginStart : imageLayout.marginEnd) ?? 0;
    // Leave invalid inputs on the image so core reports the affected part.
    if (!Number.isFinite(gap)) return;
    const margin = trailing ? "marginEnd" : "marginStart";
    const inset: ImageInset = {
      layout: textLayout,
      margin,
      authoredMargin: textLayout[margin],
      gap,
      intrinsicOverlap: gap < 0 && textLayout.width === undefined,
    };
    if (inset.intrinsicOverlap) {
      // The image can protrude past the opposite edge of the measured label.
      label.setIntrinsicHorizontalInsets((labelWidth) => {
        const protrusion = Math.max(0, -(labelWidth + gap));
        return trailing
          ? { marginStart: protrusion }
          : { marginEnd: protrusion };
      });
    }
    return inset;
  }

  // Set the label inset during initialization and refresh it before child
  // updates when the registered image width changes. Start with the authored
  // margin each time and report width changes so the Sprite can resize.
  private refreshImageInset(
    inset: ImageInset,
    width: number | undefined,
  ): boolean {
    if (Object.is(width, inset.width)) return false;
    inset.width = width;
    let margin = inset.authoredMargin;
    if (width !== undefined && Number.isFinite(width)) {
      const addition = width + inset.gap;
      margin =
        (margin ?? 0) +
        (inset.intrinsicOverlap ? Math.max(0, addition) : addition);
    }
    inset.layout[inset.margin] = margin;
    return true;
  }

  // When Button rebuilds its children, replace aliases like $image with the
  // current nodes on a working copy of the authored layout.
  private resolveChildLayout(
    property: ChildLayoutProperty,
    targets: ReadonlyMap<string, M2Node | undefined>,
  ): Layout {
    const authored = this[property];
    const layout = authored === undefined ? {} : copyLayout(authored);
    const { constraints } = layout;
    if (!isConstraintObject(constraints)) return layout;
    for (const key of positionalKeys) {
      const reference = constraints[key];
      if (typeof reference !== "string" || !targets.has(reference)) continue;
      const target = targets.get(reference);
      if (target === undefined) {
        throw new M2Error(
          `Layout Button "${this.name}" (${this.uuid}) ${property} constraint "${key}": missing target "${reference}"`,
        );
      }
      constraints[key] = target;
    }
    return layout;
  }

  get textLayout(): Layout | undefined {
    return this._textLayout;
  }
  set textLayout(layout: Layout | undefined) {
    this.setChildLayout("textLayout", layout);
  }

  get imageName(): string | undefined {
    return this._imageName;
  }
  set imageName(imageName: string | undefined) {
    if (this._imageName === imageName) return;
    this._imageName = imageName;
    this.needsInitialization = true;
    this.savePropertyChangeEvent("imageName", imageName);
  }

  get imageLayout(): Layout | undefined {
    return this._imageLayout;
  }
  set imageLayout(layout: Layout | undefined) {
    this.setChildLayout("imageLayout", layout);
  }

  // Freeze a copy of a changed layout from either setter, record the change,
  // and schedule the children to be rebuilt.
  private setChildLayout(
    property: ChildLayoutProperty,
    layout: Layout | undefined,
  ): void {
    const field = property === "textLayout" ? "_textLayout" : "_imageLayout";
    if (sameLayout(this[field], layout)) return;
    let copy: Layout | undefined;
    if (layout !== undefined) {
      copy = copyLayout(layout);
      Object.freeze(copy.constraints);
      Object.freeze(copy);
    }
    this[field] = copy;
    this.needsInitialization = true;
    this.savePropertyChangeEvent(property, snapshotLayout(copy));
  }

  get text(): string {
    return this._text;
  }
  set text(text: string) {
    if (Equal.value(this._text, text)) {
      return;
    }
    this._text = text;
    this.needsInitialization = true;
    this.savePropertyChangeEvent("text", text);
  }

  override get size(): Size {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const button = this;
    return {
      get width(): number {
        return button._size.width;
      },
      set width(width: number) {
        button.size = { width, height: button._size.height };
      },
      get height(): number {
        return button._size.height;
      },
      set height(height: number) {
        button.size = { width: button._size.width, height };
      },
    };
  }
  override set size({ width, height }: Size) {
    const widthChanged = !Equal.value(this._size.width, width);
    const heightChanged = !Equal.value(this._size.height, height);
    if (!widthChanged && !heightChanged) return;

    this._size = { width, height };
    if (this.background) {
      const backgroundSize = this.background.size;
      if (widthChanged) backgroundSize.width = width;
      if (heightChanged) backgroundSize.height = height;
    }
    this.savePropertyChangeEvent("size", { width, height });
  }

  get backgroundColor(): RgbaColor {
    return this._backgroundColor;
  }
  set backgroundColor(backgroundColor: RgbaColor) {
    if (Equal.value(this._backgroundColor, backgroundColor)) {
      return;
    }
    this._backgroundColor = backgroundColor;
    this.needsInitialization = true;
    this.savePropertyChangeEvent("backgroundColor", backgroundColor);
  }

  /** Returns a copy. Assign the edited color back to apply channel changes. */
  get strokeColor(): RgbaColor | undefined {
    return this._strokeColor === undefined ? undefined : [...this._strokeColor];
  }
  set strokeColor(strokeColor: RgbaColor | undefined) {
    if (Equal.value(this._strokeColor, strokeColor)) {
      return;
    }
    this._strokeColor =
      strokeColor === undefined ? undefined : [...strokeColor];
    this.needsInitialization = true;
    this.savePropertyChangeEvent("strokeColor", this.strokeColor);
  }

  get lineWidth(): number | undefined {
    return this._lineWidth;
  }
  set lineWidth(lineWidth: number | undefined) {
    const width =
      lineWidth !== undefined && Number.isFinite(lineWidth) && lineWidth >= 0
        ? lineWidth
        : undefined;
    if (Equal.value(this._lineWidth, width)) {
      return;
    }
    this._lineWidth = width;
    this.needsInitialization = true;
    this.savePropertyChangeEvent("lineWidth", width);
  }

  get fontColor(): RgbaColor {
    return this._fontColor;
  }
  set fontColor(fontColor: RgbaColor) {
    if (Equal.value(this._fontColor, fontColor)) {
      return;
    }
    this._fontColor = fontColor;
    this.needsInitialization = true;
    this.savePropertyChangeEvent("fontColor", fontColor);
  }

  get fontName(): string | undefined {
    return this._fontName;
  }
  set fontName(fontName: string | undefined) {
    if (this._fontName === fontName) {
      return;
    }
    this._fontName = fontName;
    this.needsInitialization = true;
    this.savePropertyChangeEvent("fontName", fontName);
  }

  get fontNames(): Array<string> | undefined {
    return this._fontNames;
  }
  set fontNames(fontNames: Array<string> | undefined) {
    if (Equal.value(this._fontNames, fontNames)) {
      return;
    }
    this._fontNames = fontNames;
    this.needsInitialization = true;
    this.savePropertyChangeEvent("fontNames", fontNames);
  }

  get cornerRadius(): number {
    return this._cornerRadius;
  }
  set cornerRadius(cornerRadius: number) {
    if (Equal.value(this._cornerRadius, cornerRadius)) {
      return;
    }
    this._cornerRadius = cornerRadius;
    this.needsInitialization = true;
    this.savePropertyChangeEvent("cornerRadius", cornerRadius);
  }

  get fontSize(): number {
    return this._fontSize;
  }
  set fontSize(fontSize: number) {
    if (Equal.value(this._fontSize, fontSize)) {
      return;
    }
    this._fontSize = fontSize;
    this.needsInitialization = true;
    this.savePropertyChangeEvent("fontSize", fontSize);
  }

  get interpolation(): StringInterpolationMap {
    return this._interpolation;
  }
  set interpolation(interpolation: StringInterpolationMap) {
    if (Equal.value(this._interpolation, interpolation)) {
      return;
    }
    /**
     * If a new interpolation object is set, then we must re-initialize the
     * label. But, we will not know if a property of the interpolation object
     * has changed. Therefore, freeze the interpolation object to prevent it
     * from being modified (attempting to modify it will throw an error).
     * If a user wants to change a property of the interpolation object, they
     * must instead create a new interpolation object and set it.
     */
    this._interpolation = interpolation;
    Object.freeze(this._interpolation);
    this.needsInitialization = true;
    this.savePropertyChangeEvent("interpolation", interpolation);
  }

  get localize(): boolean {
    return this._localize;
  }
  set localize(localize: boolean) {
    if (Equal.value(this._localize, localize)) {
      return;
    }
    this._localize = localize;
    this.needsInitialization = true;
    this.savePropertyChangeEvent("localize", localize);
  }

  /**
   * Duplicates a node using deep copy.
   *
   * @remarks This is a deep recursive clone (node and children).
   * The uuid property of all duplicated nodes will be newly created,
   * because uuid must be unique.
   * Background, text, and image children are regenerated from Button options.
   * Positional constraints anywhere in this subtree prevent duplication.
   *
   * @param newName - optional name of the new, duplicated node. If not
   * provided, name will be the new uuid
   */
  override duplicate(newName?: string): Button {
    return new Button({
      ...this.getDuplicateNodeOptions(),
      ...this.getDrawableOptions(),
      ...this.getTextOptions(),
      size: { ...this.size },
      cornerRadius: this.cornerRadius,
      backgroundColor: this.backgroundColor,
      strokeColor: this.strokeColor,
      lineWidth: this.lineWidth,
      fontColor: this.fontColor,
      name: newName,
      localize: this.localize,
      interpolation: { ...this.interpolation },
      fontName: this.fontName,
      fontNames: this.fontNames ? [...this.fontNames] : undefined,
      textLayout: this.textLayout,
      imageName: this.imageName,
      imageLayout: this.imageLayout,
    });
  }

  // Check for a replacement image record before child updates so the existing
  // Sprite can bind the new image in the same frame.
  override update(): void {
    const image = this.image;
    if (!this.needsInitialization && image) {
      const record = this.game.imageManager.getImage(image.sprite.imageName);
      const widthChanged =
        image.inset !== undefined &&
        this.refreshImageInset(image.inset, record?.width);
      if (record !== image.record || widthChanged) {
        image.record = record;
        image.sprite.needsInitialization = true;
      }
    }
    super.update();
  }

  draw(canvas: Canvas): void {
    super.drawChildren(canvas);
  }

  warmup(canvas: Canvas): void {
    this.initialize();
    this.children
      .filter((child) => child.isDrawable)
      .forEach((child) => {
        (child as unknown as IDrawable).warmup(canvas);
      });
  }
}

M2c2KitHelpers.registerM2NodeClass(Button as unknown as M2NodeConstructor);
