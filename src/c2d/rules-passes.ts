// The pass rules for every cut: depth per pass, a pocket's stepover, and the feed, plunge and
// spindle speed. A bit asked to take too much, or a speed of 0, is said before the sheet is cut.
import type { Link } from "./link";
import type { C2dProblem } from "./problem";

/** A pass or stepover this much past the bit's width, or short of it, counts as equal (mm). */
export const SLACK = 0.001;
const mm = (n: number) => String(Number(n.toFixed(3)));
const SPEEDS_FIX = "Set it in the toolpath's speeds";

export function passRules(k: Link): { problems: C2dProblem[]; warnings: C2dProblem[] } {
  const problems: C2dProblem[] = [];
  const warnings: C2dProblem[] = [];
  for (const c of k.cuts) {
    const { toolpath: t, info } = c;
    const d = t.toolDiameter;
    const bad = (text: string, fix: string) => problems.push({ layer: info.short, text, fix });
    if (t.passDepth !== null && t.passDepth <= 0) bad("depth per pass is 0", "Set a depth per pass");
    else if (t.passDepth !== null && t.passDepth > d + SLACK)
      warnings.push({ layer: info.short, text: `takes ${mm(t.passDepth)} mm per pass with a ${mm(d)} mm bit, which can snap the bit or stall the router`, fix: `Set depth per pass to ${mm(d / 2)} mm or less` });
    if (t.type === "pocket_toolpath" && t.stepover !== null) {
      if (t.stepover <= 0) bad("stepover is 0", "Set a stepover");
      else if (t.stepover >= d - SLACK) bad(`stepover ${mm(t.stepover)} mm is not less than the ${mm(d)} mm bit, so strips are left on the pocket's floor`, `Set stepover to ${mm(d / 2)} mm or less`);
    }
    if (t.feed !== null && t.feed <= 0) bad("feed rate is 0", SPEEDS_FIX);
    if (t.plunge !== null && t.plunge <= 0) bad("plunge rate is 0", SPEEDS_FIX);
    if (t.rpm !== null && t.rpm <= 0) bad("spindle speed is 0", SPEEDS_FIX);
  }
  return { problems, warnings };
}
