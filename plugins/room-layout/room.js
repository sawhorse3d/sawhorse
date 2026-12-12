// @ts-check
// Room layout: the pure part (no app calls), so it can be tested on its own.
//
// A room is drawn on the floor (world XY, z up, metres). Its walls are a chain of points on
// the walls' INSIDE faces (what a tape measures in a kitchen); each wall's thickness goes
// outward. Runs and openings sit on a wall, from `from` to `to` along it (metres from the
// wall's first point). A cabinet's own axes (the cabinet generator's) are x along its width,
// left to right seen from the front, y from its front (0) to its back, z up: placed on a run,
// its back is on the wall's inside face.

/** @typedef {[number, number]} V2 */
/** @typedef {[number, number, number]} V3 */
/** @typedef {{ linear: number[][], translation: V3 }} Frame */
/** @typedef {"base" | "wall" | "tall"} RunKind */
/** @typedef {"door" | "window" | "walkway"} OpeningKind */
/** @typedef {{ pts: V2[], closed: boolean, flip: boolean, thickness: number, height: number, more?: { pts: V2[], closed: boolean, flip: boolean }[] }} Walls */
/** Which wall a run or opening is on: a room wall's number (0 first), or one face of a half wall,
 * "h3a" (half wall 3's left side, walking from its `a` to its `b`) or "h3b" (its right side).
 * @typedef {number | string} WallKey */
/** A free-standing wall (a half wall, a pony wall, a panel spine): its centre line from `a` to
 * `b`, `thickness` across it, `height` tall. Runs go on either face: a peninsula is a half wall
 * with base runs back to back, one top over both.
 * @typedef {{ id: number, a: V2, b: V2, thickness: number, height: number }} Half */
/** The countertops drawn over base runs: `thickness`, `overhang` past the cabinets' fronts.
 * @typedef {{ on: boolean, thickness: number, overhang: number }} Top */
/** A cabinet run on a wall. `bottom`: how high its cabinets' bottoms are (wall runs); `height` its cabinets' height, for the picture and the window check.
 * `over`: the appliance (its id) this wall run is made over, from above it and its clearance (appliances.js): absent on any other run.
 * @typedef {{ id: string, wall: WallKey, from: number, to: number, kind: RunKind, depth: number, height: number, bottom: number, over?: number }} Run */
/** A door, window or walkway on a wall: `sill` the bottom of the hole (0 for a door), `head` its top.
 * @typedef {{ id: number, wall: number, from: number, to: number, kind: OpeningKind, sill: number, head: number }} Opening */
/** `sketch: true` while the walls are not raised: only flat marks on the floor (sketch.js). Absent in a room saved before
 * the sketch existed, and in a raised room: those build solid walls. `appliances`: absent in a room saved before they existed (none).
 * @typedef {{ v: 1, sketch?: true, walls: Walls, halves: Half[], top: Top, runs: Run[], openings: Opening[], appliances?: Appliance[] }} Room */
/** A wall's inside face: from `a` to `b`, `dir` along it, `n` into the room, `len` long, `t` of
 * wall behind it. `u` is along it left to right as you face it from the room (the way a
 * cabinet's width runs). @typedef {{ i: WallKey, a: V2, b: V2, dir: V2, n: V2, u: V2, len: number, t: number }} Seg */
/** A cabinet as the room sees it: its box in its own axes, where it stands, its name.
 * @typedef {{ id: number, name: string, min: V3, max: V3, world: Frame, sink?: { min: V3, max: V3 }, kind?: RunKind }} Cab `sink`: a farmhouse sink drawn in it, in the model. `kind`: the kind of run it goes on, said and not read from its box (an appliance carried by Place) */

import { readAppliances } from "./appliancekinds.js";

/** @typedef {import("./appliancekinds.js").Appliance} Appliance */

const IN = 0.0254;
const MM = 0.001;
/** A point on the floor, whole steps from `from` each way: what the cursor gives at any zoom.
 * Anything finer is typed. @param {V2} p @param {V2 | null} from @param {number} step @returns {V2} */
export function onStep(p, from, step) {
  const [x, y] = from ?? [0, 0];
  return step > 0 ? [x + Math.round((p[0] - x) / step) * step, y + Math.round((p[1] - y) / step) * step] : p;
}

/** Touching is not overlapping: half a millimetre either way. */
export const TOL = 0.5 * MM;
/** How far a cabinet's back may stand off a wall and still be on that wall's run. */
export const ON_WALL = 1.5 * IN;
/** A countertop's usual thickness (1 1/2 in); the room's own `top.thickness` is what counts. */
export const COUNTERTOP = 1.5 * IN;

/** Starting sizes, inch or metric. Wall 8 ft by 4 1/2 in (a 2 x 4 stud and drywall both sides);
 * base run 24 deep (23 1/4 box and its door), wall run 12 deep, 54 in to its bottom (18 in over
 * a 36 in counter); doors 36 x 80, windows 42 to 78 in. Metric: 2440 x 115, 600, 330, 1400,
 * 900 x 2050, 1050 to 2100. Starting values, not a code.
 * @param {boolean} metric */
export function defaults(metric) {
  const m = metric;
  return {
    wallHeight: m ? 2440 * MM : 96 * IN,
    thickness: m ? 115 * MM : 4.5 * IN,
    base: { depth: m ? 600 * MM : 24 * IN, height: m ? 870 * MM : 34.5 * IN, bottom: 0 },
    wall: { depth: m ? 330 * MM : 12 * IN, height: m ? 720 * MM : 30 * IN, bottom: m ? 1400 * MM : 54 * IN },
    tall: { depth: m ? 600 * MM : 24 * IN, height: m ? 2100 * MM : 84 * IN, bottom: 0 },
    door: { width: m ? 900 * MM : 36 * IN, sill: 0, head: m ? 2050 * MM : 80 * IN },
    window: { width: m ? 900 * MM : 36 * IN, sill: m ? 1050 * MM : 42 * IN, head: m ? 2100 * MM : 78 * IN },
    walkway: { width: m ? 900 * MM : 36 * IN, sill: 0, head: m ? 2050 * MM : 80 * IN },
    // A half wall as high as a base cabinet, so a top goes over it and the cabinets both sides.
    half: { thickness: m ? 115 * MM : 4.5 * IN, height: m ? 870 * MM : 34.5 * IN },
    top: { on: true, thickness: m ? 30 * MM : 1.5 * IN, overhang: m ? 25 * MM : 1 * IN },
    grid: m ? 10 * MM : 0.5 * IN,
  };
}

/** `grid` is the step heights a person builds to are rounded down to (1/16 in, or 1 mm in a metric document; 0: none), `tallTop`
 * where a tall run stops (its box rounded down to the grid, at most `upperTop`).
 * @typedef {{ ceiling: number, ceilingGap: number, counter: number, counterThickness: number, ladder: number, ladderStock: "plywood" | "lumber", upperBottom: number, cabinetTop: number, upperTop: number, upperHeight: number, tallTop: number, grid: number }} Heights */

/** The step a project's heights are rounded down to: 1/16 in, or 1 mm in a metric document. A starting value (docs/research/shop-tolerance-sources.md). @param {boolean} metric */
export const heightGrid = (metric) => (metric ? 0.001 : 0.0254 / 16);

/** The project as the app keeps it, with the step its heights are rounded down to (heightGrid). Anything else is returned as it is. @param {unknown} raw @param {boolean} metric */
export const withGrid = (raw, metric) => (raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw, grid: heightGrid(metric) } : raw);

/** `m` rounded down to the heights' grid (as it is without one): a box built to it can be shimmed up to the line, never cut down. @param {{ grid: number }} h @param {number} m */
export const downTo = (h, m) => (h.grid > 0 ? Math.floor(m / h.grid + 1e-6) * h.grid : m);

/** The project's heights from what the app keeps under `project` (its `heights`), or null: not
 * used, or any of it makes no sense (the whole object is then ignored). All metres. Every number
 * is finite and above 0, the gap is less than the ceiling, the slab is less than the counter, the
 * uppers start above the counter, and the uppers have height. @param {unknown} raw @returns {Heights | null} */
export function readHeights(raw) {
  const h = raw && typeof raw === "object" && !Array.isArray(raw) ? /** @type {Record<string, any>} */ (raw).heights : null;
  if (!h || typeof h !== "object" || Array.isArray(h)) return null;
  const { ceiling, ceilingGap, counter, counterThickness, ladder, ladderStock, upperBottom } = h;
  if (![ceiling, ceilingGap, counter, counterThickness, ladder, upperBottom].every(pos)) return null;
  if (ladderStock !== "plywood" && ladderStock !== "lumber") return null;
  if (ceilingGap >= ceiling || counterThickness >= counter || upperBottom <= counter) return null;
  const upperTop = ceiling - ceilingGap;
  // Rounded down to the grid when the project says it (withGrid): a box a person can measure, shimmed up to the line, never over it.
  const g = /** @type {Record<string, any>} */ (raw).grid;
  const grid = typeof g === "number" && Number.isFinite(g) && g > 0 && g <= 0.01 ? g : 0;
  const down = (/** @type {number} */ m) => downTo({ grid }, m);
  const lift = /** @type {Record<string, any>} */ (raw).base === "frame" ? ladder : 0;
  const upperHeight = down(upperTop - upperBottom);
  if (!(upperHeight > 0)) return null;
  return { ceiling, ceilingGap, counter, counterThickness, ladder, ladderStock, upperBottom, cabinetTop: lift + down(counter - counterThickness - lift), upperTop, upperHeight, tallTop: lift + down(upperTop - lift), grid };
}

/** `defaults(...)` with the project's heights in it (the same object when there are none): the
 * wall as high as the ceiling, base runs to the cabinets' top, wall runs from `upperBottom` and
 * `upperHeight` high, tall runs to `upperTop`, the top as thick as the slab.
 * @template {ReturnType<typeof defaults>} D @param {D} d @param {unknown} project @returns {D} */
export function withProject(d, project) {
  const h = readHeights(project);
  if (!h) return d;
  return { ...d, wallHeight: h.ceiling, base: { ...d.base, height: h.cabinetTop }, wall: { ...d.wall, bottom: h.upperBottom, height: h.upperHeight }, tall: { ...d.tall, height: h.tallTop }, top: { ...d.top, thickness: h.counterThickness } };
}

/** What a run is at, and what the project would have it be: only the fields that differ by more
 * than 0.5 mm (base: height; wall: bottom and height; tall: height). @param {Run} r @param {Heights} h
 * @returns {{ height?: number, bottom?: number }} */
export function runWants(r, h) {
  /** @type {{ height?: number, bottom?: number }} */
  const w = {};
  if (r.kind === "wall" && r.over != null) return w;
  const [height, bottom] = r.kind === "base" ? [h.cabinetTop, null] : r.kind === "wall" ? [h.upperHeight, h.upperBottom] : [h.tallTop, null];
  if (Math.abs(r.height - height) > TOL) w.height = height;
  if (bottom != null && Math.abs(r.bottom - bottom) > TOL) w.bottom = bottom;
  return w;
}

/** The runs not at the project's heights. @param {Room} room @param {Heights | null} h */
export const runsOff = (room, h) => (h ? room.runs.filter((r) => Object.keys(runWants(r, h)).length) : []);

/** Whether the countertops drawn are not as thick as the project's slab (its counter would be at
 * another height). @param {Room} room @param {Heights | null} h */
export const topOff = (room, h) => !!h && room.top.on && room.runs.some((r) => r.kind === "base") && Math.abs(room.top.thickness - h.counterThickness) > TOL;

/** The runs with the off ones set to the project's heights, and the countertops as thick as its slab.
 * @param {Room} room @param {Heights} h @returns {Room} */
export const snapRuns = (room, h) => ({ ...room, top: { ...room.top, thickness: h.counterThickness }, runs: room.runs.map((r) => ({ ...r, ...runWants(r, h) })) });

/** @returns {Room} */
export function emptyRoom(metric = false) {
  const d = defaults(metric);
  return { v: 1, walls: { pts: [], closed: false, flip: false, thickness: d.thickness, height: d.wallHeight }, halves: [], top: { ...d.top }, runs: [], openings: [] };
}

const finite = (/** @type {unknown} */ v) => typeof v === "number" && Number.isFinite(v);
const pos = (/** @type {unknown} */ v) => finite(v) && /** @type {number} */ (v) > 0;

/** A room read back from the document with suspicion: anything that is not one is null, and bad
 * runs and openings are dropped. @param {unknown} raw @returns {Room | null} */
export function readRoom(raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = /** @type {Record<string, any>} */ (raw);
  const w = r.walls;
  if (!w || !Array.isArray(w.pts) || !pos(w.thickness) || !pos(w.height)) return null;
  const pts = w.pts.filter((/** @type {unknown} */ p) => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1])).map((/** @type {number[]} */ p) => /** @type {V2} */ ([p[0], p[1]]));
  if (pts.length !== w.pts.length) return null;
  const ok = (/** @type {unknown} */ p) => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]);
  const extra = Array.isArray(w.more) ? w.more : [];
  if (!extra.every((/** @type {any} */ c) => c && Array.isArray(c.pts) && c.pts.length >= 2 && c.pts.every(ok))) return null;
  const more = extra.map((/** @type {any} */ c) => ({ pts: c.pts.map((/** @type {V2} */ p) => /** @type {V2} */ ([p[0], p[1]])), closed: !!c.closed && c.pts.length >= 3, flip: !!c.flip }));
  const walls = { pts, closed: !!w.closed && pts.length >= 3, flip: !!w.flip, thickness: w.thickness, height: w.height, ...(more.length ? { more } : {}) };
  const n = wallCount(walls);
  const pt = (/** @type {unknown} */ p) => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]);
  /** @type {Half[]} */
  const halves = (Array.isArray(r.halves) ? r.halves : []).filter((/** @type {any} */ h) => h && Number.isInteger(h.id) && pt(h.a) && pt(h.b) && finite(h.thickness) && h.thickness >= 0 && pos(h.height)).map((/** @type {Half} */ h) => ({ id: h.id, a: /** @type {V2} */ ([h.a[0], h.a[1]]), b: /** @type {V2} */ ([h.b[0], h.b[1]]), thickness: h.thickness, height: h.height }));
  const t = r.top;
  /** @type {Top} */
  const top = t && typeof t === "object" && pos(t.thickness) && finite(t.overhang) && t.overhang >= 0 ? { on: !!t.on, thickness: t.thickness, overhang: t.overhang } : { ...defaults(false).top, ...(t && typeof t === "object" && typeof t.on === "boolean" ? { on: t.on } : {}) };
  const isRoomWall = (/** @type {unknown} */ k) => Number.isInteger(k) && /** @type {number} */ (k) >= 0 && /** @type {number} */ (k) < n;
  const isKey = (/** @type {unknown} */ k) => isRoomWall(k) || (typeof k === "string" && halves.some((h) => k === `h${h.id}a` || k === `h${h.id}b`));
  const span = (/** @type {any} */ x) => x && finite(x.from) && finite(x.to) && x.to - x.from > TOL;
  const runs = (Array.isArray(r.runs) ? r.runs : []).filter((/** @type {any} */ x) => span(x) && isKey(x.wall) && typeof x.id === "string" && ["base", "wall", "tall"].includes(x.kind) && pos(x.depth) && pos(x.height) && finite(x.bottom) && (x.over === undefined || Number.isInteger(x.over)));
  const appliances = readAppliances(r.appliances);
  const openings = (Array.isArray(r.openings) ? r.openings : []).filter((/** @type {any} */ x) => span(x) && isRoomWall(x.wall) && Number.isInteger(x.id) && ["door", "window", "walkway"].includes(x.kind) && finite(x.sill) && pos(x.head) && x.head > x.sill);
  return { v: 1, ...(r.sketch === true ? { sketch: /** @type {const} */ (true) } : {}), walls, halves, top, runs: runs.map((/** @type {Run} */ x) => ({ id: x.id, wall: x.wall, from: x.from, to: x.to, kind: x.kind, depth: x.depth, height: x.height, bottom: x.bottom, ...(x.over !== undefined ? { over: x.over } : {}) })), openings: openings.map((/** @type {Opening} */ x) => ({ id: x.id, wall: x.wall, from: x.from, to: x.to, kind: x.kind, sill: x.sill, head: x.head })), ...(appliances.length ? { appliances } : {}) };
}

