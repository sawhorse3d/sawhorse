// Finish on the saw: the CNC does the holes, dados and notches, scores every part's exact edge
// and stops; the straight outlines are cut on a track saw or table saw. These are the rules the
// DXF writer, the job sheet, the booklet and the checks share, so none of them reads the
// setting its own way (settings: `finishSaw`, `scoreDepth`; docs/CNC-CABINETS.md).
import type { Nesting, NestSettings, StockPiece } from "../kernel/types";
import type { BlankFeatures } from "./machine";
import { notchRectangles } from "./rects";

/** 1/16 in: the score's depth in an inch document. */
export const SCORE_INCH = 0.0254 / 16;
/** 1.5 mm: the score's depth in a metric document. */
export const SCORE_METRIC = 0.0015;
/** 0.5 mm: the shallowest score (the kernel's limit too). */
export const SCORE_MIN = 0.0005;

/** The two lines under a job sheet's cut order. */
export const SAW_ORDER_NOTE = ["Stop after the score to finish on the saw.", "Lay the track's edge on the inner edge of each score line."];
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

/** What a part's notched outline takes out of its blank, as closed rectangles (u, v) in the
 * blank, one per rectangle. Empty for a part with no notch. Null when the outline has an edge
 * that runs along neither side: there is nothing to pocket, so the saw cannot finish that part
 * (its outline must be cut by the router). */
export function notchLoops(f: BlankFeatures | undefined, dx: number, dy: number): P2[][] | null {
  if (!f?.profile || f.profile.length < 3) return [];
  const rs = notchRectangles(f.profile, dx, dy);
  return rs && rs.map((r) => [[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]]);
}

/** Whether this nesting's score is within what the sheet allows. */
export function scoreTooDeep(n: Nesting, piece: StockPiece): boolean {
  return finishOn(n) && scoreDepthOf(n.settings) > scoreLimit(piece) + 1e-9;
}
