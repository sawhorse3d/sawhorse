// What the file cuts, one row per (layer, enabled toolpath), in plain words for the result panel.
import type { C2dModel } from "./model";
import type { Link } from "./link";
import { describeLayer } from "./layers";
import type { C2dCutRow, C2dProblem } from "./problem";

const KIND: Record<string, string> = { pocket_toolpath: "Pocket", drilling_toolpath: "Drilling", contour: "Contour", cutout: "Cutout" };
const mm = (n: number) => String(Number(n.toFixed(3)));

/** A layer name in plain words: "POCKET_7.94MM" is "Dados and grooves, 7.94 mm deep". */
export function plainLayer(name: string): string {
  const { short, kind, depth, hole } = describeLayer(name);
  if (short === "STOCK") return "Sheet outline";
  if (short === "LABELS") return "Labels";
  const flip = short.startsWith("FLIP_");
  const base = flip ? short.slice(5) : short;
  const deep = depth === null ? "through" : `${mm(depth)} mm deep`;
  let words: string | null = null;
  if (base === "PROFILE_THRU") words = "Part outlines, cut through";
  else if (base === "CUTOUT_THRU") words = "Openings, cut through";
  else if (base === "NOTCH_THRU") words = "Notches, cut through";
  else if (kind === "profile" && depth !== null) words = `Score lines, ${deep}`;
  else if (kind === "pocket" && depth !== null) words = `Dados and grooves, ${deep}`;
  else if (kind === "hole" && hole !== null) words = `${mm(hole)} mm holes, ${deep}`;
  return words === null ? name : flip ? `${words} (other face)` : words;
}

/** The rows, with each layer's state from the problems and warnings that name it. */
export function cutRows(m: C2dModel, k: Link, problems: C2dProblem[], warnings: C2dProblem[]): C2dCutRow[] {
  const state = (layer: string): C2dCutRow["state"] => (problems.some((p) => p.layer === layer) ? "problem" : warnings.some((p) => p.layer === layer) ? "warning" : "ok");
  const row = (layerName: string, shapes: number, toolpath: string | null, bit: number | null, depth: number | null): C2dCutRow => {
    const layer = describeLayer(layerName).short;
    return { layer, what: plainLayer(layerName), shapes, toolpath, bit, depth, state: state(layer) };
  };
  const rows = k.cuts.map((c) => ({ at: c.layerName, row: row(c.layerName, c.shapes.length, KIND[c.toolpath.type] ?? c.toolpath.type, c.toolpath.toolDiameter, c.toolpath.depth) }));
  for (const [name, shapes] of k.uncovered) rows.push({ at: name, row: row(name, shapes.length, null, null, null) });
  // Sorting is stable: a layer's toolpaths keep their order and its uncovered shapes come last.
  const rank = (name: string) => {
    const i = m.layers.findIndex((l) => l.name === name);
    return i < 0 ? m.layers.length : i;
  };
  return rows.sort((a, b) => rank(a.at) - rank(b.at)).map((r) => r.row);
}
