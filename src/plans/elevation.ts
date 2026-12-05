// A wall's elevation to scale, as you face it: the wall, its openings, each cabinet with its label,
// what stands beside it, a blind part hatched, the space left over on a run, the running distances
// under it and the heights up its side. `elevation` turns one WallPlan (metres) into shapes
// (points); the same function draws a stretch of a long wall, clipped at its ends.
import { dimHeight, levelMarks, runningDims } from "./dimensions";
import { labelIn, type Box } from "./labels";
import { GRAY, hatch, INK, line, MIN_PT, rect, text, type RGB, type Shape } from "./shapes";
import type { Lengths } from "./units";
import type { Block, CabItem, WallPlan } from "./walls";

export const GUTTER = 128;
/** An appliance's box: pale, so the cabinets and the countertops read first. */
const APPLIANCE: RGB = [236, 232, 224];
const FILL: Record<CabItem["kind"], RGB> = { base: [222, 235, 248], wall: [228, 243, 222], tall: [247, 236, 215] };
const PIECE: RGB = [212, 212, 212];
const OPEN: Record<string, RGB> = { door: [250, 247, 225], walkway: [250, 247, 225], window: [225, 240, 250] };

/** Points per metre that fit a wall `len` metres long into `w` points (less the gutter) and `h` tall into `hMax`. */
export const scaleFor = (plan: WallPlan, w: number, hMax: number) => Math.min((w - GUTTER) / plan.length, hMax / plan.height);

export interface Elevation {
  shapes: Shape[];
  /** Points per metre. */
  scale: number;
  /** The height it took, points. */
  height: number;
}

/**
 * The wall in the box (its top-left corner and width; `hMax` is the most height it may take),
 * the stretch `from` to `to` metres from the wall's left end (the whole wall by default).
 * `sc` fixes the scale (else the largest that fits).
 */
