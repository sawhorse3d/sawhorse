// The event pump between the viewport and the active tool. Pointer moves are coalesced
// (only the latest is resolved while a query is in flight); presses, clicks and drags are
// queued in order and each is resolved at its own position, so a fast click lands where it
// was made. A move still waiting when a press, a release, a double-click, a leave or a key's
// action is queued goes before it (#170). "Resolved" means: the eye ray, what is under the
// cursor (a pick) and where the cursor snaps (an inference), both answered by the kernel
// worker.
import type { KernelClient } from "../kernel/client";
import type { CapHit, DocState, Inference, InferQuery, Picked, SurfaceHit, V3 } from "../kernel/types";
import type { ViewportPointer } from "../components/Viewport";
import type { ViewportEngine } from "../viewport/engine";
import { INFERENCE_STYLES } from "../lib/inferenceStyle";
import { dimensionAt, withDimension } from "../lib/dimPick";
import type { InferContext, Snap, Tool, ToolEvent, ToolEventType } from "./tool";
import { DRAG_PX } from "../lib/gesture";

export interface Resolver {
  /** Resolve a canvas position to a pick and a snap for the active tool's context. */
  (x: number, y: number, ctx: InferContext, mods: { shift: boolean; ctrl: boolean; alt: boolean }): Promise<{
    ray: { origin: V3; dir: V3 };
    picked: Picked | null;
    snap: Snap | null;
  } | null>;
}

/** A snap from a plain pick (what the pointer is over, no inference engine). */
export function snapFromPick(picked: Picked | null, ray: { origin: V3; dir: V3 }): Snap | null {
  if (picked) {
    const e = picked.entity;
    const kind = e.kind === "vertex" ? "endpoint" : e.kind === "edge" ? "on-edge" : "on-face";
    return { point: picked.point, kind, tip: INFERENCE_STYLES[kind].label, surface: picked.surface, entity: e, lines: [] };
  }
  // The ground plane.
  const dz = ray.dir[2];
  if (Math.abs(dz) < 1e-12) return null;
  const t = -ray.origin[2] / dz;
  if (!(t > 0)) return null;
  return { point: [ray.origin[0] + ray.dir[0] * t, ray.origin[1] + ray.dir[1] * t, 0], kind: "free", tip: "", surface: null, entity: null, lines: [] };
}

/** A surface hit the kernel answered with, split into what tools draw on (a face or a region)
 * and a section cap (lane 12), which no tool draws on or pushes. */
export function splitCap(s: SurfaceHit | null | undefined): { surface: SurfaceHit | null; cap: CapHit | null } {
  const at = s?.at as { kind: string; object?: number; section?: number } | undefined;
  if (s && at?.kind === "cap") return { surface: null, cap: { object: at.object ?? 0, section: at.section ?? 0, frame: s.frame, point: s.point, t: s.t } };
  return { surface: s ?? null, cap: null };
}

/** A snap from the inference engine's answer. */
export function snapOf(inf: Inference): Snap {
  const { surface, cap } = splitCap(inf.surface);
  return { point: inf.point, kind: inf.kind, tip: inf.tip, surface, cap, entity: inf.entity, lines: inf.lines, adjacent: splitCap(inf.adjacent).surface, centre: inf.centre?.point ?? null };
}

const ANCHOR_KINDS = new Set(["endpoint", "midpoint", "intersection", "centre", "guide-point"]);

/**
 * What the cursor recently rested on: points become "from point" anchors (their axis lines
 * are inferable), and the last edge under the cursor is a parallel / perpendicular
 * reference, the way a modeller hovers an edge before drawing parallel to it.
 */
export class InferenceMemory {
  anchors: V3[] = [];
  refs: [V3, V3][] = [];
  static MAX_ANCHORS = 2;

  observe(inf: Inference | null): void {
    if (!inf) return;
    if (ANCHOR_KINDS.has(inf.kind)) {
      const p = inf.point;
      this.anchors = [p, ...this.anchors.filter((a) => Math.hypot(a[0] - p[0], a[1] - p[1], a[2] - p[2]) > 1e-9)].slice(0, InferenceMemory.MAX_ANCHORS);
    }
    if (inf.edge) this.refs = [inf.edge];
  }

