// Base for the draw tools: snapping state, axis locks, the drawing plane, region hover,
// live labels, and committing a stroke through the kernel's Draw op.
import type { EditResult } from "../kernel/client";
import type { CurveSpec, V3 } from "../kernel/types";
import { drawOp, planeFromSnap, type DrawPlane, type DrawTarget } from "./draw";
import { CLICK_MOVE_CLICK, dragWords, noPointWords } from "./dropped";
import { LockState } from "./lock";
import { EMPTY_VIEW, Tool, inferenceLine, markerOf, type InferContext, type Snap, type ToolEvent, type ToolView } from "./tool";
import type { Label } from "../components/Viewport";
import { INFERENCE_STYLES } from "../lib/inferenceStyle";
import { SLIP_PX } from "../lib/gesture";
import type { OverlayItem } from "../viewport/engine";

export const PLANE_KEYS: Record<string, "z" | "x" | "y"> = { ArrowUp: "z", ArrowRight: "x", ArrowLeft: "y" };

export abstract class StrokeTool extends Tool {
  protected snap: Snap | null = null;
  protected lock = new LockState();
  /** The plane the current shape is drawn on (set by the first click). */
  protected plane: DrawPlane | null = null;
  /** Before the first click, arrow keys choose the plane: horizontal, facing red or green. */
  protected prefer: "auto" | "z" | "x" | "y" = "auto";
  /** Where the cursor is on the drawing plane (or in space for a free line). */
  protected cursor: V3 | null = null;

  /** #75: the left press of a drag the tool may draw with (`drawsDrags`): the press as it
   * was resolved, whether a point was already down then, and whether the press has placed
   * the first point. */
  private press: { e: ToolEvent; busy: boolean; placed: boolean } | null = null;

  /** The gesture's current start point (axis lines run from it), or null before a click. */
  abstract start(): V3 | null;

  reset(): void {
    this.plane = null;
    this.cursor = null;
    this.lock.clear();
    this.press = null;
  }

  /** Esc also forgets a press that has placed nothing: its drag then draws nothing. */
  cancel(): boolean {
    this.press = null;
    return super.cancel();
  }

  /** #75: a typed value that is taken and sends the shape ends a drag going on: the value
   * does what it does after a click at the press (once the drag has placed it), and the
   * release then draws nothing. Rectangle's sizes and Circle's radius end it through
   * `reset` (their `finish` resets before it sends); Line's length, after which the chain
   * goes on, calls this. A value refused, or one that only changes a setting (Circle's
   * "8s"), leaves the drag going. */
  protected endPress(): void {
    this.press = null;
  }

  /** #75: whether a press, a drag and a release draw (`drawsDrags`); the Rotated Rectangle,
   * which takes three points, says no. */
  protected takesDrags(): boolean {
    return true;
  }

  /**
   * #75: Rectangle, Circle and Line take a press, a drag and a release as the two clicks
   * that draw: the press is the first point (placed when the drag begins, so the preview
   * follows the cursor from it) and the release the next one. A release closer than SLIP_PX
   * to its press is one click at the press. With a point already down, the release is the
   * next point, or the press when the release is that close. Each point goes through the
   * tool's own click, so what a drag draws, says and leaves is what the two clicks would.
   * While the cursor is that close to the press, the preview shows the press's point, so
   * what is drawn at the release is what the preview showed. A drag whose press the tool
   * did not see (Esc, a tool switch, Undo or a typed value came while the button was down)
   * draws nothing and says nothing. `click` is the tool's own handling of a click. Returns
   * the event for the tool to go on with (a drag as a move), or null when it was taken here.
   */
  protected drawsDrags(e: ToolEvent, click: (e: ToolEvent) => void): ToolEvent | null {
    if (!this.takesDrags()) return e;
    const p = this.press;
    const near = (q: ToolEvent) => !!p && Math.hypot(q.x - p.e.x, q.y - p.e.y) < SLIP_PX;
    switch (e.type) {
      case "down":
        this.press = { e, busy: this.busy(), placed: false };
        return null;
      case "click":
        this.press = null;
        return e;
      case "drag": {
        if (!p) return e;
        if (!p.placed && !p.busy && p.e.snap && !this.busy()) {
          p.placed = true;
          click({ ...p.e, type: "click" });
        }
        return near(e) && p.e.snap ? { ...e, snap: p.e.snap, picked: p.e.picked, ray: p.e.ray } : e;
      }
      case "dragend": {
        this.press = null;
        if (!p) return null;
        const short = near(e);
        if (!p.placed && (!p.busy || short)) click({ ...p.e, type: "click" });
        if (!short && this.busy()) click({ ...e, type: "click" });
        return null;
      }
      default:
        return e;
    }
  }

