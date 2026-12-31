// What a click on a sketch's point stands for when the point itself is no use (#231). With
// nothing selected, Rotate's centre click on a corner used to pick the corner, a point turned
// about itself. It now turns what a click right beside the corner, on the pointer's side of
// it, picks: the shape (region) there, or with no shape at that point the drawn line or curve
// that ends there. Scale asks the same of a corner under the pointer (#232). Move does
// not: a point picked with Move is a point to drag.
//
// No DOM and no three.js: unit-tested in corner.test.ts and rotate.test.ts.
import type { Entity, MeshData, SketchInfo, V3 } from "../kernel/types";
import { curveView, near } from "../lib/curves";
import { onSegment, toSketch } from "../lib/entities";
import { meshIndex } from "../lib/meshIndex";
import { scopeEntity } from "../lib/scope";
import { add, dist, dot, mul, sub, unit } from "./draw";
import type { ToolEvent, ToolHost } from "./tool";
import { projectToPlane } from "./xform";

type P2 = [number, number];
type Point = Extract<Entity, { kind: "vertex" }>;
type Region = Extract<Entity, { kind: "region" }>;
type Line = Extract<Entity, { kind: "edge" | "curve" }>;

/** What a click on a sketch's point stands for, with the outlines `subjectOf` reads for it. */
export interface AtCorner {
  entity: Region | Line;
  outlines: Map<string, V3[][]>;
}

/** Two points, or two distances from the pointer, closer than this are the same (1 nm, as the
 * kernel's own rounding allowance): which of two shapes is nearer is never left to rounding. */
const SAME = 1e-9;

/** A point of a sketch: the end of something drawn, not of a solid's edge or a guide. */
export function isSketchPoint(e: Entity | null): e is Point {
  return e?.kind === "vertex" && e.owner.kind === "sketch";
}

/**
 * The shape, line or curve a click on the sketch point `picked` stands for, or null when its
 * sketch cannot be edited here (the caller goes on as it did).
 *
 * Of the regions of that sketch with the point on their boundary, the one the pointer is over,
 * else the one nearest the pointer; with none, the nearest of the lines and curves that end
 * there. All measured in the sketch's plane; a tie goes to the lowest id.
 *
 * Everything asked of the kernel is asked at once, before this waits for anything: the answers
 * are then back before the next click's, so a second click made at once finds the first one's
 * gesture begun, as it does after a click on a shape.
 */
export async function atCorner(host: Pick<ToolHost, "mesh" | "state" | "outline" | "pick">, picked: Point, ray: ToolEvent["ray"]): Promise<AtCorner | null> {
  const mesh = host.mesh();
  const state = host.state();
  const info = state?.sketches?.find((s) => s.id === picked.owner.id);
  if (!mesh || !info || !scopeEntity(picked, state)) return null;
  const at = picked.at;
  const regions = regionsAt(mesh, info.id, at);
  const lines = linesAt(mesh, info.id, at);
  const [rings, ends] = await Promise.all([
    Promise.all(regions.map((region) => host.outline({ kind: "region", sketch: info.id, region }))),
    Promise.all(lines.map((l) => (l.kind === "curve" ? host.outline({ kind: "curve", sketch: info.id, curve: l.curve }) : exactLine(host, l, info.normal)))),
  ]);
  const flat = (ring: V3[]): P2[] => ring.map((p) => toSketch(info, p));
  const point = toSketch(info, at);
  const pointer = toSketch(info, pointerOn(info, at, ray));

  const shapes = regions
    .map((region, i) => ({ region, rings: rings[i], flat: rings[i].map(flat) }))
    .filter((s) => s.flat.some((r) => toRing(point, r, true) <= SAME));
  const shape = nearest(shapes, (s) => (insideRings(pointer, s.flat) ? 0 : Math.min(...s.flat.map((r) => toRing(pointer, r, true)))));
  if (shape) return { entity: { kind: "region", sketch: info.id, region: shape.region }, outlines: new Map([[`r${info.id}:${shape.region}`, shape.rings]]) };

  const drawn = lines
    .map((line, i) => ({ line, rings: ends[i], closed: line.kind === "curve" && !!curveView(mesh, line.owner, line.curve)?.view.closed }))
    .filter((l) => l.rings.some((r) => r.some((p) => dist(p, at) <= SAME)));
  const line = nearest(drawn, (l) => Math.min(...l.rings.map((r) => toRing(pointer, flat(r), l.closed))));
  if (!line) return null;
  if (line.line.kind === "curve") return { entity: line.line, outlines: new Map([[`c${info.id}:${line.line.curve}`, line.rings]]) };
  const [a, b] = line.rings[0];
  return { entity: { ...line.line, a, b }, outlines: new Map() };
}

/** The item with the least `d`, the first of them on a tie. */
function nearest<T>(items: T[], d: (t: T) => number): T | null {
  let best: { t: T; d: number } | null = null;
  for (const t of items) {
    const x = d(t);
    if (!best || x < best.d - SAME) best = { t, d: x };
  }
  return best?.t ?? null;
}

/** The regions of a sketch the view draws with an edge through `at`, lowest id first. Read
 * from the view mesh, which is single precision: every region there and perhaps one near it
 * (or one the point is inside), so the caller checks each against its outline. */