// --- 2D ---------------------------------------------------------------------------------

/** @param {V2} a @param {V2} b @returns {V2} */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
/** @param {V2} a @param {V2} b @returns {V2} */
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
/** @param {V2} a @param {number} s @returns {V2} */
const mul = (a, s) => [a[0] * s, a[1] * s];
/** @param {V2} a @param {V2} b */
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
/** @param {V2} a @param {V2} b */
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
/** @param {V2} a */
const len2 = (a) => Math.hypot(a[0], a[1]);

/** Twice the signed area: more than 0 when the points go anticlockwise seen from above. @param {V2[]} pts */
export function signedArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) s += cross(pts[i], pts[(i + 1) % pts.length]);
  return s;
}

/** The room's pieces of wall, each with the walls' thickness and height: the first, then any drawn apart from it. @param {Walls} w @returns {Walls[]} */
export const chainsOf = (w) => [w, ...(w.more ?? []).map((c) => ({ ...c, thickness: w.thickness, height: w.height }))];

/** How many walls one piece has: one between each pair of points, and one back to the first when closed. @param {Walls} w */
export function ownCount(w) {
  if (w.pts.length < 2) return 0;
  return w.closed ? w.pts.length : w.pts.length - 1;
}

/** How many walls, in every piece. @param {Walls} w */
export const wallCount = (w) => chainsOf(w).reduce((n, c) => n + ownCount(c), 0);

/** The piece wall `i` is in, its number in that piece, and which piece. Walls are numbered through the pieces in order. @param {Walls} w @param {number} i */
export function chainAt(w, i) {
  let k = i;
  const all = chainsOf(w);
  for (let c = 0; c < all.length; c++) {
    const n = ownCount(all[c]);
    if (k < n) return { chain: all[c], k, c };
    k -= n;
  }
  return { chain: w, k: i, c: 0 };
}

/** Which side the room is on: +1 left of the walls' direction, -1 right. A closed room is inside
 * its walls whichever way they were drawn; an open chain has the room on its left unless flipped.
 * @param {Walls} w */
export function roomSide(w) {
  if (w.closed && w.pts.length >= 3) return signedArea(w.pts) >= 0 ? 1 : -1;
  return w.flip ? -1 : 1;
}

/** Wall `i`'s inside face. @param {Walls} w @param {number} i @returns {Seg} */
export function seg(w, i) {
  const { chain, k } = chainAt(w, i);
  return ownSeg(chain, k, i);
}

/** Wall `k` of one piece, named `i`. @param {Walls} w @param {number} k @param {number} i @returns {Seg} */
function ownSeg(w, k, i) {
  const a = w.pts[k];
  const b = w.pts[(k + 1) % w.pts.length];
  const d = sub(b, a);
  const len = len2(d);
  const dir = /** @type {V2} */ (len > 0 ? mul(d, 1 / len) : [1, 0]);
  const side = roomSide(w);
  const n = /** @type {V2} */ ([-dir[1] * side, dir[0] * side]);
  // Facing the wall (looking along -n), x runs (-n) x up = (-n.y, n.x).
  const u = /** @type {V2} */ ([-n[1], n[0]]);
  return { i, a, b, dir, n, u, len, t: w.thickness };
}

/** Every wall's inside face. @param {Walls} w */
export const segs = (w) => Array.from({ length: wallCount(w) }, (_, i) => seg(w, i));

/** A half wall's face: side "a" its left walking from `a` to `b`, "b" its right. Both faces run
 * the same way, from the same end, so a point is as far along either. @param {Half} h @param {"a" | "b"} side @returns {Seg} */
export function halfFace(h, side) {
  const d = sub(h.b, h.a);
  const len = len2(d);
  const dir = /** @type {V2} */ (len > 0 ? mul(d, 1 / len) : [1, 0]);
  const k = side === "a" ? 1 : -1;
  const n = /** @type {V2} */ ([-dir[1] * k, dir[0] * k]);
  const u = /** @type {V2} */ ([-n[1], n[0]]);
  const a = add(h.a, mul(n, h.thickness / 2));
  return { i: `h${h.id}${side}`, a, b: add(a, d), dir, n, u, len, t: h.thickness };
}

/** The half wall a key names, and which face, or null for a room wall. @param {Room} room @param {WallKey} key */
export function halfOf(room, key) {
  if (typeof key !== "string") return null;
  const m = /^h(\d+)([ab])$/.exec(key);
  const h = m ? room.halves.find((x) => x.id === Number(m[1])) : undefined;
  return h && m ? { half: h, side: /** @type {"a" | "b"} */ (m[2]) } : null;
}

/** The face a key names: a room wall's inside face or a half wall's face. @param {Room} room @param {WallKey} key @returns {Seg} */
export function face(room, key) {
  const h = halfOf(room, key);
  if (h) return halfFace(h.half, h.side);
  if (typeof key !== "number") throw new Error(`No wall ${key}`);
  return seg(room.walls, key);
}

/** Every face a run can go on: the room's walls, then both faces of each half wall. @param {Room} room */
export const faces = (room) => [...segs(room.walls), ...room.halves.flatMap((h) => [halfFace(h, "a"), halfFace(h, "b")])];

/** A wall's name as the panel writes it: "2", "H1a". @param {WallKey} key */
export const wallName = (key) => (typeof key === "number" ? `${key + 1}` : `H${key.slice(1)}`);
/** A wall as a sentence names it: "wall 2", "half wall H1a". @param {WallKey} key */
export const wallLabel = (key) => `${typeof key === "number" ? "wall" : "half wall"} ${wallName(key)}`;

/** The other face of the same half wall ("h1a" for "h1b"), or null for a room wall. @param {WallKey} key */
export const backOf = (key) => (typeof key === "string" ? key.replace(/[ab]$/, (c) => (c === "a" ? "b" : "a")) : null);

/** The point `s` along a wall's inside face, `d` into the room. @param {Seg} g @param {number} s @param {number} [d] @returns {V2} */
export const at = (g, s, d = 0) => add(add(g.a, mul(g.dir, s)), mul(g.n, d));

/** Where a point is against a wall: `s` along it (unclamped), `d` into the room. @param {Seg} g @param {V2} p */
export function project(g, p) {
  const v = sub(p, g.a);
  return { s: dot(v, g.dir), d: dot(v, g.n) };
}

/** The wall face nearest a point on the floor, within `reach` of it and along it (the wall's
 * thickness behind it counts too). Room walls only when `roomOnly` (doors and windows).
 * @param {Room} room @param {V2} p @param {number} reach @param {boolean} [roomOnly] */
export function nearestWall(room, p, reach, roomOnly = false) {
  /** @type {{ wall: WallKey, s: number, d: number } | null} */
  let best = null;
  let bestOff = Infinity;
  for (const g of roomOnly ? segs(room.walls) : faces(room)) {
    const { s, d } = project(g, p);
    if (s < -reach || s > g.len + reach || d < -g.t - reach || d > reach) continue;
    // A point is on the face whose room side it is on: a half wall of no thickness has two faces at the same place.
    const off = Math.max(0, -s, s - g.len) + Math.abs(d) + (d < 0 ? 1e-9 : 0);
    if (off < bestOff) {
      bestOff = off;
      best = { wall: g.i, s: Math.min(Math.max(s, 0), g.len), d };
    }
  }
  return best;
}

/** Where two lines cross (a point and a direction each), or null when parallel. @param {V2} p @param {V2} r @param {V2} q @param {V2} s */
function meet(p, r, q, s) {
  const den = cross(r, s);
  if (Math.abs(den) < 1e-9) return null;
  const t = cross(sub(q, p), s) / den;
  return add(p, mul(r, t));
}

/** Each wall's two outside corners, every piece's in order. @param {Walls} w @returns {[V2, V2][]} */
export const outsideEnds = (w) =>
  chainsOf(w).flatMap((c) => {
    const o = outsidePts(c);
    return Array.from({ length: ownCount(c) }, (_, k) => /** @type {[V2, V2]} */ ([o[k], o[(k + 1) % o.length]]));
  });

/** One piece's outside corners: each inside point pushed out by the thickness, mitred where two
 * walls meet (square at an open chain's ends). @param {Walls} w @returns {V2[]} */
export function outsidePts(w) {
  const k = w.pts.length;
  const t = w.thickness;
  const all = Array.from({ length: ownCount(w) }, (_, i) => ownSeg(w, i, i));
  return w.pts.map((p, j) => {
    const before = w.closed ? all[(j - 1 + k) % k] : all[j - 1];
    const after = all[j];
    if (!before) return add(p, mul(after.n, -t));
    if (!after) return add(p, mul(before.n, -t));
    const m = meet(add(before.a, mul(before.n, -t)), before.dir, add(after.a, mul(after.n, -t)), after.dir);
    return m ?? add(p, mul(after.n, -t));
  });
}

/** Spans along a wall left once the given spans are taken out, in order. @param {number} len @param {[number, number][]} cut @returns {[number, number][]} */
export function spansLeft(len, cut) {
  const sorted = cut.map(([a, b]) => /** @type {[number, number]} */ ([Math.max(0, a), Math.min(len, b)])).filter(([a, b]) => b - a > TOL).sort((x, y) => x[0] - y[0]);
  /** @type {[number, number][]} */
  const out = [];
  let s = 0;
  for (const [a, b] of sorted) {
    if (a - s > TOL) out.push([s, a]);
    s = Math.max(s, b);
  }
  if (len - s > TOL) out.push([s, len]);
  return out;
}

// --- Meshes -----------------------------------------------------------------------------

/** A prism standing on a floor polygon, from z0 to z1, as a polygon soup (outward faces).
 * @param {V2[]} poly @param {number} z0 @param {number} z1 */
export function prism(poly, z0, z1) {
  const p = signedArea(poly) >= 0 ? poly : [...poly].reverse();
  const k = p.length;
  /** @type {V3[]} */
  const positions = [...p.map(([x, y]) => /** @type {V3} */ ([x, y, z0])), ...p.map(([x, y]) => /** @type {V3} */ ([x, y, z1]))];
  /** @type {number[][][]} */
  const faces = [[Array.from({ length: k }, (_, i) => k - 1 - i)], [Array.from({ length: k }, (_, i) => k + i)]];
  for (let i = 0; i < k; i++) {
    const j = (i + 1) % k;
    faces.push([[i, j, k + j, k + i]]);
  }
  return { positions, faces };
}

/** The wall's pieces: each wall split around its openings, full height between them, and the
 * wall over a door or walkway and under and over a window. Each a floor polygon and a height
 * range. `height`: cut off there (a low view, lowwall.js): a window or opening that starts at or above it is no hole, and
 * no piece stands higher. Without it, the wall's own height. @param {Room} room @param {number} [height]
 * @returns {{ wall: number, poly: V2[], z0: number, z1: number }[]} */
export function wallPieces(room, height = room.walls.height) {
  const w = room.walls;
  const out = [];
  const outside = outsideEnds(w);
  for (const g of segs(w)) {
    const i = /** @type {number} */ (g.i);
    const [o0, o1] = outside[i];
    const t = w.thickness;
    /** A piece of this wall from a to b along it: mitred at the wall's own ends. @param {number} a @param {number} b @returns {V2[]} */
    const piece = (a, b) => [at(g, a), at(g, b), b >= g.len - TOL ? o1 : at(g, b, -t), a <= TOL ? o0 : at(g, a, -t)];
    const holes = room.openings.filter((o) => o.wall === i && (height >= w.height || o.sill < height - TOL));
    for (const [a, b] of spansLeft(g.len, holes.map((o) => [o.from, o.to]))) out.push({ wall: i, poly: piece(a, b), z0: 0, z1: height });
    for (const o of holes) {
      const a = Math.max(0, o.from);
      const b = Math.min(g.len, o.to);
      if (b - a <= TOL) continue;
      if (o.sill > TOL) out.push({ wall: i, poly: piece(a, b), z0: 0, z1: Math.min(o.sill, height) });
      if (o.head < height - TOL) out.push({ wall: i, poly: piece(a, b), z0: o.head, z1: height });
    }
  }
  return out;
}

/** A peninsula line: a half wall with no thickness. Its two faces are one line; nothing solid is built for it. @param {Half} h */
export const isLine = (h) => h.thickness <= TOL;

/** The peninsula line a wall key names (either face), or null for a room wall or a half wall with a thickness. @param {Room} room @param {WallKey} key */
export function lineOf(room, key) {
  const h = halfOf(room, key);
  return h && isLine(h.half) ? h.half : null;
}

/** Each half wall's floor polygon and height (a peninsula line has none to stand in), cut off at `height` when given.
 * @param {Room} room @param {number} [height] */
export function halfPieces(room, height = Infinity) {
  return room.halves.filter((h) => !isLine(h)).map((h) => {
    const fa = halfFace(h, "a");
    const fb = halfFace(h, "b");
    return { half: h.id, poly: [fa.a, fa.b, fb.b, fb.a], z0: 0, z1: Math.min(h.height, height) };
  });
}

/** A thin floor mark for each peninsula line, so it can be seen: MARK wide, MARK high. @param {Room} room */
export function halfLines(room) {
  return room.halves.filter(isLine).map((h) => {
    const d = sub(h.b, h.a);
    const l = len2(d) || 1;
    const n = /** @type {V2} */ ([(-d[1] / l) * (MARK / 2), (d[0] / l) * (MARK / 2)]);
    return { half: h.id, poly: /** @type {V2[]} */ ([add(h.a, n), add(h.b, n), sub(h.b, n), sub(h.a, n)]), z0: 0, z1: MARK };
  });
}

/** How thick a run's marking is: a strip on the floor or on the wall's face. */
export const MARK = 2 * MM;

/** A run's footprint: from `from` to `to` on its wall, `depth` into the room. @param {Room} room @param {Run} r @returns {V2[]} */
export function runRect(room, r) {
  const g = face(room, r.wall);
  return [at(g, r.from), at(g, r.to), at(g, r.to, r.depth), at(g, r.from, r.depth)];
}

/** An appliance's box (its floor outline and height, the wall's own coordinates through its run) and the space it needs round
 * it (`space`: its box with its side and top clearances; the back is the wall). Null when its run is gone. The box and the
 * side it opens on are what a later check of doors past appliances reads (`opens`).
 * @param {Room} room @param {Appliance} a @returns {{ box: { poly: V2[], z0: number, z1: number }, space: { poly: V2[], z0: number, z1: number }, opens: Appliance["opens"] } | null} */
export function applianceBox(room, a) {
  const r = room.runs.find((x) => x.id === a.run);
  if (!r) return null;
  const g = face(room, r.wall);
  const poly = (/** @type {number} */ t0, /** @type {number} */ t1, /** @type {number} */ depth) => {
    const [s0, s1] = sSpan(room, r, t0, t1);
    return [at(g, s0), at(g, s1), at(g, s1, depth), at(g, s0, depth)];
  };
  return {
    box: { poly: poly(a.at, a.at + a.width, a.depth), z0: a.bottom, z1: a.bottom + a.height },
    space: { poly: poly(a.at - a.clear.left, a.at + a.width + a.clear.right, a.depth), z0: a.bottom, z1: a.bottom + a.height + a.clear.above },
    opens: a.opens,
  };
}

/** A rectangle inside an appliance's place: from `t0` to `t1` along its run (from the run's left end, as `at` is), out from
 * the wall from `d0` to `d1`, and from `z0` to `z1` up. For the parts an appliance is drawn with (fridge.js). Null when its run
 * is gone. @param {Room} room @param {Appliance} a @param {number} t0 @param {number} t1 @param {number} d0 @param {number} d1
 * @param {number} z0 @param {number} z1 @returns {{ poly: V2[], z0: number, z1: number } | null} */
