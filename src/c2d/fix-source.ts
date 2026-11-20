// For the fix tests: a small job as a C2dSource (the items as JSON, no SQLite), with toolpath JSON
// in the shape Carbide Create 876 writes. `cleanJob()` supplies the layers and shapes.
import { cleanJob, DRILL, POCKET, PROFILE } from "./synthetic";
import type { C2dItem, C2dShape, C2dSource } from "./model";

type Json = Record<string, unknown>;
const key = (name: string) => `{${name}}`;

export const tool = (diameter: number): Json => ({ angle: 0, corner_radius: 0, diameter, flutes: 2, model: "201", number: 201, type: 0, uuid: `Carbide 3D-${diameter}--` });
const base = (name: string, layers: string[], d: number, type: string): Json => ({
  elements: [], enable_ramping: false, enabled: true, end_depth: "6.350", name, ramp_angle: 20, speeds: { feedrate: 1905, plungerate: 381, rpm: 18000 },
  start_depth: "0.000", stepdown: 1.524, stock_to_leave: 0, tolerance: 0.01, tool: tool(d), toolpath_group: "{g}", toolpath_layers: layers.map(key), type, uuid: `{u-${name}}`, version: 1,
});

/** A Pocket toolpath (Carbide's keys). */
export const pocketJson = (name: string, layers: string[], o: Json = {}): Json => ({ ...base(name, layers, 6.35, "pocket_toolpath"), angle: 0, climb: false, enable_rest: false, rest_diameter: 6.35, stepover: 3.175, use_parallel: false, ...o });
/** A Drilling toolpath. */
export const drillJson = (name: string, layers: string[], o: Json = {}): Json => ({ ...base(name, layers, 3.175, "drilling_toolpath"), angle: 0, drill_type: 0, peck_distance: 3.175, stepover: 1.5875, stock_to_leave: 0.381, ...o });
/** A Contour toolpath. */
export const contourJson = (name: string, layers: string[], o: Json = {}): Json => ({ ...base(name, layers, 6.35, "contour"), automatic_parameters: true, climb: false, ignore_tabs: false, ofset_dir: 1, stepover: 3, tab_height: 3, tab_width: 12, ...o });
/** A Cutout toolpath. */
export const cutoutJson = (name: string, layers: string[], o: Json = {}): Json => {
  const { end_depth: _e, stepdown: _s, ...rest } = base(name, layers, 6.35, "cutout");
  return { ...rest, break_through: "0.000", cut_depth: 19.075, depth_per_pass: 1.524, flip_inside_outside: false, ignore_tabs: false, tab_height: 3, tab_width: 127, ...o };
};

/** The clean job's sheet as a source, with these toolpath rows (rowid: the toolpath's list number)
 * and extra shapes (each new layer name gets a layer). */
export function sourceOf(toolpaths: [number, Json][], extra: C2dShape[] = []): C2dSource {
  const job = cleanJob();
  for (const s of extra) {
    if (!job.layers.some((l) => l.name === s.layerName)) job.layers.push({ key: s.layer, name: s.layerName });
    job.shapes.push(s);
  }
  const item = (rowid: number, type: string, json: Json): C2dItem => ({ rowid, type, json });
  const items: C2dItem[] = [item(100, "model", {})];
  job.layers.forEach((l, i) => items.push(item(10 + i, "layer", { name: l.name, uuid: l.key })));
  job.shapes.forEach((s, i) => items.push(item(30 + i, "element", { geometryType: "path", id: s.id, layer: { name: s.layerName, uuid: s.layer }, points: s.points, cp1: s.cp1, cp2: s.cp2, point_type: s.pointType, position: [0, 0], tabs: Array(s.tabs).fill({}) })));
  for (const [id, json] of toolpaths) items.push(item(id, "toolpath", json));
  return { params: new Map([["width", job.width!], ["height", job.height!], ["thickness", job.thickness!]]), items };
}

export { DRILL, POCKET, PROFILE };
