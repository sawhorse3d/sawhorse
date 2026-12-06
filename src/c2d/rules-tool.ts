// The toolpath rules: is there one, is it the right kind, bit and Stock to Leave.
import type { C2dModel, C2dToolpath } from "./model";
import { describeLayer, type LayerInfo } from "./layers";
import { isLive, type Link } from "./link";
import type { C2dProblem } from "./problem";
import { leftForSaw } from "./rules-saw";

const KIND: Record<string, string> = { pocket_toolpath: "Pocket", drilling_toolpath: "Drilling", contour: "Contour", cutout: "Cutout" };
const mm = (n: number) => String(Number(n.toFixed(3)));

/** A hole wider than its Drilling bit by more than this is not a hole the bit drills (mm). */
const HOLE_SLACK = 0.05;
/** Is this a Drilling toolpath on a hole layer whose hole is wider than the bit? */
export const wideHole = (info: LayerInfo, t: C2dToolpath): boolean => info.kind === "hole" && t.type === "drilling_toolpath" && info.hole !== null && info.hole > t.toolDiameter + HOLE_SLACK;
/** Is this a Pocket toolpath on a joint or hole that leaves Stock to Leave, so the joint comes out small? */
export const leavesStock = (info: LayerInfo, t: C2dToolpath): boolean => t.type === "pocket_toolpath" && (info.kind === "pocket" || info.kind === "hole") && t.stockToLeave > 0.001;
/** Is this a toolpath on the outline (or a score line) that leaves Stock to Leave, so the cut is off the line? */
export const offTheLine = (info: LayerInfo, t: C2dToolpath): boolean => info.kind === "profile" && t.stockToLeave > 0.001;

export function toolRules(m: C2dModel, k: Link): C2dProblem[] {
  const out: C2dProblem[] = [];
  const add = (layer: string | null, text: string, fix: string) => out.push({ layer, text, fix });

  for (const [name, shapes] of k.byLayer) {
    if (describeLayer(name).kind === "unknown") add(name, `${shapes.length} shape${shapes.length === 1 ? "" : "s"} on a layer Sawpeoko did not name, so it cannot be checked`, "Rename the layer as in the DXF, or delete the shapes");
  }
  // Outlines with no toolpath that are all scored are left for the saw (rules-saw.ts): a warning there.
  const saw = leftForSaw(k);
  for (const [name, shapes] of k.uncovered) {
    if (describeLayer(name).kind === "unknown" || saw.has(name)) continue;
    const all = k.byLayer.get(name)?.length ?? shapes.length;
    const short = describeLayer(name).short;
    add(short, all === shapes.length ? "cut won't be made, no enabled toolpath" : `cut won't be made for ${shapes.length} of ${all} shapes, no enabled toolpath`, "Link an enabled toolpath to this layer");
  }
  const names = new Map(m.layers.map((l) => [l.key, l.name]));
  for (const t of m.toolpaths.filter(isLive))
    for (const key of t.layers) {
      const n = names.get(key);
      if (n && (n === "STOCK" || n === "LABELS")) add(n, "has a toolpath, so the sheet outline or labels get cut", "Unlink the toolpath from this layer");
    }

  for (const c of k.cuts) {
    const { info, toolpath: t } = c;
    const at = info.short;
    const type = KIND[t.type];
    if (!type) {
      add(at, `uses an unknown toolpath type (${t.type})`, "Use a Pocket, Contour or Cutout toolpath");
      continue;
    }
    if (info.kind === "profile" && t.type !== "contour" && t.type !== "cutout") add(at, `${type} toolpath does not cut along the outline`, `Use a ${at.replace(/^FLIP_/, "") === "PROFILE_THRU" ? "Cutout" : "Contour"} toolpath`);
    if (info.kind === "pocket" && t.type === "drilling_toolpath") add(at, "a Drilling toolpath plunges once, so the joint is not cut", "Use a Pocket toolpath");
    else if (info.kind === "pocket" && t.type !== "pocket_toolpath") add(at, `${type} toolpath cuts a line, not the whole joint`, "Use a Pocket toolpath");
    if (info.kind === "hole" && t.type === "drilling_toolpath" && info.hole !== null && t.toolDiameter > info.hole + HOLE_SLACK)
      add(at, `a Drilling toolpath makes a ${mm(t.toolDiameter)} mm hole, not ${mm(info.hole)} mm`, `Use a ${mm(info.hole)} mm bit, or a smaller bit with a Pocket toolpath`);
    if (offTheLine(info, t)) add(at, `Stock to Leave is ${mm(t.stockToLeave)} mm, so the cut is ${mm(t.stockToLeave)} mm off the line all round`, "Set Stock to Leave to 0");
    if (wideHole(info, t)) add(at, `a Drilling toolpath makes a ${mm(t.toolDiameter)} mm hole, not ${mm(info.hole!)} mm`, "Use a Pocket toolpath");
    else if (info.kind === "hole" && t.type !== "pocket_toolpath" && t.type !== "drilling_toolpath") add(at, `${type} toolpath cuts a line, not a hole`, "Use a Pocket toolpath");
    if (leavesStock(info, t)) add(at, `Stock to Leave is ${mm(t.stockToLeave)} mm, so the joint comes out ${mm(2 * t.stockToLeave)} mm small`, "Set Stock to Leave to 0");
    // A different bit on a pocket or hole with a Pocket toolpath is judged by the fit rules.
    const pocketed = t.type === "pocket_toolpath" && (info.kind === "pocket" || info.kind === "hole");
    if (info.bit !== null && !pocketed && Math.abs(info.bit - t.toolDiameter) > 0.02) add(at, `toolpath bit is ${mm(t.toolDiameter)} mm, the name says ${mm(info.bit)} mm`, `Pick the ${mm(info.bit)} mm bit`);
  }
  return out;
}