  busy(): boolean {
    return this.start() !== null;
  }

  onKey(e: KeyboardEvent): boolean {
    const s = this.start();
    if (!s && PLANE_KEYS[e.key]) {
      const want = PLANE_KEYS[e.key];
      this.prefer = this.prefer === want ? "auto" : want;
      this.host.status(this.prefer === "auto" ? "Drawing plane: the face under the cursor, or level." : `Drawing plane locked: ${this.prefer === "z" ? "level (blue up)" : this.prefer === "x" ? "upright, facing red" : "upright, facing green"}. Press the arrow again to unlock.`);
      return true;
    }
    if (this.lock.onKey(e.key, this.snap, s)) {
      const names: Record<string, string> = { "axis-x": "the red axis", "axis-y": "the green axis", "axis-z": "the blue axis", parallel: "the parallel direction", perpendicular: "the perpendicular direction" };
      this.host.status(this.lock.lock ? `Locked to ${names[this.lock.lock.kind] ?? this.lock.lock.kind}. Press the same arrow to unlock.` : "Unlocked.");
      return true;
    }
    return false;
  }

  onShift(down: boolean): void {
    if (this.lock.onShift(down, this.snap, this.start())) this.host.changed();
  }

  inferContext(): InferContext {
    const s = this.start();
    if (!s) return {};
    const f = this.plane?.frame;
    return { start: s, plane: f ? { origin: f.origin, normal: f.normal } : null, lock: this.lock.lock };
  }

  /** Track the cursor; regions under it highlight (they are what the stroke may close). */
  protected track(e: ToolEvent): void {
    this.snap = e.snap;
    this.cursor = e.snap?.point ?? null;
    const s = e.picked?.surface;
    this.host.hover(s && s.at.kind === "region" ? { kind: "region", sketch: s.at.sketch, region: s.at.region } : null);
  }

  /** What a click would have done with a point ("draw on"), and what a drag does not do
   * ("draw"), for the words in `dropped` (#130). */
  protected dropWords(): { what: string; verb: string } {
    return { what: "draw on", verb: "draw" };
  }

  /** What the next click does, halfway through a gesture (null before the first click). */
  protected stepHint(): string | null {
    return null;
  }

  /**
   * #130: a click with no point under it (no ground, no face: the Front view of an empty
   * model) or a drag (press, move, release) draws nothing. The status line says why, and
   * halfway through a gesture ends with what the next click does; the gesture stays as it
   * was. True when the event was one of those. Only the click or the drag says it, never a
   * hover.
   */
  protected dropped(e: ToolEvent): boolean {
    if (e.type !== "dragend" && !(e.type === "click" && !e.snap)) return false;
    const w = this.dropWords();
    const step = this.busy() ? this.stepHint() : null;
    this.host.status(e.type === "dragend" ? dragWords(w.verb, CLICK_MOVE_CLICK, step) : noPointWords(w.what, step), true);
    return true;
  }

  /** The plane a shape starting at this snap goes on. */
  protected planeFor(snap: Snap): DrawPlane {
    return planeFromSnap(snap, this.prefer);
  }

  /** Commit a stroke; `curve` (lane 23) makes it one curve (a circle, an arc, a polygon). */
  protected async stroke(target: DrawTarget, points: V3[], closed: boolean, describe: (r: EditResult) => string, curve?: CurveSpec): Promise<EditResult | null> {
    return this.host.apply(drawOp(target, points, closed, curve), describe);
  }

  protected baseView(extra: OverlayItem[] = [], labels: Label[] = []): ToolView {
    return { ...EMPTY_VIEW, marker: markerOf(this.snap), overlay: [...inferenceLine(this.snap), ...extra], labels };
  }

  /** The rubber band's colour: the axis or parallel colour while on one, else selection blue. */
  protected bandColor(): string {
    const k = this.snap?.kind;
    return k === "axis-x" || k === "axis-y" || k === "axis-z" || k === "parallel" || k === "perpendicular" ? INFERENCE_STYLES[k].token : "--sel";
  }

  /** A live measurement pinned beside the cursor. */
  protected live(text: string): Label[] {
    return this.cursor ? [{ at: this.cursor, text, className: "live" }] : [];
  }
}

export { EMPTY_VIEW };

/** "(imprinted)" or "(cut: N faces)" for a stroke drawn on a solid's face. */
export function faceNote(r: { outcome: { kind: string; faces?: number[]; inside?: number | null } }): string {
  const o = r.outcome;
  if (o.kind !== "drawn" || !o.faces?.length) return "";
  return o.faces.length === 2 && o.inside !== null && o.inside !== undefined ? " (imprinted)" : ` (cut: ${o.faces.length} faces)`;
}
