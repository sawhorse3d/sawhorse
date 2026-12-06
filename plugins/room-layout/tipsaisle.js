// @ts-check
// Design tips 4 and 5: the aisle between two runs that face each other, and the walkway between a base run and a wall or half
// wall that faces it with no run on it. Measured front to front: a base run's counter front (its cabinets' fronts and the
// top's overhang), a tall run's cabinets' fronts, a wall's face.

import { at, faces, project, TOL, wallName } from "./room.js";
import { built, extent, onFace } from "./tipsgeo.js";
import { WHY } from "./tipswhy.js";

/** @typedef {import("./tipsctx.js").Ctx} Ctx */
/** @typedef {import("./tipsgeo.js").Entry} Entry */
/** @typedef {import("./room.js").Seg} Seg */
/** @typedef {{ text: string, more: string }} Tip */

const IN = 0.0254;
const AISLE = 42 * IN;
const WALKWAY = 36 * IN;

/** The faces in front of a run that face it (turned the opposite way), each with its distance from the run's wall and how far its
 * extent overlaps the run's, in the run's own coordinates. @param {Ctx} x @param {Entry} e @returns {{ g: Seg, d: number }[]} */
export function facing(x, e) {
  const own = extent(e);
  if (!own) return [];
  return faces(x.room)
    .filter((g) => g.i !== e.g.i && e.g.n[0] * g.n[0] + e.g.n[1] * g.n[1] < -0.9999)
    .map((g) => ({ g, d: project(e.g, g.a).d, ends: [project(e.g, g.a).s, project(e.g, g.b).s].sort((p, q) => p - q) }))
    .filter((f) => f.d > TOL && Math.min(own[1], f.ends[1]) - Math.max(own[0], f.ends[0]) > TOL)
    .map(({ g, d }) => ({ g, d }));
}

/** A run's extent on another face's wall, as that wall's coordinates see it: the span of `e2` in `e`'s. @param {Entry} e @param {Entry} e2 @returns {[number, number] | null} */
export function inFaceOf(e, e2) {
  const own = extent(e2);
  if (!own) return null;
  const s = own.map((v) => project(e.g, at(e2.g, v)).s).sort((p, q) => p - q);
  return [s[0], s[1]];
}

/** How a face is named in a tip: "wall 3", "half wall H1a". @param {import("./room.js").WallKey} key */
export const place = (key) => (typeof key === "number" ? `wall ${wallName(key)}` : `half wall ${wallName(key)}`);

/** Tips 4 and 5, once for each pair of runs and once for each run and facing wall. @param {Ctx} x @returns {Tip[]} */
export function aisles(x) {
  /** @type {Tip[]} */
  const out = [];
  const walk = [];
  for (const e of x.es.filter((r) => r.run.kind === "base" && r.cabs.length)) {
    const own = extent(e);
    for (const f of facing(x, e)) {
      const across = onFace(x.es, f.g.i).filter((o) => built(o) && o !== e && o.run.kind !== "wall");
      const faced = across.filter((o) => {
        const s = inFaceOf(e, o);
        return !!own && !!s && Math.min(own[1], s[1]) - Math.max(own[0], s[0]) > TOL;
      });
      for (const o of faced) {
        const gap = f.d - e.front - o.front;
        if (o.run.kind === "base" && e.run.id > o.run.id) continue;
        if (gap > TOL && gap < AISLE - TOL) out.push({ text: `Aisle between runs ${e.run.id} and ${o.run.id} is ${x.fmt(gap)}: the kitchen planning guideline is 42 in (1067 mm) for one cook and 48 in (1219 mm) for two, counter edge to counter edge.`, more: WHY.aisle });
      }
      const gap = f.d - e.front;
      if (!faced.length && gap > TOL && gap < WALKWAY - TOL) walk.push({ text: `Walkway from run ${e.run.id} to ${place(f.g.i)} is ${x.fmt(gap)}: the kitchen planning guideline is 36 in (914 mm).`, more: WHY.walkway });
    }
  }
  return [...out, ...walk];
}
