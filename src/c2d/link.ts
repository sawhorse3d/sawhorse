// Which enabled toolpath cuts which shapes. A toolpath is linked to layers (the usual way) or to
// single shapes; a disabled toolpath cuts nothing. Each (toolpath, layer) pair becomes one Cut,
// holding the shapes that toolpath covers on that layer.
import type { C2dModel, C2dShape, C2dToolpath } from "./model";
import { describeLayer, type LayerInfo } from "./layers";

export interface Cut {
  layerName: string;
  info: LayerInfo;
  toolpath: C2dToolpath;
  shapes: C2dShape[];
}
export interface Link {
  cuts: Cut[];
  /** Shapes on a layer that needs cutting that no enabled toolpath covers, by layer name. */
  uncovered: Map<string, C2dShape[]>;
  /** Every shape of each layer that needs cutting, by layer name. */
  byLayer: Map<string, C2dShape[]>;
}

/** Does this toolpath run: it is enabled, and so is its group. */
export const isLive = (t: C2dToolpath): boolean => t.enabled && !t.groupOff;

export function link(m: C2dModel): Link {
  const enabled = m.toolpaths.filter(isLive);
  const cuts: Cut[] = [];
  const byLayer = new Map<string, C2dShape[]>();
  const uncovered = new Map<string, C2dShape[]>();
  const cover = new Map<string, Cut>();
  for (const s of m.shapes) {
    const info = describeLayer(s.layerName);
    if (info.kind === "none") continue;
    byLayer.set(s.layerName, [...(byLayer.get(s.layerName) ?? []), s]);
    let any = false;
    for (const t of enabled) {
      if (!t.layers.includes(s.layer) && !(s.id && t.shapes.includes(s.id))) continue;
      any = true;
      const k = `${t.id}|${s.layerName}`;
      let c = cover.get(k);
      if (!c) cover.set(k, (c = { layerName: s.layerName, info, toolpath: t, shapes: [] }));
      c.shapes.push(s);
    }
    if (!any) uncovered.set(s.layerName, [...(uncovered.get(s.layerName) ?? []), s]);
  }
  cuts.push(...[...cover.values()].sort((a, b) => a.toolpath.id - b.toolpath.id));
  return { cuts, uncovered, byLayer };
}
