// Outlines left for the saw ("Finish on the saw"): the router scores each part's outer rectangle
// and stops, and a track saw or table saw cuts along the score. Such a file has no enabled
// toolpath on the outline layer on purpose, so that is not "a cut that won't be made" when every
// outline left uncut has its score: a shape on a score layer, cut by an enabled Contour, whose
// bounds are the outline's own. One outline without its score, and the layer is a problem as ever.
import { bounds, flatten } from "./geometry";
import { describeLayer } from "./layers";
import type { Link } from "./link";
import type { C2dShape } from "./model";
import type { C2dProblem } from "./problem";
import { isProfileLayer, isScore } from "./profile";

/** A score's rectangle and its part's outline have the same bounds to this (mm). */
const SAME = 0.05;

type Box = ReturnType<typeof bounds>;
const box = (s: C2dShape): Box | null => {
  const rings = flatten(s);
  return rings && rings.every((r) => r.closed) ? bounds(rings) : null;
};
const same = (a: Box, b: Box) => Math.abs(a.minX - b.minX) <= SAME && Math.abs(a.minY - b.minY) <= SAME && Math.abs(a.maxX - b.maxX) <= SAME && Math.abs(a.maxY - b.maxY) <= SAME;

/** The outline layers (by full name) with no toolpath at all whose every part is scored. */
export function leftForSaw(k: Link): Set<string> {
  const scored: Box[] = [];
  for (const c of k.cuts) {
    if (!isScore(c.info) || c.toolpath.type !== "contour") continue;
    for (const s of c.shapes) {
      const b = box(s);
      if (b) scored.push(b);
    }
  }
  const out = new Set<string>();
  if (!scored.length) return out;
  for (const [name, shapes] of k.uncovered) {
    if (!isProfileLayer(describeLayer(name).short) || shapes.length !== (k.byLayer.get(name)?.length ?? 0)) continue;
    const every = shapes.every((s) => {
      const b = box(s);
      return b !== null && scored.some((o) => same(o, b));
    });
    if (every) out.add(name);
  }
  return out;
}

/** The warning each such layer gets in place of the problem. */
export function sawRules(k: Link): C2dProblem[] {
  return [...leftForSaw(k)].map((name) => ({ layer: describeLayer(name).short, text: "no toolpath cuts the outlines: they are left for the saw, and every part is scored", fix: "Cut each part on the part side of its score line" }));
}
