// Does each shape a Pocket toolpath must clear have room for the bit? With the bit's radius and
// Stock to Leave, Carbide Create makes no path for a shape that cannot take it. A shape that fits
// in one place but has an arm or neck narrower than the bit is cut only where the bit goes, so
// the rest is left uncut: that is checked too (see reach.ts). A search that cannot decide is a
// problem as well.
import { bitFits, fitBit } from "./fit";
import { flatten, type Ring } from "./geometry";
import type { Link } from "./link";
import type { C2dProblem } from "./problem";
import { unreached } from "./reach";

/** A bit this much off the one in the name is a different bit (mm). */
const SAME_BIT = 0.02;
const mm = (n: number) => String(Number(n.toFixed(3)));
/** A measured width: to the hundredth, as it is only found to a few thousandths. */
const wide = (n: number) => String(Number(n.toFixed(2)));
const many = (n: number) => `${n} shape${n === 1 ? "" : "s"}`;

/** The widest bit (mm across) that fits the shape, to 0.005 mm. */
function widest(rings: Ring[], upTo: number): number {
  let lo = 0;
  let hi = upTo;
  while (hi - lo > 0.005) {
    const mid = (lo + hi) / 2;
    if (bitFits(rings, mid, 0)) lo = mid;
    else hi = mid;
  }
  return lo * 2;
}

export function fitRules(k: Link): { problems: C2dProblem[]; warnings: C2dProblem[] } {
  const problems: C2dProblem[] = [];
  const warnings: C2dProblem[] = [];
  for (const c of k.cuts) {
    const tp = c.toolpath;
    if (tp.type !== "pocket_toolpath" || (c.info.kind !== "pocket" && c.info.kind !== "hole")) continue;
    const layer = c.info.short;
    const reach = tp.toolDiameter / 2 + tp.stockToLeave;
    let open = 0;
    let tight = 0;
    let unsure = 0;
    let room = Infinity;
    let cannotReach = 0;
    let left = 0;
    let narrow = Infinity;
    for (const s of c.shapes) {
      const rings = flatten(s);
      if (!rings) continue;
      if (rings.some((r) => !r.closed)) {
        open++;
        continue;
      }
      const f = fitBit(rings, reach);
      if (f === "unsure") unsure++;
      else if (f === "no") {
        tight++;
        room = Math.min(room, widest(rings, reach));
      } else {
        const u = unreached(rings, reach);
        if (u === "unsure") unsure++;
        else if (u) {
          cannotReach++;
          left = Math.max(left, u.left);
          if (u.width !== null) narrow = Math.min(narrow, u.width);
        }
      }
    }
    if (open) problems.push({ layer, text: `${many(open)} not closed, so no pocket is made`, fix: "Close the shape" });
    if (unsure) problems.push({ layer, text: `can't confirm the bit fits ${many(unsure)}`, fix: "Check this pocket's path in Carbide Create" });
    if (tight) {
      const leave = tp.stockToLeave > 0.001;
      const fix = leave && tp.toolDiameter <= room + 0.02 ? "Set Stock to Leave to 0" : `Use a bit under ${wide(room)} mm`;
      problems.push({ layer, text: `cut won't be made for ${many(tight)}: the bit needs ${mm(reach * 2)} mm and the shape is ${wide(room)} mm wide`, fix });
    }
    if (cannotReach) {
      const where = narrow < Infinity ? ` where the shape is ${wide(narrow)} mm wide` : "";
      problems.push({ layer, text: `the bit can't reach part of ${many(cannotReach)}: up to ${wide(left)} mm is left uncut${where}`, fix: "Use a smaller bit or redraw the shape" });
    }
    // A different bit that fits every shape only changes the corners (a larger one rounds them).
    if (c.info.bit !== null && Math.abs(c.info.bit - tp.toolDiameter) > SAME_BIT && !open && !unsure && !tight && !cannotReach)
      warnings.push({ layer, text: `bit is ${mm(tp.toolDiameter)} mm, the name says ${mm(c.info.bit)} mm: ${tp.toolDiameter > c.info.bit ? "corners come out rounder" : "the cut takes longer"}`, fix: "Pick the named bit if that was not on purpose" });
  }
  return { problems, warnings };
}