function regionsAt(mesh: MeshData, sketch: number, at: V3): number[] {
  const parts = new Set(meshIndex(mesh).regionParts.get(sketch) ?? []);
  const found = new Set<number>();
  if (!parts.size) return [];
  const corner = (i: number): V3 => [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]];
  for (let t = 0; t < mesh.faceIds.length; t++) {
    const part = mesh.faceIds[t];
    if (!parts.has(part) || found.has(mesh.parts[part].index)) continue;
    const [a, b, c] = [corner(mesh.indices[3 * t]), corner(mesh.indices[3 * t + 1]), corner(mesh.indices[3 * t + 2])];
    if (onSegment(at, [...a, ...b], 0) || onSegment(at, [...b, ...c], 0) || onSegment(at, [...c, ...a], 0)) found.add(mesh.parts[part].index);
  }
  return [...found].sort((x, y) => x - y);
}

/** The drawn lines and curves of a sketch that end at `at`, as a click on each picks it (a
 * curve's segment is the whole curve), in the mesh's order, which is the order of their ids. A
 * line's far end is as the view mesh has it: {@link exactLine} finds it exactly. */
function linesAt(mesh: MeshData, sketch: number, at: V3): Line[] {
  const ix = meshIndex(mesh);
  const k = ix.sketchOwner.get(sketch);
  if (k === undefined) return [];
  const owner = { kind: "sketch" as const, id: sketch };
  const out: Line[] = [];
  const curves = new Set<number>();
  for (let j = ix.ownerStart[k]; j < ix.ownerStart[k + 1]; j++) {
    const i = ix.ownerEdges[j];
    const o = 6 * i;
    const a: V3 = [mesh.edges[o], mesh.edges[o + 1], mesh.edges[o + 2]];
    const b: V3 = [mesh.edges[o + 3], mesh.edges[o + 4], mesh.edges[o + 5]];
    const first = near(at, a);
    if (!first && !near(at, b)) continue;
    const c = mesh.edgeCurve?.[i] ?? 0;
    const view = c > 0 ? mesh.curves?.[c - 1] : undefined;
    if (!view) out.push({ kind: "edge", owner, a: at, b: first ? b : a, drawn: true });
    else if (!curves.has(view.curve)) {
      curves.add(view.curve);
      out.push({ kind: "curve", owner, curve: view.curve });
    }
  }
  return out;
}

/**
 * The two ends of a drawn line exactly as a click on it gives them, as one ring. The view mesh
 * is single precision: past about 100 m from the origin its ends are off by more than the
 * kernel looks for a sketch's point within, and an op naming them is refused. So the kernel is
 * asked what lies under the line's middle, looking straight down on it. The mesh's ends when it
 * finds no edge with these ends (none when the host cannot ask).
 */
async function exactLine(host: Pick<ToolHost, "pick">, l: Extract<Line, { kind: "edge" }>, normal: V3): Promise<V3[][]> {
  const off = 2e-6 + 4e-7 * Math.max(...l.b.map(Math.abs));
  const n = unit(normal);
  const eye = add(mul(add(l.a, l.b), 0.5), mul(n, off));
  const forward = mul(n, -1);
  // One pixel is the mesh's allowance; no radius for points, which would win over the line.
  const hit = (await host.pick?.({ origin: eye, dir: forward, px: { ortho: true, scale: off, eye, forward }, point_px: -1, edge_px: 1 }))?.entity;
  if (hit?.kind === "edge") {
    if (near(hit.a, l.a) && near(hit.b, l.b)) return [[hit.a, hit.b]];
    if (near(hit.b, l.a) && near(hit.a, l.b)) return [[hit.b, hit.a]];
  }
  return [[l.a, l.b]];
}

/** Where the pointer is on the sketch's plane: where the eye ray meets it, or, with the plane
 * seen edge-on or its horizon below the pointer, the ray's nearest point to `at` put on it. */
function pointerOn(s: SketchInfo, at: V3, ray: ToolEvent["ray"]): V3 {
  const n = unit(s.normal);
  const d = unit(ray.dir);
  const den = dot(d, n);
  if (Math.abs(den) > 1e-12) {
    const t = dot(sub(s.origin, ray.origin), n) / den;
    if (t > 0) return add(ray.origin, mul(d, t));
  }
  return projectToPlane(add(ray.origin, mul(d, dot(sub(at, ray.origin), d))), s.origin, n);
}

/** How far `p` is from a run of points joined in order (and back to the first when `closed`). */
function toRing(p: P2, ring: P2[], closed: boolean): number {
  let best = Infinity;
  for (let i = closed ? 0 : 1; i < ring.length; i++) {
    const a = ring[i === 0 ? ring.length - 1 : i - 1];
    const b = ring[i];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
    // The ends themselves past either end, so two edges that share one are as far to the bit.
    const q = t <= 0 ? a : t >= 1 ? b : [a[0] + t * dx, a[1] + t * dy];
    best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1]));
  }
  return best;
}

/** Whether `p` is inside `rings` (even-odd, so a hole's ring takes its inside out). */
function insideRings(p: P2, rings: P2[][]): boolean {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
    }
  }
  return inside;
}