export function applianceRect(room, a, t0, t1, d0, d1, z0, z1) {
  const r = room.runs.find((x) => x.id === a.run);
  if (!r) return null;
  const g = face(room, r.wall);
  const [s0, s1] = sSpan(room, r, t0, t1);
  return { poly: [at(g, s0, d0), at(g, s1, d0), at(g, s1, d1), at(g, s0, d1)], z0, z1 };
}

/** A run's marking: a strip on the floor as deep as the run (base and tall), or on the wall's face
 * where its cabinets hang (wall runs). @param {Room} room @param {Run} r */
export function runMark(room, r) {
  const g = face(room, r.wall);
  if (r.kind === "wall") return { poly: [at(g, r.from), at(g, r.to), at(g, r.to, MARK), at(g, r.from, MARK)], z0: r.bottom, z1: r.bottom + r.height };
  return { poly: runRect(room, r), z0: 0, z1: MARK };
}

/** A run's ends along it, left and right as you face its wall: `left` the end point, `length`. @param {Room} room @param {Run} r */
export function runEnds(room, r) {
  const g = face(room, r.wall);
  // u is +dir or -dir.
  const forward = dot(g.u, g.dir) > 0;
  const left = at(g, forward ? r.from : r.to);
  return { g, left, length: r.to - r.from, forward };
}

// --- Frames -----------------------------------------------------------------------------

/** @param {Frame} m @param {V3} p @returns {V3} */
export function apply(m, p) {
  const L = m.linear;
  return /** @type {V3} */ ([0, 1, 2].map((r) => L[r][0] * p[0] + L[r][1] * p[1] + L[r][2] * p[2] + m.translation[r]));
}
/** a after b. @param {Frame} a @param {Frame} b @returns {Frame} */
export function compose(a, b) {
  const L = [0, 1, 2].map((r) => [0, 1, 2].map((c) => a.linear[r][0] * b.linear[0][c] + a.linear[r][1] * b.linear[1][c] + a.linear[r][2] * b.linear[2][c]));
  return { linear: L, translation: apply(a, b.translation) };
}
/** The inverse of a rigid or scaled frame. @param {Frame} m @returns {Frame} */
export function invert(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m.linear;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const inv = [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
  const t = m.translation;
  const tt = /** @type {V3} */ ([0, 1, 2].map((r) => -(inv[r][0] * t[0] + inv[r][1] * t[1] + inv[r][2] * t[2])));
  return { linear: inv, translation: tt };
}
/** @type {Frame} */
export const IDENTITY = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };

/** Where a cabinet goes on a run: its left side `t` from the run's left end, its back on the wall
 * (`back` off it: negative is past it, a deep cabinet on a peninsula line), its bottom at `z0`. From
 * its box in its own axes (`min`, `max`: back is max y). @param {Room} room
 * @param {Run} r @param {{ min: V3, max: V3 }} box @param {number} t @param {number} z0 @param {number} [back] @returns {Frame} */
export function frameOnRun(room, r, box, t, z0, back = 0) {
  const { g, left } = runEnds(room, r);
  const { u, n } = g;
  const { min, max } = box;
  const o = add(add(left, mul(u, t - min[0])), mul(n, max[1] + back));
  return { linear: [[u[0], -n[0], 0], [u[1], -n[1], 0], [0, 0, 1]], translation: [o[0], o[1], z0 - min[2]] };
}

/** The move (in the parent's axes, as a batch's transform takes it) that takes a node standing at
 * `now` (in the model) to `target`, its parent at `parent`. @param {Frame} parent @param {Frame} now @param {Frame} target */
export function moveTo(parent, now, target) {
  return compose(compose(invert(parent), compose(target, invert(now))), parent);
}

// --- A cabinet's true frame, read from its parts ---------------------------------------

/** The eight corners of a box. @param {{ min: V3, max: V3 }} b @returns {V3[]} */
const cornersOf = (b) => /** @type {V3[]} */ ([0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => [(i ? b.max : b.min)[0], (j ? b.max : b.min)[1], (k ? b.max : b.min)[2]]))));

/** A box in the model's axes (the hull of some of a cabinet's solids: its farmhouse sink) once the cabinet has gone from `now`
 * to `target`: the hull of its eight corners, moved with it. Exact for a slide and for a turn by quarters; a little large for
 * any other angle. @param {{ min: V3, max: V3 }} box @param {Frame} now @param {Frame} target @returns {{ min: V3, max: V3 }} */
export function movedBox(box, now, target) {
  const m = compose(target, invert(now));
  const pts = cornersOf(box).map((p) => apply(m, p));
  return { min: /** @type {V3} */ ([0, 1, 2].map((k) => Math.min(...pts.map((q) => q[k])))), max: /** @type {V3} */ ([0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k])))) };
}

/** A cabinet's own axes read from its parts, which are in the model's axes: x runs across from the
 * Left side's centre to the Right side's (the horizontal part of it), z is up, y = z x x runs from the
 * front to the back. The origin is the carcass's left, front, bottom corner (the sides' low corner in
 * those axes); `min`, `max` are every part's extent in that frame (doors and end panels included).
 * Null when the sides are one above the other or the same: the caller reads its transform instead.
 * Exact for a cabinet turned a quarter turn or square to the model; a part turned by another angle
 * counts by its bounding box in the model, so its box is a little roomy there.
 * @param {{ min: V3, max: V3 }} left @param {{ min: V3, max: V3 }} right @param {{ min: V3, max: V3 }[]} all
 * @returns {{ world: Frame, min: V3, max: V3 } | null} */
export function frameFromParts(left, right, all) {
  const mid = (/** @type {{ min: V3, max: V3 }} */ b) => [0, 1].map((k) => (b.min[k] + b.max[k]) / 2);
  const dx = mid(right)[0] - mid(left)[0];
  const dy = mid(right)[1] - mid(left)[1];
  const l = Math.hypot(dx, dy);
  if (!(l > 1e-6) || !all.length) return null;
  const x = [dx / l, dy / l];
  const y = [-x[1], x[0]];
  const q = (/** @type {V3} */ p) => /** @type {V3} */ ([p[0] * x[0] + p[1] * x[1], p[0] * y[0] + p[1] * y[1], p[2]]);
  const lows = (/** @type {V3[]} */ ps) => [0, 1, 2].map((k) => Math.min(...ps.map((p) => p[k])));
  const lq = cornersOf(left).map(q);
  const sides = lows([...lq, ...cornersOf(right).map(q)]);
  const lo = [lows(lq)[0], sides[1], sides[2]];
  const all8 = all.flatMap(cornersOf).map(q);
  const mn = lows(all8);
  const mx = [0, 1, 2].map((k) => Math.max(...all8.map((p) => p[k])));
  const o = /** @type {V3} */ ([lo[0] * x[0] + lo[1] * y[0], lo[0] * x[1] + lo[1] * y[1], lo[2]]);
  return {
    world: { linear: [[x[0], y[0], 0], [x[1], y[1], 0], [0, 0, 1]], translation: o },
    min: /** @type {V3} */ ([mn[0] - lo[0], mn[1] - lo[1], mn[2] - lo[2]]),
    max: /** @type {V3} */ ([mx[0] - lo[0], mx[1] - lo[1], mx[2] - lo[2]]),
  };
}

/** Where a cabinet really stands, for the room: its component's box under its transform (as the
 * generator makes it "apart", then Placed), unless its parts, read in the model, say its front and
 * across run another way: the generator builds a cabinet beside or round a neighbour already turned,
 * under an unturned transform, and the parts are the truth. Without a Left side and a Right side (not
 * the generator's, or an old one) the transform is all there is.
 * `shown`: its component also holds a part only drawn (a farmhouse sink, its apron in front of the doors),
 * which is not in `all`: the box is cut back to the parts, or a countertop would follow the apron. Exact
 * square to the model; at another angle the box stays a little roomy.
 * @param {Frame} world its transform @param {{ min: V3, max: V3 }} box its component's box in its own axes
 * @param {{ left?: { min: V3, max: V3 }, right?: { min: V3, max: V3 }, all: { min: V3, max: V3 }[], shown?: boolean } | null} [parts] its parts in the model
 * @returns {{ world: Frame, min: V3, max: V3 }} */
export function cabinetFrame(world, box, parts) {
  const own = { world, min: box.min, max: box.max };
  if (!parts || !parts.left || !parts.right) return own;
  // A cabinet tilted by hand is read as it is: the parts' frame stands it up.
  if (Math.abs(world.linear[2][2] - 1) > 1e-4 || Math.abs(world.linear[0][2]) > 1e-4 || Math.abs(world.linear[1][2]) > 1e-4) return own;
  const f = frameFromParts(parts.left, parts.right, parts.all);
  if (!f) return own;
  const same = [0, 1].every((c) => [0, 1, 2].every((r) => Math.abs(world.linear[r][c] - f.world.linear[r][c]) < 1e-4));
  if (!same) return f;
  if (!parts.shown) return own;
  const back = invert(world);
  const pts = parts.all.flatMap(cornersOf).map((p) => apply(back, p));
  return {
    world,
    min: /** @type {V3} */ ([0, 1, 2].map((k) => Math.max(box.min[k], Math.min(...pts.map((p) => p[k]))))),
    max: /** @type {V3} */ ([0, 1, 2].map((k) => Math.min(box.max[k], Math.max(...pts.map((p) => p[k]))))),
  };
}

// --- Cabinets on runs -------------------------------------------------------------------

/** A cabinet's footprint on the floor (its box's four corners, front left first, anticlockwise
 * or not) and its height range, in the model. @param {Cab} c */
export function footprint(c) {
  const { min, max, world } = c;
  const corners = /** @type {V2[]} */ ([[min[0], min[1]], [max[0], min[1]], [max[0], max[1]], [min[0], max[1]]].map(([x, y]) => {
    const p = apply(world, [x, y, min[2]]);
    return [p[0], p[1]];
  }));
  const zs = [min[2], max[2]].map((z) => apply(world, [min[0], min[1], z])[2]);
  return { corners, z0: Math.min(...zs), z1: Math.max(...zs) };
}

/** Whether two convex floor polygons overlap by more than `tol` (separating axes). @param {V2[]} p @param {V2[]} q */
export function overlaps(p, q, tol = TOL) {
  for (const poly of [p, q]) {
    for (let i = 0; i < poly.length; i++) {
      const e = sub(poly[(i + 1) % poly.length], poly[i]);
      const l = len2(e);
      if (l < 1e-12) continue;
      const ax = /** @type {V2} */ ([-e[1] / l, e[0] / l]);
      const pp = p.map((v) => dot(v, ax));
      const qq = q.map((v) => dot(v, ax));
      if (Math.min(...pp) >= Math.max(...qq) - tol || Math.min(...qq) >= Math.max(...pp) - tol) return false;
    }
  }
  return true;
}

/** What kind of cabinet a box is, for picking a run: tall over 60 in, wall when it is 16 in
 * deep or less (or hangs over 12 in up), else base. @param {Cab} c */
export function kindOf(c) {
  if (c.kind) return c.kind;
  const h = c.max[2] - c.min[2];
  const d = c.max[1] - c.min[1];
  const z0 = footprint(c).z0;
  if (h > 60 * IN) return "tall";
  if (z0 > 12 * IN || d <= 16 * IN) return "wall";
  return "base";
}

/** The kind of a cabinet the Cabinet generator made, from its part names and its box height: the same rule as its `heightKind`
 * (project.js), read from the parts it has and in its order: two stretchers for a top make a base whatever else it has, a top nailer
 * alone or a box 1.5 m (metres) or more high a tall one, nailers top and bottom a wall one; any other is a base. Null when there is no "Left side" (not a generator cabinet).
 * @param {string[]} names the names of the cabinet's parts @param {number} height the box's height (metres) @returns {RunKind | null} */
export function kindFromParts(names, height) {
  // A stacked cabinet's parts carry their box ("Box 2 left side", "Box 3 top nailer").
  const has = (/** @type {string} */ nm) => names.some((x) => x === nm || x.replace(/^Box \d+ (.)/, (_m, /** @type {string} */ c) => c.toUpperCase()) === nm);
  if (!has("Left side")) return null;
  if (has("Rear stretcher")) return "base";
  const top = has("Top nailer");
  const both = top && has("Bottom nailer");
  if (height >= 1.5 || (top && !both)) return "tall";
  return both ? "wall" : "base";
}

/** A generator cabinet's kind in the room, by place as well as by parts: a cabinet the parts call a base but that stands above 12 in
 * (hung, with no nailers) is an upper, as `kindOf` reads its position, so the room does not put it on a base run at the floor. Null
 * (left to `kindOf`) when the kind is null or that case. @param {Cab} c @param {RunKind | null} kind @returns {RunKind | null} */
export function kindByPlace(c, kind) {
  return kind === "base" && footprint(c).z0 > 12 * IN ? null : kind;
}

/** A base frame (ladder) standing in the model, as the room reads it: its box in its own axes and where it stands.
 * @typedef {{ id: number, name: string, min: V3, max: V3, world: Frame }} FrameBox */

/** How far a cabinet's bottom may be off a frame's top and still stand on it: 1/8 in (a drawing tolerance, not a cut). */
export const ON_FRAME = 0.125 * IN;
/** The tallest a base frame is taken to be: higher than this under a cabinet is not a frame. 12 in, as `kindOf`'s hung line. */
const FRAME_MAX = 12 * IN;

/** The frames a footprint stands over (overlapping it in plan), each with its height range. @param {ReturnType<typeof footprint>} fp @param {FrameBox[]} frames */
function framesUnder(fp, frames) {
  return frames.map((f) => ({ f, ...footprint(f) })).filter((x) => x.z1 - x.z0 <= FRAME_MAX + TOL && overlaps(fp.corners, x.corners));
}

/** The base frame a cabinet stands on now (over it in plan, the frame's top within 1/8 in of its bottom), or null: said after a
 * cabinet is put on the floor, since a document with ladder bases gives it one of its own. @param {Cab} c @param {FrameBox[]} frames @returns {FrameBox | null} */
export function frameUnder(c, frames) {
  const fp = footprint(c);
  return framesUnder(fp, frames).find((x) => Math.abs(x.z1 - fp.z0) <= ON_FRAME)?.f ?? null;
}

/** Where a base or tall cabinet's bottom belongs: the floor (0), or a base frame's top. Going to
 * `target` (Place, Add to run, Pack), a frame standing on the floor there gives its top. Else the
 * frame the cabinet stands on now (over it in plan, the frame's top within 1/8 in of its bottom)
 * gives the frame's own height, where its top is once the frame is on the floor. Staying put (the
 * check), a frame on the floor under it gives its top. Else 0. Never the height the cabinet happens
 * to be at: a cabinet left an inch up by a move is not copied an inch up to the next one.
 * @param {Cab} c @param {FrameBox[]} frames @param {Frame | null} [target] where the cabinet is going (its height there is not read) */
export function floorFor(c, frames, target = null) {
  const standing = (/** @type {ReturnType<typeof footprint>} */ fp) => {
    const list = framesUnder(fp, frames).filter((x) => Math.abs(x.z0) <= TOL);
    return list.length ? Math.max(...list.map((x) => x.z1)) : null;
  };
  if (target) {
    const there = standing(footprint({ ...c, world: target }));
    if (there != null) return there;
  }
  const fp = footprint(c);
  const on = framesUnder(fp, frames).find((x) => Math.abs(x.z1 - fp.z0) <= ON_FRAME);
  if (on) return on.z1 - on.z0;
  return (target ? null : standing(fp)) ?? 0;
}

/** The straight-down (or up) moves that put a cabinet where `floorFor` says: the cabinet by `dz`,
 * and the frame it stands on by the same `dz` when that frame is off the floor, so the two stay
 * together. Empty when the cabinet is already there. @param {Cab} c @param {FrameBox[]} frames @returns {{ id: number, dz: number }[]} */
