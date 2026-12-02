import { Canvas, CanvasKit } from "canvaskit-wasm";
import { M2NodeEventListener } from "./M2NodeEventListener";
import { M2NodeEvent } from "./M2NodeEvent";
import { M2PointerEvent } from "./M2PointerEvent";
import { TapEvent } from "./TapEvent";
import { IDrawable } from "./IDrawable";
import { DrawableOptions } from "./DrawableOptions";
import { Action } from "./Action";
import { Layout } from "./Layout";
import { isLayoutDrawable } from "./LayoutReadiness";
import { visitNodeLifecycle, wasLifecycleVisited } from "./NodeLifecycle";
import { TextOptions } from "./TextOptions";
import { IText } from "./IText";
import { Size } from "./Size";
import { Point } from "./Point";
import { M2NodeOptions } from "./M2NodeOptions";
import { M2NodeType } from "./M2NodeType";
import { Scene } from "./Scene";
import { Uuid } from "./Uuid";
import {
  M2Event,
  M2EventType,
  M2NodeAddChildEvent,
  M2NodeNewEvent,
  M2NodeRemoveChildEvent,
  M2NodePropertyChangeEvent,
} from "./M2Event";
import { Game } from "./Game";
import { ActionType } from "./ActionType";
import { M2DragEvent } from "./M2DragEvent";
import { CallbackOptions } from "./CallbackOptions";
import { Composite } from "./Composite";
import { Timer } from "./Timer";
import { Equal } from "./Equal";
import { M2c2KitHelpers } from "./M2c2KitHelpers";
import { M2Error } from "./M2Error";
import { ConstraintType } from "./ConstraintType";
import { matchesLayoutSnapshot, snapshotLayout } from "./LayoutSnapshot";

function handleDrawableOptions(
  drawable: IDrawable,
  options: DrawableOptions,
): void {
  if (options.anchorPoint) {
    drawable.anchorPoint = options.anchorPoint;
  }
  if (options.zPosition !== undefined) {
    drawable.zPosition = options.zPosition;
  }
}
function handleTextOptions(text: IText, options: TextOptions): void {
  if (options.text !== undefined) {
    text.text = options.text;
  }
  if (options.fontName !== undefined) {
    text.fontName = options.fontName;
  }
  if (options.fontColor) {
    text.fontColor = options.fontColor;
  }
  if (options.fontSize !== undefined) {
    text.fontSize = options.fontSize;
  }
  if (options.interpolation) {
    text.interpolation = options.interpolation;
  }

  if (options.localize !== undefined) {
    text.localize = options.localize;
  }
}
export function handleInterfaceOptions(
  node: M2Node,
  options: M2NodeOptions,
): void {
  if (node.isDrawable) {
    handleDrawableOptions(
      node as unknown as IDrawable,
      options as DrawableOptions,
    );
  }
  if (node.isText) {
    handleTextOptions(node as unknown as IText, options as TextOptions);
  }
}
export abstract class M2Node implements M2NodeOptions {
  type = M2NodeType.Node;
  isDrawable = false;
  isShape = false;
  isText = false;
  private _isPartOfComposite = false;
  options: M2NodeOptions;
  constructionTimeStamp: number;
  constructionIso8601TimeStamp: string;
  constructionSequence: number;
  // Node Options
  name: string;
  _position: Point = { x: 0, y: 0 }; // position of the node in the parent coordinate system
  _scale = 1.0;
  _alpha = 1.0;
  _zRotation = 0;
  protected _isUserInteractionEnabled = false;
  protected _draggable = false;
  protected _hidden = false;
  private _layout: Layout = {};
  private observedLayout: Layout = {};

  get layout(): Layout {
    return this._layout;
  }
  set layout(layout: Layout) {
    this._layout = layout;
  }

  /** @internal Coalesce setter/nested edits at the geometry boundary. */
  observeLayout(): void {
    const layout = this.layout;
    if (matchesLayoutSnapshot(layout, this.observedLayout)) return;
    const snapshot = snapshotLayout(layout);
    this.observedLayout = snapshot;
    this.savePropertyChangeEvent("layout", snapshotLayout(snapshot));
  }

