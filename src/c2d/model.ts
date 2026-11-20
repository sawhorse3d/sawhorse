// A Carbide Create (.c2d, build 876) file as a plain model: the stock from `params`, and from
// `items` (zlib-compressed JSON) the layers, the shapes and the toolpaths in list order. What is
// not understood is not dropped: it goes to `unreadable`, and the checker calls each a problem.
import { unzlibSync } from "fflate";
import { readToolpath } from "./read-toolpath";
import { isObj, num } from "./read-util";
import { openSqlite, type SqlRow, type SqlValue } from "./sqlite";

export interface C2dLayer { key: string; name: string }
export interface C2dShape {
  id: string;
  /** The layer's key (its uuid; DEFAULT has none, so its name). */
  layer: string;
  layerName: string;
  /** The raw path: [x, y] points, bezier handles, one point type each, and the move to add. */
  points: number[][];
  cp1: number[][];
  cp2: number[][];
  pointType: number[];
  position: [number, number];
  /** How many tabs the shape has (0 when none or not said). */
  tabs: number;
}
export interface C2dToolpath {
  /** The row's id: the list order. */
  id: number;
  name: string;
  type: string;
  enabled: boolean;
  /** Its group exists in the file and is not enabled (a group uuid the file does not have is not off). */
  groupOff: boolean;
  layers: string[];
  shapes: string[];
  /** Depth of the cut in mm: end_depth, or a cutout's cut_depth plus break_through. */
  depth: number | null;
  startDepth: number | null;
  stockToLeave: number;
  toolDiameter: number;
  /** A contour's Offset Direction (Carbide's `ofset_dir`); null for any other toolpath. */
  offsetDir: number | null;
  /** A cutout's Inside/Outside is flipped. */
  flipped: boolean;
  /** The toolpath leaves out the shapes' tabs. */
  ignoreTabs: boolean;
  tabHeight: number | null;
  /** A cutout's break-through in mm (negative: it stops short of the bottom); null otherwise. */
  breakThrough: number | null;
  /** Depth of each pass in mm: the stepdown, or a cutout's depth per pass. */
  passDepth: number | null;
  stepover: number | null;
  /** Feed, plunge rate and spindle speed as set (null: not there). */
  feed: number | null;
  plunge: number | null;
  rpm: number | null;
  toolNumber: string;
  /** The bit's maker as the tool record says it ("Carbide 3D"); "" when it does not. */
  toolVendor: string;
  /** The bit's type, angle and corner radius as the tool record says (all 0: a flat end mill); null: not there. */
  toolType: number | null;
  toolAngle: number | null;
  toolCorner: number | null;
}
export interface C2dModel {
  width: number | null;
  height: number | null;
  thickness: number | null;
  layers: C2dLayer[];
  shapes: C2dShape[];
  toolpaths: C2dToolpath[];
  unreadable: string[];
}

/** Thrown when the file is not a Carbide Create file at all. */
export class NotC2dError extends Error {}

const pts = (v: unknown): number[][] | null => (Array.isArray(v) && v.every((p) => Array.isArray(p) && p.length >= 2 && p.every((c) => typeof c === "number" && Number.isFinite(c))) ? (v as number[][]) : null);

/** Shapes on these layers are never cut, so one that is not a path is let go. */
const NEVER_CUT = new Set(["LABELS", "DEFAULT"]);

function readShape(j: Record<string, unknown>): C2dShape | string | null {
  const layer = j.layer;
  if (!isObj(layer) || typeof layer.name !== "string") return "a shape with no layer";
  if (j.geometryType !== "path") return NEVER_CUT.has(layer.name) ? null : `a ${String(j.geometryType)} shape on ${layer.name}`;
  const points = pts(j.points);
  const type = Array.isArray(j.point_type) && j.point_type.every((t) => typeof t === "number") ? (j.point_type as number[]) : null;
  const pos = pts([j.position ?? [0, 0]]);
  if (!points || !type || type.length !== points.length || !pos) return "a shape's points";
  const cp1 = pts(j.cp1 ?? []) ?? [];
  const cp2 = pts(j.cp2 ?? []) ?? [];
  const uuid = typeof layer.uuid === "string" ? layer.uuid : "";
  return { id: typeof j.id === "string" ? j.id : "", layer: uuid || `name:${layer.name}`, layerName: layer.name, points, cp1, cp2, pointType: type, position: [pos[0][0], pos[0][1]], tabs: Array.isArray(j.tabs) ? j.tabs.length : 0 };
}

