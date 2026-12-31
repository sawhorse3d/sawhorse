// Entities the user points at (faces, edges, vertices, regions, whole objects): identity,
// selection sets, highlights, window / crossing selection and the ops that erase them.
// Pure (no DOM, no three.js), so all of it is unit-tested.
import type { DocState, Entity, KernelOp, MeshData, SceneGraph, SectionView, SketchInfo, V3 } from "../kernel/types";
import type { Highlight } from "../viewport/engine";
import { curveSegments, near } from "./curves";
import { meshIndex } from "./meshIndex";
import { contentsOf, graphIndex } from "./scope";

const r9 = (x: number) => Math.round(x * 1e9) / 1e9;
const pkey = (p: V3) => p.map(r9).join(",");

/** A stable string key for an entity (edges are undirected). */
export function entityKey(e: Entity): string {
  switch (e.kind) {
    case "vertex":
      return `v:${e.owner.kind}${e.owner.id}:${pkey(e.at)}`;
    case "edge": {
      const [a, b] = [pkey(e.a), pkey(e.b)].sort();
      return `e:${e.owner.kind}${e.owner.id}:${a}|${b}`;
    }
    case "face":
      return `f:${e.object}:${e.face}`;
    case "region":
      return `r:${e.sketch}:${e.region}`;
    case "guide":
      return `g:${e.guide}`;
    case "dimension":
      return `d:${e.dimension}`;
    case "object":
      return `o:${e.object}`;
    case "node":
      return `n:${e.node}`;
    case "section":
      return `s:${e.section}`;
    case "curve":
      return `c:${e.owner.kind}${e.owner.id}:${e.curve}`;
  }
}

export function sameEntity(a: Entity | null, b: Entity | null): boolean {
  if (!a || !b) return a === b;
  return entityKey(a) === entityKey(b);
}

/** The object an entity belongs to, if any. */
export function objectOf(e: Entity): number | null {
  switch (e.kind) {
    case "node":
      return null;
    case "face":
    case "object":
      return e.object;
    case "edge":
    case "vertex":
    case "curve":
      return e.owner.kind === "object" ? e.owner.id : null;
    default:
      return null;
  }
}

export type SelectMode = "replace" | "add" | "toggle";

/** The selection mode for a click: Shift adds, Ctrl (Cmd) toggles, otherwise replace. */
export function modeFor(mods: { shift: boolean; ctrl: boolean }): SelectMode {
  return mods.ctrl ? "toggle" : mods.shift ? "add" : "replace";
}

/** Apply a click or box result to the selection. */
export function applySelection(sel: Entity[], picked: Entity[], mode: SelectMode): Entity[] {
  if (mode === "replace") return dedupe(picked);
  const keys = new Set(sel.map(entityKey));
  if (mode === "add") return dedupe([...sel, ...picked]);
  // toggle
  const flip = new Set(picked.map(entityKey));
  const kept = sel.filter((e) => !flip.has(entityKey(e)));
  const added = picked.filter((e) => !keys.has(entityKey(e)));
  return dedupe([...kept, ...added]);
}

function dedupe(es: Entity[]): Entity[] {
  const seen = new Set<string>();
  const out: Entity[] = [];
  for (const e of es) {
    const k = entityKey(e);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(e);
    }
  }
  return out;
}

/**
 * Mesh part indices an entity covers (a face, a region, every face of an object, or every
 * face of every solid and mesh in a group or component, which needs the scene graph).
 * Lane 16b: read from the mesh's index (meshIndex), the entity's own parts and no pass over
 * the whole mesh; the app asks this of every selected entity after each edit.
 */
export function partsOf(e: Entity, mesh: MeshData | null, graph?: SceneGraph | null): number[] {
  if (!mesh) return [];
  const ix = meshIndex(mesh);
  const own = (l: number[] | undefined, index?: number) => (l ? (index === undefined ? [...l] : l.filter((i) => mesh.parts[i].index === index)) : []);
  switch (e.kind) {
    case "face":
      return own(ix.objectParts.get(e.object), e.face);
    case "region":
      return own(ix.regionParts.get(e.sketch), e.region);
    case "object":
      return own(ix.objectParts.get(e.object));
    case "node": {
      if (!graph) return [];
      const inside = contentsOf(graph, [e.node]);
      const out: number[] = [];
      for (const o of inside.objects) for (const i of ix.objectParts.get(o) ?? []) out.push(i);
      for (const m of inside.meshes) for (const i of ix.meshParts.get(m) ?? []) out.push(i);
      // In the mesh's order, as before.
      return Array.from(Uint32Array.from(out).sort());
    }
    default:
      return [];
  }
}

