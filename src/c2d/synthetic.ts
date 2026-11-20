// A tiny Carbide Create job built in memory (no SQLite), for the rule tests: `cleanJob()` is one
// that passes, and a test changes the one thing it is about.
import type { C2dModel, C2dShape, C2dToolpath } from "./model";

const key = (name: string) => `{${name}}`;

/** A closed polygon of straight lines on a layer. */
export function polygon(layer: string, pts: [number, number][], id = `${layer}-${pts[0]}`): C2dShape {
  const all = [...pts, pts[0]];
  return { id, layer: key(layer), layerName: layer, points: all, cp1: [], cp2: [], pointType: all.map((_, i) => (i === 0 ? 0 : i === all.length - 1 ? 4 : 1)), position: [0, 0], tabs: 0 };
}
export const rect = (layer: string, x0: number, y0: number, x1: number, y1: number, id?: string): C2dShape =>
  polygon(layer, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], id);

/** A circle as four beziers, the way Carbide Create keeps Sawhorse's holes. */
export function circle(layer: string, cx: number, cy: number, r: number, id = `${layer}-${cx}-${cy}`): C2dShape {
  const k = 0.5522847498 * r;
  const points = [[cx + r, cy], [cx, cy + r], [cx - r, cy], [cx, cy - r], [cx + r, cy], [cx + r, cy]];
  const cp1 = [[0, 0], [cx + r, cy + k], [cx - k, cy + r], [cx - r, cy - k], [cx + k, cy - r], [0, 0]];
  const cp2 = [[0, 0], [cx + k, cy + r], [cx - r, cy + k], [cx - k, cy - r], [cx + r, cy - k], [0, 0]];
  return { id, layer: key(layer), layerName: layer, points, cp1, cp2, pointType: [0, 3, 3, 3, 3, 4], position: [0, 0], tabs: 0 };
}

export function toolpath(id: number, layers: string[], o: Partial<C2dToolpath> = {}): C2dToolpath {
  return { id, name: `Toolpath ${id}`, type: "pocket_toolpath", enabled: true, groupOff: false, layers: layers.map(key), shapes: [], depth: 6.35, startDepth: 0, stockToLeave: 0, toolDiameter: 6.35,
    offsetDir: null, flipped: false, ignoreTabs: false, tabHeight: null, breakThrough: null, passDepth: 1.5, stepover: 1, feed: 1905, plunge: 381, rpm: 18000, toolNumber: "201", toolVendor: "Carbide 3D", toolType: 0, toolAngle: 0, toolCorner: 0, ...o };
}

export const POCKET = "POCKET_6.35MM__POCKET_WITH_1_4_IN_END_MILL_D6P35MM";
export const DRILL = "DRILL_D5MM_13MM__POCKET_WITH_1_8_IN_END_MILL_D3P175MM";
export const PROFILE = "PROFILE_THRU__PROFILE_WITH_1_4_IN_END_MILL_D6P35MM";

/** A 19.075 mm sheet: two parts, a 19.253 mm dado, a hole; a pocket, a hole pocket and a
 * cutout last, all with the right depth, bit and no Stock to Leave; the parts have tabs and the
 * cutout keeps them. */
export function cleanJob(): C2dModel {
  const names = ["DEFAULT", "STOCK", PROFILE, POCKET, DRILL, "LABELS"];
  return {
    width: 1219.2,
    height: 1219.2,
    thickness: 19.075,
    layers: names.map((name) => ({ key: key(name), name })),
    shapes: [
      rect("STOCK", 0, 0, 1219.2, 1219.2),
      { ...rect(PROFILE, 12.7, 12.7, 600, 900, "p1"), tabs: 4 },
      { ...rect(PROFILE, 620, 12.7, 1200, 900, "p2"), tabs: 4 },
      rect(POCKET, 100, 300, 500, 319.253),
      circle(DRILL, 300, 600, 2.5),
    ],
    toolpaths: [
      toolpath(1, [DRILL], { toolDiameter: 3.175, depth: 13 }),
      toolpath(2, [POCKET], { depth: 6.35 }),
      toolpath(3, [PROFILE], { type: "cutout", depth: 19.575, breakThrough: 0.5, ignoreTabs: false, tabHeight: 3 }),
    ],
    unreadable: [],
  };
}
