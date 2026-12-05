// @ts-check
// Where the pen goes when a wall, half wall or invisible wall is drawn. Straight by default: from the last corner the
// wall keeps to the nearest eighth of a turn (along the floor's axes and their diagonals) or square to the wall before
// it, and its length goes by the room's step. An end already drawn catches the cursor near it, and a corner lines up
// with ends across the room and stops on a wall's face, so walls meet and stay in line. Alt draws at any angle. Pure.

/** @typedef {import("./room.js").V2} V2 */
/** How the point was found: on an `end` drawn already, `lined` up with one, on a wall's `face`, `square` (on the locked
 * direction, its length on the step), `free` (Alt: any angle, on the step) or a first corner on the `step`.
 * @typedef {"end" | "lined" | "face" | "square" | "free" | "step"} How */
/** @typedef {{ p: V2, how: How, end?: V2, guide?: V2, dir?: V2 }} Pen */

/** How near an end the cursor is caught by it. A starting value: about 25 px at a kitchen's width on screen. */
export const CATCH_END_IN = 4;
/** How near a line-up or a wall's face the length is caught by it: the room's snap distance. */
export const CATCH_LINE_IN = 2;

/** @param {V2} a @param {V2} b */
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** @param {number} v @param {number} step */
const round = (v, step) => (step > 0 ? Math.round(v / step) * step : v);
/** @param {V2} from @param {V2} u @param {number} t @returns {V2} */
const along = (from, u, t) => [from[0] + u[0] * t, from[1] + u[1] * t];

/** The directions a wall from `from` keeps to: every eighth of a turn, and square to `prev` (the wall before) when it is
 * at another angle. The nearest to the cursor's. @param {V2} d the cursor from the last corner @param {V2 | null | undefined} prev @returns {V2} */
export function lockDir(d, prev) {
  const want = Math.atan2(d[1], d[0]);
  const angles = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k * Math.PI) / 4);
  if (prev && Math.hypot(prev[0], prev[1]) > 0) {
    const p = Math.atan2(prev[1], prev[0]);
    for (let k = 0; k < 4; k++) angles.push(p + (k * Math.PI) / 2);
  }
  let best = angles[0];
  let off = Infinity;
  for (const a of angles) {
    const o = Math.abs(Math.atan2(Math.sin(want - a), Math.cos(want - a)));
    if (o < off - 1e-12) [best, off] = [a, o];
  }
  // Exactly along an axis when it is one: no 1e-17 left over from the cosine.
  const c = Math.cos(best);
  const s = Math.sin(best);
  return [Math.abs(c) < 1e-12 ? 0 : c, Math.abs(s) < 1e-12 ? 0 : s];
}

/** Where a line from `from` along `u` crosses the segment `a`-`b`, as a distance along the line, or null when it does not
 * (or runs along it). @param {V2} from @param {V2} u @param {V2} a @param {V2} b */
function crossing(from, u, a, b) {
  const e = [b[0] - a[0], b[1] - a[1]];
  const den = u[0] * e[1] - u[1] * e[0];
  if (Math.abs(den) < 1e-12) return null;
  const w = [a[0] - from[0], a[1] - from[1]];
  const t = (w[0] * e[1] - w[1] * e[0]) / den;
  const s = (w[0] * u[1] - w[1] * u[0]) / den;
  return s >= -1e-9 && s <= 1 + 1e-9 ? t : null;
}

/**
 * The pen's point for the cursor `p`. `from` the last corner (null for a first one), `ends` what may catch it (corners and
 * open ends drawn already), `faces` walls it may stop on, `prev` the direction of the wall before, `step` the room's
 * step, `free` any angle (Alt). Distances in metres.
 * @param {V2} p
 * @param {{ from: V2 | null, ends: V2[], faces?: [V2, V2][], prev?: V2 | null, step: number, free?: boolean, catchEnd: number, catchLine: number }} o
 * @returns {Pen}
 */
export function penPoint(p, o) {
  const { from, ends, faces = [], step, catchEnd, catchLine } = o;
  const others = from ? ends.filter((q) => dist(q, from) > 1e-9) : ends;
  // 1. An end near the cursor wins: walls meet where they were drawn.
  let near = null;
  for (const q of others) if (dist(p, q) <= catchEnd && (!near || dist(p, q) < dist(p, near))) near = q;
  if (near) return { p: [near[0], near[1]], how: "end", end: near };
  if (!from) {
    // A first corner on a wall's face (its nearest point, on the step along it), else on the step.
    for (const [a, b] of faces) {
      const l = dist(a, b);
      if (l <= 0) continue;
      const u = /** @type {V2} */ ([(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
      const t = (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1];
      if (t < 0 || t > l) continue;
      const q = along(a, u, Math.min(Math.max(round(t, step), 0), l));
      if (Math.abs((p[0] - a[0]) * u[1] - (p[1] - a[1]) * u[0]) <= catchLine) return { p: q, how: "face" };
    }
    return { p: [round(p[0], step), round(p[1], step)], how: "step" };
  }
  const d = /** @type {V2} */ ([p[0] - from[0], p[1] - from[1]]);
  if (o.free) return { p: [from[0] + round(d[0], step), from[1] + round(d[1], step)], how: "free" };
  // 2. Straight: the nearest locked direction, the cursor's distance along it.
  const u = lockDir(d, o.prev);
  const want = d[0] * u[0] + d[1] * u[1];
  /** @type {{ t: number, how: How, q?: V2, reach: number }[]} */
  const stops = [];
  for (const q of others) {
    const w = [q[0] - from[0], q[1] - from[1]];
    const off = Math.abs(w[0] * u[1] - w[1] * u[0]);
    const t = w[0] * u[0] + w[1] * u[1];
    // An end on the line is that end; one beside it lines the corner up with it, square across or along an axis.
    if (off <= 1e-6) stops.push({ t, how: "end", q, reach: catchEnd });
    else {
      stops.push({ t, how: "lined", q, reach: catchLine });
      if (Math.abs(u[0]) > 1e-9 && Math.abs(u[1]) > 1e-9) for (const k of [0, 1]) stops.push({ t: w[k] / u[k], how: "lined", q, reach: catchLine });
    }
  }
  for (const [a, b] of faces) {
    const t = crossing(from, u, a, b);
    if (t != null) stops.push({ t, how: "face", reach: catchLine });
  }
  let best = null;
  for (const s of stops) if (s.t > 1e-6 && Math.abs(s.t - want) <= s.reach && (!best || Math.abs(s.t - want) < Math.abs(best.t - want))) best = s;
  if (best) {
    const q = along(from, u, best.t);
    if (best.how === "end" && best.q) return { p: [best.q[0], best.q[1]], how: "end", end: best.q, dir: u };
    return best.how === "lined" ? { p: q, how: "lined", guide: best.q, dir: u } : { p: q, how: best.how, dir: u };
  }
  return { p: along(from, u, Math.max(round(want, step), 0)), how: "square", dir: u };
}

/** A small ring round an end, for the overlay: `r` across. @param {V2} c @param {number} r @returns {V2[]} */
export function ring(c, r) {
  return Array.from({ length: 8 }, (_, k) => /** @type {V2} */ ([c[0] + r * Math.cos((k * Math.PI) / 4 + Math.PI / 8), c[1] + r * Math.sin((k * Math.PI) / 4 + Math.PI / 8)]));
}
