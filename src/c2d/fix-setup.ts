// The setup fixes whose right value is fixed by the problem itself: Stock to Leave 0, Start Depth 0,
// the outside cut side, no Inside/Outside flip, and a stepover half the bit. An opening's side is
// not fixed here: Carbide's value for "inside" is not known.
import { depthLike, mm, type Decide } from "./fix-edit";
import { isProfileLayer, isScore } from "./profile";
import { SLACK } from "./rules-passes";
import { hasRoughingPass, OUTSIDE_RIGHT, ZERO } from "./rules-setup";
import { leavesStock, offTheLine } from "./rules-tool";

/** F1. A pocket or hole pocket that leaves Stock to Leave. */
export const stockToLeave: Decide = (x) => {
  if (!x.cuts.every((c) => leavesStock(c.info, x.tp))) return null;
  return { text: `Stock to Leave ${mm(x.tp.stockToLeave)} mm → 0`, run: (j) => ({ ...j, stock_to_leave: 0 }) };
};

/** F1b. An outline or score toolpath that leaves Stock to Leave, so the cut is off the line. */
export const profileStock: Decide = (x) => {
  // Not a cutout: its stock_to_leave is its own setting (fix.test.ts pins that it is left alone).
  if (x.tp.type === "cutout" || !x.cuts.every((c) => offTheLine(c.info, x.tp))) return null;
  return { text: `Stock to Leave ${mm(x.tp.stockToLeave)} mm → 0`, run: (j) => ({ ...j, stock_to_leave: 0 }) };
};

/** F5. A start depth with no roughing pass above it, so the top is never cut. */
export const startDepth: Decide = (x) => {
  const { startDepth: s, depth: d } = x.tp;
  if (s === null || s <= ZERO || (d !== null && d <= ZERO)) return null;
  if (!x.cuts.every((c) => !hasRoughingPass(x.k, c, s))) return null;
  return { text: `Start Depth ${mm(s)} mm → 0`, run: (j) => ({ ...j, start_depth: depthLike(j.start_depth, 0) }) };
};

/** F6a. A contour on the outline or a score line that is not Outside / Right. */
export const offsetSide: Decide = (x) => {
  if (x.tp.type !== "contour" || x.tp.offsetDir === OUTSIDE_RIGHT) return null;
  if (!x.cuts.every((c) => isProfileLayer(c.info.short) || isScore(c.info))) return null;
  return { text: "Offset Direction → Outside / Right", run: (j) => ({ ...j, ofset_dir: OUTSIDE_RIGHT }) };
};

/** F6b. A cutout on the outline whose Inside/Outside is flipped. */
export const flipSide: Decide = (x) => {
  if (x.tp.type !== "cutout" || !x.tp.flipped || !x.cuts.every((c) => isProfileLayer(c.info.short))) return null;
  return { text: "Inside/Outside flip → off", run: (j) => ({ ...j, flip_inside_outside: false }) };
};

/** F7. A pocket whose stepover is 0 or as wide as the bit. */
export const stepover: Decide = (x) => {
  const { stepover: s, toolDiameter: d, type } = x.tp;
  if (type !== "pocket_toolpath" || s === null || (s > 0 && s < d - SLACK)) return null;
  return { text: `Stepover ${mm(s)} mm → ${mm(d / 2)} mm`, run: (j) => ({ ...j, stepover: d / 2 }) };
};