export function floorMoves(c, frames) {
  const fp = footprint(c);
  const dz = floorFor(c, frames) - fp.z0;
  if (Math.abs(dz) <= TOL) return [];
  const out = [{ id: c.id, dz }];
  for (const x of framesUnder(fp, frames)) if (Math.abs(x.z1 - fp.z0) <= ON_FRAME && Math.abs(x.z0) > TOL) out.push({ id: x.f.id, dz });
  return out;
}

/** Where a cabinet stands against a run: its left and right along the run (from its left end),
 * and how far its back is off the wall. @param {Room} room @param {Run} r @param {Cab} c */
export function alongRun(room, r, c) {
  const { g, left } = runEnds(room, r);
  const fp = footprint(c);
  const ts = fp.corners.map((p) => dot(sub(p, left), g.u));
  const ds = fp.corners.map((p) => project(g, p).d);
  return { t0: Math.min(...ts), t1: Math.max(...ts), back: Math.min(...ds), front: Math.max(...ds), z0: fp.z0, z1: fp.z1 };
}

/** Whether a run's band of heights takes a cabinet: base and tall runs take cabinets standing
 * below 12 in (a base frame lifts them a little), wall runs ones hung above it. @param {Run} r @param {number} z0 */
const bandTakes = (r, z0) => (r.kind === "wall" ? z0 > 12 * IN : z0 <= 12 * IN);

/** Square to a wall and facing the room: its box's width runs along the wall, left to right as
 * you face it. Not turned round (front to the wall), and not tilted (1 part in a million of its
 * width's direction, under 0.1 degrees). @param {Seg} g @param {Cab} c */
const squareTo = (g, c) => {
  const x = /** @type {V2} */ ([c.world.linear[0][0], c.world.linear[1][0]]);
  return dot(x, g.u) >= (1 - 1e-6) * len2(x);
};

/** Whether a cabinet stands on a run, and where: its back within ON_WALL of the run's wall (never in
 * it), square to it, along the run's span, at its height. On a peninsula line (no thickness) a deep
 * cabinet whose back passes the line stands on the run too when its front is within ON_WALL of `front`,
 * the run's front line. @param {Room} room @param {Run} r @param {Cab} c @param {number | null} front */
function standsOn(room, r, c, front) {
  const a = alongRun(room, r, c);
  if (!bandTakes(r, a.z0) || !squareTo(face(room, r.wall), c)) return null;
  const over = Math.min(a.t1, r.to - r.from) - Math.max(a.t0, 0);
  if (!(over > 0)) return null;
  const ordinary = a.back >= -TOL && a.back <= ON_WALL;
  const deep = !ordinary && front != null && a.back < -TOL && Math.abs(a.front - front) <= ON_WALL && !!lineOf(room, r.wall);
  return ordinary || deep ? { a, over } : null;
}

/** @param {Room} room @param {Cab} c @param {(r: Run) => number | null} frontOf */
function pick(room, c, frontOf) {
  /** @type {{ run: Run, t0: number, t1: number } | null} */
  let best = null;
  let most = 0;
  for (const r of room.runs) {
    const m = standsOn(room, r, c, frontOf(r));
    if (m && m.over > most) {
      most = m.over;
      best = { run: r, t0: m.a.t0, t1: m.a.t1 };
    }
  }
  return best;
}

/** The run a cabinet stands on, if any: its back within ON_WALL of the run's wall, square to it,
 * along the run's span, at its height. The run it overlaps most when several do. On a peninsula line
 * a deep cabinet counts when its front is in line with the run's front line (`fronts`, by run, as
 * `membership` finds them; else the run's depth). @param {Room} room @param {Cab} c @param {Map<string, number>} [fronts] */
export function runOf(room, c, fronts) {
  return pick(room, c, (r) => fronts?.get(r.id) ?? r.depth);
}

/** The front line of a run on a peninsula line: the furthest front among the cabinets of `cabs` with
 * their backs on the line, else the run's depth. @param {Room} room @param {Run} r @param {Cab[]} cabs */
export function frontLine(room, r, cabs) {
  let f = -Infinity;
  for (const c of cabs) {
    const m = standsOn(room, r, c, null);
    if (m) f = Math.max(f, m.a.front);
  }
  return f > -Infinity ? f : r.depth;
}

/** Each run's cabinets, left to right, with their labels (A1, A2 ...), and the cabinets on none.
 * Cabinets with their backs on a wall or line first; then, on a peninsula line, deep ones in line
 * with the fronts of those. @param {Room} room @param {Cab[]} cabs */
export function membership(room, cabs) {
  /** @type {Map<string, { cab: Cab, t0: number, t1: number, label: string }[]>} */
  const byRun = new Map(room.runs.map((r) => [r.id, []]));
  /** @type {Cab[]} */
  let loose = [];
  for (const c of cabs) {
    const m = pick(room, c, () => null);
    if (m) byRun.get(m.run.id)?.push({ cab: c, t0: m.t0, t1: m.t1, label: "" });
    else loose.push(c);
  }
  /** @type {Map<string, number>} */
  const fronts = new Map();
  for (const r of room.runs)
    if (lineOf(room, r.wall)) {
      const list = byRun.get(r.id) ?? [];
      fronts.set(r.id, list.length ? Math.max(...list.map((m) => alongRun(room, r, m.cab).front)) : r.depth);
    }
  if (fronts.size && loose.length) {
    const still = [];
    for (const c of loose) {
      const m = pick(room, c, (r) => fronts.get(r.id) ?? null);
      if (m) byRun.get(m.run.id)?.push({ cab: c, t0: m.t0, t1: m.t1, label: "" });
      else still.push(c);
    }
    loose = still;
  }
  for (const [id, list] of byRun) {
    list.sort((a, b) => a.t0 - b.t0 || a.cab.id - b.cab.id);
    list.forEach((m, k) => (m.label = `${id}${k + 1}`));
  }
  return { byRun, loose };
}

/** The label put before a cabinet's name ("A2 · Base 2"), and the name without one. */
export const LABEL = /^[A-Z]{1,2}\d{1,3} · /;
/** @param {string} name */
export const bareName = (name) => name.replace(LABEL, "");
/** @param {string} label @param {string} name */
export const labelled = (label, name) => `${label} · ${bareName(name)}`;

/** Where the cabinets of a run go packed from its left end, side by side in the order they stand
 * (left of each, its right side): `t` for each, and how much is left at the right (less than 0:
 * the run is that much short). @param {number} length @param {number[]} widths */
export function pack(length, widths) {
  const t = [];
  let s = 0;
  for (const w of widths) {
    t.push(s);
    s += w;
  }
  return { t, left: length - s };
}

/** The cabinets that are not on a run but stand in the band its own cabinets occupy (its whole
 * length, from the wall's face to the furthest front of its cabinets: not the drawn strip, which
 * a door's 23/32 in can fall short of) and share their heights (a wall cabinet does not block a
 * base run), each with its span along the run from its left end, cut to the run. One that only
 * touches the band (within TOL) is not one. None for a run with no cabinets.
 * @param {Room} room @param {Run} r @param {Cab[]} cabs every cabinet @param {Cab[]} mine the run's own
 * @returns {{ cab: Cab, span: [number, number] }[]} */
export function obstacleCabs(room, r, cabs, mine) {
  if (!mine.length) return [];
  const own = mine.map(footprint);
  const z0 = Math.min(...own.map((f) => f.z0));
  const z1 = Math.max(...own.map((f) => f.z1));
  const depth = Math.max(...mine.map((c) => alongRun(room, r, c).front));
  const g = face(room, r.wall);
  const band = [at(g, r.from), at(g, r.to), at(g, r.to, depth), at(g, r.from, depth)];
  const { left } = runEnds(room, r);
  const length = r.to - r.from;
  const ids = new Set(mine.map((c) => c.id));
  /** @type {{ cab: Cab, span: [number, number] }[]} */
  const out = [];
  for (const c of cabs) {
    if (ids.has(c.id)) continue;
    const f = footprint(c);
    if (Math.min(f.z1, z1) - Math.max(f.z0, z0) <= TOL || !overlaps(f.corners, band)) continue;
    const ts = f.corners.map((p) => dot(sub(p, left), g.u));
    const a = Math.max(0, Math.min(...ts));
    const b = Math.min(length, Math.max(...ts));
    if (b - a > TOL) out.push({ cab: c, span: [a, b] });
  }
  return out;
}

/** The spans along a run (from its left end) its appliances take, with the room they need round them. Cabinets pack round
 * them (obstacles), and the leftover space and the check count them as taken. None on a run without appliances.
 * @param {Room} room @param {Run} r @returns {[number, number][]} */
export function applianceRunSpans(room, r) {
  return (room.appliances ?? []).filter((a) => a.run === r.id).map((a) => /** @type {[number, number]} */ ([a.at - a.clear.left, a.at + a.width + a.clear.right]));
}

/** What is left on a run: its length less its cabinets (`list`, its members) and its appliances with their clearances, never under 0.
 * @param {Room} room @param {Run} r @param {{ t0: number, t1: number }[]} list @returns {number} metres */
export function runLeft(room, r, list) {
  const taken = list.reduce((s, m) => s + (m.t1 - m.t0), 0) + applianceRunSpans(room, r).reduce((s, [a, b]) => s + (b - a), 0);
  return Math.max(0, r.to - r.from - taken);
}

/** What stands in a run's way, as spans along the run from its left end, merged, in order (see
 * `obstacleCabs`). An obstacle's span is its whole box's extent along the run, so a turned one blocks
 * more, not less. @param {Room} room @param {Run} r @param {Cab[]} cabs @param {Cab[]} mine
 * @returns {[number, number][]} */
export function obstacles(room, r, cabs, mine) {
  const spans = [...obstacleCabs(room, r, cabs, mine).map((o) => o.span), ...applianceRunSpans(room, r)].sort((x, y) => x[0] - y[0]);
  /** @type {[number, number][]} */
  const out = [];
  for (const [a, b] of spans) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + TOL) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** `pack`, skipping `blocked` (obstacles' spans, in order): a cabinet that would overlap one
 * starts at its far edge. `end` is where the last one ends; `fits` is false when that is past
 * the run's length, and then no layout is offered. With nothing blocked it is `pack`.
 * @param {number} length @param {number[]} widths @param {[number, number][]} blocked */
export function packAround(length, widths, blocked) {
  /** @type {number[]} */
  const t = [];
  let s = 0;
  for (const w of widths) {
    for (const [a, b] of blocked) if (s < b - TOL && s + w > a + TOL) s = b;
    t.push(s);
    s += w;
  }
  return { t, end: s, left: length - s, fits: s <= length + TOL };
}

/** The cabinets that must not move in a Pack: those that are an obstacle to another run (a blind
 * corner base is in the next run's band). Their ids. @param {Room} room @param {Cab[]} cabs
 * @param {Map<string, { cab: Cab }[]>} byRun from `membership` */
export function heldIds(room, cabs, byRun) {
  /** @type {Set<number>} */
  const held = new Set();
  for (const r of room.runs) for (const o of obstacleCabs(room, r, cabs, (byRun.get(r.id) ?? []).map((m) => m.cab))) held.add(o.cab.id);
  return held;
}

/** Pack a run's cabinets in their order, `held` ones staying where they stand. With none held it
 * is `packAround` (from the left end). Else the cabinets left of the first held one pack toward
 * it (against its left side), and those right of a held one pack against its right side; each
 * group skips `blocked`, and the free space ends up away from the held cabinets. `fits` is false
 * when a group does not fit its space (`short` by how much); `moves` whether any cabinet moves.
 * @param {number} length @param {{ w: number, t0: number, held: boolean }[]} items by position
 * @param {[number, number][]} blocked
 * @returns {{ t: number[], fits: boolean, short: number, moves: boolean, anyHeld: boolean, left: number }} */
export function packHeld(length, items, blocked) {
  const moved = (/** @type {number[]} */ t) => t.some((v, k) => !items[k].held && Math.abs(v - items[k].t0) > TOL);
  const hs = items.flatMap((it, k) => (it.held ? [k] : []));
  if (!hs.length) {
    const p = packAround(length, items.map((i) => i.w), blocked);
    return { t: p.t, fits: p.fits, short: Math.max(0, p.end - length), moves: moved(p.t), anyHeld: false, left: p.left };
  }
  const t = items.map((i) => i.t0);
  let short = 0;
  // Before the first held cabinet: against its left side, keeping the order.
  let e = items[hs[0]].t0;
  for (let k = hs[0] - 1; k >= 0; k--) {
    for (let q = blocked.length - 1; q >= 0; q--) if (e > blocked[q][0] + TOL && e - items[k].w < blocked[q][1] - TOL) e = blocked[q][0];
    t[k] = e - items[k].w;
    e = t[k];
  }
  if (e < -TOL && hs[0] > 0) short += -e;
  // After each held one: against its right side, up to the next held one or the run's end.
  hs.forEach((h, n) => {
    const next = hs[n + 1] ?? items.length;
    const bound = next < items.length ? items[next].t0 : length;
    let s = items[h].t0 + items[h].w;
    for (let k = h + 1; k < next; k++) {
      for (const [a, b] of blocked) if (s < b - TOL && s + items[k].w > a + TOL) s = b;
      t[k] = s;
      s += items[k].w;
    }
    if (next > h + 1 && s > bound + TOL) short += s - bound;
  });
  return { t, fits: short <= TOL, short, moves: moved(t), anyHeld: true, left: 0 };
}

/** What Pack does to a run: its cabinets (`list`, as `membership` gives them), the obstacles, and
 * `packHeld`'s answer. The one function the check and the Pack button both use.
 * @param {Room} room @param {Run} r @param {Cab[]} cabs @param {Map<string, { cab: Cab, t0: number, t1: number, label: string }[]>} byRun @param {Set<number>} [held] */
export function packPlan(room, r, cabs, byRun, held = heldIds(room, cabs, byRun)) {
  const list = byRun.get(r.id) ?? [];
  const block = obstacles(room, r, cabs, list.map((m) => m.cab));
  const p = packHeld(r.to - r.from, list.map((m) => ({ w: m.t1 - m.t0, t0: m.t0, held: held.has(m.cab.id) })), block);
  return { list, block, held, ...p };
}

/** What a snap caught, for the status line: a `wall` (its end, a door's or window's edge, a half wall's end), a `cabinet`'s side, a
 * `runEnd`, the `grid`, or nothing (`free`). `name` as a person reads it: "wall 2", "run A", "Pantry 17".
 * @typedef {{ kind: "wall" | "cabinet" | "inLine" | "runEnd" | "grid" | "free", name?: string }} Caught `inLine`: a side in line with the side of something at another height (an upper over a base cabinet) */

/** Where a cabinet `w` wide snaps on a run, for the cursor at `want` (its left side, from the
 * run's left end): against a neighbour's side or the run's ends when within `near`, else on the
 * grid from the run's left end (`grid` 0: where it is, `free`). `taken`: the other cabinets' spans on the run, each with
 * its name when known. `runId`: the run's letter, for `caught`. `more`: other places its left side can catch (what stands on the
 * wall and is not one of the run's cabinets, `sideCatches`).
 * @param {number} want @param {number} w @param {number} length @param {[number, number, string?][]} taken @param {number} grid @param {number} near @param {string} [runId] @param {{ t: number, caught: Caught }[]} [more]
 * @returns {{ t: number, kind: "end" | "neighbour" | "grid", caught: Caught }} */
export function snapAlong(want, w, length, taken, grid, near, runId, more = []) {
  /** @type {{ t: number, kind: "end" | "neighbour", caught: Caught }[]} */
  const cands = [0, length - w].map((t) => ({ t, kind: /** @type {const} */ ("end"), caught: { kind: /** @type {const} */ ("runEnd"), ...(runId ? { name: `run ${runId}` } : {}) } }));
  for (const m of more) cands.push({ t: m.t, kind: "neighbour", caught: m.caught });
  for (const [a, b, name] of taken) {
    const caught = { kind: /** @type {const} */ ("cabinet"), ...(name ? { name } : {}) };
    cands.push({ t: b, kind: "neighbour", caught }, { t: a - w, kind: "neighbour", caught });
  }
  let best = null;
  for (const c of cands) if (Math.abs(c.t - want) <= near && (!best || Math.abs(c.t - want) < Math.abs(best.t - want))) best = c;
  if (best) return best;
  return { t: grid > 0 ? Math.round(want / grid) * grid : want, kind: "grid", caught: { kind: grid > 0 ? "grid" : "free" } };
}

/** The first space along a run, left to right, that a cabinet `w` wide fits in: the run's `length` less the spans
 * its cabinets take (`taken`) and what stands in its way (`block`, as `obstacles` gives it). Its distance from the
 * run's left end, or null when no space is wide enough. @param {number} length @param {[number, number][]} taken
 * @param {[number, number][]} block @param {number} w @returns {number | null} */
export function freeAt(length, taken, block, w) {
  for (const [a, b] of spansLeft(length, [...taken, ...block])) if (b - a >= w - TOL) return a;
  return null;
}

/** Whether a run takes a cabinet by kind, as `kindOf` calls it: a wall cabinet on a wall run, a base or tall one on a base or tall run.
 * `kindOf` calls anything up to 16 in deep a wall cabinet, so a shallow one as high as a base run's cabinets (a 12 in bar-side base)
 * goes on a base run too.
 * @param {Run} r @param {Cab} c */
export const runTakes = (r, c) => (kindOf(c) === "wall" ? r.kind === "wall" || (r.kind === "base" && Math.abs(c.max[2] - c.min[2] - r.height) <= 1 * IN) : r.kind !== "wall");

/** A run's kind as the screen says it: base, tall, uppers. @type {Record<Run["kind"], string>} */
export const KIND_WORD = { base: "base", tall: "tall", wall: "uppers" };

/** Why a run does not take a cabinet by kind, in one line for the status ("Run B is uppers: a base cabinet does not go on it."),
 * or "" when it does (`runTakes`). A cabinet dropped on the wrong kind of run would stand at that run's height, so Place says this
 * instead of placing it. @param {Run} r @param {Cab} c */
export function wrongKind(r, c) {
  if (runTakes(r, c)) return "";
  const k = kindOf(c);
  return `Run ${r.id} is ${KIND_WORD[r.kind]}: ${k === "wall" ? "an uppers" : `a ${KIND_WORD[k]}`} cabinet does not go on it.`;
}

/** Standing upright and unscaled: its axes unit length, z up. @param {Frame} w */
export const isPlain = (w) => {
  const L = w.linear;
  const unit = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c) => Math.abs(Math.hypot(a, b, c) - 1) < 1e-4;
  return unit(L[0][0], L[1][0], L[2][0]) && unit(L[0][1], L[1][1], L[2][1]) && Math.abs(L[2][0]) < 1e-6 && Math.abs(L[2][1]) < 1e-6 && Math.abs(L[2][2] - 1) < 1e-4;
};