  forget(): void {
    this.anchors = [];
    this.refs = [];
  }
}

/** The model's dimensions as the view draws them, for picking their numbers and extension
 * lines (#129): the dimensions, each one's text, and the box a text is drawn in (pixels). */
export interface DimensionLabels {
  dims: DocState["dimensions"];
  text: (d: DocState["dimensions"][number]) => string;
  size: (text: string) => [number, number];
}

/** The resolver backed by the kernel worker's inference engine (crates/inference). */
export function kernelResolver(
  kernel: () => KernelClient | null,
  engine: () => ViewportEngine | null,
  gridStep: () => [number, number],
  memory = new InferenceMemory(),
  onInference?: (inf: Inference | null, q: InferQuery) => void,
  dimensions?: () => DimensionLabels | null,
): Resolver {
  return async (x, y, ctx, mods) => {
    const eng = engine();
    const k = kernel();
    if (!eng) return null;
    const ray = eng.ray(x, y);
    const px = eng.pixelScale();
    if (!k) return { ray, picked: null, snap: snapFromPick(null, ray) };
    const q: InferQuery = {
      origin: ray.origin,
      dir: ray.dir,
      px: { ortho: px.ortho, scale: px.scale, eye: px.eye, forward: px.forward },
      start: ctx.start ?? null,
      ...(ctx.skipStartLines ? { start_skip: ctx.skipStartLines } : {}),
      plane: ctx.plane ?? null,
      lock: ctx.lock ?? null,
      refs: [...(ctx.refs ?? []), ...memory.refs],
      anchors: memory.anchors,
      grid: ctx.grid ?? true,
      grid_step: gridStep(),
      ...(ctx.pickSoftWithCtrlShift && mods?.ctrl && mods?.shift ? { soft: true } : {}),
    };
    let inf: Inference | null = null;
    try {
      inf = await k.infer(q);
    } catch {
      inf = null;
    }
    memory.observe(inf);
    onInference?.(inf, q);
    const raw: Picked | null = inf?.picked ?? null;
    let picked: Picked | null = raw ? { ...raw, surface: splitCap(raw.surface).surface } : null;
    // #129: for the tools that take a dimension (Select, Erase), its number and its
    // extension lines take the click as its line does (src/lib/dimPick.ts).
    const labels = ctx.pickDimensions ? dimensions?.() : null;
    if (labels?.dims.length) {
      const hit = dimensionAt({ dims: labels.dims, ray, px, cursor: [x, y], toScreen: (p) => eng.worldToScreen(p), text: labels.text, size: labels.size });
      picked = withDimension(picked, hit);
    }
    return { ray, picked, snap: inf ? snapOf(inf) : snapFromPick(null, ray) };
  };
}

export class ToolDriver {
  private chain: Promise<void> = Promise.resolve();
  private pendingMove: ViewportPointer | null = null;
  private pumping = false;
  private queued = 0;
  /** Clicks and double-clicks among the queued. */
  private clicks = 0;
  private down: { x: number; y: number; dragged: boolean } | null = null;
  private lastMods = { shift: false, ctrl: false, alt: false };

  constructor(
    private resolve: Resolver,
    private tool: () => Tool,
  ) {}

  /** The left button is down and has moved far enough to be a drag. */
  dragging(): boolean {
    return !!this.down?.dragged;
  }

  pointer(p: ViewportPointer): void {
    this.lastMods = { shift: p.shift, ctrl: p.ctrl, alt: p.alt };
    switch (p.type) {
      case "move":
        if (this.down && !this.down.dragged && Math.hypot(p.x - this.down.x, p.y - this.down.y) > DRAG_PX) this.down.dragged = true;
        this.pendingMove = p;
        this.pump();
        return;
      case "down":
        if (p.button === 0) {
          this.queueWaitingMove();
          this.down = { x: p.x, y: p.y, dragged: false };
          this.enqueue("down", p);
        }
        return;
      case "up": {
        if (p.button !== 0 || !this.down) return;
        this.queueWaitingMove();
        const d = this.down;
        this.down = null;
        this.enqueue(d.dragged ? "dragend" : "click", p, [d.x, d.y]);
        return;
      }
      case "dblclick":
        this.queueWaitingMove();
        this.enqueue("dblclick", p);
        return;
      case "leave":
        this.queueWaitingMove();
        this.enqueue("leave", p);
        return;
    }
  }