  _game?: Game;
  parent?: M2Node;
  children = new Array<M2Node>();
  absolutePosition: Point = { x: 0, y: 0 }; // position within the root coordinate system
  protected _size: Size = { width: 0, height: 0 };
  absoluteScale = 1.0;
  absoluteAlpha = 1.0;
  absoluteAlphaChange = 0;
  actions = new Array<Action>();
  queuedAction?: Action;
  eventListeners = new Array<M2NodeEventListener<M2NodeEvent>>();
  readonly uuid = Uuid.generate();
  needsInitialization = true;
  // library users might put anything in userData property
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  userData: any = {};
  loopMessages = new Set<string>();
  nodeEvents = new Array<M2Event<M2Node>>();

  /** Is the node in a pressed state? E.g., did the user put the pointer
   * down on the node and not yet release it? */
  pressed = false;
  withinHitArea = false;
  /** Is the node in a pressed state AND is the pointer within the node's
   * hit area? For example, a user may put the pointer down on the node, but
   * then move the pointer, while still down, beyond the node's hit area. In
   * this case, pressed = true, but pressedAndWithinHitArea = false. */
  pressedAndWithinHitArea = false;
  /** When the node initially enters the pressed state, what is the pointer
   * offset? (offset from the canvas's origin to the pointer position). We
   * save this because it will be needed if this press then led to a drag. */
  pressedInitialPointerOffset: Point = { x: NaN, y: NaN };
  /** What was the previous pointer offset when the node was in a dragging
   * state? */
  draggingLastPointerOffset: Point = { x: NaN, y: NaN };
  /** Is the node in a dragging state? */
  dragging = false;

  constructor(options: M2NodeOptions = {}) {
    /**
     * isPartOfComposite *must* be set early in the constructor because it
     * determines if other properties set in the constructor are saved as
     * property change events.
     */
    if (options.isPartOfComposite !== undefined) {
      this.isPartOfComposite = options.isPartOfComposite;
    }
    this.constructionTimeStamp =
      Number.isNaN(m2c2Globals?.now) || m2c2Globals?.now === undefined
        ? Timer.now()
        : m2c2Globals.now;
    this.constructionIso8601TimeStamp = new Date().toISOString();
    this.constructionSequence = m2c2Globals.eventSequence;
    this.options = options;
    if (options.uuid !== undefined) {
      this.uuid = options.uuid;
    }
    if (options.name === undefined) {
      this.name = this.uuid;
    } else {
      this.name = options.name;
    }
    if (options.position !== undefined) {
      this.position = options.position;
    }
    if (options.scale !== undefined) {
      this.scale = options.scale;
    }
    if (options.alpha !== undefined) {
      this.alpha = options.alpha;
    }
    if (options.zRotation !== undefined) {
      this.zRotation = options.zRotation;
    }
    if (options.isUserInteractionEnabled !== undefined) {
      this.isUserInteractionEnabled = options.isUserInteractionEnabled;
    }
    if (options.draggable !== undefined) {
      this.draggable = options.draggable;
    }
    if (options.hidden !== undefined) {
      this.hidden = options.hidden;
    }
    if (options.layout !== undefined) {
      this.layout = options.layout;
    }
  }

  // we will override this in each derived class. This method will never be called.
  initialize(): void {
    throw new M2Error("initialize() called in abstract base class Node.");
  }

  protected get completeNodeOptions(): M2NodeOptions {
    throw new M2Error(
      "get completeNodeOptions() called in abstract base class Node.",
    );
  }

  /**
   * Save the node's construction event in the event store.
   */
  protected saveNodeNewEvent(): void {
    // Detached construction events must retain their original layout even if
    // the live options are mutated before attachment flushes the event queue.
    this.observedLayout = snapshotLayout(this.layout);
    if (this.isPartOfComposite) {
      return;
    }

    const nodeNewEvent: M2NodeNewEvent = {
      type: M2EventType.NodeNew,
      target: this,
      nodeType: this.type,
      compositeType:
        this.type === M2NodeType.Composite
          ? (this as unknown as Composite).compositeType
          : undefined,
      timestamp: this.constructionTimeStamp,
      iso8601Timestamp: this.constructionIso8601TimeStamp,
      nodeOptions: {
        ...this.completeNodeOptions,
        layout: snapshotLayout(this.layout),
      },
      sequence: this.constructionSequence,
    };
    this.saveEvent(nodeNewEvent);
  }

  /**
   * Saves the node's property change event in the event store.
   *
   * @param property - property name
   * @param value - property value
   */
  protected savePropertyChangeEvent(
    property: string,
    value: string | number | boolean | object | null | undefined,
  ): void {
    if (this.isPartOfComposite) {
      return;
    }
    const nodePropertyChangeEvent: M2NodePropertyChangeEvent = {
      type: M2EventType.NodePropertyChange,
      target: this,
      uuid: this.uuid,
      property: property,
      value: value,
      ...M2c2KitHelpers.createFrameUpdateTimestamps(),
    };
    this.saveEvent(nodePropertyChangeEvent);
  }