/** Why a cabinet (`moved`, standing where it would go) cannot stand on run `r`: past the run's ends, or in
 * another cabinet. Empty when it can. @param {Room} room @param {Run} r @param {Cab} moved @param {Cab[]} others */
export function whyNot(room, r, moved, others) {
  const a = alongRun(room, r, moved);
  if (a.t0 < -TOL || a.t1 > r.to - r.from + TOL) return `past run ${r.id}'s end`;
  const fp = footprint(moved);
  for (const o of others) {
    const f = footprint(o);
    if (Math.min(f.z1, fp.z1) - Math.max(f.z0, fp.z0) > TOL && overlaps(f.corners, fp.corners)) return `in ${o.name}`;
  }
  // An appliance and the space it needs round it: nothing is put there to be found by the check afterwards.
  for (const a of room.appliances ?? []) {
    const b = applianceBox(room, a)?.space;
    if (b && Math.min(b.z1, fp.z1) - Math.max(b.z0, fp.z0) > TOL && overlaps(b.poly, fp.corners)) return `in the space ${a.name.toLowerCase()} needs`;
  }
  return "";
}

/** What stands against a wall face, as something placed there can catch it: each cabinet with its back on the face (within
 * ON_WALL of it, square to it) and each appliance of the face's runs with the space it needs, by its two ends along the wall
 * (from the wall's first point) and its heights. @param {Room} room @param {WallKey} wall @param {Cab[]} cabs
 * @returns {{ s0: number, s1: number, z0: number, z1: number, name: string, cab?: number }[]} */
export function standingOn(room, wall, cabs) {
  const g = face(room, wall);
  /** @type {{ s0: number, s1: number, z0: number, z1: number, name: string, cab?: number }[]} */
  const out = [];
  // A peninsula can end at this wall. The exposed back of a box crossing its
  // line is a snap edge too, even though the box faces along the wall.
  const ends = typeof wall === "number" ? room.halves.filter(isLine).flatMap((h) =>
    [h.a, h.b].map((p) => project(g, p)).filter((q) => Math.abs(q.d) <= TOL).map((q) => q.s)) : [];
  for (const c of cabs) {
    const across = !squareTo(g, c);
    if (across && (!ends.length || Math.abs(dot([c.world.linear[0][0], c.world.linear[1][0]], g.u)) > 1e-6)) continue;
    const fp = footprint(c);
    const q = fp.corners.map((p) => project(g, p));
    const back = Math.min(...q.map((v) => v.d));
    const s0 = Math.min(...q.map((v) => v.s));
    const s1 = Math.max(...q.map((v) => v.s));
    if (back < -TOL || back > ON_WALL || s1 < -TOL || s0 > g.len + TOL) continue;
    if (across && (back > TOL || !ends.some((s) => s > s0 + TOL && s < s1 - TOL))) continue;
    out.push({ s0, s1, z0: fp.z0, z1: fp.z1, name: bareName(c.name), cab: c.id });
  }
  for (const a of room.appliances ?? []) {
    const r = room.runs.find((x) => x.id === a.run);
    if (!r || r.wall !== wall) continue;
    const [s0, s1] = sSpan(room, r, a.at - a.clear.left, a.at + a.width + a.clear.right);
    out.push({ s0, s1, z0: a.bottom, z1: a.bottom + a.height + a.clear.above, name: a.name });
  }
  return out;
}

/** Where the two ends of something `z0` to `z1` high catch what stands on a wall (`standingOn`): against the side of a thing
 * that shares its heights (never over it), and in line with either side of one that does not (an upper over a base cabinet, so
 * the joints line up). `low` for its end nearer the wall's first point, `high` for the other.
 * @param {ReturnType<typeof standingOn>} stood @param {number} z0 @param {number} z1
 * @returns {{ low: { s: number, caught: Caught }[], high: { s: number, caught: Caught }[] }} */
export function sideCatches(stood, z0, z1) {
  /** @type {{ s: number, caught: Caught }[]} */
  const low = [];
  /** @type {{ s: number, caught: Caught }[]} */
  const high = [];
  for (const o of stood) {
    if (Math.min(o.z1, z1) - Math.max(o.z0, z0) > TOL) {
      /** @type {Caught} */
      const caught = { kind: "cabinet", name: o.name };
      low.push({ s: o.s1, caught });
      high.push({ s: o.s0, caught });
    } else {
      /** @type {Caught} */
      const caught = { kind: "inLine", name: o.name };
      low.push({ s: o.s0, caught }, { s: o.s1, caught });
      high.push({ s: o.s0, caught }, { s: o.s1, caught });
    }
  }
  return { low, high };
}

/** The room with `run` in place of the run of its id, or added when there is none. A run lengthened at its left end keeps its
 * appliances where they stand: an appliance's `at` is from that end. @param {Room} room @param {Run} run @returns {Room} */
export function withRun(room, run) {
  const old = room.runs.find((x) => x.id === run.id);
  if (!old) return { ...room, runs: [...room.runs, run] };
  const shift = runEnds(room, old).forward ? old.from - run.from : run.to - old.to;
  const next = { ...room, runs: room.runs.map((x) => (x.id === run.id ? run : x)) };
  return Math.abs(shift) > TOL && room.appliances ? { ...next, appliances: room.appliances.map((a) => (a.run === run.id ? { ...a, at: a.at + shift } : a)) } : next;
}

/** Where "Add to run" puts a cabinet: at the first space on the run that fits it, its back on the wall and
 * its doors to the room (on a peninsula line, a cabinet deeper than the run has its front in line with the run's
 * fronts and its back past the line). Null when the run does not take it by kind, it is tilted or scaled, nothing
 * fits, or it would stand in another cabinet. @param {Room} room @param {Run} r @param {Cab} c @param {Cab[]} cabs every cabinet
 * @param {FrameBox[]} [frames] the base frames standing in the model (its floor is one's top, or 0)
 * @returns {{ t: number, frame: Frame } | null} */
export function addSpot(room, r, c, cabs, frames = []) {
  if (!runTakes(r, c) || !isPlain(c.world)) return null;
  const others = cabs.filter((x) => x.id !== c.id);
  const list = membership(room, others).byRun.get(r.id) ?? [];
  let block = obstacles(room, r, others, list.map((m) => m.cab));
  if (!list.length) {
    // An empty run has no band of its own cabinets: what stands in its strip (a deep cabinet from the other face) is in the way.
    const strip = runRect(room, r);
    for (const o of others) {
      const f = footprint(o);
      if (Math.min(f.z1, r.bottom + r.height) - Math.max(f.z0, r.bottom) <= TOL || !overlaps(f.corners, strip)) continue;
      const a = alongRun(room, r, o);
      if (Math.min(a.t1, r.to - r.from) - Math.max(a.t0, 0) > TOL) block = [...block, [Math.max(0, a.t0), Math.min(r.to - r.from, a.t1)]];
    }
  }
  const t = freeAt(r.to - r.from, list.map((m) => /** @type {[number, number]} */ ([m.t0, m.t1])), block, c.max[0] - c.min[0]);
  if (t == null) return null;
  const total = c.max[1] - c.min[1];
  const back = lineOf(room, r.wall) && total > r.depth + TOL ? frontLine(room, r, others) - total : 0;
  // On the floor, or on a base frame (floorFor): never at whatever height it was left at.
  const z0 = r.kind === "wall" ? r.bottom : floorFor(c, frames, frameOnRun(room, r, c, t, 0, back));
  const frame = frameOnRun(room, r, c, t, z0, back);
  return whyNot(room, r, { ...c, world: frame }, others) ? null : { t, frame };
}

/** Where a run point snaps on its wall (from the wall's first point): the wall's ends, openings'
 * and other runs' ends within `near`, else the grid (`grid` 0: where it is). `caught` says which, for the status line.
 * @param {Room} room @param {WallKey} wall @param {number} s @param {number} grid @param {number} near @param {string} [kind] the run kind being drawn: only its kind's runs count
 * @param {boolean} [halfEnds] a cabinet's side: also the plane of a half wall's end that stands at this wall (drawing a run leaves it off)
 * @param {{ s: number, caught: Caught }[]} [more] other places to catch (the sides of what stands on the wall, `sideCatches`)
 * @returns {{ s: number, snapped: boolean, caught: Caught }} */
export function snapOnWall(room, wall, s, grid, near, kind, halfEnds = false, more = []) {
  const g = face(room, wall);
  /** @type {Caught} */
  const onWall = { kind: "wall", name: wallLabel(wall) };
  // What stands on the wall first: where a cabinet's side is also a run's end, the line names the cabinet.
  /** @type {{ s: number, caught: Caught }[]} */
  const cands = [...more, ...[0, g.len].map((x) => ({ s: x, caught: onWall }))];
  const back = backOf(wall);
  for (const o of room.openings) if (o.wall === wall) cands.push({ s: o.from, caught: onWall }, { s: o.to, caught: onWall });
  // A half wall's other face too: back-to-back runs line up.
  for (const r of room.runs) if ((r.wall === wall || r.wall === back) && (!kind || r.kind === kind)) cands.push({ s: r.from, caught: { kind: "runEnd", name: `run ${r.id}` } }, { s: r.to, caught: { kind: "runEnd", name: `run ${r.id}` } });
  if (halfEnds)
    for (const h of room.halves)
      for (const e of [h.a, h.b]) {
        const q = project(g, e);
        if (Math.abs(q.d) <= h.thickness / 2 + ON_WALL) cands.push({ s: q.s, caught: onWall });
      }
  let best = null;
  for (const c of cands) if (Math.abs(c.s - s) <= near && (best == null || Math.abs(c.s - s) < Math.abs(best.s - s))) best = c;
  if (best) return { s: best.s, snapped: true, caught: best.caught };
  const v = grid > 0 ? Math.round(s / grid) * grid : s;
  return { s: Math.min(Math.max(v, 0), g.len), snapped: false, caught: { kind: grid > 0 ? "grid" : "free" } };
}

/** A cabinet dropped over no run, on the face the cursor is against: it starts a run there (its back on the face), or the run
 * of its kind that it touches or stands partly on is lengthened to hold it. Its ends are caught as a run's are (`snapOnWall`,
 * with a half wall's end too) and on what stands on the wall (`opt.cabs`: against a side at its own height, in line with one
 * above or below). An upper standing low (made beside a floor cabinet) hangs at `opt.hangAt`, the uppers' bottom, in a run it
 * starts; one that hangs already keeps its height. `why` says what to change when it cannot go there, empty when it can. `t` is
 * its left side from the run's left end.
 * @param {Room} room @param {Cab} c @param {V2} p the cursor on the floor @param {number} reach @param {number} grid @param {number} near
 * @param {{ cabs?: Cab[], hangAt?: number }} [opt]
 * `caught`: what its side caught, for the status line (the wall, a cabinet, the run it joins, the grid, or nothing when `grid` and `near` are 0).
 * @returns {{ wall: WallKey, run: Run, t: number, joins: boolean, why: string, caught: Caught } | null} null when no face is near */
export function startOn(room, c, p, reach, grid, near, opt = {}) {
  const w = c.max[0] - c.min[0];
  const depth = c.max[1] - c.min[1];
  const hit = nearestWall(room, p, Math.max(reach, depth + 12 * IN));
  if (!hit) return null;
  const wall = hit.wall;
  const g = face(room, wall);
  const kind = kindOf(c);
  const z = footprint(c).z0;
  const bottom = kind === "wall" ? (z <= 12 * IN && opt.hangAt != null ? opt.hangAt : z) : 0;
  const catches = sideCatches(standingOn(room, wall, (opt.cabs ?? []).filter((x) => x.id !== c.id)), bottom, bottom + (c.max[2] - c.min[2]));
  const want = project(g, p).s - w / 2;
  const L = snapOnWall(room, wall, want, grid, near, kind, true, catches.low);
  const R = snapOnWall(room, wall, want + w, grid, near, kind, true, catches.high);
  const useL = L.snapped && (!R.snapped || Math.abs(L.s - want) <= Math.abs(R.s - w - want));
  let a = useL ? L.s : R.snapped ? R.s - w : L.s;
  let caught = useL || !R.snapped ? L.caught : R.caught;
  const fit = Math.min(Math.max(a, 0), Math.max(g.len - w, 0));
  if (Math.abs(fit - a) > TOL) caught = { kind: "wall", name: wallLabel(wall) };
  a = fit;
  const b = a + w;
  const same = room.runs.filter((r) => r.wall === wall && r.kind === kind);
  // End to end first, then the run it stands partly on: either is lengthened to hold it.
  const J = same.find((r) => Math.abs(r.to - a) <= TOL || Math.abs(r.from - b) <= TOL) ?? same.find((r) => a < r.to - TOL && b > r.from + TOL);
  const joins = !!J;
  if (J && (Math.abs(J.to - a) <= TOL || Math.abs(J.from - b) <= TOL) && caught.kind !== "cabinet" && caught.kind !== "inLine") caught = { kind: "runEnd", name: `run ${J.id}` };
  /** @type {Run} */
  const run = J ? { ...J, from: Math.min(J.from, a), to: Math.max(J.to, b) } : { id: nextRunId(room.runs), wall, from: a, to: b, kind, depth, height: c.max[2] - c.min[2], bottom };
  const over = same.find((r) => r !== J && a < r.to - TOL && b > r.from + TOL);
  let why = "";
  if (g.len + TOL < w) why = `wider than wall ${wallName(wall)}`;
  else if (kind === "wall" && halfOf(room, wall)) why = `on half wall H${halfOf(room, wall)?.half.id}: uppers hang on a full wall`;
  else if (over) why = `over run ${over.id}`;
  else if (kind !== "wall" && room.openings.some((o) => o.wall === wall && o.kind !== "window" && o.from < b - TOL && o.to > a + TOL)) why = "in a door or walkway";
  const { forward } = runEnds(room, run);
  const t = forward ? a - run.from : run.to - b;
  return { wall, run, t, joins, why, caught };
}