/** #110: one owner's segment ends on a grid whose cell is the matching allowance at the
 * owner's farthest point (`near`), so a point within it is in its own cell or a neighbour. */
interface EndGrid {
  cell: number;
  at: Map<string, number[]>;
}
const endGrids = new WeakMap<MeshData, Map<number, EndGrid>>();

function endGrid(mesh: MeshData, k: number): EndGrid {
  let grids = endGrids.get(mesh);
  if (!grids) endGrids.set(mesh, (grids = new Map()));
  const had = grids.get(k);
  if (had) return had;
  const ix = meshIndex(mesh);
  const s = mesh.edges;
  let far = 0;
  for (let j = ix.ownerStart[k]; j < ix.ownerStart[k + 1]; j++) for (let c = 0; c < 6; c++) far = Math.max(far, Math.abs(s[6 * ix.ownerEdges[j] + c]));
  const g: EndGrid = { cell: 2e-6 + 4e-7 * far, at: new Map() };
  for (let j = ix.ownerStart[k]; j < ix.ownerStart[k + 1]; j++) {
    const i = ix.ownerEdges[j];
    for (const o of [0, 3]) {
      const key = cellKey(g.cell, s[6 * i + o], s[6 * i + o + 1], s[6 * i + o + 2]);
      const l = g.at.get(key);
      if (l) l.push(i);
      else g.at.set(key, [i]);
    }
  }
  grids.set(k, g);
  return g;
}

const cellKey = (cell: number, x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;

/** The 27 cells round a point's own, its own first (most points are found there). */
const AROUND: [number, number, number][] = [[0, 0, 0]];
for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) if (dx || dy || dz) AROUND.push([dx, dy, dz]);

/** Whether owner `k` has a segment with an end near `p` that passes `test`. */
function anySegmentAt(mesh: MeshData, k: number, p: V3, test: (i: number) => boolean): boolean {
  const g = endGrid(mesh, k);
  const s = mesh.edges;
  const cx = Math.floor(p[0] / g.cell);
  const cy = Math.floor(p[1] / g.cell);
  const cz = Math.floor(p[2] / g.cell);
  for (const [dx, dy, dz] of AROUND)
    for (const i of g.at.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? [])
      if ((near(p, [s[6 * i], s[6 * i + 1], s[6 * i + 2]]) || near(p, [s[6 * i + 3], s[6 * i + 4], s[6 * i + 5]])) && test(i)) return true;
  return false;
}

/** #110: `p` lies on the segment at `seg[o..o + 6]`, within the view's allowance (`near`). */
export function onSegment(p: V3, seg: ArrayLike<number>, o: number): boolean {
  const a: V3 = [seg[o], seg[o + 1], seg[o + 2]];
  const b: V3 = [seg[o + 3], seg[o + 4], seg[o + 5]];
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const t = dd > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / dd)) : 0;
  return near(p, [a[0] + t * d[0], a[1] + t * d[1], a[2] + t * d[2]]);
}

/**
 * #110: whether the model, as its view mesh and state show it, still holds `e`. A face, a
 * region or a solid by its parts; an edge by a segment of its own owner with both its ends
 * (either way round); a point by an end of one of its owner's segments; a curve while the
 * mesh draws it; a guide (and a point or edge of one), a dimension, a section plane or a
 * group by its id. Ends match within the view mesh's single precision (`near`). The app asks
 * this of every selected entity after each edit, Undo and Redo, so the selection never
 * names what the model no longer has (an edge that Undo took away was read by Follow Me as
 * a path).
 *
 * Under an active section plane (`sections`, the scene's cuts and what each set of planes
 * clips) a click picks an edge or point as the view draws it: cut short at the plane, or on
 * the cut's outline, neither of which is a segment of the view mesh end to end. So for a
 * solid or sketch the planes clip, an edge is kept while both its ends lie along one of its
 * owner's segments, each at one of that segment's ends or on a plane that cuts that segment
 * (the segment's two ends on either side of it); and for a solid, while both lie inside the
 * solid's bounds and along one segment of a cut's outline (which lies on its plane). A point
 * the same way.
 */
