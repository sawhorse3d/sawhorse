// The tool framework. Every tool is a small state machine fed with pointer events that
// already carry what is under the cursor (a pick) and where the cursor snaps (an
// inference), keyboard events, and Value Control Box entries. Tools change the document
// only through the host's `apply` (one kernel op, transactional, undoable) and describe
// what they show (overlay lines, the inference marker, labels) through `view()`.
//
// Tools are plain classes with no React and no three.js, so their logic is unit-tested
// with a fake host (src/tools/*.test.ts).
import type { EditResult } from "../kernel/client";
import type { CapHit, CutList, DocState, Entity, FaceInfo, KernelOp, MeshData, OffsetPreview, OffsetSource, Picked, PickQuery, SceneData, SurfaceHit, V3 } from "../kernel/types";
import { INFERENCE_STYLES, type InferenceKind } from "../lib/inferenceStyle";
import type { ToolId } from "../lib/tools";
import type { UnitSystem } from "../lib/units";
import type { Label, Marker, SelectionBox } from "../components/Viewport";
import type { OverlayItem } from "../viewport/engine";
import type { OutlineTarget, Target } from "../lib/edit";

/** Where the cursor snaps (an inference result; see crates/inference). */
export interface Snap {
  point: V3;
  kind: InferenceKind;
  /** Tooltip text ("Endpoint", "On Red Axis", "From Point" ...). */
  tip: string;
  /** The surface under the cursor, if any. */
  surface: SurfaceHit | null;
  /** A section cap under the cursor (lane 12): not a surface tools draw on. */
  cap?: CapHit | null;
  /** On a solid's edge or corner: the face beside it facing the eye (when the ray misses). */
  adjacent?: SurfaceHit | null;
  /** The entity the snap came from (edge, vertex, face ...), if any. */
  entity: Entity | null;
  /** Lines to draw for the inference (axis from the start, dotted from-point alignment). */
  lines: { from: V3; to: V3; kind: InferenceKind }[];
  /** Lane 23: the centre of the circle, arc or polygon whose segment is under the cursor. */
  centre?: V3 | null;
}

export type ToolEventType = "move" | "down" | "click" | "dblclick" | "drag" | "dragend" | "leave";

export interface ToolEvent {
  type: ToolEventType;
  /** Canvas CSS pixels. */
  x: number;
  y: number;
  /** For drag / dragend: where the left button went down. */
  start?: [number, number];
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  ray: { origin: V3; dir: V3 };
  picked: Picked | null;
  snap: Snap | null;
}

/** What a tool wants drawn right now. */
export interface ToolView {
  overlay: OverlayItem[];
  marker: Marker | null;
  labels: Label[];
  box: SelectionBox | null;
  cursor?: string;
}

export const EMPTY_VIEW: ToolView = { overlay: [], marker: null, labels: [], box: null };

/** Constraints a tool puts on inference (see crates/inference `InferQuery`). */
export interface InferContext {
  /** The gesture's start point: axis, parallel and perpendicular inferences run from it. */
  start?: V3;
  /** Directions not to offer as lines through `start`, nor through a "from point" anchor (a
   * lock keeps them): a rectangle's far corner on its own sides would have no width, and on
   * blue through an earlier corner it stood the rectangle up (#9). */
  skipStartLines?: V3[];
  /** Points to project: snaps are made on this plane (a face being drawn on). */
  plane?: { origin: V3; normal: V3 } | null;
  /** A locked direction from `start` (arrow keys, Shift-held inference). */
  lock?: { dir: V3; kind: InferenceKind } | null;
  /** Reference edges for parallel / perpendicular inference. */
  refs?: [V3, V3][];
  /** Skip snapping to this object (the solid being pushed). */
  exclude?: number | null;
  /** Allow grid snapping on the ground when nothing else is near (default true). */
  grid?: boolean;
  /** Lane 15: with Ctrl+Shift held, soft and hidden edges can be picked (the Eraser). */
  pickSoftWithCtrlShift?: boolean;
  /** #129: a dimension's number and extension lines are picked as well as its line (Select
   * and the Eraser, the tools that take a dimension). */
  pickDimensions?: boolean;
}

