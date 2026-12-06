// Mate (G). Click a face of a solid (the face to move: a cabinet's back or side), then click
// a face to mate it to (a wall's inside face, another cabinet's side). The solid moves, and
// turns about the blue axis when both faces stand upright, so the first face lies flush on the
// second, facing it: touching, no gap, no overlap. The point clicked on the first face lands
// on the point clicked on the second in plan, both clicks with the usual inferences (an
// endpoint, a midpoint, an edge); the part keeps its height, so a cabinet stays on its floor or
// its base frame however high up the wall the clicks were. Level faces only move (a cabinet's
// bottom onto a frame's top). Anything else (a slope, or one upright and one level) is refused
// and nothing moves; a part is never tipped over. Everything that moves is the whole solid, group or component the face belongs
// to, plus what was already selected, in one undo step.
//
// The second face may sit in a locked group (the room's walls): it is only read, never moved.
import type { Entity, V3, Xform } from "../kernel/types";
import { describeSubject, objectsOp, previewSegments, subjectEdges, subjectOf, type Subject } from "./xform";
import { scopeEntity } from "../lib/scope";
import { EMPTY_VIEW, Tool, markerOf, type Snap, type ToolEvent, type ToolView } from "./tool";
import { mateFit } from "./mateFit";

const START = "Mate: click the face to move.";
const NEXT = "Click where it goes. Esc: back.";
const NOT_A_FACE = "Click a face of a solid to move.";
const NO_FACE_TARGET = "Click a face to mate it to.";
const OUTSIDE = "That part is locked, or outside the group you are editing: press Esc to close it first.";
const SAME_PART = "That face is on the part that moves.";
const MIXED_SELECTION = "Mate moves whole solids, groups and components: clear the other selection first.";

/** The face under a snap (the surface it sits on, or the face beside an edge or corner). */
export function faceHit(s: Snap | null | undefined): { object: number; face: number; normal: V3 } | null {
  for (const sf of [s?.surface, s?.adjacent]) {
    if (sf?.at.kind === "face") return { object: sf.at.object, face: sf.at.face, normal: sf.frame.normal };
  }
  return null;
}

interface Moving {
  subject: Extract<Subject, { kind: "objects" }>;
  /** The point clicked on the face to move, and its outward normal. */
  from: V3;
  normal: V3;
  /** The face's outline as segment pairs (highlighted), and the subject's edges for the preview. */
  outline: V3[];
  edges: [V3, V3][];
}

/** Whether a solid moves with the subject. */
function movesObject(s: Subject, object: number): boolean {
  return s.kind === "objects" && (s.objects.includes(object) || (s.covered ?? []).includes(object));
}

/** The pairs of points that draw a set of rings' edges. */
function ringPairs(rings: V3[][]): V3[] {
  const out: V3[] = [];
  for (const ring of rings) ring.forEach((p, i) => out.push(p, ring[(i + 1) % ring.length]));
  return out;
}

export class MateTool extends Tool {
  readonly id = "mate" as const;
  private snap: Snap | null = null;
  private moving: Moving | null = null;
  /** The move the cursor's current target would make (the preview), or null. */
  private fit: Xform | null = null;
  /** A first click is being picked up (its outline is loading): later clicks wait. */
  private picking = false;

  activate(): void {
    this.host.status(START);
  }

  reset(): void {
    this.moving = null;
    this.fit = null;
    this.picking = false;
  }

  busy(): boolean {
    return this.moving !== null;
  }

  /** Esc backs out one click: from the second face to the first. */
  cancel(): boolean {
    if (!this.moving) return false;
    this.reset();
    this.host.status(START);
    this.host.changed();
    return true;
  }

  onEvent(e: ToolEvent): void {
    const h = this.host;
    switch (e.type) {
      case "move":
      case "drag":
        this.snap = e.snap;
        if (this.moving) {
          const hit = faceHit(e.snap);
          const m = this.moving;
          const fit = e.snap && hit ? mateFit(m.from, m.normal, e.snap.point, hit.normal) : null;
          this.fit = fit?.ok ? fit.xform : null;
        } else {
          h.hover(e.picked?.entity ?? null);
        }
        h.changed();
        return;
      case "click":
      case "dragend":
        void this.click(e);
        return;
      case "leave":
        h.hover(null);
        return;
      default:
        return;
    }
  }

  private async click(e: ToolEvent): Promise<void> {
    const h = this.host;
    if (this.picking) return;
    const m = this.moving;
    if (!m) return void this.pickFace(e);
    const hit = faceHit(e.snap);
    if (!e.snap || !hit) return void h.status(NO_FACE_TARGET, true);
    if (movesObject(m.subject, hit.object)) return void h.status(SAME_PART, true);
    const fit = mateFit(m.from, m.normal, e.snap.point, hit.normal);
    if (!fit.ok) return void h.status(fit.why, true);
    this.reset();
    h.changed();
    await this.apply(m.subject, fit.xform);
  }

  /** The first click: the face to move, and what moves with it. */
  private async pickFace(e: ToolEvent): Promise<void> {
    const h = this.host;
    const hit = faceHit(e.snap);
    if (!e.snap || !hit) return void h.status(NOT_A_FACE, true);
    const subject = this.subjectFor(hit.object, hit.face);
    if (typeof subject === "string") return void h.status(subject, true);
    this.picking = true;
    try {
      const rings = await h.outline({ kind: "face", object: hit.object, face: hit.face });
      this.moving = { subject, from: e.snap.point, normal: hit.normal, outline: ringPairs(rings), edges: subjectEdges(subject, h.mesh()) };
    } finally {
      this.picking = false;
    }
    h.hover(null);
    h.status(NEXT);
    h.changed();
  }

  /** The whole top-level solid, group or component the face belongs to, with what is selected. */
  private subjectFor(object: number, face: number): Extract<Subject, { kind: "objects" }> | string {
    const h = this.host;
    const sel = h.selection();
    if (sel.some((x) => x.kind !== "object" && x.kind !== "node")) return MIXED_SELECTION;
    const state = h.state();
    const unit = scopeEntity({ kind: "face", object, face }, state);
    if (!unit) return OUTSIDE;
    const picked: Entity = unit.kind === "node" ? unit : { kind: "object", object };
    const ents = sel.some((x) => sameEntity(x, picked)) ? sel : [...sel, picked];
    const s = subjectOf(ents, null, new Map(), state);
    if (typeof s === "string") return s;
    return s.kind === "objects" ? s : OUTSIDE;
  }

  private async apply(subject: Extract<Subject, { kind: "objects" }>, xform: Xform): Promise<void> {
    const h = this.host;
    const what = describeSubject(subject, h.mesh());
    await h.apply(objectsOp(subject, xform, false), () => `Mated ${what}: its face is flush with the one you clicked.`);
  }

  view(): ToolView {
    const marker = markerOf(this.snap);
    const m = this.moving;
    if (!m) return { ...EMPTY_VIEW, marker };
    const overlay = [{ kind: "segments" as const, points: m.outline, color: "--sel", width: 2.5 }];
    if (this.fit) overlay.push({ kind: "segments" as const, points: previewSegments(m.subject, m.edges, this.fit), color: "--sel", width: 1.5 });
    return { ...EMPTY_VIEW, marker, overlay };
  }
}

function sameEntity(a: Entity, b: Entity): boolean {
  return (a.kind === "node" && b.kind === "node" && a.node === b.node) || (a.kind === "object" && b.kind === "object" && a.object === b.object);
}
