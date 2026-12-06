// Finish on the saw: the CNC does the holes, dados and notches, scores every part's exact edge
// and stops; the straight outlines are cut on a track saw or table saw. These are the rules the
// DXF writer, the job sheet, the booklet and the checks share, so none of them reads the
// setting its own way (settings: `finishSaw`, `scoreDepth`; docs/CNC-CABINETS.md).
import type { Nesting, NestSettings, StockPiece } from "../kernel/types";
import type { BlankFeatures } from "./machine";
import { notchRectangles, type Box } from "./rects";

/** 1/16 in: the score's depth in an inch document. */
export const SCORE_INCH = 0.0254 / 16;
/** 1.5 mm: the score's depth in a metric document. */
export const SCORE_METRIC = 0.0015;
/** 0.5 mm: the shallowest score (the kernel's limit too). */
export const SCORE_MIN = 0.0005;

/** The one sentence for "Finish on the saw", under Project setup's box and as the Nesting toggle's hint. */
export const FINISH_SAW_HELP = "The CNC cuts the dados and holes and scores each outline; the saw cuts the parts out along the scores.";

/** The two lines under a job sheet's cut order. */
export const SAW_ORDER_NOTE = ["Stop after the score to finish on the saw.", "Lay the track's edge on the part side of each score line."];
/** On the profile step: it is not needed when the saw finishes the parts. */
export const SAW_OPTIONAL = "Optional: or stop here and finish on the saw.";
/** The booklet's heading for a router sheet's cut sequence in this mode. */
export const SAW_CUTS_HEADING = "Saw cuts (after the score)";

/** Whether this nesting's router sheets are finished on the saw. */
export const finishOn = (n: { settings: Pick<NestSettings, "finishSaw"> }): boolean => n.settings.finishSaw === true;

/** The score's depth in metres: the setting, else 1/16 in (1.5 mm when `metric`). */
export const scoreDepthOf = (s: Pick<NestSettings, "scoreDepth">, metric = false): number => s.scoreDepth ?? (metric ? SCORE_METRIC : SCORE_INCH);

/** The deepest a score may go on a sheet: half its thickness. */
export const scoreLimit = (p: Pick<StockPiece, "thickness">): number => p.thickness / 2;

type P2 = [number, number];

const key = (p: P2) => `${Math.round(p[0] * 1e9)},${Math.round(p[1] * 1e9)}`;

/** The outline of rectangles that touch, as one closed polygon, counter-clockwise, with the
 * vertices that lie on a straight run dropped. Several loops when the rectangles ring something. */
function outline(rs: readonly Box[]): P2[][] {
  const us = [...new Set(rs.flatMap((r) => [r.u0, r.u1]))].sort((a, b) => a - b);
  const vs = [...new Set(rs.flatMap((r) => [r.v0, r.v1]))].sort((a, b) => a - b);
  const has = (i: number, j: number) => i >= 0 && j >= 0 && i < us.length - 1 && j < vs.length - 1 && rs.some((r) => us[i] >= r.u0 && us[i + 1] <= r.u1 && vs[j] >= r.v0 && vs[j + 1] <= r.v1);
  const edges = new Map<string, [P2, P2]>();
  for (let i = 0; i < us.length - 1; i++) {
    for (let j = 0; j < vs.length - 1; j++) {
      if (!has(i, j)) continue;
      const [a, b, c, d]: P2[] = [[us[i], vs[j]], [us[i + 1], vs[j]], [us[i + 1], vs[j + 1]], [us[i], vs[j + 1]]];
      if (!has(i, j - 1)) edges.set(key(a), [a, b]);
      if (!has(i + 1, j)) edges.set(key(b), [b, c]);
      if (!has(i, j + 1)) edges.set(key(c), [c, d]);
      if (!has(i - 1, j)) edges.set(key(d), [d, a]);
    }
  }
  const out: P2[][] = [];
  while (edges.size) {
    const [k0, first] = edges.entries().next().value as [string, [P2, P2]];
    const loop: P2[] = [first[0]];
    let at = first[1];
    edges.delete(k0);
    while (key(at) !== key(first[0])) {
      const e = edges.get(key(at));
      if (!e) break;
      loop.push(at);
      edges.delete(key(at));
      at = e[1];
    }
    // Drop a vertex on a straight run.
    out.push(loop.filter((p, i) => {
      const q = loop[(i + loop.length - 1) % loop.length];
      const r = loop[(i + 1) % loop.length];
      return (p[0] - q[0]) * (r[1] - p[1]) - (p[1] - q[1]) * (r[0] - p[0]) !== 0;
    }));
  }
  return out;
}

/** Whether two rectangles overlap or share a stretch of edge. */
const touch = (a: Box, b: Box) => Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0) >= -1e-9 && Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0) >= -1e-9 && (Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0) > 1e-9 || Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0) > 1e-9);

/** What a part's notched outline takes out of its blank, as closed loops (u, v) in the blank: a
 * rectangle for each notch, and one polygon (the outline) for a notch made of rectangles that
 * touch (a stepped one), so a bit pockets it in one go and leaves no fillet at the step. Empty
 * for a part with no notch. Null when the outline has an edge that runs along neither side:
 * there is nothing to pocket, so the saw cannot finish that part (the router cuts its outline). */
export function notchLoops(f: BlankFeatures | undefined, dx: number, dy: number): P2[][] | null {
  if (!f?.profile || f.profile.length < 3) return [];
  const rs = notchRectangles(f.profile, dx, dy);
  if (!rs) return null;
  // Group the rectangles that touch.
  const group = rs.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  rs.forEach((a, i) => rs.forEach((b, j) => j > i && touch(a, b) && (group[find(j)] = find(i))));
  const out: P2[][] = [];
  for (const g of new Set(rs.map((_, i) => find(i)))) {
    const part = rs.filter((_, i) => find(i) === g);
    if (part.length === 1) out.push([[part[0].u0, part[0].v0], [part[0].u1, part[0].v0], [part[0].u1, part[0].v1], [part[0].u0, part[0].v1]]);
    else out.push(...outline(part));
  }
  return out;
}

/** Whether this nesting's score is within what the sheet allows. */
export function scoreTooDeep(n: Nesting, piece: StockPiece): boolean {
  return finishOn(n) && scoreDepthOf(n.settings) > scoreLimit(piece) + 1e-9;
}