  /**
   * Saves the node's event.
   *
   * @remarks If the game event store is not available, the event is saved
   * within the node's `nodeEvents` event array. It will be added to the game
   * event store when the node is added to the game.
   *
   * @param event - event to save
   */
  protected saveEvent(event: M2Event<M2Node>): void {
    if (event.sequence === undefined) {
      event.sequence = m2c2Globals.eventSequence;
    }
    try {
      this.game.eventStore.addEvent(event);
    } catch {
      this.nodeEvents.push(event);
    }
  }

  /**
   * The game which this node is a part of.
   *
   * @remarks Throws error if node is not part of the game object.
   */
  get game(): Game {
    const findParentScene = (node: M2Node): Scene => {
      if (!node.parent) {
        throw new M2Error(`Node ${this.toString()} has not been added to a scene.`);
      } else if (node.parent.type === M2NodeType.Scene) {
        return node.parent as Scene;
      } else {
        return findParentScene(node.parent);
      }
    };

    return findParentScene(this).game;
  }

  /**
   * Determines if the node has been added to the game object.
   *
   * @returns true if node has been added
   */
  private isPartOfGame(): boolean {
    /**
     * getter this.game throws error if undefined; thus, to check if this.game
     * is undefined we must check the backing variable, _game.
     */
    if (this.type === M2NodeType.Scene && this._game === undefined) {
      return false;
    }
    if (this.type === M2NodeType.Scene && this._game !== undefined) {
      return true;
    }

    const findParentScene = (node: M2Node): Scene | undefined => {
      if (!node.parent) {
        return undefined;
      } else if (node.parent.type === M2NodeType.Scene) {
        return node.parent as Scene;
      } else {
        return findParentScene(node.parent);
      }
    };

    return findParentScene(this)?._game !== undefined;
  }

  /**
   * Overrides toString() and returns a human-friendly description of the node.
   *
   * @remarks Inspiration from https://stackoverflow.com/a/35361695
   */
  public toString = (): string => {
    let type = this.type.toString();
    if (this.type == M2NodeType.Composite) {
      type = (this as unknown as Composite).compositeType;
    }

    if (this.name !== this.uuid) {
      return `${this.name} (${type}, ${this.uuid})`;
    } else {
      return `${type} (${this.uuid})`;
    }
  };

  /**
   * Adds a child to this parent node. Throws exception if the child's name
   * is not unique with respect to other children of this parent, or if the
   * child has already been added to another parent.
   *
   * @param child - The child node to add
   */
  addChild(child: M2Node): void {
    const suppressEvents = this.isPartOfComposite || child.isPartOfComposite;
    // Do not allow a child to be added to itself
    if (child === this) {
      throw new M2Error(
        `Cannot add node ${child.toString()} as a child to itself.`,
      );
    }

    // Do not allow a scene to be child of another node.
    if (child.type == M2NodeType.Scene) {
      throw new M2Error(
        `Cannot add scene ${child.toString()} as a child to node ${this.toString()}. A scene cannot be the child of a node. A scene can only be added to a game object.`,
      );
    }

    // Do not allow duplicate child names; but do not check if this child has
    // a duplicate name because itself has already been added to this parent.
    // We check that condition later.
    if (
      this.children
        .filter((c) => c !== child)
        .map((c) => c.name)
        .includes(child.name)
    ) {
      throw new M2Error(
        `Cannot add child node ${child.toString()} to parent node ${this.toString()}. A child with name "${
          child.name
        }" already exists on this parent.`,
      );
    }

    // Type is M2Node | undefined because a scene has an undefined parent.
    let otherParents = new Array<M2Node | undefined>();

    if (this.isPartOfGame()) {
      // node has been added to game; can check all the other game nodes.
      otherParents = this.game.nodes.filter((e) => e.children.includes(child));
    } else {
      // node not added to game; can check only this node's descendants.
      const descendants = this.descendants;
      if (descendants.includes(child)) {
        otherParents = descendants
          .filter((d) => d.children.includes(child))
          .map((d) => d.parent ?? undefined);
      }
    }

    // Allow child to be added only if it has no other parents.
    if (otherParents.length === 0) {
      child.parent = this;
      this.children.push(child);

      const nodeAddChildEvent: M2NodeAddChildEvent = {
        type: "NodeAddChild",
        target: this,
        uuid: this.uuid,
        childUuid: child.uuid,
        ...M2c2KitHelpers.createFrameUpdateTimestamps(),
      };
      if (!suppressEvents) {
        this.saveEvent(nodeAddChildEvent);
      }
      this.saveChildEvents(child);
      return;
    }

    const firstOtherParent = otherParents.find(Boolean);

    if (firstOtherParent === this) {
      throw new M2Error(
        `Cannot add child node ${child.toString()} to parent node ${this.toString()}. This child already exists on this parent. The child cannot be added again.`,
      );
    }

    throw new M2Error(
      `Cannot add child node ${child.toString()} to parent node ${this.toString()}. This child already exists on other parent node: ${firstOtherParent?.toString()}}. Remove the child from the other parent first.`,
    );
  }

