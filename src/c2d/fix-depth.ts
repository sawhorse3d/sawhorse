// The depth fixes: a cut on a through layer that stops short of the bottom goes through, and a cut
// on a layer with its depth in the name goes to that depth. A deliberate skin, or the first pass
// of two toolpaths, is left alone (the same tests as the depth rules).
import { depthLike, mm, reread, type Decide, type Json } from "./fix-edit";
import { CLEAR, finishedByAnother, firstPassOfNamed, intoTable, SAME } from "./rules-depth";
import { isOutlineCut, leavesSkin } from "./profile";
import { depthNum } from "./read-util";

/** A cutout's cut depth within this of the thickness is already the thickness (mm). */
const SAME_CUT = 0.01;
/** F2 / F2b. A through cut that does not clear the bottom of the sheet by 0.25 mm, or goes into the table, taken to the person's "cut through by". Not an outline held by a skin. */
export const throughDepth: Decide = (x) => {
  const t = x.m.thickness;
  const depth = x.tp.depth;
  if (t === null || t <= 0 || depth === null) return null;
  if (x.options.hold === "skin" && x.cuts.some(isOutlineCut)) return null;
  const past = x.options.through;
  const short = x.cuts.every((c) => c.info.through && depth < t + CLEAR && !leavesSkin(c, t) && !finishedByAnother(x.k, c, (d) => d >= t + CLEAR));
  const deep = x.cuts.every((c) => c.info.through && intoTable(depth, t, past));
  if (!short && !deep) return null;
  const run = (j: Json): Json => {
    if (x.tp.type !== "cutout") return { ...j, end_depth: depthLike(j.end_depth, t + past) };
    const cut = depthNum(j.cut_depth, t);
    const cutDepth = cut !== null && Math.abs(cut - t) <= SAME_CUT ? j.cut_depth : typeof j.cut_depth === "string" ? t.toFixed(3) : t;
    return { ...j, cut_depth: cutDepth, break_through: typeof j.break_through === "number" ? past : past.toFixed(3) };
  };
  const after = reread(x, run(x.json));
  return after?.depth == null ? null : { text: `Depth ${mm(depth)} mm → ${mm(after.depth)} mm, ${short ? "" : "no deeper than "}through the sheet`, run };
};

/** F3. A cut whose layer name gives the depth, and the toolpath is not at it. */
export const namedDepth: Decide = (x) => {
  const t = x.m.thickness;
  const depth = x.tp.depth;
  const named = x.cuts[0].info.depth;
  if (t === null || t <= 0 || depth === null || named === null || x.tp.type === "cutout") return null;
  const wrong = x.cuts.every((c) => c.info.depth !== null && !c.info.through && Math.abs(c.info.depth - named) <= SAME && named < t && Math.abs(depth - named) > SAME && !firstPassOfNamed(x.k, c, named));
  if (!wrong) return null;
  return { text: `Depth ${mm(depth)} mm → ${mm(named)} mm`, run: (j) => ({ ...j, end_depth: depthLike(j.end_depth, named) }) };
};