  /**
   * #170: a move still waiting when a press, a release, a double-click, a leave or a key's
   * action is queued came before it, so it is queued first, as the move it was then (a drag
   * while the button was down and had moved far enough). Left waiting, it ran after that
   * event, with the tool already changed by it: a move onto a face made while a tool key
   * waited for an edit, or while the move before it was still being resolved, then a click,
   * reached the Rectangle after its first corner was set, and typed sizes took their way from
   * where the inference engine put that move from the corner, a rounding away from it. Only
   * events that arrive while others are still being resolved meet this; at any slower pace
   * no move is waiting when the next event comes.
   */
  private queueWaitingMove(): void {
    const m = this.pendingMove;
    if (!m) return;
    this.pendingMove = null;
    this.last = m;
    this.enqueue(this.down?.dragged ? "drag" : "move", m, this.down ? [this.down.x, this.down.y] : undefined);
  }

  /** Re-run the last move (e.g. after a key changed the inference context). */
  refresh(): void {
    if (!this.pendingMove && this.last) {
      this.pendingMove = this.last;
      this.pump();
    }
  }

  private last: ViewportPointer | null = null;

  private pump(): void {
    if (this.pumping) return;
    this.pumping = true;
    this.chain = this.chain.then(async () => {
      while (this.pendingMove && this.queued === 0) {
        const p = this.pendingMove;
        this.pendingMove = null;
        this.last = p;
        const type: ToolEventType = this.down?.dragged ? "drag" : "move";
        await this.dispatch(type, p, this.down ? [this.down.x, this.down.y] : undefined);
      }
      this.pumping = false;
      if (this.pendingMove) this.pump();
    });
  }

  private enqueue(type: ToolEventType, p: ViewportPointer, start?: [number, number]): void {
    const click = type === "click" || type === "dblclick" ? 1 : 0;
    this.queued++;
    this.clicks += click;
    this.chain = this.chain.then(async () => {
      try {
        await this.dispatch(type, p, start);
      } finally {
        this.queued--;
        this.clicks -= click;
        if (this.queued === 0 && this.pendingMove) this.pump();
      }
    });
  }

  private async dispatch(type: ToolEventType, p: ViewportPointer, start?: [number, number]): Promise<void> {
    const tool = this.tool();
    const r = await this.resolve(p.x, p.y, tool.inferContext(), this.lastMods);
    if (!r) return;
    const e: ToolEvent = { type, x: p.x, y: p.y, start, shift: p.shift, ctrl: p.ctrl, alt: p.alt, ray: r.ray, picked: r.picked, snap: r.snap };
    // The tool may have changed while the query was in flight.
    if (this.tool() === tool) tool.onEvent(e);
  }

  /**
   * Run a keyboard action in order with the pointer events: after everything already
   * queued, and before anything that arrives later (a click right after a key press sees
   * the key's effect).
   */
  run(action: () => unknown): Promise<void> {
    this.queueWaitingMove();
    this.queued++;
    const next = this.chain.then(async () => {
      try {
        await action();
      } finally {
        this.queued--;
        if (this.queued === 0 && this.pendingMove) this.pump();
      }
    });
    this.chain = next.catch(() => undefined);
    return this.chain;
  }

  /** Events are queued or being resolved. */
  pending(): boolean {
    return this.pumping || this.queued > 0;
  }

  /** #78: a click is queued or being resolved: what is selected may be about to change. */
  clickWaiting(): boolean {
    return this.clicks > 0;
  }

  /** Wait for every queued event. */
  idle(): Promise<void> {
    return this.chain;
  }
}
