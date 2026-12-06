// The sheet rules: every shape on a cut layer is on the sheet (an outside cut on PROFILE_THRU
// counts with the bit's width added), and a warning when the STOCK outline is not where the
// sheet is, which means the whole layout was moved or turned.
import { bounds, flatten } from "./geometry";
import { describeLayer } from "./layers";
import type { Link } from "./link";
import type { C2dModel, C2dShape } from "./model";
import type { C2dProblem } from "./problem";
import { overlapRules, type Placed } from "./rules-overlap";

/** A shape this far past the sheet's edge counts as on it (mm). */
const EDGE = 0.01;
/** The STOCK outline may differ from the sheet by this much (mm). */
const STOCK_SLACK = 0.5;
const mm = (n: number) => String(Number(n.toFixed(3)));
const many = (n: number) => `${n} shape${n === 1 ? "" : "s"}`;

/** How far each PROFILE_THRU shape's outside cut reaches past its outline: the bit's width. */
function margins(k: Link): Map<C2dShape, number> {
  const out = new Map<C2dShape, number>();
  for (const c of k.cuts) {
    if (c.info.short.replace(/^FLIP_/, "") !== "PROFILE_THRU" || (c.toolpath.type !== "contour" && c.toolpath.type !== "cutout")) continue;
    for (const s of c.shapes) out.set(s, Math.max(out.get(s) ?? 0, c.toolpath.toolDiameter));
  }
  return out;
}

export function shapeRules(m: C2dModel, k: Link): { problems: C2dProblem[]; warnings: C2dProblem[] } {
  const problems: C2dProblem[] = [];
  const warnings: C2dProblem[] = [];
  const sized = m.width !== null && m.height !== null && m.width > 0 && m.height > 0;
  if (!sized) problems.push({ layer: null, text: "sheet size is not set", fix: "Set the width and height in Job Setup" });
  const reach = margins(k);
  const off = new Map<string, { n: number; by: number; bit: boolean }>();
  const bad = new Map<string, number>();
  const open = new Map<string, number>();
  const placed: Placed[] = [];
  for (const s of m.shapes) {
    // STOCK, LABELS and DEFAULT are drawn, not cut: only cut layers can run off the sheet.
    const info = describeLayer(s.layerName);
    if (info.kind === "none") continue;
    const rings = flatten(s);
    if (!rings) {
      bad.set(info.short, (bad.get(info.short) ?? 0) + 1);
      continue;
    }
    const b = bounds(rings);
    // An open shape on an outline layer is not cut all the way round; pocket and hole layers say so in the fit rules.
    if (rings.some((r) => !r.closed)) {
      if (info.kind === "profile") open.set(info.short, (open.get(info.short) ?? 0) + 1);
    } else placed.push({ layer: info.short, kind: info.kind, rings, b });
    const grow = reach.get(s) ?? 0;
    const by = sized ? Math.max(grow - b.minX, grow - b.minY, b.maxX + grow - m.width!, b.maxY + grow - m.height!) : 0;
    if (by > EDGE) {
      const o = off.get(info.short);
      off.set(info.short, { n: (o?.n ?? 0) + 1, by: Math.max(by, o?.by ?? 0), bit: (o?.bit ?? false) || grow > 0 });
    }
  }
  for (const [layer, n] of bad) problems.push({ layer, text: `${many(n)} cannot be read`, fix: "Redraw or re-import the layer" });
  for (const [layer, n] of open) problems.push({ layer, text: `${many(n)} not closed, so the cut does not go all the way round`, fix: "Close the shape" });
  problems.push(...overlapRules(placed));
  for (const [layer, o] of off) problems.push({ layer, text: `${many(o.n)} off the sheet by up to ${mm(o.by)} mm${o.bit ? " once the bit's width is counted" : ""}`, fix: "Move them onto the sheet" });

  // The sheet is the biggest STOCK outline; the smaller one is the trim line.
  let stock: ReturnType<typeof bounds> | null = null;
  for (const s of m.shapes.filter((x) => x.layerName === "STOCK")) {
    const rings = flatten(s);
    const b = rings && bounds(rings);
    if (b && (!stock || (b.maxX - b.minX) * (b.maxY - b.minY) > (stock.maxX - stock.minX) * (stock.maxY - stock.minY))) stock = b;
  }
  if (stock && sized) {
    const moved = Math.max(Math.abs(stock.minX), Math.abs(stock.minY), Math.abs(stock.maxX - m.width!), Math.abs(stock.maxY - m.height!));
    if (moved > STOCK_SLACK) warnings.push({ layer: "STOCK", text: `outline moved ${mm(moved)} mm: the parts no longer sit where Sawpeoko nested them on the sheet`, fix: "Check they're on your real sheet" });
  }
  return { problems, warnings };
}
