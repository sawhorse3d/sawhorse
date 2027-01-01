// Issue #78: the size of what is selected, in the Value Control Box, and typing another one.
// Select's helper (src/tools/select.ts): with one solid, one group or component holding one
// solid, or one flat shape selected, the box shows its length, width and thickness (a flat
// shape's length and width), and takes them in that order. Where a board is cut across and
// what moves is geometry (./resize.ts); this is which board, what the box says, and the op.
//
// Measured when the selection, the model or the units have settled, never on a pointer move:
// a solid whose faces lie along three square directions from its faces alone (one kernel
// call, whatever the size of the model), any other from the cut list, kept until the model
// changes.
import type { CutList, DocState, Entity, KernelOp, SceneGraph, V3, Xform } from "../kernel/types";
import { curveSegments, lengthWithUnit, near } from "../lib/curves";
import { entityKey } from "../lib/entities";
import { regionName, solidName } from "../lib/names";
import { canMakeUnique, chain, copiesOf, describeNode, entityShown, graphOf, lockedAbove, nodeById, objectParent, onlySolid, quoted, sketchParent } from "../lib/scope";
import { FLAT_SIZES, SOLID_SIZES } from "../lib/tools";
import { parseSizes } from "../lib/vcb";
import { add } from "./draw";
import { boxOfFaces, boxOfPart, boxOfShape, flatBox, orderedAs, ownWay, resize, sizesOf, wireOf, type Board, type Resize, type Shift } from "./resize";
import type { ToolHost } from "./tool";
import { IDENTITY, movedSelection, sketchesAfter, sketchParts, targetAfterMove, translation, type Subject } from "./xform";

const NAMES = ["length", "width", "thickness"];
const SCALE_HINT = "Scale (S) stretches all of it.";

/** The one thing selected that can have a size. `parent`: the group or component it is in. */
type Sized =
  | { kind: "solid"; entity: Entity; object: number; /** A closed group or component round it. */ closed: number | null; parent: number | null }
  | { kind: "flat"; entity: Entity; sketch: number; region: number; parent: number | null };

/** A measure, or one on its way: of what, in which state of the model. */
interface Held {
  key: string;
  state: DocState | null;
  board: Promise<Board | null>;
  /** The answer once it is here (null: it has no size). */
  now?: Board | null;
}

export class TypedSize {
  private held: Held | null = null;
  /** The directions in the order their sizes are read: fixed when the selection is made, and
   * kept while these entities stay selected (a flat shape can have another id after an edit). */
  private order: { keys: Set<string>; axes: V3[] } | null = null;
  private parts: { state: DocState | null; list: Promise<CutList | null> } | null = null;
  /** Typed sizes are applied one after another. */
  private last: Promise<void> = Promise.resolve();

  constructor(private readonly host: ToolHost) {}

  /** Drop everything worked out (another tool takes over). */
  forget(): void {
    this.held = null;
    this.order = null;
    this.parts = null;
  }

  /** The box's label; null when what is selected has no size. Asked on every render. */
  label(): string | null {
    const it = this.subject();
    if (!it || this.current(it)?.now === null) return null;
    return it.kind === "solid" ? SOLID_SIZES : FLAT_SIZES;
  }

  /** The size as the box shows it ("" until it is measured, and for no size). */
  text(): string {
    const it = this.subject();
    const b = it && this.current(it)?.now;
    return b ? this.words(b).join(", ") : "";
  }

  /** Measure what is selected now and show it. */
  async look(): Promise<void> {
    const it = this.subject();
    if (!it || !this.order?.keys.has(entityKey(it.entity))) this.order = null;
    if (!it) {
      this.held = null;
      this.parts = null;
      this.host.showValue("");
      return;
    }
    if (this.current(it)?.now === undefined) {
      // Another board's size is not shown while this one's is on its way.
      if (!this.order) this.host.showValue("");
      await this.measure(it);
      const now = this.subject();
      if (!now || this.current(now)?.now === undefined) return;
      this.host.changed();
    }
    this.host.showValue(this.text());
  }

  /** Enter in the box. */
  type(text: string): Promise<void> {
    this.last = this.last.then(() => this.apply(text));
    return this.last;
  }

