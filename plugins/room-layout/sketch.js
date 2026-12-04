// @ts-check
// The sketch: a room whose walls are not raised yet. Nothing solid is built for walls or half
// walls, only flat marks on the floor in three styles, readable from the top view:
//   wall           solid line (a strip, broken at a door or walkway)
//   half wall      dotted line
//   invisible wall dashed line
// The Room stays the same one, with `sketch: true` kept in it, so runs, openings and the check
// work as they do for a raised room. Pure: no app calls.
import { at, halfFace, isLine, MARK, outsidePts, seg, spansLeft, TOL, wallCount } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").V2} V2 */
/** @typedef {"wall" | "half" | "invisible"} Style */

/** How wide a sketch line is: 1 1/2 in (38 mm). */
export const LINE = 0.038;
/** The most marks one dotted or dashed line is made of: a longer line gets longer dashes. */
const MOST = 400;

/** The spans along a line `len` long that are drawn: marks `dash` long with `gap` between, from
 * its start; the last is cut at the end. @param {number} len @param {number} dash @param {number} gap @returns {[number, number][]} */
export function dashes(len, dash, gap) {
  const k = Math.max(1, len / (dash + gap) / MOST);
  const d = dash * k;
  const g = gap * k;
  /** @type {[number, number][]} */
  const out = [];
  for (let s = 0; s < len - TOL; s += d + g) out.push([s, Math.min(s + d, len)]);
  return out;
}

/** The marks for a sketch, each a floor polygon of height MARK: room walls solid (the inside
 * face outward, mitred at corners, left out across a door or walkway), half walls dotted and
 * invisible walls dashed along their centre line. @param {Room} room
 * @returns {{ name: string, style: Style, poly: V2[], z0: number, z1: number }[]} */
export function sketchMarks(room) {
  const w = { ...room.walls, thickness: LINE };
  const outside = outsidePts(w);
  const k = w.pts.length;
  /** @type {{ name: string, style: Style, poly: V2[], z0: number, z1: number }[]} */
  const out = [];
  for (let i = 0; i < wallCount(w); i++) {
    const g = seg(w, i);
    const o0 = outside[i];
    const o1 = outside[(i + 1) % k];
    const holes = room.openings.filter((o) => o.wall === i && o.kind !== "window").map((o) => /** @type {[number, number]} */ ([o.from, o.to]));
    for (const [a, b] of spansLeft(g.len, holes))
      out.push({ name: `Sketch wall ${i + 1}`, style: "wall", poly: [at(g, a), at(g, b), b >= g.len - TOL ? o1 : at(g, b, -LINE), a <= TOL ? o0 : at(g, a, -LINE)], z0: 0, z1: MARK });
  }
  for (const h of room.halves) {
    const line = isLine(h);
    const f = halfFace(h, "a");
    // The centre line: the "a" face is half the thickness to its left.
    const c = { ...f, a: at(f, 0, -h.thickness / 2) };
    for (const [a, b] of line ? dashes(f.len, 4 * LINE, 2 * LINE) : dashes(f.len, LINE, LINE)) {
      const p = at(c, a, LINE / 2);
      const q = at(c, b, LINE / 2);
      const p2 = at(c, a, -LINE / 2);
      const q2 = at(c, b, -LINE / 2);
      out.push({ name: line ? `Invisible wall H${h.id}` : `Sketch half wall H${h.id}`, style: line ? "invisible" : "half", poly: [p, q, q2, p2], z0: 0, z1: MARK });
    }
  }
  return out;
}
