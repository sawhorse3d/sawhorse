// @ts-check
// The wall painter: one line of clicks, each stretch of it a kind (a wall, a half wall, an invisible wall, a walkway, a
// door or a window), changed as you go without lifting the pen. What it makes is what the room already has: walls in
// pieces, half walls, and openings on walls. Stretches of wall, walkway, door and window in line are one wall with the
// openings on it, so a wall with a door in it stays one wall (one page of the build plans, one run along it). Pure.
import { segs, TOL } from "./room.js";
import { addWalls } from "./walledit.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").V2} V2 */
/** @typedef {import("./room.js").OpeningKind} OpeningKind */
/** @typedef {"wall" | "half" | "line" | "walkway" | "door" | "window"} PaintKind */
/** One stretch painted: from `a` to `b`, of `kind`. @typedef {{ a: V2, b: V2, kind: PaintKind }} Stroke */

/** The kinds, in the order the panel shows them, with their names there. */
export const PAINT_KINDS = /** @type {const} */ ([
  ["wall", "Wall"],
  ["half", "Half wall"],
  ["line", "Invisible"],
  ["walkway", "Walkway"],
  ["door", "Door"],
  ["window", "Window"],
]);

/** @param {unknown} k @returns {k is PaintKind} */
export const isPaintKind = (k) => PAINT_KINDS.some(([v]) => v === k);
/** A door, window or walkway: a hole in a wall. @param {PaintKind} k @returns {k is OpeningKind} */
export const isOpeningKind = (k) => k === "door" || k === "window" || k === "walkway";
/** A stretch that is part of a room wall (a wall, or a hole in one). @param {PaintKind} k */
const onWall = (k) => k === "wall" || isOpeningKind(k);

/** @param {V2} a @param {V2} b */
const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** @param {V2} a @param {V2} b */
const same = (a, b) => len(a, b) <= TOL;
/** Whether `s` carries straight on from `t`: starts where it ends, the same way. @param {Stroke} t @param {Stroke} s */
function inLine(t, s) {
  if (!same(t.b, s.a)) return false;
  const [lt, ls] = [len(t.a, t.b), len(s.a, s.b)];
  if (lt <= TOL || ls <= TOL) return false;
  const u = [(t.b[0] - t.a[0]) / lt, (t.b[1] - t.a[1]) / lt];
  const v = [(s.b[0] - s.a[0]) / ls, (s.b[1] - s.a[1]) / ls];
  return Math.abs(u[0] * v[1] - u[1] * v[0]) < 1e-9 && u[0] * v[0] + u[1] * v[1] > 0;
}

/** A wall made of stretches in line: its two ends, and the openings on it (from its `a`). @typedef {{ a: V2, b: V2, holes: { kind: OpeningKind, from: number, to: number }[] }} Merged */

/** Stretches of one chain merged where they carry straight on. @param {Stroke[]} chain @returns {Merged[]} */
function merge(chain) {
  /** @type {Merged[]} */
  const out = [];
  /** @type {Stroke | null} */
  let prev = null;
  for (const s of chain) {
    const cur = prev && inLine(prev, s) ? out[out.length - 1] : null;
    const m = cur ?? { a: s.a, b: s.a, holes: [] };
    if (!cur) out.push(m);
    const from = len(m.a, s.a);
    m.b = s.b;
    if (isOpeningKind(s.kind)) m.holes.push({ kind: s.kind, from, to: from + len(s.a, s.b) });
    prev = s;
  }
  return out;
}

/**
 * The room with a painted line in it. `strokes` follow on from each other. `closed`: the line came back to its first
 * corner. `half` the size of a new half wall; `sizes` a new door's, window's and walkway's sill and top. A walkway with
 * no wall in line (between two invisible walls, say) is open floor: nothing is made for it. Refused, with why, when a
 * window's top is not above its sill. `clamped`: the wall's height when a door's, window's or walkway's top was higher
 * than the wall and was set to it, else null.
 * @param {Room} room
 * @param {Stroke[]} strokes
 * @param {{ closed: boolean, half: { thickness: number, height: number }, sizes: Record<OpeningKind, { sill: number, head: number }> }} o
 * @returns {{ room: Room, walls: number, halves: number[], openings: number, clamped: number | null } | { error: string }}
 */
export function paintRoom(room, strokes, o) {
  const kept = strokes.filter((s) => len(s.a, s.b) > TOL);
  /** @type {Stroke[][]} */
  const chains = [];
  /** @type {Stroke[]} */
  const halves = [];
  for (const s of kept) {
    if (!onWall(s.kind)) {
      halves.push(s);
      continue;
    }
    const last = chains[chains.length - 1];
    const tail = last?.[last.length - 1];
    if (tail && same(tail.b, s.a) && kept[kept.indexOf(s) - 1] === tail) last.push(s);
    else chains.push([s]);
  }
  for (const k of /** @type {const} */ (["door", "window", "walkway"])) {
    if (kept.some((s) => s.kind === k) && o.sizes[k].head <= o.sizes[k].sill) return { error: `Raise the ${k}'s top, or lower its sill.` };
  }
  let r = room;
  let walls = 0;
  let openings = 0;
  /** @type {number | null} */
  let clamped = null;
  for (const chain of chains) {
    if (chain.every((s) => s.kind === "walkway")) continue;
    const ms = merge(chain);
    // Closed only when the whole line is this one chain of walls and comes back to its start.
    const shut = o.closed && chains.length === 1 && !halves.length && ms.length >= 3 && same(ms[ms.length - 1].b, ms[0].a);
    const pts = [ms[0].a, ...ms.map((m) => m.b)];
    r = addWalls(r, shut ? pts.slice(0, -1) : pts, shut);
    walls += ms.length;
    const list = segs(r.walls);
    let id = r.openings.reduce((m, x) => Math.max(m, x.id), 0);
    /** @type {import("./room.js").Opening[]} */
    const add = [];
    for (const m of ms) {
      if (!m.holes.length) continue;
      // The wall it became: the same ends, perhaps turned round to join a piece already there.
      const g = list.find((x) => typeof x.i === "number" && ((same(x.a, m.a) && same(x.b, m.b)) || (same(x.a, m.b) && same(x.b, m.a))));
      if (!g || typeof g.i !== "number") continue;
      const back = !same(g.a, m.a);
      for (const h of m.holes) {
        const [from, to] = back ? [g.len - h.to, g.len - h.from] : [h.from, h.to];
        const sill = h.kind === "window" ? o.sizes.window.sill : 0;
        const head = Math.min(o.sizes[h.kind].head, r.walls.height);
        if (head < o.sizes[h.kind].head) clamped = r.walls.height;
        add.push({ id: ++id, wall: g.i, from, to, kind: h.kind, sill, head });
      }
    }
    openings += add.length;
    r = { ...r, openings: [...r.openings, ...add] };
  }
  /** @type {number[]} */
  const made = [];
  let hid = r.halves.reduce((m, h) => Math.max(m, h.id), 0);
  const newHalves = halves.map((s) => {
    made.push(++hid);
    return { id: hid, a: s.a, b: s.b, thickness: s.kind === "line" ? 0 : o.half.thickness, height: o.half.height };
  });
  if (newHalves.length) r = { ...r, halves: [...r.halves, ...newHalves] };
  return { room: r, walls, halves: made, openings, clamped };
}