/** The next run's letter: A, B ... Z, then AA, AB. @param {Run[]} runs */
export function nextRunId(runs) {
  const taken = new Set(runs.map((r) => r.id));
  for (let k = 0; k < 702; k++) {
    const id = k < 26 ? String.fromCharCode(65 + k) : String.fromCharCode(64 + Math.floor(k / 26)) + String.fromCharCode(65 + (k % 26));
    if (!taken.has(id)) return id;
  }
  return "ZZ";
}

/**
 * The half walls that stand in a run's strip (from its wall's face out to its depth, as high as the run's bottom or more), each
 * with the span it takes along the run's wall, measured as the run's own `from` and `to` are. A run stops at a half wall: its
 * cabinets and its countertop would pass through it. Not the half wall the run is on, nor a peninsula line (nothing stands in
 * one), nor one that only touches the strip's edge.
 * @param {Room} room @param {Run} r @returns {{ half: number, from: number, to: number }[]}
 */
export function halvesAcross(room, r) {
  const g = face(room, r.wall);
  const own = halfOf(room, r.wall)?.half.id;
  /** @type {{ half: number, from: number, to: number }[]} */
  const out = [];
  for (const h of halfPieces(room)) {
    if (h.half === own || h.z1 <= (r.kind === "wall" ? r.bottom : 0) + TOL) continue;
    // The half wall's outline as [along the wall, out from it], cut to the strip's depth.
    let poly = h.poly.map((p) => /** @type {V2} */ ([dot(sub(p, g.a), g.dir), dot(sub(p, g.a), g.n)]));
    for (const [lo, bound] of /** @type {[boolean, number][]} */ ([[true, 0], [false, r.depth]])) {
      /** @type {V2[]} */
      const cut = [];
      poly.forEach((p, i) => {
        const q = poly[(i + 1) % poly.length];
        const pin = lo ? p[1] >= bound : p[1] <= bound;
        const qin = lo ? q[1] >= bound : q[1] <= bound;
        if (pin) cut.push(p);
        if (pin !== qin) cut.push([p[0] + ((q[0] - p[0]) * (bound - p[1])) / (q[1] - p[1]), bound]);
      });
      poly = cut;
    }
    if (poly.length < 3 || Math.max(...poly.map((p) => p[1])) - Math.min(...poly.map((p) => p[1])) <= TOL) continue;
    const from = Math.min(...poly.map((p) => p[0]));
    const to = Math.max(...poly.map((p) => p[0]));
    if (Math.min(to, r.to) - Math.max(from, r.from) > TOL) out.push({ half: h.half, from, to });
  }
  return out;
}

/** A base or tall run trimmed so it does not cross a door or walkway on its wall: the piece the
 * run's first point (`keep`) is on. Null when nothing is left. @param {Room} room @param {Run} r @param {number} keep */
export function clearOfDoors(room, r, keep) {
  if (r.kind === "wall") return r;
  const doors = room.openings.filter((o) => o.wall === r.wall && o.kind !== "window");
  let from = r.from;
  let to = r.to;
  for (const o of doors) {
    if (o.to <= from + TOL || o.from >= to - TOL) continue;
    if (keep <= o.from) to = Math.min(to, o.from);
    else if (keep >= o.to) from = Math.max(from, o.to);
    else return null;
  }
  return to - from > TOL ? { ...r, from, to } : null;
}

/** The narrowest run worth making for uppers: a 9 in (230 mm) cabinet. */
export const MIN_RUN = 9 * IN;

/** Wall-cabinet runs over base runs on the room's walls: the same span, less the windows and
 * doors in their band and the wall and tall runs already there, each new one lettered on.
 * Half walls take none (a wall cabinet hangs on a full wall). @param {Room} room @param {Run[]} under
 * @param {{ depth: number, height: number, bottom: number }} sz @returns {Run[]} */
export function uppersOver(room, under, sz) {
  /** @type {Run[]} */
  const out = [];
  const all = [...room.runs];
  const top = sz.bottom + sz.height;
  for (const r of under) {
    if (r.kind !== "base" || typeof r.wall !== "number") continue;
    /** @type {[number, number][]} */
    const cut = [];
    for (const o of room.openings) if (o.wall === r.wall && o.sill < top - TOL && o.head > sz.bottom + TOL) cut.push([o.from - r.from, o.to - r.from]);
    for (const x of all) if (x.wall === r.wall && x.kind !== "base") cut.push([x.from - r.from, x.to - r.from]);
    for (const [a, b] of spansLeft(r.to - r.from, cut)) {
      if (b - a < MIN_RUN - TOL) continue;
      /** @type {Run} */
      const u = { id: nextRunId(all), wall: r.wall, from: r.from + a, to: r.from + b, kind: "wall", depth: sz.depth, height: sz.height, bottom: sz.bottom };
      all.push(u);
      out.push(u);
    }
  }
  return out;
}

/** How near a cabinet's front, top or end may be to its run's depth, height or end and still count as reaching it: 2 mm
 * (a 23 25/32 in box with a 23/32 in door is 23.97 in on a 24 in run). */
const FILL = 2 * MM;
/** @param {number} x @param {number} ref */
const snapTo = (x, ref) => (Math.abs(x - ref) <= FILL ? ref : x);

/** How far a countertop lies over a farmhouse sink at its ends and at its back, as drawn: for the eye, never cut from. */
const SINK_END = 2.5 * IN;
const SINK_BACK = 1.75 * IN;

/** Whether two runs are one over the other's appliance: a run made over an appliance on the other run shares its space (the
 * appliance and the cabinets above it), so it is not an overlap. @param {Room} room @param {Run} a @param {Run} b */
export function overLinked(room, a, b) {
  const on = (/** @type {Run} */ x, /** @type {Run} */ y) => x.over !== undefined && room.appliances?.some((ap) => ap.id === x.over && ap.run === y.id);
  return on(a, b) || on(b, a);
}

/** The places along a top's front edge (`s0` to `s1`, `front` out from the face) left open for farmhouse sinks. A sink on a
 * wall that is not square to the model has no exact box there, so its top is drawn whole. @param {Seg} g @param {Cab[]} cabs
 * @param {number} s0 @param {number} s1 @param {number} front @returns {{ a: number, b: number, back: number }[]} */
function sinkGaps(g, cabs, s0, s1, front) {
  if (Math.abs(g.dir[0] * g.dir[1]) > 1e-9) return [];
  return cabs
    .flatMap((c) => {
      if (!c.sink) return [];
      const [p, q] = [c.sink.min, c.sink.max].map((v) => project(g, [v[0], v[1]]));
      return [{ a: Math.min(p.s, q.s) + SINK_END, b: Math.max(p.s, q.s) - SINK_END, back: Math.min(p.d, q.d) + SINK_BACK }];
    })
    .filter((x) => x.a > s0 + TOL && x.b < s1 - TOL && x.b > x.a && x.back > TOL && x.back < front - TOL)
    .sort((m, n) => m.a - n.a);
}

/** The corners those gaps add to a front edge, walked the way `s` runs. @param {Seg} g @param {{ a: number, b: number, back: number }[]} gaps @param {number} front */
const gapCorners = (g, gaps, front) => gaps.flatMap((x) => [at(g, x.a, front), at(g, x.a, x.back), at(g, x.b, x.back), at(g, x.b, front)]);

/** What a top with sinks is built as: its outline with the gaps, and a name that says where they are, so a sink that moves is
 * noticed. Nothing for a top without one. @param {string} name @param {V2[]} shape @param {{ a: number, b: number }[]} gaps */
const opened = (name, shape, gaps) => (gaps.length ? { shape, solid: `${name} · sink at ${gaps.map((x) => Math.round(((x.a + x.b) / 2 / IN) * 8) / 8).join(", ")} in` } : {});

/** The appliances on `runs`, as wall spans: where a countertop stops at one (`stop`), and where it passes over one (`over`). @param {Room} room @param {Run[]} runs */
function applianceCuts(room, runs) {
  /** @type {[number, number][]} */
  const stop = [];
  /** @type {[number, number][]} */
  const over = [];
  for (const r of runs)
    for (const a of room.appliances ?? []) if (a.run === r.id) (a.counter === "over" ? over : stop).push(sSpan(room, r, a.at, a.at + a.width));
  return { stop, over };
}

/** A countertop's span along its wall, `s0` to `s1`, cut where it stops at an appliance: the pieces left. A span that passes over
 * an appliance it touches reaches across it (a dishwasher at the end of a run). With no appliance it is the one span.
 * @param {number} s0 @param {number} s1 @param {[number, number][]} stop @param {[number, number][]} over @returns {[number, number][]} */
export function cutTop(s0, s1, stop, over) {
  if (!stop.length && !over.length) return [[s0, s1]];
  let a = s0;
  let b = s1;
  for (const [p, q] of over) {
    if (Math.abs(q - a) <= FILL) a = Math.min(a, p);
    if (Math.abs(p - b) <= FILL) b = Math.max(b, q);
  }
  /** @type {[number, number][]} */
  const out = [];
  let from = a;
  for (const [p, q] of [...stop].sort((x, y) => x[0] - y[0])) {
    if (q <= from + TOL || p >= b - TOL) continue;
    if (p > from + TOL) out.push([from, Math.min(p, b)]);
    from = Math.max(from, q);
  }
  if (b - from > TOL) out.push([from, b]);
  return out;
}

/** The spans along their walls of the tall cabinets on `runs` (a pantry at the end of a base run): a countertop stops at each.
 * @param {Room} room @param {Run[]} runs @param {Map<string, { cab: Cab, t0: number, t1: number }[]>} byRun */
function tallCuts(room, runs, byRun) {
  /** @type {[number, number][]} */
  const out = [];
  for (const r of runs) for (const m of byRun.get(r.id) ?? []) if (kindOf(m.cab) === "tall") out.push(sSpan(room, r, m.t0, m.t1));
  return out;
}

/** The countertops: one over each base run on a room wall, and one over each half wall with base runs on it, across both
 * faces (front to front) and along all of them: a peninsula's one top. A top follows what stands on its run: from its first
 * cabinet's side to its last's, as far out as the cabinets' fronts and the overhang, on the highest cabinet's top. A run with
 * no cabinet has its drawn size (its depth and the run's height); cabinets that fill the run, or stand within 2 mm of its
 * ends, depth and height, make the same top as the run. On an invisible wall the top reaches as far past each face as that
 * face's cabinets and as far as a deep cabinet of the other face's run passes the line (`cabs`, when given).
 * A farmhouse sink leaves its top open at the front (`shape`); `poly` stays the whole top, which the area is worked out from.
 * @param {Room} room @param {Cab[]} [cabs] @returns {{ name: string, poly: V2[], z0: number, z1: number, shape?: V2[], solid?: string }[]} */
export function tops(room, cabs = []) {
  if (!room.top.on) return [];
  const { thickness: th, overhang: oh } = room.top;
  /** @type {{ name: string, poly: V2[], z0: number, z1: number, shape?: V2[], solid?: string }[]} */
  const out = [];
  const base = room.runs.filter((r) => r.kind === "base");
  const byRun = cabs.length ? membership(room, cabs).byRun : null;
  /** Where a run's top goes: along the wall (`s0` to `s1`), out to `front`, at height `z`: the drawn run, or its cabinets. @param {Run} r */
  const reach = (r) => {
    // A tall cabinet stops the top (`tallCuts`), it does not set its height; a base frame (12 in or less) under one does not either.
    const list = (byRun?.get(r.id) ?? []).filter((m) => kindOf(m.cab) !== "tall" && footprint(m.cab).z1 > 12 * IN);
    if (!list.length) return { s0: r.from, s1: r.to, front: r.depth, z: r.bottom + r.height };
    // Over the room kept at a wall to scribe (up to SCRIBE_MAX), the top runs on to the wall: the slab is scribed to it, a filler under it.
    const t0 = Math.min(...list.map((m) => m.t0));
    const t1 = Math.max(...list.map((m) => m.t1));
    const len = r.to - r.from;
    const kept = (/** @type {number} */ g) => g > FILL && g <= SCRIBE_MAX + TOL;
    const w = kept(t0) || kept(len - t1) ? wallsAt(room, r, 0, len) : null;
    const [a, b] = sSpan(room, r, w?.left && kept(t0) ? 0 : t0, w?.right && kept(len - t1) ? len : t1);
    const as = list.map((m) => alongRun(room, r, m.cab));
    return { s0: Math.max(r.from, snapTo(a, r.from)), s1: Math.min(r.to, snapTo(b, r.to)), front: snapTo(Math.max(...as.map((x) => x.front)), r.depth), z: snapTo(Math.max(...as.map((x) => x.z1)), r.bottom + r.height) };
  };
  for (const r of base) {
    if (halfOf(room, r.wall)) continue;
    const g = face(room, r.wall);
    const x = reach(r);
    const front = x.front + oh;
    const { stop, over } = applianceCuts(room, [r]);
    const tall = tallCuts(room, [r], byRun ?? new Map());
    cutTop(x.s0, x.s1, [...stop, ...tall], over).forEach(([s0, s1], k) => {
      const name = k ? `Top ${r.id} (${k + 1})` : `Top ${r.id}`;
      const poly = [at(g, s0), at(g, s1), at(g, s1, front), at(g, s0, front)];
      const gaps = sinkGaps(g, (byRun?.get(r.id) ?? []).map((m) => m.cab), s0, s1, front);
      out.push({ name, poly, z0: x.z, z1: x.z + th, ...opened(name, [...poly.slice(0, 3), ...gapCorners(g, gaps, front).reverse(), poly[3]], gaps) });
    });
  }
  const wallTops = out.slice();
  for (const h of room.halves) {
    const on = base.filter((r) => r.wall === `h${h.id}a` || r.wall === `h${h.id}b`);
    if (!on.length) continue;
    const reaches = on.map((r) => ({ r, ...reach(r) }));
    const s0 = Math.min(...reaches.map((x) => x.s0));
    const s1 = Math.max(...reaches.map((x) => x.s1));
    // A deep cabinet on the other face passes the line into this one.
    const passing = isLine(h) ? byRun : null;
    /** How far a face's cabinets reach past the line to the other side. @param {"a" | "b"} side */
    const passed = (side) => {
      let most = 0;
      for (const r of on.filter((x) => x.wall === `h${h.id}${side}`)) for (const m of passing?.get(r.id) ?? []) most = Math.max(most, -alongRun(room, r, m.cab).back);
      return most;
    };
    /** How far past a face the top reaches: its deepest run's front (or a deep cabinet from the other face) and the overhang, or flush with none. @param {"a" | "b"} side */
    const out1 = (side) => {
      const rs = reaches.filter((x) => x.r.wall === `h${h.id}${side}`);
      const reachOut = Math.max(rs.length ? Math.max(...rs.map((x) => x.front)) : 0, passing ? passed(side === "a" ? "b" : "a") : 0);
      return reachOut > 0 ? reachOut + oh : 0;
    };
    const fa = halfFace(h, "a");
    const fb = halfFace(h, "b");
    const da = out1("a");
    const db = out1("b");
    const z = Math.max(...reaches.map((x) => x.z));
    const { stop, over } = applianceCuts(room, on);
    const tall = tallCuts(room, on, byRun ?? new Map());
    cutTop(s0, s1, [...stop, ...tall], over).forEach(([p0, p1], k) => {
      const name = k ? `Top H${h.id} (${k + 1})` : `Top H${h.id}`;
      const poly = [at(fa, p0, da), at(fa, p1, da), at(fb, p1, db), at(fb, p0, db)];
      /** @param {"a" | "b"} side */
      const gapsOn = (side) => sinkGaps(side === "a" ? fa : fb, on.filter((r) => r.wall === `h${h.id}${side}`).flatMap((r) => (byRun?.get(r.id) ?? []).map((m) => m.cab)), p0, p1, side === "a" ? da : db);
      const [ga, gb] = [gapsOn("a"), gapsOn("b")];
      // Butt a square wall slab to the peninsula overhang. Only trim an end
      // covered across its full width, never a sink cutout or a larger clash.
      if (isLine(h) && oh > 0 && !ga.length && !gb.length) {
        for (const slab of wallTops) {
          if (slab.shape || Math.abs(slab.z0 - z) > TOL) continue;
          const q = slab.poly.map((p) => project(fa, p));
          if (q.some(({ s }) => s < p0 - TOL || s > p1 + TOL) || Math.abs(q[0].s - q[1].s) > TOL) continue;
          for (const i of [0, 1]) {
            const side = Math.sign(q[1 - i].d);
            const edge = side > 0 ? da : db;
            const overlap = edge - side * q[i].d;
            if (!side || edge <= oh || side * q[1 - i].d <= edge + TOL || overlap <= TOL || overlap > oh + TOL) continue;
            for (const k of [i, 3 - i]) slab.poly[k] = at(fa, q[k].s, side * edge);
          }
        }
      }
      const shape = [poly[0], ...gapCorners(fa, ga, da), poly[1], poly[2], ...gapCorners(fb, gb, db).reverse(), poly[3]];
      out.push({ name, poly, z0: z, z1: z + th, ...opened(name, shape, [...ga, ...gb]) });
    });
  }
  return out;
}