  /**
   * Saves the child's events to the parent node.
   *
   * @remarks When a child is added to a parent, the parent receives all the
   * child's events and saves them.
   *
   * @param child - child node to save events to parent node
   */
  private saveChildEvents(child: M2Node) {
    child.nodeEvents.forEach((ev) => {
      this.saveEvent(ev);
    });
    child.nodeEvents.length = 0;

    for (const c of child.children) {
      this.saveChildEvents(c);
    }
  }

  /**
   * Removes all children from the node.
   */
  removeAllChildren(): void {
    [...this.children].forEach((child) => this.removeChild(child));
  }

  /**
   * Removes the specific child from this parent node. Throws exception if
   * this parent does not contain the child.
   *
   * @param child
   */
  removeChild(child: M2Node): void {
    const suppressEvents = this.isPartOfComposite || child.isPartOfComposite;
    if (this.children.includes(child)) {
      child.parent = undefined;
      this.children = this.children.filter((c) => c !== child);
    } else {
      throw new M2Error(
        `cannot remove node ${child.toString()} from parent ${this.toString()} because the node is not currently a child of the parent`,
      );
    }

    const nodeRemoveChildEvent: M2NodeRemoveChildEvent = {
      type: "NodeRemoveChild",
      target: this,
      uuid: this.uuid,
      childUuid: child.uuid,
      ...M2c2KitHelpers.createFrameUpdateTimestamps(),
    };
    if (!suppressEvents) {
      this.saveEvent(nodeRemoveChildEvent);
    }
  }

  /**
   * Removes the children from the parent. Throws error if the parent does not
   * contain all of the children.
   *
   * @param children - An array of children to remove from the parent node
   */
  removeChildren(children: Array<M2Node>): void {
    children.forEach((child) => {
      if (!this.children.includes(child)) {
        throw new M2Error(
          `cannot remove node ${child.toString()} from parent ${this.toString()} because the node is not currently a child of the parent`,
        );
      }
      this.removeChild(child);
    });
  }

  /**
   * Searches all descendants by name and returns first matching node.
   *
   * @remarks Descendants are children and children of children, recursively.
   * Throws exception if no descendant with the given name is found.
   *
   * @param name - Name of the descendant node to return
   * @returns
   */
  descendant<T extends M2Node>(name: string): T {
    const descendant = this.descendants
      .filter((child) => child.name === name)
      .find(Boolean);
    if (descendant === undefined) {
      throw new M2Error(
        `descendant with name ${name} not found on parent ${this.toString()}`,
      );
    }
    return descendant as T;
  }

  /**
   * Returns all descendant nodes.
   *
   * @remarks Descendants are children and children of children, recursively.
   */
  get descendants(): Array<M2Node> {
    function getChildNodesRecursive(node: M2Node, nodes: Array<M2Node>): void {
      nodes.push(node);
      node.children.forEach((child) => getChildNodesRecursive(child, nodes));
    }
    const nodes = new Array<M2Node>();
    this.children.forEach((child) => getChildNodesRecursive(child, nodes));
    return nodes;
  }

  /**
   * Returns all ancestor nodes, not including the node itself.
   */
  get ancestors(): Array<M2Node> {
    function getAncestorsRecursive(
      node: M2Node,
      nodes: Array<M2Node>,
    ): Array<M2Node> {
      if (node.type == M2NodeType.Scene || !node.parent) {
        return nodes;
      }
      nodes.push(node.parent);
      return getAncestorsRecursive(node.parent, nodes);
    }
    const nodes = new Array<M2Node>();
    return getAncestorsRecursive(this, nodes);
  }

