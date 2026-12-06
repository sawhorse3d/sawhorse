// @ts-check
// The inside corners of the room where two floor runs meet, and where a run's countertop ends at one (the inside corner of
// the two tops, not the wall). Corners are between room walls only: a half wall's end is free. Pure; tips.js reads it.

import { segs, TOL } from "./room.js";
import { built } from "./tipsgeo.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./tipsgeo.js").Entry} Entry */
/** @typedef {import("./room.js").WallKey} WallKey */
/** The corner of wall `i`'s far end and wall `j`'s first end, at `p`, with a run of each that meet there: `a` on `i`, `b` on `j`.
 * @typedef {{ i: number, j: number, p: [number, number], a: Entry, b: Entry }} Corner */

/** @param {[number, number]} u @param {[number, number]} v */
const dot = (u, v) => u[0] * v[0] + u[1] * v[1];

/** Two runs on either side of a corner meet when each reaches the corner or the other's strip: wall `i`'s run ends within the
 * other's depth of the corner, and wall `j`'s begins within this one's. @param {Entry} a @param {Entry} b */
const meet = (a, b) => a.run.to - a.run.from > TOL && b.run.to - b.run.from > TOL && a.run.to >= a.g.len - b.run.depth - TOL && b.run.from <= a.run.depth + TOL;

/** Every corner of the room's walls that turns toward the room (an inside corner, as a counter turns it), once for each pair of
 * runs that meet there. A wall's far end meets the next wall's first end within 1 mm. @param {Room} room @param {Entry[]} es @returns {Corner[]} */
export function corners(room, es) {
  const gs = segs(room.walls);
  /** @type {Corner[]} */
  const out = [];
  for (const gi of gs)
    for (const gj of gs) {
      if (gi === gj || typeof gi.i !== "number" || typeof gj.i !== "number" || Math.hypot(gi.b[0] - gj.a[0], gi.b[1] - gj.a[1]) > 0.001) continue;
      if (dot(gi.n, gj.dir) <= 1e-6) continue;
      for (const a of es.filter((e) => e.run.wall === gi.i))
        for (const b of es.filter((e) => e.run.wall === gj.i)) if (meet(a, b)) out.push({ i: gi.i, j: gj.i, p: gi.b, a, b });
    }
  return out;
}

/** Where wall `key`'s countertop (or standing space) stops at its `end` ("lo" its first end, "hi" its far end): at the end, or
 * at the inside corner, the front of the run that meets it there (`kinds` of run, with something built). `partner` is that run.
 * Metres along the wall's face. @param {Corner[]} cs @param {WallKey} key @param {number} len the wall's length
 * @param {"lo" | "hi"} end @param {string[]} kinds @returns {{ at: number, partner: Entry | null }} */
export function stopAt(cs, key, len, end, kinds) {
  /** @type {Entry | null} */
  let best = null;
  for (const c of cs) {
    const mine = end === "hi" ? c.i === key : c.j === key;
    const other = end === "hi" ? c.b : c.a;
    if (mine && kinds.includes(other.run.kind) && built(other) && (!best || other.front > best.front)) best = other;
  }
  if (!best) return { at: end === "hi" ? len : 0, partner: null };
  return { at: end === "hi" ? len - best.front : best.front, partner: best };
}