/** What tools may use from the app. */
export interface ToolHost {
  units(): UnitSystem;
  /** A length in the display units (exact when the value is, "~" only when rounded). */
  fmt(m: number): string;
  /** The unit label ("in", "mm" ...). */
  unitLabel(): string;
  scene(): SceneData | null;
  mesh(): MeshData | null;
  state(): DocState | null;
  /** Apply one op (a batch for several). Resolves to the result, or null when refused. */
  apply(op: KernelOp, describe?: (r: EditResult) => string): Promise<EditResult | null>;
  /** #78: the same for an op on what is in the group or component `node`, which is not open: one
   * edit, after which what was open and what was selected still are (after Undo and Redo too).
   * Optional: a host without it leaves it to the kernel, which refuses the op from outside. */
  applyInside?(node: number, op: KernelOp, describe?: (r: EditResult) => string): Promise<EditResult | null>;
  /** The kernel's message for the last refused op (null after a success). */
  lastError(): string | null;
  /** Status line text (null restores the tool hint). */
  status(text: string | null, error?: boolean): void;
  /** Show a value in the Value Control Box (live measurement or the default). */
  showValue(text: string): void;
  selection(): Entity[];
  setSelection(es: Entity[]): void;
  hover(e: Entity | null): void;
  /** Request a re-render of `view()`. */
  changed(): void;
  /** The group being edited (lane 5 hook), or null for the model. */
  context(): number | null;
  enterGroup(group: number): void;
  /** World point to canvas pixels (for box selection). */
  toScreen(p: V3): [number, number];
  /**
   * What Push/Pull acts on next when nothing is clicked: the region a rectangle just drew,
   * the sub-face an imprint made, the cap of a new solid, the face just pushed.
   */
  target(): Target | null;
  setTarget(t: Target | null): void;
  /**
   * Lane 43 (#7): after a tool's edit has landed and it set the selection (and Push/Pull's
   * target) it leaves: `before` is what was selected when the edit started. Undo of that one
   * step selects `before` again and Redo of it selects what the tool left, each where it
   * still exists, instead of whatever was selected at the time (a split region's old id
   * names one of its pieces again after a Redo). Optional: a host without it keeps the
   * selection through undo and redo as before.
   */
  rememberSelection?(before: Entity[]): void;
  /** World rings of a face or region, or (lane 23) a curve's points as one ring (empty when
   * it is gone). */
  outline(t: OutlineTarget): Promise<V3[][]>;
  /** What an offset would draw, or the kernel's reason it would be refused. */
  offsetPreview(source: OffsetSource, distance: number): Promise<OffsetPreview | string>;
  /** #231: what the kernel picks along a ray of the tool's own (read-only), null for nothing.
   * Optional: a host without it leaves the tool what the view mesh says. */
  pick?(query: PickQuery): Promise<Picked | null>;
  /** #78: a solid's faces and the whole cut list, both read-only. Optional: without them
   * Select's box shows no size. */
  faces?(object: number): Promise<FaceInfo[]>;
  cutList?(): Promise<CutList | null>;
  /** The drawn section plane under canvas pixel (x, y), lane 12: its id, the ray parameter
   * and whether the hit is its reverse control (the arrow at its centre). */
  pickSection?(x: number, y: number): { section: number; t: number; control: boolean } | null;
}

export abstract class Tool {
  abstract readonly id: ToolId;
  constructor(protected host: ToolHost) {}

  /** Called when the tool becomes active. */
  activate(): void {}
  /** Called when another tool takes over: drop any gesture. */
  deactivate(): void {
    this.reset();
  }
  /** Forget the current gesture. */
  reset(): void {}
  /** The model changed other than by this tool's own step (Undo, Redo, another model in this
   * one's place, Delete, #85, or an edit from outside the tool that removed or hid something
   * or changed what is selected, #111): drop what was worked out from the model as it was (#76).
   * Called after `reset`, with the host already answering for the model and the selection as
   * they are now. */
  modelChanged(): void {}
  /** A gesture is in progress (Esc cancels it instead of clearing the selection). */
  busy(): boolean {
    return false;
  }
  onEvent(_e: ToolEvent): void {}
  /** A key the app did not consume. Return true when handled. */
  onKey(_e: KeyboardEvent): boolean {
    return false;
  }
  /** Shift went down or up (some tools lock the current inference while it is held). */
  onShift(_down: boolean): void {}
  /** Ctrl or Alt was tapped (Move and Rotate toggle copying; Move toggles autofold). An Alt
   * tap is a press and release of Alt with no other key or pointer press between them
   * (lane 30: Alt held for an Alt+drag orbit is not a tap). */
  onModifier(_key: "ctrl" | "alt"): void {}
  /** Lane 30: the left button moves the view under this tool (the Orbit and Pan tools). */
  navigation(): "orbit" | "pan" | null {
    return null;
  }
  /** Lane 30: Alt with the left button means something to this tool (Paint picks a material
   * up, Section Plane reverses the cut), so Alt+drag does not orbit here. */
  keepsAlt(): boolean {
    return false;
  }
  /** Enter in the Value Control Box. */
  onValue(_text: string): void {}
  /** Esc. Return true when it cancelled something. */
  cancel(): boolean {
    if (!this.busy()) return false;
    this.reset();
    this.host.changed();
    return true;
  }
  view(): ToolView {
    return EMPTY_VIEW;
  }
  inferContext(): InferContext {
    return {};
  }
  /** The Value Control Box label while this tool is active (null: read-only). */
  valueLabel(): string | null {
    return null;
  }
  /** What the Value Control Box shows while nothing is typed and no gesture runs (null: the
   * tool's default, if it has one). */
  restingValue(): string | null {
    return null;
  }
  /** #78: the selection, the model or the units are other than they were: called once they
   * have settled, never for a pointer move. */
  selectionSettled(): void {}
  /** The tool's key pressed again: switch to its next variant (Rect -> Rotated Rect,
   * Circle -> Polygon, Arc -> 3-Point Arc). Returns the new variant's hint, or null. */
  cycleVariant(): string | null {
    return null;
  }
  /** The current variant's name and hint, for the status line (null: the rail's hint). */
  variantHint(): string | null {
    return null;
  }
}

/** A marker for a snap. */
export function markerOf(s: Snap | null): Marker | null {
  if (!s || s.kind === "free") return null;
  return { at: s.point, kind: s.kind, tip: s.tip, centre: s.centre ?? null };
}

/** The overlay lines an inference wants drawn: solid in the axis or parallel colour from
 * the gesture start, dotted for "from point" alignments. */
export function inferenceLine(s: Snap | null): OverlayItem[] {
  if (!s?.lines?.length) return [];
  return s.lines.map((l) => ({
    kind: "segments" as const,
    points: [l.from, l.to],
    color: INFERENCE_STYLES[l.kind].token,
    width: l.kind === "from-point" ? 1.25 : 1.75,
    dashed: l.kind === "from-point",
  }));
}
