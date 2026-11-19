// A Carbide Create (.c2d, build 876) file as a plain model: the stock from `params`, and from
// `items` (zlib-compressed JSON) the layers, the shapes and the toolpaths in list order. What is
// not understood is not dropped: it goes to `unreadable`, and the checker calls each a problem.
import { unzlibSync } from "fflate";
import { openSqlite, type SqlRow, type SqliteDb } from "./sqlite";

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
}
export interface C2dToolpath {
  /** The row's id: the list order. */
  id: number;
  name: string;
  type: string;
  enabled: boolean;
  layers: string[];
  shapes: string[];
  /** Depth of the cut in mm: end_depth, or a cutout's cut_depth plus break_through. */
  depth: number | null;
  startDepth: number | null;
  stockToLeave: number;
  toolDiameter: number;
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

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strs = (v: unknown): string[] | null => (Array.isArray(v) && v.every((s) => typeof s === "string") ? (v as string[]) : null);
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
  return { id: typeof j.id === "string" ? j.id : "", layer: uuid || `name:${layer.name}`, layerName: layer.name, points, cp1, cp2, pointType: type, position: [pos[0][0], pos[0][1]] };
}

function readToolpath(id: number, j: Record<string, unknown>): C2dToolpath | string {
  const tool = j.tool;
  const layers = strs(j.toolpath_layers ?? []);
  const shapes = strs(j.elements ?? []);
  const d = isObj(tool) ? num(tool.diameter) : null;
  if (typeof j.type !== "string" || typeof j.enabled !== "boolean" || !layers || !shapes || d === null || d <= 0) return "a toolpath's fields";
  const cut = num(j.cut_depth);
  const depth = j.type === "cutout" ? (cut === null ? null : cut + (num(j.break_through) ?? 0)) : num(j.end_depth);
  return { id, name: typeof j.name === "string" ? j.name : j.type, type: j.type, enabled: j.enabled, layers, shapes, depth, startDepth: num(j.start_depth), stockToLeave: num(j.stock_to_leave) ?? 0, toolDiameter: d };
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

export function decodeC2d(file: Uint8Array): C2dModel {
  let db: SqliteDb;
  let params: SqlRow[];
  let items: SqlRow[];
  let cols: string[];
  try {
    db = openSqlite(file);
    cols = db.columns("items") ?? [];
    if (!db.columns("params") || ["type", "data"].some((c) => !cols.includes(c))) throw new Error("tables");
    params = db.rows("params");
    items = db.rows("items");
  } catch {
    throw new NotC2dError("Not a Carbide Create file");
  }
  const p = new Map(params.map((r) => [String(r.values[0]), r.values[1]]));
  const m: C2dModel = { width: num(p.get("width")), height: num(p.get("height")), thickness: num(p.get("thickness")), layers: [], shapes: [], toolpaths: [], unreadable: [] };
  for (const r of items) {
    const type = r.values[cols.indexOf("type")];
    if (type === "model") continue;
    let j: unknown;
    try {
      j = json(r, cols);
      if (!isObj(j)) throw new Error("not an object");
    } catch {
      m.unreadable.push(`item ${r.rowid} (${String(type)}) cannot be read`);
      continue;
    }
    const o = j as Record<string, unknown>;
    if (type === "layer" && typeof o.name === "string") m.layers.push({ key: typeof o.uuid === "string" && o.uuid ? o.uuid : `name:${o.name}`, name: o.name });
    else if (type === "element") {
      const s = readShape(o);
      if (typeof s === "string") m.unreadable.push(`${s} cannot be read`);
      else if (s) m.shapes.push(s);
    } else if (type === "toolpath") {
      const t = readToolpath(r.rowid, o);
      if (typeof t === "string") m.unreadable.push(`item ${r.rowid} (${t}) cannot be read`);
      else m.toolpaths.push(t);
    } else if (type !== "layer" && type !== "toolpath_group") m.unreadable.push(`item ${r.rowid} has an unknown type (${String(type)})`);
  }
  return m;
}
