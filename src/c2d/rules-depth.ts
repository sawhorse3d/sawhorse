// The depth rules, the sheet thickness, and the order of the toolpaths. Depths are mm down from
// the top of the sheet; a through cut must pass the bottom by 0.25 mm or more. A shallower first
// pass is not a wrong depth when a second toolpath takes the same shapes the rest of the way.
import type { C2dModel } from "./model";
import type { Cut, Link } from "./link";
import type { C2dProblem } from "./problem";
import { isProfileLayer, leavesSkin } from "./profile";

/** A through cut at least this far below the bottom leaves no skin (mm). */
const CLEAR = 0.25;
/** Depth in the name versus in the toolpath (mm). */
const SAME = 0.02;
/** A second pass may start this far below where the first one stops (mm). */
const MEET = 0.02;
const mm = (n: number) => String(Number(n.toFixed(3)));

/** Is this a first, shallower pass: does another enabled toolpath take the same shapes on from
 * where it stops, down to a depth that `reaches`? */
function finishedByAnother(k: Link, c: Cut, reaches: (depth: number) => boolean): boolean {
  const stop = c.toolpath.depth;
  if (stop === null) return false;
  return k.cuts.some((o) => {
    const t = o.toolpath;
    if (t.id === c.toolpath.id || o.layerName !== c.layerName || !c.shapes.every((s) => o.shapes.includes(s))) return false;
    return t.depth !== null && reaches(t.depth) && t.startDepth !== null && t.startDepth <= stop + MEET;
  });
}

export function depthRules(m: C2dModel, k: Link): { problems: C2dProblem[]; warnings: C2dProblem[] } {
  const problems: C2dProblem[] = [];
  const warnings: C2dProblem[] = [];
  const t = m.thickness;
  if (t === null || t <= 0) problems.push({ layer: null, text: "sheet thickness is not set", fix: "Set the thickness in Job Setup" });

  for (const c of k.cuts) {
    const { info, toolpath: tp } = c;
    const add = (text: string, fix: string) => problems.push({ layer: info.short, text, fix });
    const warn = (text: string, fix: string) => warnings.push({ layer: info.short, text, fix });
    if (tp.depth === null) {
      add("the toolpath has no depth", "Set its depth");
      continue;
    }
    if (info.through) {
      if (t === null || t <= 0) continue;
      const fix = `Cut ${mm(t + 0.5)} mm deep`;
      if (tp.depth < t + CLEAR && finishedByAnother(k, c, (d) => d >= t + CLEAR)) continue;
      if (leavesSkin(c, t)) warn(`leaves a ${mm(t - tp.depth)} mm skin under the parts, so they stay in the sheet until you cut it`, "Check the skin on an offcut first");
      else if (tp.depth < t - 0.001) add(`depth ${mm(tp.depth)} mm is less than the ${mm(t)} mm sheet, so parts won't cut free`, fix);
      else if (tp.depth < t + CLEAR) add(`depth ${mm(tp.depth)} mm only reaches the bottom, so parts may not cut free and a thin skin tears the edge`, fix);
    } else if (info.depth !== null) {
      const named = info.depth;
      const firstPass = tp.depth < named - SAME && finishedByAnother(k, c, (d) => Math.abs(d - named) <= SAME);
      if (Math.abs(tp.depth - info.depth) > SAME && !firstPass) add(`depth is ${mm(tp.depth)} mm, the name says ${mm(info.depth)} mm`, `Set depth to ${mm(info.depth)} mm`);
      if (t !== null && t > 0 && info.depth >= t) add(`the name's ${mm(info.depth)} mm is not less than the ${mm(t)} mm sheet`, "Check the sheet thickness");
      else if (t !== null && t > 0 && tp.depth >= t) add(`depth ${mm(tp.depth)} mm goes through the ${mm(t)} mm sheet`, `Set depth to ${mm(info.depth)} mm`);
    }
  }

  const live = m.toolpaths.filter((x) => x.enabled);
  const last = live[live.length - 1];
  const profile = k.cuts.filter((c) => isProfileLayer(c.info.short));
  if (last && profile.length && !profile.some((c) => c.toolpath.id === last.id))
    warnings.push({ layer: "PROFILE_THRU", text: "is not the last toolpath, so parts can move before the rest is cut", fix: "Drag it to the end of the list" });
  return { problems, warnings };
}