function json(r: SqlRow, cols: string[]): unknown {
  const at = (c: string) => r.values[cols.indexOf(c)];
  const data = at("data");
  if (!(data instanceof Uint8Array)) throw new Error("no data");
  const bytes = unzlibSync(data);
  const sz = at("sz");
  if (typeof sz === "number" && sz > 0 && sz !== bytes.length) throw new Error("size differs");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

/** One `items` row: its type and its JSON (null: the row could not be read). */
export interface C2dItem { rowid: number; type: string; json: Record<string, unknown> | null }
/** The file read, before it is understood: the `params` and the `items` in list order. */
export interface C2dSource { params: Map<string, SqlValue>; items: C2dItem[] }

/** Open the SQLite file and unpack each item's JSON. Throws NotC2dError when it is not a .c2d. */
export function readSource(file: Uint8Array): C2dSource {
  let params: SqlRow[];
  let items: SqlRow[];
  let cols: string[];
  try {
    const db = openSqlite(file);
    cols = db.columns("items") ?? [];
    if (!db.columns("params") || ["type", "data"].some((c) => !cols.includes(c))) throw new Error("tables");
    params = db.rows("params");
    items = db.rows("items");
  } catch {
    throw new NotC2dError("Not a Carbide Create file");
  }
  return {
    params: new Map(params.map((r) => [String(r.values[0]), r.values[1]])),
    items: items.map((r) => {
      let j: unknown = null;
      try {
        j = json(r, cols);
      } catch {
        /* unreadable: json stays null */
      }
      return { rowid: r.rowid, type: String(r.values[cols.indexOf("type")]), json: isObj(j) ? j : null };
    }),
  };
}

/** The model from the items: what `decodeC2d` does after reading the file. */
export function buildModel(src: C2dSource): C2dModel {
  const p = src.params;
  const m: C2dModel = { width: num(p.get("width")), height: num(p.get("height")), thickness: num(p.get("thickness")), layers: [], shapes: [], toolpaths: [], unreadable: [] };
  const groups = new Map<string, boolean>();
  for (const { rowid, type, json: o } of src.items) {
    if (type !== "toolpath_group" || !o) continue;
    if (typeof o.enabled === "boolean" && typeof o.uuid === "string") groups.set(o.uuid, o.enabled);
    else m.unreadable.push(`item ${rowid} (a toolpath group's fields) cannot be read`);
  }
  for (const { rowid, type, json: o } of src.items) {
    if (type === "model") continue;
    if (!o) {
      m.unreadable.push(`item ${rowid} (${type}) cannot be read`);
      continue;
    }
    if (type === "layer" && typeof o.name === "string") m.layers.push({ key: typeof o.uuid === "string" && o.uuid ? o.uuid : `name:${o.name}`, name: o.name });
    else if (type === "element") {
      const s = readShape(o);
      if (typeof s === "string") m.unreadable.push(`${s} cannot be read`);
      else if (s) m.shapes.push(s);
    } else if (type === "toolpath") {
      const t = readToolpath(rowid, o, m.thickness);
      if (typeof t === "string") m.unreadable.push(`item ${rowid} (${t}) cannot be read`);
      else m.toolpaths.push({ ...t, groupOff: typeof o.toolpath_group === "string" && groups.get(o.toolpath_group) === false });
    } else if (type !== "layer" && type !== "toolpath_group") m.unreadable.push(`item ${rowid} has an unknown type (${type})`);
  }
  return m;
}

/** Read a .c2d file into the model the rules check. */
export const decodeC2d = (file: Uint8Array): C2dModel => buildModel(readSource(file));