export function elevation(plan: WallPlan, L: Lengths, box: Box, hMax: number, from = 0, to = plan.length, sc?: number): Elevation {
  const shapes: Shape[] = [];
  const dimTexts = plan.dims.map((d) => L.len(d));
  // The dimensions' height depends on how many lanes their texts need, which depends on the scale,
  // which depends on that height: settle it in a few rounds (each round's scale is no larger).
  let scale = sc ?? (box.w - GUTTER) / (to - from);
  let dimH = dimHeight(dimTexts, plan.dims.map((d) => d * scale));
  for (let i = 0; i < 4 && sc === undefined; i++) {
    scale = Math.min((box.w - GUTTER) / (to - from), (hMax - dimH) / plan.height);
    dimH = dimHeight(dimTexts, plan.dims.map((d) => d * scale));
  }
  if (sc === undefined) scale = Math.min((box.w - GUTTER) / (to - from), (hMax - dimH) / plan.height);
  const X = (m: number) => box.x + (m - from) * scale;
  const Z = (m: number) => box.y + (plan.height - m) * scale;
  const clip = (b: Block): Box | null => {
    const a = Math.max(b.x0, from);
    const c = Math.min(b.x1, to);
    return c - a < 1e-9 ? null : { x: X(a), y: Z(b.z1), w: (c - a) * scale, h: (b.z1 - b.z0) * scale };
  };
  const solid = (b: Block, o: { fill?: RGB; stroke?: RGB; width?: number; dash?: [number, number]; tag: string }) => {
    const r = clip(b);
    if (r) shapes.push(rect(r.x, r.y, r.w, r.h, { stroke: INK, width: 0.8, ...o }));
    return r;
  };
  // The wall.
  const wall = rect(X(from), Z(plan.height), (to - from) * scale, plan.height * scale, { stroke: INK, width: 1.2, tag: "wall" });
  shapes.push(wall);
  for (const o of plan.openings) {
    const r = solid(o, { fill: OPEN[o.kind], stroke: GRAY, tag: `opening:${o.kind}` });
    if (r) shapes.push(...labelIn(r, `${o.kind[0].toUpperCase()}${o.kind.slice(1)} ${L.len(o.x1 - o.x0)}`, { rgb: GRAY }));
  }
  // Space on the runs: left over (dashed) and taken by another run's cabinet.
  for (const run of plan.runs) {
    const band = (a: number, b: number) => clip({ x0: a, x1: b, z0: run.z0, z1: run.z1 });
    for (const [a, b] of run.leftover) {
      const r = band(a, b);
      if (!r) continue;
      shapes.push(rect(r.x, r.y, r.w, r.h, { stroke: GRAY, width: 0.7, dash: [3, 2], tag: `leftover:${run.id}` }));
      const t = `${L.len(b - a)} left over`;
      if (r.w >= MIN_PT + 3 || r.w * 3 > r.h) shapes.push(...labelIn(r, t, { rgb: GRAY, tag: `leftover-text:${run.id}` }));
      else shapes.push(text(r.x + r.w / 2 + MIN_PT * 0.35, r.y - 2, t, { size: MIN_PT, angle: 90, rgb: GRAY, tag: `leftover-text:${run.id}` }));
    }
    for (const b of run.blocked) {
      const r = band(b.x0, b.x1);
      if (r) shapes.push(rect(r.x, r.y, r.w, r.h, { stroke: GRAY, width: 0.7, dash: [1.5, 2], tag: `blocked:${run.id}` }), ...labelIn(r, `${b.name} (in the way)`, { rgb: GRAY }));
    }
  }
  // The room's appliances: the box solid, and the space it needs round it, dashed (a cabinet may not stand in it).
  for (const a of plan.appliances ?? []) {
    const s = clip({ x0: a.space.x0, x1: a.space.x1, z0: a.z0, z1: a.space.z1 });
    if (s) shapes.push(rect(s.x, s.y, s.w, s.h, { stroke: GRAY, width: 0.7, dash: [3, 2], tag: `space:${a.name}` }));
    const b = clip({ x0: a.x0, x1: a.x1, z0: a.z0, z1: a.z1 });
    if (b) {
      shapes.push(rect(b.x, b.y, b.w, b.h, { fill: APPLIANCE, stroke: INK, width: 0.8, tag: `appliance:${a.name}` }));
      shapes.push(...labelIn(b, a.name, { rgb: INK }));
    }
  }
  for (const c of plan.cabinets) {
    const r = solid(c, { fill: c.known ? FILL[c.kind] : [235, 235, 235], tag: `cab:${c.fact.label ?? c.fact.id}` });
    for (const p of c.pieces) {
      const q = solid(p, { fill: PIECE, tag: `piece:${c.fact.label ?? c.fact.id}:${p.label}` });
      if (q && q.w >= MIN_PT + 1.5) shapes.push(...labelIn(q, p.label, { rgb: INK }));
      else if (q) shapes.push(text(q.x + q.w / 2 + MIN_PT * 0.35, q.y - 2, p.label, { size: MIN_PT, angle: 90, rgb: INK }));
    }
    for (const o of c.openings) {
      const q = clip(o);
      if (!q) continue;
      shapes.push(rect(q.x, q.y, q.w, q.h, { stroke: GRAY, width: 0.7, dash: [4, 2], tag: `opening:${c.fact.label}` }));
      shapes.push(...labelIn(q, `${o.label} ${L.len(o.x1 - o.x0)}`, { rgb: GRAY }));
    }
    // The blind part is hatched; the name goes on the rest of the front.
    const q = c.blind ? clip(c.blind) : null;
    if (q) {
      shapes.push(...hatch(q.x, q.y, q.w, q.h, 6).map((h) => ({ ...h, tag: `blind:${c.fact.label}` })));
      shapes.push(rect(q.x + q.w / 2 - 14, q.y + 4, 28, 10, { fill: [255, 255, 255], tag: "blind-back" }), text(q.x + q.w / 2, q.y + 12, "blind", { size: MIN_PT, bold: true, align: "center", rgb: INK, tag: `blind-text:${c.fact.label}` }));
    }
    if (r) {
      const open = q && c.blind ? (c.blind.side === "right" ? { ...r, w: q.x - r.x } : { ...r, x: q.x + q.w, w: r.x + r.w - q.x - q.w }) : r;
      shapes.push(...labelIn(open, c.fact.title, { bold: true, tag: `label:${c.fact.label ?? c.fact.id}` }));
    }
  }
  const bottom = Z(0);
  shapes.push(line(X(from) - 6, bottom, X(to) + 6, bottom, { width: 1.4, rgb: INK }));
  shapes.push(...runningDims(plan.dims, dimTexts, X, bottom + 10, from, to));
  shapes.push(...levelMarks(plan.levels, plan.levels.map((l) => L.len(l.z)), Z, X(to), GUTTER - 14));
  return { shapes, scale, height: plan.height * scale + dimH };
}