  /**
   * Determines if this node or ancestor is part of an active action that
   * affects it appearance.
   *
   * @remarks This is used to determine if the node should be rendered with
   * anti-aliasing or not. Anti-aliasing on some devices causes a new shader
   * to be compiled during the action, which causes jank.
   *
   * @returns true if part of active action affecting appearance
   */
  involvedInActionAffectingAppearance(): boolean {
    // Earlier version of this code used flatMap, but that could cause performance
    // issues because it creates intermediate arrays that are garbage collected.
    // Now it uses for loops.
    for (let i = 0; i < this.actions.length; i++) {
      // skip holes if sparse arrays
      if (i in this.actions) {
        const action = this.actions[i];
        if (
          action.running &&
          (action.type === ActionType.Move || action.type === ActionType.Scale)
        ) {
          return true;
        }
      }
    }

    // Check ancestors' actions
    for (let i = 0; i < this.ancestors.length; i++) {
      if (i in this.ancestors) {
        const ancestorActions = this.ancestors[i].actions;
        for (let j = 0; j < ancestorActions.length; j++) {
          if (j in ancestorActions) {
            const action = ancestorActions[j];
            if (
              action.running &&
              (action.type === ActionType.Move ||
                action.type === ActionType.Scale)
            ) {
              return true;
            }
          }
        }
      }
    }

    return false;
  }

  /**
   * Determines if the node is a transitioning Scene or a descendant of a
   * transitioning Scene.
   *
   * @returns true if transitioning
   */
  involvedInSceneTransition(): boolean {
    let rootScene: Scene;
    if (this.type === M2NodeType.Scene) {
      rootScene = this as unknown as Scene;
    } else {
      rootScene = this.parentSceneAsNode as unknown as Scene;
    }
    return rootScene._transitioning;
  }

  /**
   * Executes a callback when the user presses down on the node.
   *
   * @remarks TapDown is a pointer down (mouse click or touches begin) within
   * the bounds of the node.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}
   */
  onTapDown(
    callback: (tapEvent: TapEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.TapDown, callback, options);
  }

  /**
   * Executes a callback when the user releases a press, that has been fully
   * within the node, from the node.
   *
   * @remarks TapUp is a pointer up (mouse click release or touches end) within
   * the bounds of the node and the pointer, while down, has never moved
   * beyond the bounds of the node.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}ue.
   */
  onTapUp(
    callback: (tapEvent: TapEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.TapUp, callback, options);
  }

  /**
   * Executes a callback when the user releases a press from the node within
   * the bounds of the node.
   *
   * @remarks TapUpAny is a pointer up (mouse click release or touches end)
   * within the bounds of the node and the pointer, while down, is allowed to
   * have been beyond the bounds of the node during the press before the
   * release.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}
   */
  onTapUpAny(
    callback: (tapEvent: TapEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.TapUpAny, callback, options);
  }

  /**
   * Executes a callback when the user moves the pointer (mouse, touches) beyond
   * the bounds of the node while the pointer is down.
   *
   * @remarks TapLeave occurs when the pointer (mouse, touches) that has
   * previously pressed the node moves beyond the bounds of the node
   * before the press release.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}
   */
  onTapLeave(
    callback: (tapEvent: TapEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.TapLeave, callback, options);
  }

  /**
   * Executes a callback when the pointer first is down on the node.
   *
   * @remarks PointerDown is a pointer down (mouse click or touches begin) within
   * the bounds of the node. It occurs under the same conditions as TapDown.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}
   */
  onPointerDown(
    callback: (m2PointerEvent: M2PointerEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.PointerDown, callback, options);
  }

  /**
   * Executes a callback when the user releases a press from the node within
   * the bounds of the node.
   *
   * @remarks PointerUp is a pointer up (mouse click release or touches end)
   * within the bounds of the node. It does not require that there was a
   * previous PointerDown on the node.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}
   */
  onPointerUp(
    callback: (m2PointerEvent: M2PointerEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.PointerUp, callback, options);
  }

  /**
   * Executes a callback when the user moves the pointer (mouse or touches)
   * within the bounds of the node.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}
   */
  onPointerMove(
    callback: (m2PointerEvent: M2PointerEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.PointerMove, callback, options);
  }

  /**
   * Executes a callback when the user moves the pointer (mouse or touches)
   * outside the bounds of the node.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}
   */
  onPointerLeave(
    callback: (m2PointerEvent: M2PointerEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.PointerLeave, callback, options);
  }

