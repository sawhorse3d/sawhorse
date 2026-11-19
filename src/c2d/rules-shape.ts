// The shape rules: every shape on a cut layer is on the sheet, and every shape a Pocket toolpath must clear is
// wide enough for its bit. Not checked: a shape that fits in one place but has a part narrower
// than the bit (Carbide Create leaves that part uncut and this does not say so).
import { bitFits } from "./fit";
import { bounds, flatten, type Ring } from "./geometry";
import { describeLayer } from "./layers";
import type { Link } from "./link";
import type { C2dModel } from "./model";
import type { C2dProblem } from "./problem";

/** A shape this far past the sheet's edge counts as on it (mm). */
const EDGE = 0.01;
const mm = (n: number) => String(Number(n.toFixed(3)));
/** A measured width: to the hundredth, as it is only found to a few thousandths. */
const wide = (n: number) => String(Number(n.toFixed(2)));

/** The widest bit (mm across) that fits the shape, to 0.005 mm. */
function widest(rings: Ring[], upTo: number): number {
  let lo = 0;
  let hi = upTo;
  while (hi - lo > 0.005) {
    const mid = (lo + hi) / 2;
    if (bitFits(rings, mid, 0, false)) lo = mid;
    else hi = mid;
  }
  return lo * 2;
}

export function shapeRules(m: C2dModel, k: Link): C2dProblem[] {
  const out: C2dProblem[] = [];
  const sized = m.width !== null && m.height !== null && m.width > 0 && m.height > 0;
  if (!sized) out.push({ layer: null, text: "sheet size is not set", fix: "Set the width and height in Job Setup" });
  const off = new Map<string, { n: number; by: number }>();
  const bad = new Map<string, number>();
  for (const s of m.shapes) {
    // STOCK, LABELS and DEFAULT are drawn, not cut: the files show the STOCK outline moved off the
    // sheet (a shifted or rotated layout) with every part still on it, so only cut layers count.
    const info = describeLayer(s.layerName);
    if (info.kind === "none") continue;
    const rings = flatten(s);
    if (!rings) {
      bad.set(info.short, (bad.get(info.short) ?? 0) + 1);
      continue;
    }
    const b = bounds(rings);
    const by = sized ? Math.max(-b.minX, -b.minY, b.maxX - m.width!, b.maxY - m.height!) : 0;
    if (by > EDGE) off.set(info.short, { n: (off.get(info.short)?.n ?? 0) + 1, by: Math.max(by, off.get(info.short)?.by ?? 0) });
  }
  const many = (n: number) => `${n} shape${n === 1 ? "" : "s"}`;
  for (const [layer, n] of bad) out.push({ layer, text: `${many(n)} cannot be read`, fix: "Redraw or re-import the layer" });
  for (const [layer, o] of off) out.push({ layer, text: `${many(o.n)} off the sheet by up to ${mm(o.by)} mm`, fix: "Move them onto the sheet" });

  for (const c of k.cuts) {
    if (c.toolpath.type !== "pocket_toolpath" || (c.info.kind !== "pocket" && c.info.kind !== "hole")) continue;
    const reach = c.toolpath.toolDiameter / 2 + c.toolpath.stockToLeave;
    let open = 0;
    let tight = 0;
    let room = Infinity;
    for (const s of c.shapes) {
      const rings = flatten(s);
      if (!rings) continue;
      if (rings.some((r) => !r.closed)) open++;
      else if (!bitFits(rings, reach)) {
        tight++;
        room = Math.min(room, widest(rings, reach));
      }
    }
    if (open) out.push({ layer: c.info.short, text: `${many(open)} not closed, so no pocket is made`, fix: "Close the shape" });
    if (tight) {
      const leave = c.toolpath.stockToLeave > 0.001;
      const fix = leave && c.toolpath.toolDiameter <= room + 2 * EDGE ? "Set Stock to Leave to 0" : `Use a bit under ${wide(room)} mm`;
      out.push({ layer: c.info.short, text: `cut won't be made for ${many(tight)}: the bit needs ${mm(reach * 2)} mm and the shape is ${wide(room)} mm wide`, fix });
    }
  }
  return out;
}