// --- The check --------------------------------------------------------------------------

/** Where free space `a` to `b` on a run is, in a few words: at its right or left end, or between
 * the two things on either side (a cabinet's label, an appliance's name, or "the corner" for another run's cabinet).
 * @param {number} a @param {number} b @param {number} length @param {{ t0: number, t1: number, label: string }[]} list @param {[number, number][]} block
 * @param {{ t0: number, t1: number, label: string }[]} [named] the run's appliances, each with the room it needs round it */
export function spaceAt(a, b, length, list, block, named = []) {
  if (b >= length - TOL) return "at its right end";
  if (a <= TOL) return "at its left end";
  /** @param {number} x @param {boolean} endsAtX */
  const beside = (x, endsAtX) => [...list, ...named].find((m) => Math.abs((endsAtX ? m.t1 : m.t0) - x) <= TOL)?.label ?? (block.some(([p, q]) => Math.abs((endsAtX ? q : p) - x) <= TOL) ? "the corner" : null);
  const l = beside(a, true);
  const r = beside(b, false);
  return l && r && !(l === "the corner" && r === "the corner") ? `between ${l} and ${r}` : "between cabinets";
}

/** The widest space at a wall said as room to scribe: a 2 in filler, as the Design tips take it (tipsends.js SCRIBE, from Barker's
 * most common filler width; the woodwork standards keep a scribe at or under 1-1/2 in). */
const SCRIBE_MAX = 2 * IN;
/** How far past an end of the space the room looks for a wall. */
const PROBE = IN / 4;

/** Whether each end of the space `a` to `b` on run `r` meets a wall or a half wall: what a cabinet standing there would be pushed into,
 * at the run's depth and heights. A cabinet, an appliance or open floor at an end is no wall. @param {Room} room @param {Run} r @param {number} a @param {number} b */
export function wallsAt(room, r, a, b) {
  const pieces = [...wallPieces(room), ...halfPieces(room)];
  const z0 = r.kind === "wall" ? r.bottom : 0;
  const box = /** @type {{ min: [number, number, number], max: [number, number, number] }} */ ({ min: [0, 0, 0], max: [PROBE, r.depth, r.height] });
  const hits = (/** @type {number} */ t) => {
    const fp = footprint({ id: 0, name: "", ...box, world: frameOnRun(room, r, box, t, z0) });
    return pieces.some((p) => Math.min(p.z1, fp.z1) - Math.max(p.z0, fp.z0) > TOL && overlaps(p.poly, fp.corners));
  };
  return { left: hits(a - PROBE), right: hits(b) };
}

/** A run's appliances, each with the room it needs round it (from the run's left end) and its name, for `spaceAt`. @param {Room} room @param {Run} r */
export const appliancesNamed = (room, r) => (room.appliances ?? []).filter((x) => x.run === r.id).map((x) => ({ t0: x.at - x.clear.left, t1: x.at + x.width + x.clear.right, label: x.name || "the appliance" }));

/** A run's span along its wall (from the wall's first point) for `t0` to `t1` from its left end. @param {Room} room @param {Run} r @param {number} t0 @param {number} t1 @returns {[number, number]} */
export const sSpan = (room, r, t0, t1) => (runEnds(room, r).forward ? [r.from + t0, r.from + t1] : [r.to - t1, r.to - t0]);

/** How deep the space is where a run on a peninsula line has `span` (from its left end) free: this
 * run's depth and the other face's run's, the line having no thickness, where that run covers the
 * place and none of its cabinets stand in it. Null on a wall or thick half wall, or when the other
 * face has no run there or a cabinet in the way. @param {Room} room @param {Run} r @param {[number, number]} span
 * @param {Map<string, { cab: Cab, t0: number, t1: number }[]>} byRun @returns {{ depth: number, run: string } | null} */
function lineDepth(room, r, span, byRun) {
  const other = backOf(r.wall);
  if (!lineOf(room, r.wall) || !other) return null;
  const [s0, s1] = sSpan(room, r, span[0], span[1]);
  const meet = (/** @type {number} */ a, /** @type {number} */ b) => Math.min(b, s1) - Math.max(a, s0);
  /** @type {Run | null} */
  let best = null;
  let most = TOL;
  for (const o of room.runs) if (o.wall === other && o.kind === r.kind && meet(o.from, o.to) > most) [best, most] = [o, meet(o.from, o.to)];
  if (!best) return null;
  const o = best;
  for (const m of byRun.get(o.id) ?? []) {
    const [a, b] = sSpan(room, o, m.t0, m.t1);
    if (meet(a, b) > TOL) return null;
  }
  return { depth: r.depth + o.depth, run: o.id };
}

// --- Cabinets against a wall with no run ----------------------------------------------------

/** Whether a cabinet hangs (an upper: wall-kind, its bottom over 12 in up). @param {Cab} c */
const hangs = (c) => kindOf(c) === "wall" && footprint(c).z0 > 12 * IN;

/** The face a cabinet's back is against: within ON_WALL of it (never in it), square to it, over some of its length; the one
 * it lies along most. @param {Room} room @param {Cab} c */
function faceOf(room, c) {
  const { corners } = footprint(c);
  /** @type {Seg | null} */
  let best = null;
  let most = 0;
  for (const g of faces(room)) {
    if (!squareTo(g, c)) continue;
    const q = corners.map((p) => project(g, p));
    const back = Math.min(...q.map((v) => v.d));
    const over = Math.min(Math.max(...q.map((v) => v.s)), g.len) - Math.max(Math.min(...q.map((v) => v.s)), 0);
    if (back >= -TOL && back <= ON_WALL && over > most) {
      most = over;
      best = g;
    }
  }
  return best;
}

/** The cabinets on no run that stand against a wall face, by face and by uppers or floor cabinets: what one run could take.
 * A wall-kind cabinet standing low (a shallow shelf unit) is left to Place. @param {Room} room @param {Cab[]} loose
 * @returns {{ wall: WallKey, up: boolean, cabs: Cab[] }[]} */
export function noRun(room, loose) {
  /** @type {Map<string, { wall: WallKey, up: boolean, cabs: Cab[] }>} */
  const groups = new Map();
  for (const c of loose) {
    const up = hangs(c);
    const g = up || kindOf(c) !== "wall" ? faceOf(room, c) : null;
    if (!g) continue;
    const key = `${g.i}|${up}`;
    groups.set(key, { wall: g.i, up, cabs: [...(groups.get(key)?.cabs ?? []), c] });
  }
  return [...groups.values()];
}

/** The one run that spans exactly these cabinets (all uppers, or all floor cabinets) on a face, from the leftmost to the
 * rightmost along it, their depth and height, its bottom their floor (uppers: their lowest bottom); or the line saying why not:
 * uppers on a half wall, past the wall's end, over a run already there, or base cabinets in a door or walkway.
 * @param {Room} room @param {WallKey} wall @param {Cab[]} cabs @returns {{ run: Run } | { error: string }} */
export function runFor(room, wall, cabs) {
  const g = face(room, wall);
  const up = cabs.every(hangs);
  if (up && halfOf(room, wall)) return { error: "Uppers hang on a full wall." };
  const fps = cabs.map(footprint);
  const ss = fps.flatMap((f) => f.corners.map((p) => project(g, p).s));
  const from = Math.min(...ss);
  const to = Math.max(...ss);
  if (from < -TOL || to > g.len + TOL) return { error: `They run past the end of wall ${wallName(wall)}.` };
  const clash = room.runs.find((r) => r.wall === wall && (up ? r.kind === "wall" : r.kind !== "wall") && from < r.to - TOL && to > r.from + TOL);
  if (clash) return { error: `Run ${clash.id} is there already: shorten it first (Change run).` };
  if (!up && room.openings.some((o) => o.wall === wall && o.kind !== "window" && o.from < to - TOL && o.to > from + TOL)) return { error: "They are in a door or walkway." };
  const bottom = up ? Math.min(...fps.map((f) => f.z0)) : 0;
  const top = Math.max(...fps.map((f) => f.z1));
  return { run: { id: nextRunId(room.runs), wall, from: Math.max(from, 0), to: Math.min(to, g.len), kind: up ? "wall" : cabs.some((c) => kindOf(c) === "tall") ? "tall" : "base", depth: Math.max(...cabs.map((c) => c.max[1] - c.min[1])), height: top - bottom, bottom } };
}

/** The runs that cabinets standing against walls with no run go on, made as the row stands: cabinets side by side are one run,
 * a tall cabinet's run is a tall run and stops where base cabinets begin (the countertop stops there too), uppers have their own,
 * and a run of its kind that the row touches is lengthened in place of a new one. A cabinet that cannot be on a run is left out
 * with its line (`left`): past the wall's end by how much, in a door or walkway by how much, or where a run of another kind
 * is. Uppers on a half wall are on no run and have no line here (the check says it for the group). `fmt` writes a length.
 * @param {Room} room @param {Cab[]} loose the cabinets on no run @param {(m: number) => string} fmt
 * @returns {{ room: Room, made: Run[], on: number[], left: { cab: number, text: string }[] }} `made`: the runs made or lengthened; `on`: the cabinets they take */
export function looseRuns(room, loose, fmt) {
  let next = room;
  /** @type {Run[]} */
  const made = [];
  /** @type {number[]} */
  const on = [];
  /** @type {{ cab: number, text: string }[]} */
  const left = [];
  for (const grp of noRun(room, loose)) {
    const g = face(room, grp.wall);
    const name = wallName(grp.wall);
    // Uppers on a half wall: no run takes them, and the check says so for the group, as it did.
    if (grp.up && halfOf(room, grp.wall)) continue;
    /** @type {{ c: Cab, s0: number, s1: number, kind: RunKind, z0: number, z1: number }[]} */
    const fit = [];
    for (const c of grp.cabs) {
      const fp = footprint(c);
      const ss = fp.corners.map((p) => project(g, p).s);
      const s0 = Math.min(...ss);
      const s1 = Math.max(...ss);
      if (s0 < -TOL || s1 > g.len + TOL) {
        left.push({ cab: c.id, text: `${bareName(c.name)} ends ${fmt(s0 < -TOL ? -s0 : s1 - g.len)} past the end of wall ${name}: make it narrower, or move the row.` });
        continue;
      }
      const door = grp.up ? undefined : room.openings.find((o) => o.wall === grp.wall && o.kind !== "window" && o.from < s1 - TOL && o.to > s0 + TOL);
      if (door) {
        left.push({ cab: c.id, text: `${bareName(c.name)} stands ${fmt(Math.min(s1, door.to) - Math.max(s0, door.from))} into the ${door.kind} on wall ${name}: move it (Place).` });
        continue;
      }
      fit.push({ c, s0, s1, kind: grp.up ? "wall" : kindOf(c) === "tall" ? "tall" : "base", z0: fp.z0, z1: fp.z1 });
    }
    fit.sort((x, y) => x.s0 - y.s0);
    for (let i = 0; i < fit.length; ) {
      let j = i + 1;
      while (j < fit.length && fit[j].kind === fit[i].kind && fit[j].s0 <= fit[j - 1].s1 + TOL) j++;
      const row = fit.slice(i, j);
      i = j;
      const kind = row[0].kind;
      const from = row[0].s0;
      const to = Math.max(...row.map((x) => x.s1));
      const shares = (/** @type {Run} */ r) => r.wall === grp.wall && (grp.up ? r.kind === "wall" : r.kind !== "wall");
      const J = next.runs.find((r) => shares(r) && r.kind === kind && from <= r.to + TOL && to >= r.from - TOL);
      const clash = next.runs.find((r) => r !== J && shares(r) && from < r.to - TOL && to > r.from + TOL);
      if (clash) {
        for (const x of row) left.push({ cab: x.c.id, text: `${bareName(x.c.name)} stands where run ${clash.id} is: shorten the run first (Change run).` });
        continue;
      }
      const bottom = grp.up ? Math.min(...row.map((x) => x.z0)) : 0;
      /** @type {Run} */
      const run = J
        ? { ...J, from: Math.min(J.from, from), to: Math.max(J.to, to) }
        : { id: nextRunId(next.runs), wall: grp.wall, from: Math.max(from, 0), to: Math.min(to, g.len), kind, depth: Math.max(...row.map((x) => x.c.max[1] - x.c.min[1])), height: Math.max(...row.map((x) => x.z1)) - bottom, bottom };
      next = withRun(next, run);
      made.push(run);
      on.push(...row.map((x) => x.c.id));
    }
  }
  return { room: next, made, on, left };
}

/** One thing the check found. `fix` names a one-click fix the panel offers: `lower` a half wall
 * to `to` high; `floor` puts cabinet `cab` on the floor (`what` "frame": on its base frame).
 * @typedef {{ tone: "error" | "warning" | "info", text: string, fix?: { kind: "pack" | "shorten" | "relabel" | "lower" | "place" | "change" | "heights" | "close" | "tops" | "floor" | "run" | "runs" | "tall" | "depth", run?: string, half?: number, to?: number, cab?: number, what?: string, wall?: WallKey, cabs?: number[] }, fill?: { run: string, a: number, b: number, where: string } }} Finding */

/** Everything that would not fit, or would not be cut as meant: cabinets past their run's ends,
 * cabinets in each other (in corners too), base and tall cabinets in front of a door or walkway,
 * cabinets over a window, labels out of date, and what is left over on each run.
 * `fmt` writes a length. `project` is what the app keeps (its `heights`, when sensible, add the checks against them).
 * `frames` are the base frames standing in the model: a base or tall cabinet off its floor (floorFor) is an error with a fix.
 * @param {Room} room @param {Cab[]} cabs @param {(m: number) => string} fmt @param {unknown} [project] @param {FrameBox[]} [frames] @returns {Finding[]} */