  /**
   * Executes a callback when the user begins dragging a node.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}
   */
  onDragStart(
    callback: (m2DragEvent: M2DragEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.DragStart, callback, options);
  }

  /**
   * Executes a callback when the user continues dragging a node.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}
   */
  onDrag(
    callback: (m2DragEvent: M2DragEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.Drag, callback, options);
  }

  /**
   * Executes a callback when the user stop dragging a node.
   *
   * @param callback - function to execute
   * @param options - {@link CallbackOptions}
   */
  onDragEnd(
    callback: (m2DragEvent: M2DragEvent) => void,
    options?: CallbackOptions,
  ): void {
    this.addEventListener(M2EventType.DragEnd, callback, options);
  }

  addEventListener<T extends M2NodeEvent>(
    type: M2EventType | string,
    callback: (ev: T) => void,
    callbackOptions?: CallbackOptions,
  ): void {
    const eventListener: M2NodeEventListener<T> = {
      type: type,
      nodeUuid: this.uuid,
      callback: callback,
    };

    if (callbackOptions?.replaceExisting) {
      this.eventListeners = this.eventListeners.filter(
        (listener) =>
          !(
            listener.nodeUuid === eventListener.nodeUuid &&
            listener.type === eventListener.type
          ),
      );
    }
    this.eventListeners.push(eventListener as M2NodeEventListener<M2NodeEvent>);
  }

  /**
   * Calculates the absolute alpha of the node, taking into account the
   * alpha of all ancestor parent nodes.
   *
   * @remarks Alpha has multiplicative inheritance from all ancestors.
   *
   * @param alpha - Opacity of the node
   * @param ancestors - Array of ancestor parent nodes
   * @returns
   */
  private calculateAbsoluteAlpha(alpha: number, ancestors: M2Node[]): number {
    const inheritedAlpha = ancestors.reduce((acc, ancestor) => {
      return acc * ancestor.alpha;
    }, 1);
    return alpha * inheritedAlpha;
  }

  update(): void {
    visitNodeLifecycle(this, () => {
      if (this.needsInitialization) this.initialize();

      this.absoluteAlphaChange =
        this.calculateAbsoluteAlpha(this.alpha, this.ancestors) -
        this.absoluteAlpha;
      this.absoluteAlpha += this.absoluteAlphaChange;

      this.actions.forEach((action) =>
        Action.evaluateAction(
          action,
          this,
          m2c2Globals.now,
          m2c2Globals.deltaTime,
        ),
      );

      // Lifecycle order is independent of layout dependencies. Snapshot after
      // this node's work, retaining the established reverse insertion order.
      // Nodes added after this snapshot wait until the next traversal.
      const children = [...this.children].reverse();
      for (const child of children) {
        if (child.parent === this && !wasLifecycleVisited(child))
          child.update();
      }
    });
  }

  /**
   * Frees up resources and breaks parent/child links.
   *
   * @remarks This should be overridden by derived classes to clean up
   * specific resources (like Skia objects), and they should call super.dispose().
   */
  dispose(): void {
    // iterate over a copy of the children array because the original array
    // will be modified during the recursive disposal as each child removes
    // itself from this.children
    [...this.children].forEach((child) => child.dispose());

    // Break link to parent
    if (this.parent) {
      const index = this.parent.children.indexOf(this);
      if (index > -1) {
        this.parent.children.splice(index, 1);
      }
      this.parent = undefined;
    }

    // Cleanup internal state
    this.eventListeners = [];
    this.nodeEvents = [];
    this.actions = [];
  }

  /**
   * Draws each child node that is Drawable and is not hidden, by zPosition
   * order (highest zPosition on top).
   *
   * @param canvas - CanvasKit canvas
   */
  drawChildren(canvas: Canvas): void {
    this.children
      .filter((child) => !child.hidden && child.isDrawable)
      .map((child) => child as unknown as IDrawable & M2Node)
      .sort((a, b) => a.zPosition - b.zPosition)
      .forEach((child) => {
        if (isLayoutDrawable(child)) child.draw(canvas);
        else child.drawChildren(canvas);
      });
  }

  /**
   * Runs an action on this node.
   *
   * @remarks If the node is part of an active scene, the action runs
   * immediately. Otherwise, the action will run when the node's scene
   * becomes active. Calling run() multiple times on a node will add
   * to existing actions, not replace them.
   *
   * @param action - The action to run
   * @param key - key (string identifier) used to identify the action.
   * Only needed if the action will be referred to later
   */
  run(action: Action, key?: string): void {
    /**
     * Originally, this was this.actions = action.initialize(key), which
     * would immediately replace all existing actions with the new actions.
     * However, we want to allow multiple actions to be run on a node at
     * the same time, so we push the new actions onto the actions array.
     */
    this.actions.push(action.initialize(key));
  }

