// @ts-check
// Does the sketch's wall chain close, and do the opposite walls of a rectangular room agree?
// A person draws a room from a tape: typed lengths that do not add up leave the last wall short of
// the first corner, or two opposite walls of a "square" room a few inches apart. This says so, and
// can correct a length (the points after the wall move with it) or close the last gap. Pure.
import { chainAt, chainsOf, halfOf, ownCount, roomSide, seg, TOL, wallCount } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").V2} V2 */

/** A gap this small is the same corner: a quarter of a millimetre either way is a closed room. */
const JOINED = 0.25 * 0.001;
/** How far from square a corner may be and the room still count as a rectangle: 2 degrees. */
const SQUARE = (2 * Math.PI) / 180;

/** Whether the room's walls close: `closed` (the chain is closed or a half or invisible wall joins its two ends), `gap` how far
 * the last point is from the first (null with under 3 corners), `by` the half wall that joins the ends when none does otherwise.
 * @param {Room} room @returns {{ closed: boolean, gap: number | null, by: number | null }} */
export function closure(room) {
  const { pts, closed, more } = room.walls;
  // Walls in several pieces: there is no one last corner to measure from the first.
  if (more?.length) return { closed: false, gap: null, by: null };
  if (closed) return { closed: true, gap: 0, by: null };
  if (pts.length < 3) return { closed: false, gap: null, by: null };
  const a = pts[0];
  const b = pts[pts.length - 1];
  const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (gap <= JOINED) return { closed: true, gap, by: null };
  const near = (/** @type {V2} */ p, /** @type {V2} */ q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= 0.025;
  const h = room.halves.find((x) => (near(x.a, a) && near(x.b, b)) || (near(x.a, b) && near(x.b, a)));
  return { closed: !!h, gap, by: h ? h.id : null };
}

/** The opposite walls of a closed four-wall room whose corners are square (within 2 degrees) that differ in length by more
 * than half a millimetre: wall numbers from 1, and their lengths. Empty for any other room.
 * @param {Room} room @returns {{ a: number, b: number, la: number, lb: number }[]} */
export function disagree(room) {
  const w = room.walls;
  if (w.more?.length || !w.closed || w.pts.length !== 4) return [];
  const s = [0, 1, 2, 3].map((i) => seg(w, i));
  if (s.some((g) => g.len <= TOL)) return [];
  for (let i = 0; i < 4; i++) {
    const [p, q] = [s[i], s[(i + 1) % 4]];
    const turn = Math.atan2(p.dir[0] * q.dir[1] - p.dir[1] * q.dir[0], p.dir[0] * q.dir[0] + p.dir[1] * q.dir[1]);
    if (Math.abs(Math.abs(turn) - Math.PI / 2) > SQUARE) return [];
  }
  /** @type {{ a: number, b: number, la: number, lb: number }[]} */
  const out = [];
  for (const [i, j] of [[0, 2], [1, 3]]) if (Math.abs(s[i].len - s[j].len) > TOL) out.push({ a: i + 1, b: j + 1, la: s[i].len, lb: s[j].len });
  return out;
}

/** The room with wall `i` `len` long, its direction kept: its end point moves, and every point after it by the same
 * amount, so the other walls keep their lengths and directions (the last wall of a closed room moves its own start
 * point instead). Null when `i` is no wall or `len` is not above 0. @param {Room} room @param {number} i @param {number} len @returns {Room | null} */
export function setWallLength(room, i, len) {
  const w = room.walls;
  const n = wallCount(w);
  if (!Number.isInteger(i) || i < 0 || i >= n || !(len > TOL)) return null;
  const g = seg(w, i);
  const { chain, k: own, c } = chainAt(w, i);
  const pts = chain.pts.map((p) => /** @type {V2} */ ([p[0], p[1]]));
  const d = len - g.len;
  const move = (/** @type {number} */ k, /** @type {number} */ sign) => {
    pts[k] = [pts[k][0] + g.dir[0] * d * sign, pts[k][1] + g.dir[1] * d * sign];
  };
  if (chain.closed && own === ownCount(chain) - 1) move(own, -1);
  else for (let k = own + 1; k < pts.length; k++) move(k, 1);
  return { ...room, walls: c ? { ...w, more: w.more?.map((x, j) => (j === c - 1 ? { ...x, pts } : x)) } : { ...w, pts } };
}

/** A wall's length changed, as the panel's Length field and the Pick tool's typed length both do. A room wall keeps its
 * direction and the corners after it move (setWallLength). A half wall keeps its direction and its start, and is refused
 * when its runs reach past the new end. Refused with why, never a guess. @param {Room} room
 * @param {{ wall: number } | { half: number }} p @param {number} metres @param {(m: number) => string} fmt
 * @returns {{ room: Room, title: string } | { error: string }} */
export function lengthChange(room, p, metres, fmt) {
  if ("wall" in p) {
    const next = setWallLength(room, p.wall, metres);
    return next ? { room: next, title: `Wall ${p.wall + 1} ${fmt(metres)} long` } : { error: "That wall cannot be that length." };
  }
  const h = room.halves.find((x) => x.id === p.half);
  if (!h) return { error: "That half wall is gone." };
  const l = Math.hypot(h.b[0] - h.a[0], h.b[1] - h.a[1]) || 1;
  /** @type {V2} */
  const b = [h.a[0] + ((h.b[0] - h.a[0]) / l) * metres, h.a[1] + ((h.b[1] - h.a[1]) / l) * metres];
  const longest = Math.max(0, ...room.runs.filter((r) => halfOf(room, r.wall)?.half.id === h.id).map((r) => r.to));
  if (longest > metres + TOL) return { error: `H${h.id}'s runs reach ${fmt(longest)} along it: shorten them first.` };
  return { room: { ...room, halves: room.halves.map((x) => (x.id === h.id ? { ...x, b } : x)) }, title: `Change half wall H${h.id}` };
}

/** The room with its walls joined: the last point to the first by a wall of the gap's length. Refused (with why) when
 * the room would then be on the other side of the walls (runs and openings are on the side it is now), or there is no gap.
 * @param {Room} room @returns {{ room: Room } | { error: string }} */
export function closeGap(room) {
  const w = room.walls;
  if (w.more?.length || w.closed || w.pts.length < 3) return { error: "There is nothing to close: it takes three corners." };
  const next = { ...room, walls: { ...w, closed: true } };
  const before = roomSide(w);
  const after = roomSide(next.walls);
  if (before !== after && (room.runs.length || room.openings.length)) return { error: "Closing would put the room on the other side of the walls: click Room on the other side of the walls first." };
  return { room: next };
}

/** What a sketch says about its walls, as the panel's notes: whether they close (and by how much when not), and opposite walls
 * that disagree. Nothing for a room with under two walls or one that is raised. `close` is the one-click fix for an open chain.
 * @param {Room} room @param {(m: number) => string} fmt @returns {import("./room.js").Finding[]} */
export function sketchFindings(room, fmt) {
  if (!room.sketch || wallCount(room.walls) < 2) return [];
  /** @type {import("./room.js").Finding[]} */
  const out = [];
  const c = closure(room);
  if (room.walls.more?.length) out.push({ tone: "info", text: `The walls are ${chainsOf(room.walls).length} separate stretches. Start a wall on an open end to join them.` });
  else if (c.closed) out.push({ tone: "info", text: c.by != null ? `The walls close, with H${c.by} across the gap.` : "The walls close." });
  else out.push({ tone: "info", text: `The walls do not close: the last corner is ${fmt(c.gap ?? 0)} from the first.`, fix: { kind: "close" } });
  for (const d of disagree(room)) out.push({ tone: "warning", text: `Walls ${d.a} and ${d.b} are meant to be the same length: ${fmt(d.la)} and ${fmt(d.lb)}. Change one with Pick.` });
  return out;
}
