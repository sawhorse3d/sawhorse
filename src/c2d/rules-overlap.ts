// Shapes drawn on top of each other on one cut layer: a copy of a shape, or (on a pocket or hole
// layer) a shape inside another. Carbide Create cuts neither copy of a doubled pocket or hole,
// leaves an island where a pocket holds another shape, and cuts a doubled outline twice.
// Only shapes that read and are closed are looked at.
import { clearance } from "./fit";
import type { Ring } from "./geometry";
import type { LayerKind } from "./layers";
import type { C2dProblem } from "./problem";

type Box = { minX: number; minY: number; maxX: number; maxY: number };
/** A closed, readable shape on a cut layer, with its bounds. */
export interface Placed { layer: string; kind: LayerKind; rings: Ring[]; b: Box }

/** Bounds this close count as the same, and nested must be inside by more than this (mm). */
const SAME = 0.05;

const twin = (a: Box, b: Box) => Math.abs(a.minX - b.minX) <= SAME && Math.abs(a.minY - b.minY) <= SAME && Math.abs(a.maxX - b.maxX) <= SAME && Math.abs(a.maxY - b.maxY) <= SAME;
const within = (a: Box, b: Box) => a.minX > b.minX + SAME && a.minY > b.minY + SAME && a.maxX < b.maxX - SAME && a.maxY < b.maxY - SAME;
const many = (n: number) => `${n} shape${n === 1 ? "" : "s"}`;

export function overlapRules(placed: Placed[]): C2dProblem[] {
  const layers = new Map<string, Placed[]>();
  for (const p of placed) if (p.kind !== "none" && p.kind !== "unknown") layers.set(p.layer, [...(layers.get(p.layer) ?? []), p]);
  const out: C2dProblem[] = [];
  for (const [layer, list] of layers) {
    const pocketed = list[0].kind === "pocket" || list[0].kind === "hole";
    let twice = 0;
    let inside = 0;
    for (let i = 0; i < list.length; i++) {
      if (list.slice(0, i).some((o) => twin(list[i].b, o.b))) twice++;
      if (pocketed && list.some((o, j) => j !== i && within(list[i].b, o.b) && clearance(o.rings, list[i].rings[0].pts[0]) > 0)) inside++;
    }
    if (twice) out.push({ layer, text: `${many(twice)} drawn twice, one on top of the other${pocketed ? ", so Carbide Create cuts neither" : ", so the outline is cut twice"}`, fix: "Delete the copy" });
    if (inside) out.push({ layer, text: `${many(inside)} inside another on this layer, so Carbide Create leaves an island there`, fix: "Move it to its own layer or delete it" });
  }
  return out;
}
