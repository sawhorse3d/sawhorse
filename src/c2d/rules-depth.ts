// The depth rules, the sheet thickness, and the order of the toolpaths. Depths are mm down from
// the top of the sheet; a through cut must pass the bottom by 0.25 mm or more. A shallower first
// pass is not a wrong depth when a second toolpath takes the same shapes the rest of the way.
import type { C2dModel } from "./model";
import { isLive, type Cut, type Link } from "./link";
import type { C2dProblem } from "./problem";
import { DEFAULT_OPTIONS, type CheckOptions } from "./options";
import { isOutlineCut, isProfileLayer, leavesSkin } from "./profile";

/** A through cut at least this far below the bottom leaves no skin (mm). */
export const CLEAR = 0.25;
/** Depth in the name versus in the toolpath (mm). */
export const SAME = 0.02;
/** A second pass may start this far below where the first one stops (mm). */
const MEET = 0.02;
/** A through cut deeper than the allowed overcut plus this goes into the table (mm). */
const TOO_DEEP = 2;
const mm = (n: number) => String(Number(n.toFixed(3)));
/** Is a through cut at `depth` past the bottom of a `t` mm sheet and the allowed overcut, into the table? */
export const intoTable = (depth: number, t: number, through: number): boolean => depth > t + through + TOO_DEEP + 0.0005;

/** Is this a first, shallower pass: does another enabled toolpath take the same shapes on from
 * where it stops, down to a depth that `reaches`? */
export function finishedByAnother(k: Link, c: Cut, reaches: (depth: number) => boolean): boolean {
  const stop = c.toolpath.depth;
  if (stop === null) return false;
  return k.cuts.some((o) => {
    const t = o.toolpath;
    if (t.id === c.toolpath.id || o.layerName !== c.layerName || !c.shapes.every((s) => o.shapes.includes(s))) return false;
    return t.depth !== null && reaches(t.depth) && t.startDepth !== null && t.startDepth <= stop + MEET;
  });
}

/** Is this cut a first pass to the named depth: shallower than it, and another toolpath takes it on to the name? */
export function firstPassOfNamed(k: Link, c: Cut, named: number): boolean {
  const stop = c.toolpath.depth;
  return stop !== null && stop < named - SAME && finishedByAnother(k, c, (d) => Math.abs(d - named) <= SAME);
}

export function depthRules(m: C2dModel, k: Link, options: CheckOptions = DEFAULT_OPTIONS): { problems: C2dProblem[]; warnings: C2dProblem[] } {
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
      const fix = `Cut ${mm(t + options.through)} mm deep`;
      if (intoTable(tp.depth, t, options.through)) add(`depth ${mm(tp.depth)} mm goes ${mm(tp.depth - t)} mm past the bottom of the ${mm(t)} mm sheet, into the table`, fix);
      if (tp.depth < t + CLEAR && finishedByAnother(k, c, (d) => d >= t + CLEAR)) continue;
      if (options.hold === "skin" && isOutlineCut(c)) {
        // Held by a skin: the outline must leave one, and the depth rules below are for cuts that go through.
        if (!leavesSkin(c, t)) add("cuts through the sheet, but you hold the parts with a skin", "Give the Cutout toolpath a negative Breakthrough");
        continue;
      }
      if (leavesSkin(c, t)) warn(`leaves a ${mm(t - tp.depth)} mm skin under the parts, so they stay in the sheet until you cut it`, "Check the skin on an offcut first");
      else if (tp.depth < t - 0.001) add(`depth ${mm(tp.depth)} mm is less than the ${mm(t)} mm sheet, so parts won't cut free`, fix);
      else if (tp.depth < t + CLEAR) add(`depth ${mm(tp.depth)} mm only reaches the bottom, so parts may not cut free and a thin skin tears the edge`, fix);
    } else if (info.depth !== null) {
      const named = info.depth;
      if (Math.abs(tp.depth - info.depth) > SAME && !firstPassOfNamed(k, c, named)) add(`depth is ${mm(tp.depth)} mm, the name says ${mm(info.depth)} mm`, `Set depth to ${mm(info.depth)} mm`);
      if (t !== null && t > 0 && info.depth >= t) add(`the name's ${mm(info.depth)} mm is not less than the ${mm(t)} mm sheet`, "Check the sheet thickness");
      else if (t !== null && t > 0 && tp.depth >= t) add(`depth ${mm(tp.depth)} mm goes through the ${mm(t)} mm sheet`, `Set depth to ${mm(info.depth)} mm`);
    }
  }

  const live = m.toolpaths.filter(isLive);
  const last = live[live.length - 1];
  const profile = k.cuts.filter((c) => isProfileLayer(c.info.short));
  if (last && profile.length && !profile.some((c) => c.toolpath.id === last.id))
    warnings.push({ layer: "PROFILE_THRU", text: "is not the last toolpath, so parts can move before the rest is cut", fix: "Drag it to the end of the list" });
  return { problems, warnings };
}