export function check(room, cabs, fmt, project = null, frames = []) {
  /** @type {Finding[]} */
  const out = [];
  const heights = readHeights(project);
  // Off the floor: a base or tall cabinet whose bottom is not on the floor or on its base frame. A move that
  // carried a height (or a frame left behind) shows here, not three hours later in the cut.
  for (const c of cabs) {
    if (kindOf(c) === "wall") continue;
    const moves = floorMoves(c, frames);
    if (!moves.length) continue;
    const want = floorFor(c, frames);
    const dz = want - footprint(c).z0;
    const way = dz < 0 ? "above" : "below";
    const withFrame = moves.length > 1;
    const text = withFrame ? `${c.name} and its base frame are ${fmt(Math.abs(dz))} ${way} the floor.` : want > TOL ? `${c.name} is ${fmt(Math.abs(dz))} ${way} its base frame's top.` : `${c.name} is ${fmt(Math.abs(dz))} ${way} the floor.`;
    out.push({ tone: "error", text, fix: { kind: "floor", cab: c.id, ...(want > TOL && !withFrame ? { what: "frame" } : {}) } });
  }
  const { byRun, loose } = membership(room, cabs);
  const heldAll = heldIds(room, cabs, byRun);
  // A tall cabinet on a base run (they share the floor, so it may stand there) is said once, with its fix (tallrun.js): the base
  // run's own lines below (past its end, deeper than it, not a base cabinet's top) leave that cabinet out.
  /** @type {Set<number>} */
  const tallOn = new Set();
  for (const r of room.runs)
    if (r.kind === "base")
      for (const m of byRun.get(r.id) ?? [])
        if (kindOf(m.cab) === "tall") {
          tallOn.add(m.cab.id);
          out.push({ tone: "warning", text: `${bareName(m.cab.name)} is tall and stands on base run ${r.id}.`, fix: { kind: "tall", cab: m.cab.id, what: bareName(m.cab.name) } });
        }
  for (const r of room.runs) {
    const list = byRun.get(r.id) ?? [];
    const length = r.to - r.from;
    const sum = list.reduce((s, m) => s + (m.t1 - m.t0), 0);
    const past = list.filter((m) => !tallOn.has(m.cab.id) && (m.t0 < -TOL || m.t1 > length + TOL));
    const { held, block, ...p } = packPlan(room, r, cabs, byRun, heldAll);
    if (!p.fits) {
      const taken = block.reduce((s, [a, b]) => s + (b - a), 0);
      out.push({ tone: "error", text: `Run ${r.id} is ${fmt(p.short)} short: its cabinets are ${fmt(sum)} on ${fmt(length)}${taken > TOL ? `, ${fmt(taken)} of it taken by other cabinets` : ""}. Make one narrower, or take one off.` });
    } else if (past.length) out.push({ tone: "error", text: `${past.map((m) => m.label).join(", ")} ${past.length === 1 ? "sticks" : "stick"} out past run ${r.id}'s end.`, ...(!p.moves || past.some((m) => held.has(m.cab.id)) ? {} : { fix: { kind: /** @type {const} */ ("pack"), run: r.id } }) });
    else if (list.length) {
      // What is free: the run less its cabinets and what stands in its way. Pack is offered once, on
      // the first space that is not at the right end, and only when it would move a cabinet.
      let offered = false;
      // An appliance is named, not called "the corner": "between A1 and Range".
      const named = appliancesNamed(room, r);
      for (const [a, b] of spansLeft(length, [...list.map((m) => /** @type {[number, number]} */ ([m.t0, m.t1])), ...block])) {
        const atEnd = b >= length - TOL;
        const fix = p.moves && !atEnd && !offered ? { fix: { kind: /** @type {const} */ ("pack"), run: r.id } } : {};
        if (fix.fix) offered = true;
        const room2 = lineDepth(room, r, [a, b], byRun);
        const where = spaceAt(a, b, length, list, block, named);
        // Space a cabinet could stand in is offered to be filled where it is said (fillrun.js); less is a filler's or a wider neighbour's, which the row's checks offer.
        // Never beside a cabinet that sticks out past the run's end (a tall one is not said to): what it takes of the run is not what is free.
        const fill = b - a >= MIN_RUN - TOL && !list.some((m) => m.t0 < -TOL || m.t1 > length + TOL) ? { fill: { run: r.id, a, b, where } } : {};
        // A small space at an end against a wall is the room kept to scribe (fillrun.js scribeRoom), said as that.
        const ends = a <= TOL || atEnd ? wallsAt(room, r, a, b) : null;
        if (ends && b - a <= SCRIBE_MAX + TOL && ((a <= TOL && ends.left) || (atEnd && ends.right))) {
          out.push({ tone: "info", text: `Run ${r.id}: ${fmt(b - a)} ${where}, against the wall: scribe a filler to it (select a cabinet of that row: its checks offer one).`, ...fix });
          continue;
        }
        out.push({ tone: "info", text: `Run ${r.id}: ${fmt(b - a)} left over ${where}${room2 ? `, up to ${fmt(room2.depth)} deep here, through to run ${room2.run}'s fronts` : ""}${fill.fill ? "" : " (select a cabinet of that row: its checks offer what fills the gap)"}.`, ...fix, ...fill });
      }
    }
    /** @param {typeof list[number]} m */
    const deepOf = (m) => m.cab.max[1] - m.cab.min[1];
    // A deep cabinet on a peninsula line is meant to pass the line: no warning.
    const tooDeep = list.filter((m) => deepOf(m) > r.depth + TOL && !tallOn.has(m.cab.id) && !(lineOf(room, r.wall) && alongRun(room, r, m.cab).back < -TOL));
    const deepest = Math.max(...tooDeep.map(deepOf));
    tooDeep.forEach((m, k) => out.push({ tone: "warning", text: `${m.label} is ${fmt(deepOf(m))} deep, deeper than run ${r.id} (${fmt(r.depth)}).`, ...(k === 0 ? { fix: { kind: /** @type {const} */ ("depth"), run: r.id, to: deepest } } : {}) }));
    if (r.kind !== "wall") {
      const doors = room.openings.filter((o) => o.wall === r.wall && o.kind !== "window" && o.from < r.to - TOL && o.to > r.from + TOL);
      for (const o of doors) out.push({ tone: "error", text: `Run ${r.id} crosses the ${o.kind} on wall ${wallName(r.wall)}.`, fix: { kind: "shorten", run: r.id, what: o.kind } });
    }
    // One fix cuts the run at everything in its way, so the button is on the first line only when a door has not offered it.
    halvesAcross(room, r).forEach((h, k) => out.push({ tone: "error", text: `Run ${r.id} runs through half wall H${h.half}.`, ...(k === 0 ? { fix: { kind: /** @type {const} */ ("shorten"), run: r.id, half: h.half } } : {}) }));
  }
  // Runs and openings that do not make sense: past the wall's end, or in each other.
  for (const r of room.runs) if (r.from < -TOL || r.to > face(room, r.wall).len + TOL) out.push({ tone: "error", text: `Run ${r.id} is longer than ${wallLabel(r.wall)}: shorten it.`, fix: { kind: "change", run: r.id } });
  const cross = (/** @type {{ from: number, to: number }} */ a, /** @type {{ from: number, to: number }} */ b) => a.from < b.to - TOL && b.from < a.to - TOL;
  // Base and tall runs share the floor, wall and tall runs the wall above; a base run under a wall run is as meant.
  const share = (/** @type {Run} */ a, /** @type {Run} */ b) => a.kind === b.kind || a.kind === "tall" || b.kind === "tall";
  room.runs.forEach((a, i) => {
    for (const b of room.runs.slice(i + 1)) if (a.wall === b.wall && share(a, b) && cross(a, b) && !overLinked(room, a, b)) out.push({ tone: "error", text: `Runs ${a.id} and ${b.id} overlap on wall ${wallName(a.wall)}: shorten one (Change run).` });
  });
  room.openings.forEach((a, i) => {
    for (const b of room.openings.slice(i + 1)) if (a.wall === b.wall && cross(a, b) && (a.kind !== "window" || b.kind !== "window" || (a.sill < b.head - TOL && b.sill < a.head - TOL))) out.push({ tone: "error", text: `The ${a.kind} and the ${b.kind} on wall ${wallName(a.wall)} overlap: change one.` });
  });
  // A cabinet by a run but turned round or tilted is on no run: say so, not only "not on a run".
  for (const c of loose)
    for (const r of room.runs) {
      const a = alongRun(room, r, c);
      if (a.back < -ON_WALL || a.back > ON_WALL || !bandTakes(r, a.z0) || Math.min(a.t1, r.to - r.from) - Math.max(a.t0, 0) <= TOL) continue;
      if (squareTo(face(room, r.wall), c)) continue;
      out.push({ tone: "error", text: `${c.name} is not square to run ${r.id}, or faces the wall: Place it again.`, fix: { kind: "place", cab: c.id } });
      break;
    }
  // Cabinets against a wall with no run that the runs they can go on take (looseRuns): one finding, first in the list, with the one
  // button that puts them on runs (and fits their countertops in the same step). The cabinets it does not cover keep their lines,
  // which say why.
  const runsOf = looseRuns(room, loose, fmt);
  const covered = new Set(runsOf.on);
  if (runsOf.on.length) out.unshift({ tone: "error", text: `${runsOf.on.length === 1 ? "1 cabinet stands" : `${runsOf.on.length} cabinets stand`} on no run: no countertop, not in the install plan.`, fix: { kind: "runs", cabs: [...runsOf.on].sort((a, b) => a - b) } });
  for (const grp of noRun(room, loose)) {
    const rest = grp.cabs.filter((c) => !covered.has(c.id));
    if (!rest.length) continue;
    const n = rest.length;
    const lead = `${n} ${grp.up ? (n === 1 ? "upper" : "uppers") : n === 1 ? "cabinet" : "cabinets"} on wall ${wallName(grp.wall)} ${n === 1 ? "has" : "have"} no run.`;
    for (const x of runsOf.left) if (rest.some((c) => c.id === x.cab)) out.push({ tone: "warning", text: x.text, fix: { kind: "place", cab: x.cab } });
    const why = rest.filter((c) => !runsOf.left.some((x) => x.cab === c.id));
    if (why.length) {
      const r = runFor(room, grp.wall, why);
      out.push({ tone: "info", text: "error" in r ? `${lead} ${r.error}` : lead });
    }
  }
  // Cabinets in each other.
  const fps = cabs.map((c) => ({ c, ...footprint(c) }));
  // In a wall, or above the ceiling.
  const inWall = new Set();
  for (const w of wallPieces(room))
    for (const f of fps) {
      const key = `${f.c.id}|${w.wall}`;
      if (inWall.has(key) || Math.min(f.z1, w.z1) - Math.max(f.z0, w.z0) <= TOL || !overlaps(f.corners, w.poly)) continue;
      inWall.add(key);
      out.push({ tone: "error", text: `${f.c.name} is in wall ${w.wall + 1}: move it (Place).`, fix: { kind: "place", cab: f.c.id } });
    }
  if (wallCount(room.walls) > 0) for (const f of fps) if (f.z1 > room.walls.height + TOL) out.push({ tone: "error", text: `${f.c.name} is ${fmt(f.z1 - room.walls.height)} higher than the walls (${fmt(room.walls.height)}).` });
  for (let i = 0; i < fps.length; i++)
    for (let j = i + 1; j < fps.length; j++) {
      const a = fps[i];
      const b = fps[j];
      if (Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) <= TOL) continue;
      if (overlaps(a.corners, b.corners)) out.push({ tone: "error", text: `${a.c.name} and ${b.c.name} overlap: move one (Place it).` });
    }
  // Doors, walkways and windows.
  for (const r of room.runs)
    for (const m of byRun.get(r.id) ?? []) {
      const { forward } = runEnds(room, r);
      // The cabinet's span along the wall, from the wall's first point.
      const s0 = forward ? r.from + m.t0 : r.to - m.t1;
      const s1 = forward ? r.from + m.t1 : r.to - m.t0;
      const a = alongRun(room, r, m.cab);
      for (const o of room.openings) {
        if (o.wall !== r.wall || o.to <= s0 + TOL || o.from >= s1 - TOL) continue;
        if (o.kind !== "window") {
          if (a.z0 < o.head - TOL) out.push({ tone: "error", text: `${m.label} stands in the ${o.kind} on wall ${wallName(r.wall)}.` });
        } else if (a.z1 > o.sill + TOL && a.z0 < o.head - TOL) out.push({ tone: "error", text: `${m.label} covers the window on wall ${wallName(r.wall)}.` });
        else if (r.kind === "base" && a.z1 + room.top.thickness > o.sill + TOL) out.push({ tone: "warning", text: `The countertop over ${m.label} (${fmt(a.z1 + room.top.thickness)} up with a ${fmt(room.top.thickness)} top) is above the window's sill (${fmt(o.sill)}).` });
      }
    }
  // Half walls: nothing stands in one, and one under a shared top is no higher than its cabinets.
  for (const h of halfPieces(room)) {
    const name = `half wall H${h.half}`;
    for (const f of fps) if (f.z0 < h.z1 - TOL && overlaps(f.corners, h.poly)) out.push({ tone: "error", text: `${f.c.name} stands in ${name}: move it (Place).`, fix: { kind: "place", cab: f.c.id } });
    const under = room.runs.filter((r) => r.kind === "base" && (r.wall === `h${h.half}a` || r.wall === `h${h.half}b`));
    if (!room.top.on || !under.length) continue;
    const z = Math.min(...under.map((r) => r.bottom + r.height));
    if (h.z1 > z + TOL) out.push({ tone: "warning", text: `H${h.half} is ${fmt(h.z1 - z)} higher than its base cabinets (${fmt(z)}): the top over both sides would not sit on them.`, fix: { kind: "lower", half: h.half, to: z } });
  }
  // The project's heights: runs off them (one fix), and cabinets against the bounds.
  if (heights) {
    const off = runsOff(room, heights);
    const topToo = topOff(room, heights);
    if (off.length) out.push({ tone: "info", text: `${off.length === 1 ? "Run" : "Runs"} ${off.map((r) => r.id).join(", ")}${topToo ? " and the countertop" : ""} ${off.length === 1 && !topToo ? "is" : "are"} not at the project's heights.`, fix: { kind: "heights" } });
    else if (topToo) out.push({ tone: "info", text: `The countertop is ${fmt(room.top.thickness)} thick, the project's ${fmt(heights.counterThickness)}.`, fix: { kind: "heights" } });
    for (const r of room.runs)
      for (const m of byRun.get(r.id) ?? []) {
        const a = alongRun(room, r, m.cab);
        if (r.kind !== "base" && a.z1 > heights.upperTop + TOL) out.push({ tone: "warning", text: `${m.label} is ${fmt(a.z1 - heights.upperTop)} above the project's upper top (${fmt(heights.upperTop)}, where the uppers stop).` });
        if (r.kind === "wall") {
          const ap = room.appliances?.find((x) => x.id === r.over);
          const bottom = ap ? ap.bottom + ap.height + ap.clear.above : heights.upperBottom;
          if (Math.abs(a.z0 - bottom) > TOL) out.push({ tone: "warning", text: ap ? `${m.label}'s bottom is at ${fmt(a.z0)}. Allow ${fmt(bottom)} above the floor for ${ap.name.toLowerCase()}.` : `${m.label}'s bottom is at ${fmt(a.z0)}, the project's uppers start at ${fmt(bottom)}.` });
        }
        if (r.kind === "base" && !tallOn.has(m.cab.id) && Math.abs(a.z1 - heights.cabinetTop) > TOL) out.push({ tone: "warning", text: `${m.label}'s top is at ${fmt(a.z1)}, the project's base cabinets stop at ${fmt(heights.cabinetTop)}.` });
      }
  }
  // Labels.
  const stale = [];
  for (const list of byRun.values()) for (const m of list) if (!m.cab.name.startsWith(`${m.label} · `)) stale.push(m.label);
  for (const c of loose) if (LABEL.test(c.name)) stale.push(bareName(c.name));
  if (stale.length) out.push({ tone: "warning", text: `Cabinet labels are out of date: ${stale.slice(0, 6).join(", ")}${stale.length > 6 ? ` and ${stale.length - 6} more` : ""}.`, fix: { kind: "relabel" } });
  const stray = loose.filter((c) => !covered.has(c.id));
  if (stray.length && room.runs.length) out.push({ tone: "info", text: `Not on a run: ${stray.slice(0, 6).map((c) => c.name).join(", ")}${stray.length > 6 ? ` and ${stray.length - 6} more` : ""}. Place puts one on a run.` });
  return out;
}