  private subject(): Sized | null {
    const sel = this.host.selection();
    if (sel.length !== 1 || !this.host.faces) return null;
    const e = sel[0];
    const g = graphOf(this.host.state());
    // Nobody types a size for what is not drawn.
    const shown = (object: number) => entityShown({ kind: "object", object }, this.host.state());
    if (e.kind === "object") return { kind: "solid", entity: e, object: e.object, closed: null, parent: objectParent(g, e.object) };
    if (e.kind === "region") return { kind: "flat", entity: e, sketch: e.sketch, region: e.region, parent: sketchParent(g, e.sketch) };
    if (e.kind !== "node") return null;
    const object = onlySolid(g, e.node);
    return object === null || !shown(object) ? null : { kind: "solid", entity: e, object, closed: e.node, parent: objectParent(g, object) };
  }

  /** The measure of `it` in the model as it is now, if there is one. */
  private current(it: Sized): Held | null {
    const h = this.held;
    return h && h.state === this.host.state() && h.key === entityKey(it.entity) ? h : null;
  }

  private words(b: Board): string[] {
    return sizesOf(b).map((m) => this.host.fmt(m));
  }

  private measure(it: Sized): Promise<Board | null> {
    const had = this.current(it);
    if (had) return had.board;
    const held: Held = { key: entityKey(it.entity), state: this.host.state(), board: Promise.resolve(null) };
    this.held = held;
    held.board = (it.kind === "solid" ? this.solidBox(it.object) : this.flat(it).then((f) => f?.board ?? null))
      .catch(() => null)
      .then((raw) => {
        const own = raw && ownWay(raw, linearOf(held.state, it.parent));
        const kept = own && this.order?.keys.has(held.key) ? orderedAs(own, this.order.axes) : null;
        held.now = kept ?? own;
        if (this.held === held) this.order = held.now ? { keys: kept ? this.order!.keys : new Set([held.key]), axes: held.now.axes } : null;
        return held.now;
      });
    return held.board;
  }

  private async solidBox(object: number): Promise<Board | null> {
    const faces = await this.host.faces!(object);
    if (!faces.length) return null;
    const square = boxOfFaces(faces);
    if (square) return square;
    const state = this.host.state();
    if (this.parts?.state !== state) this.parts = { state, list: this.host.cutList?.() ?? Promise.resolve(null) };
    const list = await this.parts!.list.catch(() => null);
    // The cut list names a part by the outermost group or component that holds it alone.
    const g = graphOf(state);
    const holders = new Set(chain(g, objectParent(g, object)).filter((n) => onlySolid(g, n) === object));
    for (const row of list?.rows ?? [])
      for (const o of row.occurrences) if ("object" in o.item ? o.item.object === object : holders.has(o.item.node)) return boxOfPart(o);
    return boxOfShape(faces, (await this.solidRings(object)).flat());
  }

  private async solidRings(object: number): Promise<V3[][]> {
    const faces = await this.host.faces!(object);
    return (await Promise.all(faces.map((f) => this.host.outline({ kind: "face", object, face: f.id })))).flat();
  }

  /** A flat shape's rings and box; null for a whole circle or polygon, whose size is its
   * radius (Scale sets it). */
  private async flat(it: Extract<Sized, { kind: "flat" }>): Promise<{ rings: V3[][]; board: Board | null } | null> {
    const rings = await this.host.outline({ kind: "region", sketch: it.sketch, region: it.region });
    if (!rings.length) return null;
    const round = this.curves(it.sketch).some((c) => c.closed && rings[0].every((p) => c.points.some((q) => near(p, q))));
    if (round) return null;
    const normal = this.host.state()?.sketches.find((s) => s.id === it.sketch)?.normal ?? [0, 0, 1];
    return { rings, board: flatBox(wireOf(rings), normal) };
  }

  private curves(sketch: number): { curve: number; closed: boolean; points: V3[] }[] {
    const mesh = this.host.mesh();
    return (mesh?.curves ?? [])
      .filter((c) => c.owner.kind === "sketch" && c.owner.id === sketch)
      .map((c) => ({ curve: c.curve, closed: c.closed, points: curveSegments(mesh, c.owner, c.curve).flat() }));
  }

  /** One move of a flat shape: a curve wholly past the cut moves as the curve it is. */
  private flatOp(sketch: number, s: Shift): KernelOp {
    const curves = this.curves(sketch).filter((c) => c.points.every(s.past) && s.points.some((p) => c.points.some((q) => near(p, q))));
    const points = s.points.filter((p) => !curves.some((c) => c.points.some((q) => near(p, q))));
    return { op: "transform_sketch", sketch, ...(points.length ? { points } : {}), ...(curves.length ? { curves: curves.map((c) => c.curve) } : {}), xform: translation(s.by) };
  }

