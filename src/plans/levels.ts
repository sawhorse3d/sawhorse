// What runs along an elevation's edges: the distance of every edge from the wall's left end (the
// running dimensions) and the heights up its side (floor, tops and bottoms of the cabinets, the
// wall). Metres, read from the cabinets as the wall plan has them.
import type { WallPlan } from "./walls";

const E = 1e-6;

export function wallMarks(w: Pick<WallPlan, "cabinets" | "height" | "length" | "appliances">): Pick<WallPlan, "dims" | "levels"> {
  const xs = [...w.cabinets.flatMap((c) => [c.x0, c.x1, ...c.pieces.flatMap((p) => [p.x0, p.x1])]), ...(w.appliances ?? []).flatMap((a) => [a.x0, a.x1])].sort((a, b) => a - b);
  if (xs.length && w.length - xs[xs.length - 1] > E) xs.push(w.length);
  const dims = xs.filter((x, i) => i === 0 || x - xs[i - 1] > E);
  // One label per height: what ends there (tops and bottoms, by kind of cabinet), else the floor or the wall.
  const lv = new Map<number, { top: string[]; bottom: string[]; own: string[] }>();
  const at = (z: number) => {
    const k = [...lv.keys()].find((q) => Math.abs(q - z) < E) ?? z;
    if (!lv.has(k)) lv.set(k, { top: [], bottom: [], own: [] });
    return lv.get(k)!;
  };
  at(0).own.push("Floor");
  at(w.height).own.push("Wall height");
  // An appliance's top is a level of its own (a fridge's top, under the cabinet over it).
  for (const a of w.appliances ?? []) at(a.z1).own.push(`Top of ${a.name.toLowerCase()}`);
  for (const kind of ["base", "tall", "wall"] as const) {
    const cs = w.cabinets.filter((c) => c.kind === kind);
    if (!cs.length) continue;
    if (kind === "wall") at(Math.min(...cs.map((c) => c.z0))).bottom.push(kind);
    at(Math.max(...cs.map((c) => c.z1))).top.push(kind);
  }
  const words = (a: string[]) => a.join(" and ");
  const levels = [...lv.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([z, l]) => ({ z, label: [...l.own, ...(l.bottom.length ? [`Bottom of ${words(l.bottom)} cabinets`] : []), ...(l.top.length ? [`Top of ${words(l.top)} cabinets`] : [])].join(", ") }));
  return { dims, levels };
}
