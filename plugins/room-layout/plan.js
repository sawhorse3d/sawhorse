// @ts-check
// The plan: the room from above as shapes to draw (pixels, y down), for the panel's picture. Walls solid, windows
// thin, half walls dotted, invisible walls dashed, runs filled and lettered, every wall and half wall with its length,
// and a red dashed line where the walls do not close. Pure: main.js draws the shapes on a canvas.
import { chainsOf, runRect, seg, spansLeft, TOL, wallCount } from "./room.js";
import { closure } from "./closure.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").V2} V2 */
/** @typedef {"wall" | "window" | "half" | "invisible" | "gap"} LineStyle */
/** @typedef {{ pts: V2[], kind: "base" | "wall" | "tall" }} Fill */
/** @typedef {{ x: number, y: number, text: string, size: number, bold?: boolean }} Text */

/** The picture: `width` by `height` pixels; its lines, run fills and texts.
 * @typedef {{ width: number, height: number, lines: { a: V2, b: V2, style: LineStyle }[], fills: Fill[], texts: Text[] }} Plan */

/** @param {Room} room @param {number} width @param {number} maxHeight @param {(m: number) => string} fmt @returns {Plan | null} */
export function planPicture(room, width, maxHeight, fmt) {
  const w = room.walls;
  if (!wallCount(w) && !room.halves.length) return null;
  /** @type {Fill[]} */
  const fills = [...room.runs].sort((p, q) => "wall tall base".indexOf(p.kind) - "wall tall base".indexOf(q.kind)).map((r) => ({ pts: runRect(room, r), kind: r.kind }));
  const all = [...chainsOf(w).flatMap((c) => c.pts), ...room.halves.flatMap((h) => [h.a, h.b]), ...fills.flatMap((f) => f.pts)];
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const pad = 40;
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((width - 2 * pad) / Math.max(x1 - x0, 1e-6), (maxHeight - 2 * pad) / Math.max(y1 - y0, 1e-6));
  const height = Math.round((y1 - y0) * scale + 2 * pad);
  const offX = (width - (x1 - x0) * scale) / 2;
  const X = (/** @type {V2} */ p) => /** @type {V2} */ ([offX + (p[0] - x0) * scale, pad + (y1 - p[1]) * scale]);
  /** @type {Plan["lines"]} */
  const lines = [];
  /** @type {Text[]} */
  const texts = [];
  /** @param {V2} a @param {V2} b @param {V2} out unit vector pointing away from the room @param {string} text */
  const label = (a, b, out, text) => {
    const m = X([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    texts.push({ x: m[0] + out[0] * 20, y: m[1] - out[1] * 12 + 3, text, size: 10 });
  };
  for (let i = 0; i < wallCount(w); i++) {
    const g = seg(w, i);
    const holes = room.openings.filter((o) => o.wall === i && o.kind !== "window").map((o) => /** @type {[number, number]} */ ([o.from, o.to]));
    for (const [a, b] of spansLeft(g.len, holes)) lines.push({ a: X([g.a[0] + g.dir[0] * a, g.a[1] + g.dir[1] * a]), b: X([g.a[0] + g.dir[0] * b, g.a[1] + g.dir[1] * b]), style: "wall" });
    for (const o of room.openings) if (o.wall === i && o.kind === "window") lines.push({ a: X([g.a[0] + g.dir[0] * o.from, g.a[1] + g.dir[1] * o.from]), b: X([g.a[0] + g.dir[0] * o.to, g.a[1] + g.dir[1] * o.to]), style: "window" });
    label(g.a, g.b, [-g.n[0], -g.n[1]], `${i + 1}: ${fmt(g.len)}`);
  }
  for (const h of room.halves) {
    lines.push({ a: X(h.a), b: X(h.b), style: h.thickness <= TOL ? "invisible" : "half" });
    const d = [h.b[0] - h.a[0], h.b[1] - h.a[1]];
    const l = Math.hypot(d[0], d[1]) || 1;
    // The label goes to the right of the line, walking from a to b.
    label(h.a, h.b, [d[1] / l, -d[0] / l], `H${h.id}: ${fmt(l)}`);
  }
  const c = closure(room);
  if (!c.closed && c.gap != null) lines.push({ a: X(w.pts[w.pts.length - 1]), b: X(w.pts[0]), style: "gap" });
  for (const r of room.runs) {
    if (r.kind === "wall") continue;
    const rect = runRect(room, r);
    const mid = X([(rect[0][0] + rect[2][0]) / 2, (rect[0][1] + rect[2][1]) / 2]);
    texts.push({ x: mid[0], y: mid[1] + 3, text: `${r.id} ${fmt(r.to - r.from)}`, size: 9, bold: true });
  }
  return { width, height, lines, fills: fills.map((f) => ({ ...f, pts: f.pts.map(X) })), texts };
}