  private async apply(text: string): Promise<void> {
    const h = this.host;
    const it = this.subject();
    if (!it) return;
    const board = await this.measure(it);
    const refuse = (why: string) => {
      h.status(why, true);
      h.showValue(this.text());
    };
    if (!board) return refuse("That has no size to type.");
    const typed = parseSizes(text, h.units(), this.words(board));
    if (!typed.ok) return refuse(typed.error);
    if (typed.sizes.every((s) => s === null)) return h.showValue(this.text());
    const g = graphOf(h.state());
    const closed = it.kind === "solid" ? it.closed : null;
    // Said by name: what is locked may be further in than what is selected.
    const locked = it.kind === "solid" && closed !== null ? lockedAbove(g, it.object, closed) : null;
    if (locked) return refuse(`${capital(locked.kind === "node" ? describeNode(g, locked.node) : solidName(locked.object))} is locked: unlock it first.`);
    const rings = it.kind === "solid" ? await this.solidRings(it.object) : ((await this.flat(it))?.rings ?? []);
    const r = resize(wireOf(rings), board.axes, typed.sizes);
    if (!r.ok) return refuse(this.why(r));
    if (!r.shifts.length) return h.showValue(this.text());
    const ops = r.shifts.map((s): KernelOp => (it.kind === "solid" ? { op: "transform_geometry", object: it.object, points: s.points, xform: translation(s.by), autofold: false } : this.flatOp(it.sketch, s)));
    const name = closed !== null ? closedName(g, closed) : it.kind === "solid" ? solidName(it.object) : regionName(it.sketch, it.region);
    const copies = copiesOf(g, it.parent);
    // The component selected is the one whose copies change: Make Unique is for it.
    const alone = closed === it.parent && canMakeUnique(g, [it.entity]) ? " Make Unique first to size one alone." : "";
    const sizes = sizesOf(board).map((m, k) => h.fmt(typed.sizes[k] ?? m));
    const now = lengthWithUnit(0, () => sizes.join(" × "), h.unitLabel());
    const before = h.selection();
    const target = h.target();
    const op: KernelOp = ops.length === 1 ? ops[0] : { op: "batch", ops };
    const describe = () => `${capital(name)} is ${now} now${copies > 1 ? `, in all ${copies} copies` : ""}.${alone}`;
    const done = closed !== null && it.parent !== null && h.applyInside ? await h.applyInside(it.parent, op, describe) : await h.apply(op, describe);
    if (!done) {
      const kernel = (h.lastError() ?? "").replace(/\.?$/, ".");
      // "that would fold the solid onto itself": the shape is why, and Scale has another way.
      return refuse(/\bwould\b/.test(kernel) ? `${kernel} ${SCALE_HINT}` : kernel);
    }
    if (it.kind === "solid") return;
    // A flat shape can have another id now: what is inside its outline is what stays selected,
    // and Undo and Redo put back what was (as after Scale).
    const moved = rings.map((ring) => ring.map((p) => r.shifts.reduce((q, s) => (s.past(q) ? add(q, s.by) : q), p)));
    const subject: Subject = { kind: "objects", objects: [], sketches: sketchParts([it.entity], new Map([[`r${it.sketch}:${it.region}`, moved]]), done.scene?.state) };
    const outcome = done.outcome.kind === "batch" ? done.outcome.outcomes.at(-1)! : done.outcome;
    const after = movedSelection([it.entity], subject, [], IDENTITY, outcome, done.scene?.mesh);
    if (after.length === 1) this.order?.keys.add(entityKey(after[0]));
    h.setSelection(after);
    h.setTarget(targetAfterMove(target, before, after, sketchesAfter(subject, outcome)));
    h.rememberSelection?.(before);
  }

  private why(r: Extract<Resize, { ok: false }>): string {
    const size = NAMES[r.size];
    if (r.why === "sloped") return `Its ${size} can't be typed: something sloped or curved runs all along it. ${SCALE_HINT}`;
    return `The ${size} must stay over ${lengthWithUnit(r.above, (m) => this.host.fmt(m), this.host.unitLabel())}, or its joints and cuts would change. ${SCALE_HINT}`;
  }
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** What is selected, closed: "component 'Rail'" (not which copy: they all change), "the group". */
function closedName(g: SceneGraph, id: number): string {
  const n = nodeById(g, id);
  return n?.kind === "instance" ? `component ${quoted(n.label)}` : n?.name ? `group ${quoted(n.name)}` : "the group";
}

/** The linear part of where a group or component stands, if `parent` is one. */
function linearOf(state: DocState | null, parent: number | null): Xform["linear"] | null {
  return parent === null ? null : (nodeById(graphOf(state), parent)?.xform.linear ?? null);
}