  /**
   * Remove an action from this node. If the action is running, it will be
   * stopped.
   *
   * @param key - key (string identifier) of the action to remove
   */
  removeAction(key: string): void {
    this.actions = this.actions.filter((action) => action.key !== key);
  }

  /**
   * Remove all actions from this node. If actions are running, they will be
   * stopped.
   */
  removeAllActions(): void {
    while (this.actions.length) {
      this.actions.pop();
    }
  }

  /**
   * Duplicates a node using deep copy.
   *
   * @remarks This is a deep recursive clone (node and children).
   * The uuid property of all duplicated nodes will be newly created,
   * because uuid must be unique.
   * Duplication supports only subtrees without positional layout constraints.
   * A relationship on any node (including composite content) throws before
   * copying begins. Empty constraints, biases, and margins alone are allowed.
   * Layout objects are copied independently. Explicit constructor UUIDs remain
   * available for replay; duplicates always receive new UUIDs.
   *
   * @param newName - optional name of the new, duplicated node. If not
   * provided, name will be the new uuid
   */
  abstract duplicate(newName?: string): M2Node;

  /** @internal Clone options without replay's explicit constructor UUID. */
  protected getDuplicateNodeOptions(): M2NodeOptions {
    this.assertCanDuplicate();
    const options = this.getNodeOptions();
    delete options.uuid;
    return {
      ...options,
      position: { ...this.position },
      layout: {
        ...this.layout,
        ...(this.layout?.constraints === undefined
          ? {}
          : { constraints: { ...this.layout.constraints } }),
      },
    };
  }

  /** @internal Includes logical content a composite has not yet attached. */
  protected get duplicationChildren(): readonly M2Node[] {
    return this.children;
  }

  private assertCanDuplicate(): void {
    const pending: M2Node[] = [this];
    const visited = new Set<M2Node>();
    while (pending.length) {
      const node = pending.pop();
      if (node === undefined) {
        throw new M2Error(
          `Cannot duplicate ${this.toString()} because the traversal encountered an undefined node`,
        );
      }
      if (visited.has(node)) continue;
      visited.add(node);
      if (node.type === M2NodeType.Barrier) {
        throw new M2Error(
          `Cannot duplicate ${this.toString()}: node ${node.toString()} is a reference-bearing barrier; duplication of constrained layouts is unsupported`,
        );
      }
      const key = Object.values(ConstraintType).find(
        (key) => node.layout?.constraints?.[key] !== undefined,
      );
      if (key) {
        throw new M2Error(
          `Cannot duplicate ${this.toString()}: node ${node.toString()} has positional constraint "${key}"; duplication of constrained layouts is unsupported`,
        );
      }
      pending.push(...node.duplicationChildren);
    }
  }

  protected getNodeOptions(): M2NodeOptions {
    const nodeOptions = {
      name: this.name,
      position: this.position,
      scale: this.scale,
      alpha: this.alpha,
      zRotation: this.zRotation,
      isUserInteractionEnabled: this.isUserInteractionEnabled,
      draggable: this.draggable,
      hidden: this.hidden,
      layout: this.layout,
      uuid: this.uuid,
    };
    return nodeOptions;
  }

  protected getDrawableOptions(): DrawableOptions {
    if (!this.isDrawable) {
      throw new M2Error(
        "getDrawableOptions() called object that is not IDrawable",
      );
    }
    const drawable = this as unknown as IDrawable;
    return {
      // The anchor accessors forward writes to this node.
      anchorPoint: { ...drawable.anchorPoint },
      zPosition: drawable.zPosition,
    };
  }

  protected getTextOptions(): TextOptions {
    if (!this.isText) {
      throw new M2Error("getTextOptions() called object that is not IText");
    }

    const text = this as unknown as IText;
    const interpolation = text.interpolation;
    return {
      text: text.text,
      fontName: text.fontName,
      fontColor: text.fontColor,
      fontSize: text.fontSize,
      localize: text.localize,
      interpolation:
        interpolation === undefined ? undefined : { ...interpolation },
    };
  }

