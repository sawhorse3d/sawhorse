// A cabinet is measured in its finished state: the depth with its fronts on, and the width with
// any side laminated by hand inside it. The planner's numbers (frontProud, laminateOf) in words,
// written with the plans' exact length writer so 23 31/32 is never rounded to "~ 24".
import type { Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { doorThick } from "../../plugins/cabinet-generator/cabinet.js";
import { hasDoors } from "../../plugins/cabinet-generator/sections.js";
import { frontProud, laminateOf } from "../../plugins/cabinet-generator/trim.js";
import type { Lengths } from "./units";

export interface Finish {
  /** "23 31/32 deep with the doors", or "" where the fronts stand no proud (inset, open). */
  depth: string;
  /** "width includes 0.9 laminate on the left", or "" where no side is laminated. */
  width: string;
}

/** The two phrases from a cabinet's settings. */
export function finishOf(s: Sizes, L: Lengths): Finish {
  const proud: number = frontProud(s);
  const doors = hasDoors(s) && doorThick(s) >= proud - 1e-9;
  const depth = proud > 0 ? `${L.exact(s.depth + proud)} deep with the ${doors ? "doors" : "drawer fronts"}` : "";
  const lam = laminateOf(s);
  const sides = lam.left > 0 && lam.right > 0 ? "both sides" : lam.left > 0 ? "the left" : lam.right > 0 ? "the right" : "";
  const thick = Math.max(lam.left, lam.right);
  return { depth, width: sides ? `width includes ${L.exact(thick)} laminate on ${sides}` : "" };
}