export function heldByModel(e: Entity, mesh: MeshData | null, state: DocState | null | undefined, sections?: SectionView | null): boolean {
  switch (e.kind) {
    case "face":
    case "region":
    case "object":
      return partsOf(e, mesh).length > 0;
    case "node":
      return !!state?.graph && graphIndex(state.graph).node.has(e.node);
    case "section":
      return !!state?.graph?.sections?.some((s) => s.id === e.section);
    case "guide":
      return !!state?.guides?.some((g) => g.id === e.guide);
    case "dimension":
      return !!state?.dimensions?.some((d) => d.id === e.dimension);
    case "curve":
      return curveSegments(mesh, e.owner, e.curve).length > 0;
    case "edge":
    case "vertex": {
      const owner = e.owner;
      if (owner.kind === "guide") return !!state?.guides?.some((g) => g.id === owner.id);
      if (!mesh) return false;
      const ix = meshIndex(mesh);
      const k = (owner.kind === "object" ? ix.objectOwner : ix.sketchOwner).get(owner.id);
      if (k === undefined) return false;
      const s = mesh.edges;
      const whole =
        e.kind === "vertex"
          ? anySegmentAt(mesh, k, e.at, () => true)
          : anySegmentAt(mesh, k, e.a, (i) => {
              const p: V3 = [s[6 * i], s[6 * i + 1], s[6 * i + 2]];
              const q: V3 = [s[6 * i + 3], s[6 * i + 4], s[6 * i + 5]];
              return (near(e.a, p) && near(e.b, q)) || (near(e.a, q) && near(e.b, p));
            });
      if (whole) return true;
      // Cut by a plane: the planes that clip this owner.
      const planes = (sections?.clips ?? []).filter((c) => (owner.kind === "object" ? c.objects : c.sketches).includes(owner.id)).flatMap((c) => c.planes);
      if (!planes.length) return false;
      const tol = (p: V3) => 2e-6 + 4e-7 * Math.max(Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
      const side = ([nx, ny, nz, c]: [number, number, number, number], p: V3) => nx * p[0] + ny * p[1] + nz * p[2] + c;
      const ends: V3[] = e.kind === "vertex" ? [e.at] : [e.a, e.b];
      // Along one of the owner's segments, each end at one of its ends or on a plane that cuts
      // that segment, its two ends on either side (cut short there; a piece of an edge that
      // another edge split, and which is gone, has an end that is neither, and a plane lying
      // along the segment, or wholly to one side of it, cuts nothing).
      for (let j = ix.ownerStart[k]; j < ix.ownerStart[k + 1]; j++) {
        const o = 6 * ix.ownerEdges[j];
        const p: V3 = [s[o], s[o + 1], s[o + 2]];
        const q: V3 = [s[o + 3], s[o + 4], s[o + 5]];
        const cutting = planes.filter((pl) => (side(pl, p) > tol(p) && side(pl, q) < -tol(q)) || (side(pl, p) < -tol(p) && side(pl, q) > tol(q)));
        if (ends.every((x) => onSegment(x, s, o) && (near(x, p) || near(x, q) || cutting.some((pl) => Math.abs(side(pl, x)) <= tol(x))))) return true;
      }
      // Along the cut's outline (which lies on its plane), inside the solid (a sketch has no cut face).
      const solid = owner.kind === "object" ? state?.solids?.find((x) => x.id === owner.id) : undefined;
      if (!solid) return false;
      const inside = (x: V3) => x.every((v, i) => v >= solid.min[i] - 1e-6 - 4e-7 * Math.abs(v) && v <= solid.max[i] + 1e-6 + 4e-7 * Math.abs(v));
      if (!ends.every(inside)) return false;
      for (const c of sections?.cuts ?? []) for (let o = 0; o + 6 <= c.outline.length; o += 6) if (ends.every((x) => onSegment(x, c.outline, o))) return true;
      return false;
    }
  }
}

/** Edge segments of an object in the view mesh. */
export function objectEdges(object: number, mesh: MeshData | null): [V3, V3][] {
  if (!mesh) return [];
  const ix = meshIndex(mesh);
  const k = ix.objectOwner.get(object);
  if (k === undefined) return [];
  const out: [V3, V3][] = [];
  const e = mesh.edges;
  for (let j = ix.ownerStart[k]; j < ix.ownerStart[k + 1]; j++) {
    const i = ix.ownerEdges[j];
    out.push([
      [e[6 * i], e[6 * i + 1], e[6 * i + 2]],
      [e[6 * i + 3], e[6 * i + 4], e[6 * i + 5]],
    ]);
  }
  return out;
}

/** Edge segments of a sketch in the view mesh (lane 22: what a sketch move previews). */
export function sketchEdges(sketch: number, mesh: MeshData | null): [V3, V3][] {
  if (!mesh) return [];
  const ix = meshIndex(mesh);
  const k = mesh.edgeOwners.findIndex((o) => o && o.kind === "sketch" && o.id === sketch);
  if (k < 0 || k + 1 >= ix.ownerStart.length) return [];
  const out: [V3, V3][] = [];
  const e = mesh.edges;
  for (let j = ix.ownerStart[k]; j < ix.ownerStart[k + 1]; j++) {
    const i = ix.ownerEdges[j];
    out.push([
      [e[6 * i], e[6 * i + 1], e[6 * i + 2]],
      [e[6 * i + 3], e[6 * i + 4], e[6 * i + 5]],
    ]);
  }
  return out;
}

/** What a set of entities covers in the view mesh. Lane 16: gathered once, not solid by
 * solid with a pass over the whole mesh each. Lane 16b: from the mesh's index, so a
 * selection costs its own size; whole solids' edges are named by their owner (an index
 * into `edgeOwners`), and the viewport decides how to draw them (it draws a million
 * segments without building a million pairs here). */
function covered(es: Entity[], mesh: MeshData | null, graph: SceneGraph | null | undefined): { parts: number[]; edges: [V3, V3][]; edgeOwners: number[]; points: V3[] } {
  const out = { parts: [] as number[], edges: [] as [V3, V3][], edgeOwners: [] as number[], points: [] as V3[] };
  if (!es.length) return out;
  const objects = new Set<number>();
  const meshes = new Set<number>();
  const faces = new Map<number, Set<number>>();
  const regions = new Map<number, Set<number>>();
  const nodes: number[] = [];
  const curves: Extract<Entity, { kind: "curve" }>[] = [];
  for (const e of es) {
    if (e.kind === "edge") out.edges.push([e.a, e.b]);
    else if (e.kind === "curve") curves.push(e);
    else if (e.kind === "vertex") out.points.push(e.at);
    else if (e.kind === "object") objects.add(e.object);
    else if (e.kind === "node") nodes.push(e.node);
    else if (e.kind === "face") (faces.get(e.object) ?? faces.set(e.object, new Set()).get(e.object)!).add(e.face);
    else if (e.kind === "region") (regions.get(e.sketch) ?? regions.set(e.sketch, new Set()).get(e.sketch)!).add(e.region);
  }
  if (nodes.length && graph) {
    const inside = contentsOf(graph, nodes);
    for (const o of inside.objects) objects.add(o);
    for (const m of inside.meshes) meshes.add(m);
  }
  if (!mesh) return out;
  // Lane 23: a curve highlights as all of its segments.
  for (const c of curves) for (const seg of curveSegments(mesh, c.owner, c.curve)) out.edges.push(seg);
  const ix = meshIndex(mesh);
  for (const o of objects) {
    for (const i of ix.objectParts.get(o) ?? []) out.parts.push(i);
    const k = ix.objectOwner.get(o);
    if (k !== undefined) out.edgeOwners.push(k);
  }
  for (const [o, fs] of faces) {
    if (objects.has(o)) continue;
    for (const i of ix.objectParts.get(o) ?? []) if (fs.has(mesh.parts[i].index)) out.parts.push(i);
  }
  for (const [s, rs] of regions) for (const i of ix.regionParts.get(s) ?? []) if (rs.has(mesh.parts[i].index)) out.parts.push(i);
  for (const m of meshes) for (const i of ix.meshParts.get(m) ?? []) out.parts.push(i);
  return out;
}

/**
 * The viewport highlight for a selection plus the entity under the cursor. With the scene
 * graph, a group or component highlights as a whole, and while one is open everything
 * outside it is faded.
 */
export function highlightFor(selection: Entity[], hover: Entity | null, mesh: MeshData | null, graph?: SceneGraph | null): Highlight {
  return withHover(selectionHighlight(selection, mesh, graph), selection, hover, mesh, graph);
}

/** Parts outside the open context, once per mesh and context (lane 16b: a selection
 * change inside an open group no longer passes over the whole mesh). */
const fadedCache = new WeakMap<MeshData, { graph: SceneGraph; ctx: number; parts: number[] }>();
function fadedParts(mesh: MeshData, graph: SceneGraph, ctx: number): number[] {
  const had = fadedCache.get(mesh);
  if (had && had.graph === graph && had.ctx === ctx) return had.parts;
  const inside = contentsOf(graph, [ctx]);
  const sketches = new Set(graph.sketches.filter(([, p]) => p !== null && solidsInChain(graph, p, ctx)).map(([s]) => s));
  const parts: number[] = [];
  mesh.parts.forEach((p, i) => {
    const keep = p.kind === "face" ? inside.objects.has(p.owner) : p.kind === "mesh" ? inside.meshes.has(p.owner) : sketches.has(p.owner);
    if (!keep) parts.push(i);
  });
  fadedCache.set(mesh, { graph, ctx, parts });
  return parts;
}

/** The highlight of a selection alone (what changes with the selection and the model). */
export function selectionHighlight(selection: Entity[], mesh: MeshData | null, graph?: SceneGraph | null): Highlight {
  const h: Highlight = { hoverParts: [], selectedParts: [], hoverEdges: [], selectedEdges: [], selectedPoints: [], fadedParts: [] };
  h.sections = { selected: selection.flatMap((e) => (e.kind === "section" ? [e.section] : [])), hover: null };
  const sel = covered(selection, mesh, graph);
  h.selectedParts = sel.parts;
  h.selectedEdges = sel.edges;
  h.selectedEdgeOwners = sel.edgeOwners;
  h.selectedPoints = sel.points;
  const ctx = graph?.context ?? null;
  if (graph && ctx !== null && mesh) h.fadedParts = fadedParts(mesh, graph, ctx);
  return h;
}

/** Membership in a selection, built once per selection array (lane 16b): solids and groups
 * by number, everything else by its key. The pointer, the Outliner's rows and the cut list
 * ask often; a select-all of 100,000 solids used to make 100,000 keys for each. */
export interface SelectionLookup {
  has(e: Entity): boolean;
  readonly objects: ReadonlySet<number>;
  readonly nodes: ReadonlySet<number>;
}
const lookups = new WeakMap<Entity[], SelectionLookup>();
export function selectionLookup(selection: Entity[]): SelectionLookup {
  const had = lookups.get(selection);
  if (had) return had;
  const objects = new Set<number>();
  const nodes = new Set<number>();
  const others = new Set<string>();
  for (const e of selection) {
    if (e.kind === "object") objects.add(e.object);
    else if (e.kind === "node") nodes.add(e.node);
    else others.add(entityKey(e));
  }
  const l: SelectionLookup = { objects, nodes, has: (e) => (e.kind === "object" ? objects.has(e.object) : e.kind === "node" ? nodes.has(e.node) : others.has(entityKey(e))) };
  lookups.set(selection, l);
  return l;
}

/** A selection's highlight with the entity under the cursor added (what changes as the
 * pointer moves: one entity's parts, never the selection's again), or several: the pieces a
 * place in a cutting diagram stands for (#238). */
export function withHover(base: Highlight, selection: Entity[], hover: Entity | Entity[] | null, mesh: MeshData | null, graph?: SceneGraph | null): Highlight {
  const over = !hover ? [] : Array.isArray(hover) ? hover : [hover];
  const h: Highlight = { ...base, hoverParts: [], hoverEdges: [], hoverEdgeOwners: [], sections: { selected: base.sections?.selected ?? [], hover: over[0]?.kind === "section" ? over[0].section : null } };
  const added = over.filter((e) => !selectionLookup(selection).has(e));
  if (added.length) {
    const c = covered(added, mesh, graph);
    h.hoverParts = c.parts;
    h.hoverEdges = c.edges;
    h.hoverEdgeOwners = c.edgeOwners;
  }
  return h;
}

/** True when node `n` is `ancestor` or inside it. */
function solidsInChain(graph: SceneGraph, n: number, ancestor: number): boolean {
  let at: number | null = n;
  const seen = new Set<number>();
  while (at !== null && !seen.has(at)) {
    if (at === ancestor) return true;
    seen.add(at);
    at = graphIndex(graph).node.get(at)?.parent ?? null;
  }
  return false;
}

/** World point to a sketch's 2D frame. */
export function toSketch(s: SketchInfo, p: V3): [number, number] {
  const d: V3 = [p[0] - s.origin[0], p[1] - s.origin[1], p[2] - s.origin[2]];
  return [d[0] * s.u[0] + d[1] * s.u[1] + d[2] * s.u[2], d[0] * s.v[0] + d[1] * s.v[1] + d[2] * s.v[2]];
}

/** Sketch 2D point to world. */
export function fromSketch(s: SketchInfo, x: number, y: number): V3 {
  return [s.origin[0] + s.u[0] * x + s.v[0] * y, s.origin[1] + s.u[1] * x + s.v[1] * y, s.origin[2] + s.u[2] * x + s.v[2] * y];
}

/** The op that erases one entity, or a reason it cannot be erased. */
export function eraseOp(e: Entity, state: DocState | null): KernelOp | string {
  switch (e.kind) {
    case "object":
      return { op: "delete_object", object: e.object };
    case "face":
      return { op: "erase_face", object: e.object, face: e.face };
    case "region":
      return { op: "erase_region", sketch: e.sketch, region: e.region };
    case "edge": {
      if (e.owner.kind === "object") return { op: "erase_edge", object: e.owner.id, a: e.a, b: e.b };
      if (e.owner.kind === "sketch") {
        const s = state?.sketches.find((x) => x.id === e.owner.id);
        if (!s) return "That sketch no longer exists.";
        return { op: "erase_segment", sketch: s.id, a: toSketch(s, e.a), b: toSketch(s, e.b) };
      }
      return "Erase the guide itself, or use Edit > Delete Guides.";
    }
    case "vertex":
      return "A point goes with its edges: erase an edge instead.";
    case "curve":
      // Lane 23: the Eraser takes a curve whole.
      if (e.owner.kind === "sketch") return { op: "erase_curve", sketch: e.owner.id, curve: e.curve };
      return "That curve is a rim of a solid: erasing it would open the solid. Edit > Explode Curve makes its edges plain.";
    case "guide":
      return { op: "erase_guide", guide: e.guide };
    case "dimension":
      return { op: "erase_dimension", dimension: e.dimension };
    case "node":
      return { op: "delete_node", node: e.node };
    case "section":
      return { op: "delete_section", section: e.section };
  }
}

/**
 * Ops that erase a selection as one transaction: whole objects first (their own faces and
 * edges in the selection are then moot), then faces, regions and edges.
 */
export function eraseOps(sel: Entity[], state: DocState | null, mesh: MeshData | null = null): { ops: KernelOp[]; skipped: string[] } {
  const deleted = new Set(sel.filter((e) => e.kind === "object").map((e) => (e as { object: number }).object));
  const ringed = curvesRingingRegions(sel, mesh);
  const ops: KernelOp[] = [];
  const skipped: string[] = [];
  const order = (e: Entity) => ({ node: 0, object: 0, face: 1, region: 2, curve: 3, edge: 3, guide: 4, dimension: 4, section: 4, vertex: 5 })[e.kind];
  for (const e of [...sel].sort((a, b) => order(a) - order(b))) {
    const o = objectOf(e);
    if (e.kind !== "object" && o !== null && deleted.has(o)) continue;
    // Lane 23b: a closed curve that is the whole boundary of a region erased with it goes
    // with that region (the kernel erases a region's ring); listing it again would ask the
    // kernel to erase a curve that the batch has already taken.
    if (e.kind === "curve" && ringed.has(entityKey(e))) continue;
    const r = eraseOp(e, state);
    if (typeof r === "string") skipped.push(r);
    else ops.push(r);
  }
  return { ops, skipped };
}

/** A segment's key at 10 micrometres (the view mesh is single precision), undirected. */
function segKey(a: ArrayLike<number>, ia: number, b: ArrayLike<number>, ib: number): string {
  const k = (p: ArrayLike<number>, i: number) => `${Math.round(p[i] * 1e5)},${Math.round(p[i + 1] * 1e5)},${Math.round(p[i + 2] * 1e5)}`;
  const [x, y] = [k(a, ia), k(b, ib)];
  return x < y ? `${x}|${y}` : `${y}|${x}`;
}

/**
 * Lane 23b: the keys of the selected sketch curves that are exactly the boundary of a
 * selected region of their sketch (a circle or a polygon and its face): erasing the region
 * erases them. A region with a hole, or a curve that is only part of a boundary, is not
 * matched, so it keeps its own op (the kernel's batch then tolerates a curve already gone).
 */
export function curvesRingingRegions(sel: Entity[], mesh: MeshData | null): Set<string> {
  const out = new Set<string>();
  const curves = sel.filter((e): e is Extract<Entity, { kind: "curve" }> => e.kind === "curve" && e.owner.kind === "sketch");
  const regions = sel.filter((e): e is Extract<Entity, { kind: "region" }> => e.kind === "region");
  if (!mesh || !curves.length || !regions.length) return out;
  // The boundary of each selected region's triangles: the segments used by one triangle.
  const wanted = new Map<number, string>();
  mesh.parts.forEach((p, i) => {
    if (p.kind === "region" && regions.some((r) => r.sketch === p.owner && r.region === p.index)) wanted.set(i, `${p.owner}:${p.index}`);
  });
  const uses = new Map<string, Map<string, number>>();
  const pos = mesh.positions;
  const idx = mesh.indices;
  for (let t = 0; t < mesh.faceIds.length; t++) {
    const r = wanted.get(mesh.faceIds[t]);
    if (r === undefined) continue;
    let m = uses.get(r);
    if (!m) uses.set(r, (m = new Map()));
    for (let j = 0; j < 3; j++) {
      const k = segKey(pos, 3 * idx[3 * t + j], pos, 3 * idx[3 * t + ((j + 1) % 3)]);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
  }
  const boundary = new Map<string, Set<string>>();
  for (const [r, m] of uses) boundary.set(r, new Set([...m].filter(([, n]) => n === 1).map(([k]) => k)));
  for (const c of curves) {
    const segs = curveSegments(mesh, c.owner, c.curve);
    if (!segs.length) continue;
    const keys = new Set(segs.map(([a, b]) => segKey(a, 0, b, 0)));
    for (const [r, b] of boundary) {
      if (!r.startsWith(`${c.owner.id}:`) || b.size !== keys.size) continue;
      if ([...keys].every((k) => b.has(k))) {
        out.add(entityKey(c));
        break;
      }
    }
  }
  return out;
}

// ---- window / crossing selection -----------------------------------------------------

export interface Box2 {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type P2 = [number, number];

function norm(b: Box2): Box2 {
  return { x0: Math.min(b.x0, b.x1), y0: Math.min(b.y0, b.y1), x1: Math.max(b.x0, b.x1), y1: Math.max(b.y0, b.y1) };
}

const inBox = (b: Box2, p: P2) => p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1;

function segsCross(a: P2, b: P2, c: P2, d: P2): boolean {
  const o = (p: P2, q: P2, r: P2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a);
  const d2 = o(c, d, b);
  const d3 = o(a, b, c);
  const d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function segmentTouches(b: Box2, p: P2, q: P2): boolean {
  if (inBox(b, p) || inBox(b, q)) return true;
  const c: P2[] = [
    [b.x0, b.y0],
    [b.x1, b.y0],
    [b.x1, b.y1],
    [b.x0, b.y1],
  ];
  return [0, 1, 2, 3].some((i) => segsCross(p, q, c[i], c[(i + 1) % 4]));
}

function pointInTri(p: P2, a: P2, b: P2, c: P2): boolean {
  const s = (q: P2, r: P2) => (r[0] - q[0]) * (p[1] - q[1]) - (r[1] - q[1]) * (p[0] - q[0]);
  const [d1, d2, d3] = [s(a, b), s(b, c), s(c, a)];
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

function triangleTouches(b: Box2, a: P2, c: P2, d: P2): boolean {
  if (segmentTouches(b, a, c) || segmentTouches(b, c, d) || segmentTouches(b, d, a)) return true;
  return pointInTri([b.x0, b.y0], a, c, d);
}

/**
 * Window (left to right: entities wholly inside) or crossing (right to left: entities the
 * box touches) selection in screen space. Solids select as whole objects; sketch regions
 * and sketch strokes select individually.
 */
export function boxSelect(mesh: MeshData | null, toScreen: (p: V3) => P2, box: Box2, crossing: boolean): Entity[] {
  if (!mesh) return [];
  const b = norm(box);
  const pos = mesh.positions;
  const pt = (i: number): P2 => toScreen([pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]);
  // Per part: all triangles inside (window) / any triangle touching (crossing).
  const inside = new Map<number, boolean>();
  const touched = new Set<number>();
  for (let t = 0; t < mesh.faceIds.length; t++) {
    const part = mesh.faceIds[t];
    const [a, c, d] = [pt(mesh.indices[3 * t]), pt(mesh.indices[3 * t + 1]), pt(mesh.indices[3 * t + 2])];
    const all = inBox(b, a) && inBox(b, c) && inBox(b, d);
    inside.set(part, (inside.get(part) ?? true) && all);
    if (crossing && !touched.has(part) && triangleTouches(b, a, c, d)) touched.add(part);
  }
  const out: Entity[] = [];
  const objIn = new Map<number, boolean>();
  const objTouched = new Set<number>();
  mesh.parts.forEach((p, i) => {
    const whole = inside.get(i) ?? false;
    const any = touched.has(i);
    if (p.kind === "face") {
      objIn.set(p.owner, (objIn.get(p.owner) ?? true) && whole);
      if (any) objTouched.add(p.owner);
    } else if (crossing ? any : whole) {
      out.push({ kind: "region", sketch: p.owner, region: p.index });
    }
  });
  for (const [o, whole] of objIn) if (crossing ? objTouched.has(o) || whole : whole) out.push({ kind: "object", object: o });
  // Sketch strokes. Lane 23: a curve's segments count as one: a window takes the curve when
  // every segment is inside, a crossing box when it touches any.
  const e = mesh.edges;
  const curveIn = new Map<number, boolean>();
  const curveTouched = new Set<number>();
  for (let i = 0; i < mesh.edgeOwner.length; i++) {
    const o = mesh.edgeOwners[mesh.edgeOwner[i]];
    if (!o || o.kind !== "sketch") continue;
    const a: V3 = [e[6 * i], e[6 * i + 1], e[6 * i + 2]];
    const c: V3 = [e[6 * i + 3], e[6 * i + 4], e[6 * i + 5]];
    const [sa, sc] = [toScreen(a), toScreen(c)];
    const inside = inBox(b, sa) && inBox(b, sc);
    const hit = crossing ? segmentTouches(b, sa, sc) : inside;
    const k = mesh.edgeCurve?.[i] ?? 0;
    if (k > 0) {
      curveIn.set(k - 1, (curveIn.get(k - 1) ?? true) && inside);
      if (crossing && hit) curveTouched.add(k - 1);
      continue;
    }
    if (hit) out.push({ kind: "edge", owner: { kind: "sketch", id: o.id }, a, b: c, drawn: true });
  }
  for (const [k, whole] of curveIn) {
    const v = mesh.curves?.[k];
    if (v && v.owner.kind === "sketch" && (crossing ? curveTouched.has(k) : whole)) out.push({ kind: "curve", owner: { kind: "sketch", id: v.owner.id }, curve: v.curve });
  }
  return out;
}

/** Lane 15: an edge's soft (1), smooth (2) and hidden (4) flags in words ("soft and smooth"),
 * "" for a plain edge. */
export function edgeFlagWords(flags: number | undefined): string {
  const w = [flags && flags & 1 ? "soft" : "", flags && flags & 2 ? "smooth" : "", flags && flags & 4 ? "hidden" : ""].filter(Boolean);
  return w.length <= 1 ? (w[0] ?? "") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`;
}
