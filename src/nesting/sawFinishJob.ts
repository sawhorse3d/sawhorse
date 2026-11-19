// The job sheet's part of "Finish on the saw" (sawFinish.ts): what NOTCH_THRU and the score layer
// ask of the router, the shapes the bit must fit, and the one warning a compression bit earns.
import { layerJob } from "../cam/layers";
import type { Tool } from "../cam/tools";
import type { Placement, StockPiece } from "../kernel/types";
import { overcutLoop, pocketOvercut } from "./dxf";
import type { LayerShape } from "./jobsheet";
import type { BlankFeatures } from "./machine";
import { notchLoops, SAW_OPTIONAL } from "./sawFinish";

/** A depth as the toolpath says it: "1.59 mm (0.063 in)", or "1.5 mm" in a metric document. */
function depthWords(m: number, metric: boolean): string {
  const mm = `${Number((m * 1000).toFixed(2))} mm`;
  return metric ? mm : `${mm} (${(m / 0.0254).toFixed(3)} in)`;
}

/** The toolpath of a layer this mode adds (or changes): NOTCH_THRU, SCORE_<depth>MM, and the
 * profile, now optional. Null for any other layer. */
export function sawToolpath(name: string, metric: boolean): { toolpath: string; kind: "pocket" | "profile" } | null {
  if (name === "NOTCH_THRU") return { toolpath: "Pocket, through", kind: "pocket" };
  const depth = name.startsWith("SCORE_") ? layerJob(name)?.depth : null;
  if (depth != null) return { toolpath: `Outside profile, ${depthWords(depth, metric)} deep`, kind: "profile" };
  return null;
}

/** The profile's toolpath in this mode. */
export const optionalProfile = (toolpath: string): string => `${toolpath}. ${SAW_OPTIONAL}`;

/** The shapes a part puts on the score layer: the gap its neighbours leave (the bit runs in it),
 * or its outline when it is alone. None for a part the saw cannot finish. */
export function scoreShape(piece: StockPiece, q: Placement, f: BlankFeatures | undefined): LayerShape | null {
  if (notchLoops(f, q.dx, q.dy) === null) return null;
  return piece.placements.length > 1
    ? { tag: "", name: "", width: piece.kerf, approx: false, what: "the gap between parts (Kerf)" }
    : { tag: q.tag, name: q.name, width: Infinity, approx: false, what: "its outline" };
}

/** A part's notch pockets as the file draws them, past the part's edges: each as wide as its
 * narrower side. */
export function notchShapes(piece: StockPiece, q: Placement, f: BlankFeatures | undefined): LayerShape[] {
  const e = pocketOvercut(piece);
  return (notchLoops(f, q.dx, q.dy) ?? []).map((loop) => {
    const d = overcutLoop(loop, q.dx, q.dy, e);
    const us = d.map((p) => p[0]);
    const vs = d.map((p) => p[1]);
    const width = Math.min(Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs));
    return { tag: q.tag, name: q.name, width, approx: false, what: "the notch" };
  });
}

/** Parts the saw cannot finish: their outline is not made of straight notches, so the router cuts
 * it (the profile pass) whatever the saw does. One line, or null. */
export function routerOnlyNote(piece: StockPiece, features: ReadonlyMap<string, BlankFeatures> | undefined): string | null {
  const tags = piece.placements.filter((q) => notchLoops(features?.get(q.tag), q.dx, q.dy) === null).map((q) => `${q.tag} ${q.name}`);
  return tags.length ? `Not scored, the saw cannot finish ${tags.join(", ")}: cut ${tags.length === 1 ? "it" : "them"} with the profile pass.` : null;
}

/** Why a compression bit is a poor score bit: its up-cut tip is deeper than the score. */
export function compressionScoreNote(tool: Tool | null, depth: number): string | null {
  if (tool?.type !== "compression" || (tool.upcut !== null && depth > tool.upcut + (tool.upcutTol ?? 0))) return null;
  return "A compression bit's up-cut tip is deeper than this score and can lift the top face. Test it on scrap, or score with a down-cut bit.";
}
