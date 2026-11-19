// What a Carbide Create layer is, from its name. The names are Sawhorse's own (src/cam/layers.ts
// reads them for the CAM job; this adds the tool suffix `__POCKET_WITH_<TOOL>_D<dia>MM` and the
// layers that never need a toolpath).
import { layerJob } from "../cam/layers";

export type LayerKind = "none" | "profile" | "pocket" | "hole" | "unknown";

export interface LayerInfo {
  kind: LayerKind;
  /** The name without its tool suffix: what the cut is. */
  short: string;
  /** In mm: a pocket's, hole's or score's depth (null: through, or not a cut). */
  depth: number | null;
  through: boolean;
  /** A hole's diameter in mm. */
  hole: number | null;
  /** The bit the name says to use, in mm (null: the name does not say). */
  bit: number | null;
}

/** Layers whose shapes are drawn, not cut. */
const NO_TOOLPATH = new Set(["STOCK", "LABELS", "DEFAULT"]);

const SUFFIX = /__(?:POCKET|PROFILE)_(?:WITH_[A-Z0-9_]+|TOOL_UNSET)$/;
const BIT = /__(?:POCKET|PROFILE)_WITH_[A-Z0-9_]+?_D(\d+(?:P\d+)?)MM(?:_OWNERSHIP_UNCONFIRMED)?$/;

export function describeLayer(name: string): LayerInfo {
  const short = name.replace(SUFFIX, "");
  const bit = BIT.exec(name);
  const base = { short, depth: null, through: false, hole: null, bit: bit ? Number(bit[1].replace("P", ".")) : null };
  if (NO_TOOLPATH.has(short)) return { ...base, kind: "none" };
  const job = layerJob(name);
  if (!job) return { ...base, kind: "unknown" };
  const mm = (m: number | null) => (m === null ? null : Number((m * 1000).toFixed(4)));
  return { ...base, kind: job.op, depth: mm(job.depth), through: job.depth === null, hole: job.hole ? mm(job.hole.diameter) : null };
}