  /**
   * Gets the scene that contains this node by searching up the ancestor tree recursively. Throws exception if node is not part of a scene.
   *
   * @returns Scene that contains this node
   */
  // get parentScene(): Scene {
  //   if (this.type === M2NodeType.scene) {
  //     throw new M2Error(
  //       `Node ${this} is a scene and cannot have a parent scene`
  //     );
  //   }
  //   if (this.parent && this.parent.type === M2NodeType.scene) {
  //     return this.parent as Scene;
  //   } else if (this.parent) {
  //     return this.parent.parentScene;
  //   }
  //   throw new M2Error(`Node ${this} has not been added to a scene`);
  // }

  get canvasKit(): CanvasKit {
    return this.game.canvasKit;
  }

  get parentSceneAsNode(): M2Node {
    if (this.type === M2NodeType.Scene) {
      throw new M2Error(
        `Node ${this.toString()} is a scene and cannot have a parent scene`,
      );
    }
    if (this.parent && this.parent.type === M2NodeType.Scene) {
      return this.parent;
    } else if (this.parent) {
      return this.parent.parentSceneAsNode;
    }
    throw new M2Error(`Node ${this.toString()} has not been added to a scene`);
  }

  get size(): Size {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const node = this;
    return {
      get height(): number {
        return node._size.height;
      },
      set height(height: number) {
        if (Equal.value(node._size.height, height)) {
          return;
        }
        node._size.height = height;
        node.savePropertyChangeEvent("size", node.size);
      },
      get width(): number {
        return node._size.width;
      },
      set width(width: number) {
        if (Equal.value(node._size.width, width)) {
          return;
        }
        node._size.width = width;
        node.savePropertyChangeEvent("size", node.size);
      },
    };
  }
  set size(size: Size) {
    if (Equal.value(this._size.width, size.width)) {
      return;
    }
    this._size = size;
    this.savePropertyChangeEvent("size", this.size);
  }

  get position(): Point {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const node = this;
    return {
      get x(): number {
        return node._position.x;
      },
      set x(x: number) {
        if (Equal.value(node._position.x, x)) {
          return;
        }
        node._position.x = x;
        node.savePropertyChangeEvent("position", node.position);
      },
      get y(): number {
        return node._position.y;
      },
      set y(y: number) {
        if (Equal.value(node._position.y, y)) {
          return;
        }
        node._position.y = y;
        node.savePropertyChangeEvent("position", node.position);
      },
    };
  }
  set position(position: Point) {
    if (Equal.value(this._position, position)) {
      return;
    }
    this._position = position;
    this.savePropertyChangeEvent("position", this.position);
  }

  get zRotation(): number {
    return this._zRotation;
  }
  set zRotation(zRotation: number) {
    if (Equal.value(this._zRotation, zRotation)) {
      return;
    }
    this._zRotation = zRotation;
    this.savePropertyChangeEvent("zRotation", zRotation);
  }

  get scale(): number {
    return this._scale;
  }
  set scale(scale: number) {
    if (Equal.value(this._scale, scale)) {
      return;
    }
    this._scale = scale;
    this.savePropertyChangeEvent("scale", scale);
  }

  get alpha(): number {
    return this._alpha;
  }
  set alpha(alpha: number) {
    if (Equal.value(this._alpha, alpha)) {
      return;
    }
    this._alpha = alpha;
    this.savePropertyChangeEvent("alpha", alpha);
  }

  get isUserInteractionEnabled(): boolean {
    return this._isUserInteractionEnabled;
  }
  set isUserInteractionEnabled(isUserInteractionEnabled: boolean) {
    if (Equal.value(this._isUserInteractionEnabled, isUserInteractionEnabled)) {
      return;
    }
    this._isUserInteractionEnabled = isUserInteractionEnabled;
    this.savePropertyChangeEvent(
      "isUserInteractionEnabled",
      isUserInteractionEnabled,
    );
  }

  get hidden(): boolean {
    return this._hidden;
  }
  set hidden(hidden: boolean) {
    if (Equal.value(this._hidden, hidden)) {
      return;
    }
    this._hidden = hidden;
    this.savePropertyChangeEvent("hidden", hidden);
  }

  get draggable(): boolean {
    return this._draggable;
  }
  set draggable(draggable: boolean) {
    if (Equal.value(this._draggable, draggable)) {
      return;
    }
    this._draggable = draggable;
    this.savePropertyChangeEvent("draggable", draggable);
  }

  get isPartOfComposite(): boolean {
    return this._isPartOfComposite;
  }
  set isPartOfComposite(value: boolean) {
    this._isPartOfComposite = value;
  }
}
