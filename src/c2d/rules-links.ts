// Rules on what a live toolpath is linked to and what bit it holds: shapes on a layer that is not
// for cutting, and a bit that is not a flat end mill.
import type { C2dModel } from "./model";
import { describeLayer } from "./layers";
import { isLive, type Link } from "./link";
import type { C2dProblem } from "./problem";

const NOT_FLAT = (v: number | null) => v !== null && v !== 0;

export function linkRules(m: C2dModel, k: Link): C2dProblem[] {
  const out: C2dProblem[] = [];
  const names = new Map(m.layers.map((l) => [l.key, l.name]));
  for (const t of m.toolpaths.filter(isLive)) {
    // The existing rule already says so when the toolpath is linked to the STOCK or LABELS layer itself.
    const said = new Set(t.layers.filter((key) => ["STOCK", "LABELS"].includes(names.get(key) ?? "")));
    const hit = new Map<string, number>();
    for (const s of m.shapes) {
      if (describeLayer(s.layerName).kind !== "none" || said.has(s.layer)) continue;
      if (t.layers.includes(s.layer) || (s.id && t.shapes.includes(s.id))) hit.set(s.layerName, (hit.get(s.layerName) ?? 0) + 1);
    }
    for (const [name, n] of hit)
      out.push({ layer: describeLayer(name).short, text: `a toolpath cuts ${n} shape${n === 1 ? "" : "s"} here, and this layer is not for cutting`, fix: "Unlink the toolpath, or move the shapes to a cut layer" });
  }
  for (const c of k.cuts) {
    const t = c.toolpath;
    if (NOT_FLAT(t.toolType) || NOT_FLAT(t.toolAngle) || NOT_FLAT(t.toolCorner))
      out.push({ layer: c.info.short, text: "the bit is not a flat end mill (a V or ball bit leaves a sloped or round floor)", fix: "Pick a flat end mill" });
  }
  return out;
}
