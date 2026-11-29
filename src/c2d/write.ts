// Writes a whole Carbide Create (.c2d, build 876) project: the sheet, its layers and shapes, and
// every toolpath already set up, so the person reviews the job in Carbide Create instead of
// building it there. It starts from an empty project Carbide Create itself saved (blank.ts) and
// adds rows with the app's SQLite writer; every item's JSON has the keys and the form Carbide
// Create writes (the shop's own files, tests/fixtures/c2d), and nothing else.
//
// Confirmed by the shop in Carbide Create 876 on 2026-11-25, with a file of these contents written by
// a script with real SQLite (not yet with one from the app's own SQLite writer): it opens;
// toolpaths in several named groups, a toolpath switched off, names in plain words and bits that
// are not from Carbide 3D's catalogue all show and survive a save there. Read back from that save:
// a contour's Offset Direction is 1 for Outside / Right and -1 for Inside / Left, and the stock
// bottom button stores the thickness as a number.
//
// Fails closed: the new file is read back here, and a file that does not hold exactly what was
// asked for is never returned.
import { zlibSync } from "fflate";
import { blankC2d } from "./blank";
import { decodeC2d } from "./model";
import { rewriteSqlite, type RowChange, type RowDelete, type RowInsert } from "./sqlite-write";
import { openSqlite } from "./sqlite";

type P2 = [number, number];

/** A closed outline of straight lines, or a circle. Millimetres, the sheet's lower-left corner at 0,0. */
export type WriteShape = { layer: string; kind: "poly"; points: P2[] } | { layer: string; kind: "circle"; center: P2; radius: number };

export interface WriteLayer {
  name: string;
  /** Its colour in Carbide Create, each 0 to 255. */
  rgb: [number, number, number];
}

/** A flat end mill. Lengths in mm. */
export interface WriteTool {
  /** The tool number the G-code asks for at a bit change. */
  number: number;
  name: string;
  diameter: number;
  flutes: number;
  /** How deep its flutes reach. */
  cuttingLength: number;
}

export interface WriteToolpath {
  name: string;
  /** Which group it is in: an index into the job's `groups`. */
  group: number;
  /** The layer it cuts, by name. */
  layer: string;
  enabled: boolean;
  /** pocket: clear the shape. drill: plunge at each circle's centre. contour: along the line, to one
   * side. cutout: along a part's outline, outside, through the sheet. */
  kind: "pocket" | "drill" | "contour" | "cutout";
  /** A contour's side of the line (ignored otherwise). */
  side?: "outside" | "inside";
  /** How deep it cuts, mm from the top of the sheet. A cutout's is the sheet plus `breakThrough`. */
  depth: number;
  /** A cutout only: how far past the bottom of the sheet (negative: it stops short). */
  breakThrough?: number;
  tool: WriteTool;
  /** mm/min, mm/min, RPM, and mm per pass. */
  feed: number;
  plunge: number;
  rpm: number;
  passDepth: number;
}

export interface WriteJob {
  /** The sheet: X by Y, and its thickness, mm. */
  width: number;
  height: number;
  thickness: number;
  layers: WriteLayer[];
  shapes: WriteShape[];
  /** The toolpath groups' names, in list order. */
  groups: string[];
  /** In cut order. */
  toolpaths: WriteToolpath[];
}

/** Thrown when a job cannot be written as asked; nothing is returned. */
export class CannotWriteError extends Error {}

type Json = Record<string, unknown>;
const KAPPA = 0.5522847498;
const refuse = (why: string): never => {
  throw new CannotWriteError(why);
};
const positive = (v: number) => Number.isFinite(v) && v > 0;

/** A new id as Carbide Create writes them: "{8-4-4-4-12}". */
const newId = (): string => `{${crypto.randomUUID()}}`;

/** Keys in order at every depth, 4-space indent, a last newline: an item's JSON as the file keeps it. */
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (typeof v !== "object" || v === null) return v;
  const o = v as Json;
  return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sorted(o[k])]));
}
const jsonBytes = (j: Json): Uint8Array => new TextEncoder().encode(`${JSON.stringify(sorted(j), null, 4)}\n`);
/** A number as `params` keeps it: "1219.2", "19.075". */
const paramNum = (v: number): string => String(Number(v.toFixed(4)));
/** A depth as a toolpath keeps it: text with three decimals. */
const depthText = (v: number): string => v.toFixed(3);

function layerJson(l: WriteLayer, uuid: string): Json {
  return { blue: l.rgb[2], green: l.rgb[1], locked: false, name: l.name, red: l.rgb[0], uuid, visible: true };
}

/** A closed outline: a move, a line to each next corner and back to the first, then the close. */
function polyJson(points: P2[], layer: Json): Json {
  const first = points[0];
  const ring = [...points, first];
  const n = ring.length;
  return {
    behavior: 0, geometryType: "path", group_id: [], id: newId(), layer, position: [0, 0], tabs: [],
    points: [...ring, first],
    point_type: [0, ...Array<number>(n - 1).fill(1), 4],
    cp1: [first, ...ring.slice(0, -1), first],
    cp2: [first, ...ring.slice(1), first],
    smooth: [1, ...Array<number>(n - 1).fill(0), 1],
  };
}

/** A circle as four curves from its east point, counter-clockwise, the way Carbide Create keeps one. */
function circleJson([cx, cy]: P2, r: number, layer: Json): Json {
  const k = KAPPA * r;
  const east: P2 = [cx + r, cy];
  return {
    behavior: 0, geometryType: "path", group_id: [], id: newId(), layer, position: [0, 0], tabs: [],
    points: [east, [cx, cy + r], [cx - r, cy], [cx, cy - r], east, east],
    point_type: [0, 3, 3, 3, 3, 4],
    cp1: [east, [cx + r, cy + k], [cx - k, cy + r], [cx - r, cy - k], [cx + k, cy - r], east],
    cp2: [east, [cx + k, cy + r], [cx - r, cy + k], [cx - k, cy - r], [cx + r, cy - k], east],
    smooth: [1, 1, 1, 1, 1, 1],
  };
}

/** The bit as a toolpath carries it: Carbide Create's own record for a flat end mill, with this
 * bit's name, number and sizes, and this toolpath's speeds as its defaults. */
function toolJson(t: WriteToolpath): Json {
  const b = t.tool;
  return {
    angle: 0, corner_radius: 0, diameter: b.diameter, display_mm: false, finish_allowance: 0, flutes: b.flutes, length: b.cuttingLength,
    model: "", name: b.name, number: b.number, overall_length: 3.175, plungerate: t.plunge, read_only: false,
    slot_depth: t.passDepth, slot_feedrate: t.feed, slot_rpm: t.rpm, surfacing_feedrate: t.feed, surfacing_rpm: t.rpm, surfacing_stepover: 10,
    type: 0, url: "", uuid: `Sawhorse-${b.number}--`, vendor: "Sawhorse",
  };
}

/** Offset Direction as Carbide Create stores it (see the top of this file). */
const OFFSET = { outside: 1, inside: -1 };

function toolpathJson(t: WriteToolpath, group: string, layer: string, thickness: number): Json {
  const d = t.tool.diameter;
  const speeds = { feedrate: t.feed, plungerate: t.plunge, rpm: t.rpm };
  const shared = { elements: [], enabled: t.enabled, name: t.name, speeds, start_depth: depthText(0), stock_to_leave: 0, tool: toolJson(t), toolpath_group: group, toolpath_layers: [layer], uuid: newId(), version: 1 };
  if (t.kind === "pocket") {
    return { ...shared, angle: 0, climb: false, enable_ramping: false, enable_rest: false, end_depth: depthText(t.depth), ramp_angle: 20, rest_diameter: d, stepdown: t.passDepth, stepover: d / 2, tolerance: 0.01, type: "pocket_toolpath", use_parallel: false };
  }
  if (t.kind === "drill") {
    return { ...shared, angle: 0, drill_type: 0, enable_ramping: false, end_depth: depthText(t.depth), peck_distance: d, ramp_angle: 20, stepdown: t.passDepth, stepover: d / 2, tolerance: 0.01, type: "drilling_toolpath" };
  }
  if (t.kind === "contour") {
    return { ...shared, automatic_parameters: true, climb: false, enable_ramping: false, end_depth: depthText(t.depth), ignore_tabs: true, ofset_dir: OFFSET[t.side ?? "outside"], ramp_angle: 20, stepdown: t.passDepth, stepover: 3, tab_height: 1, tab_width: 12, tolerance: 0.01, type: "contour" };
  }
  const through = t.breakThrough ?? 0;
  if (Math.abs(thickness + through - t.depth) > 0.0005) refuse(`the cutout "${t.name}" is ${t.depth} mm deep, which is not the sheet plus its break-through`);
  return {
    ...shared, break_through: depthText(through), cut_depth: thickness, depth_per_pass: t.passDepth, enable_finish_allowance: false, enable_finishing: false, finish_doc: 1,
    finish_speeds: { feedrate: 10, plungerate: 10, rpm: 1000 }, flip_inside_outside: false, ignore_tabs: true, path_type: 0, ramp_angle: 0, slot_depth_per_pass: 0, tab_height: 6.35, tab_width: 127, type: "cutout",
  };
}

/** The drawing as the file's two preview pictures hold it: 96 px per inch, y down, one path a shape. */
function previewSvg(job: WriteJob): Uint8Array {
  const s = 96 / 25.4;
  const f = (v: number) => String(Number(v.toPrecision(6)));
  const at = ([x, y]: P2 | number[]) => `${f(x * s)} ${f((job.height - y) * s)}`;
  const paths = job.shapes.map((sh) => {
    if (sh.kind === "poly") return `M${[...sh.points, sh.points[0]].map(at).join(" L")} Z `;
    const c = circleJson(sh.center, sh.radius, {}) as { points: P2[]; cp1: P2[]; cp2: P2[] };
    return `M${at(c.points[0])}${[1, 2, 3, 4].map((i) => ` C${at(c.cp1[i])}, ${at(c.cp2[i])}, ${at(c.points[i])}`).join("")} Z `;
  });
  const body = paths.map((d) => `<path d="${d}" stroke="black" stroke-width="1" fill="none" />\n\n`).join("");
  return new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<svg  version="1.1" xmlns="http://www.w3.org/2000/svg" width="${f(job.width * s)}px" height="${f(job.height * s)}px">\n${body}</svg>\n`);
}

/** What is wrong with a job as asked, before anything is written (null: nothing). */
function jobProblem(job: WriteJob): string | null {
  if (![job.width, job.height, job.thickness].every(positive)) return "the sheet's size and thickness must be more than 0";
  const names = new Set<string>();
  for (const l of job.layers) {
    if (!l.name || l.name === "DEFAULT" || names.has(l.name)) return `the layer name "${l.name}" is empty, taken or DEFAULT`;
    if (!l.rgb.every((c) => Number.isInteger(c) && c >= 0 && c <= 255)) return `the layer ${l.name} has a colour that is not 0 to 255`;
    names.add(l.name);
  }
  const finite = (p: P2 | number[]) => p.length === 2 && p.every(Number.isFinite);
  for (const s of job.shapes) {
    if (!names.has(s.layer)) return `a shape is on ${s.layer}, which is not one of the job's layers`;
    if (s.kind === "poly" ? s.points.length < 3 || !s.points.every(finite) : !finite(s.center) || !positive(s.radius)) return `a shape on ${s.layer} is not a closed outline or a circle`;
  }
  for (const t of job.toolpaths) {
    if (!names.has(t.layer)) return `the toolpath "${t.name}" cuts ${t.layer}, which is not one of the job's layers`;
    if (!Number.isInteger(t.group) || t.group < 0 || t.group >= job.groups.length) return `the toolpath "${t.name}" is in no group`;
    if (![t.depth, t.feed, t.plunge, t.rpm, t.passDepth, t.tool.diameter, t.tool.cuttingLength].every(positive)) return `the toolpath "${t.name}" has a depth, speed or bit size that is not more than 0`;
    if (!Number.isInteger(t.tool.number) || t.tool.number < 1 || !Number.isInteger(t.tool.flutes) || t.tool.flutes < 1) return `the toolpath "${t.name}" has a bit with no number or no flutes`;
    if (t.breakThrough !== undefined && !Number.isFinite(t.breakThrough)) return `the toolpath "${t.name}" has a break-through that is not a number`;
  }
  return null;
}

interface Item { uuid: string; name: string; type: string; json: Json }

/** Every item of the job in the order Carbide Create keeps them: layers, shapes, then each group
 * followed by its toolpaths. */
function itemsOf(job: WriteJob): Item[] {
  const items: Item[] = [{ uuid: "", name: "DEFAULT", type: "layer", json: layerJson({ name: "DEFAULT", rgb: [0, 0, 0] }, "") }];
  const layers = new Map<string, Json>();
  for (const l of job.layers) {
    const j = layerJson(l, newId());
    layers.set(l.name, j);
    items.push({ uuid: j.uuid as string, name: l.name, type: "layer", json: j });
  }
  for (const s of job.shapes) {
    const j = s.kind === "poly" ? polyJson(s.points, layers.get(s.layer)!) : circleJson(s.center, s.radius, layers.get(s.layer)!);
    items.push({ uuid: j.id as string, name: "path", type: "element", json: j });
  }
  job.groups.forEach((name, g) => {
    const uuid = newId();
    items.push({ uuid, name: "", type: "toolpath_group", json: { enabled: true, expanded: true, name, uuid } });
    for (const t of job.toolpaths.filter((x) => x.group === g)) {
      const j = toolpathJson(t, uuid, layers.get(t.layer)!.uuid as string, job.thickness);
      items.push({ uuid: j.uuid as string, name: j.type as string, type: "toolpath", json: j });
    }
  });
  return items;
}

/** The rowid of the one row of a table whose first column is `key`. */
function rowOf(db: ReturnType<typeof openSqlite>, table: string, key: string): number {
  const row = db.rows(table).find((r) => r.values[0] === key);
  return row ? row.rowid : refuse(`the empty project has no ${table} row ${key}`);
}

/** The job as a Carbide Create file. Throws CannotWriteError (or the SQLite writer's error) when it
 * cannot be written exactly; nothing is returned then. */
export function writeC2d(job: WriteJob): Uint8Array {
  const wrong = jobProblem(job);
  if (wrong) refuse(wrong);
  // Toolpaths are listed group by group, so the cut order must already run that way.
  if (job.toolpaths.some((t, i) => i > 0 && t.group < job.toolpaths[i - 1].group)) refuse("the toolpaths are not in the order of their groups");
  const blank = blankC2d();
  const db = openSqlite(blank);
  const cols = db.columns("items") ?? [];
  const model = db.rows("items").find((r) => r.values[cols.indexOf("type")] === "model");
  if (!model) refuse("the empty project has no model item");

  const items = itemsOf(job);
  const inserts: RowInsert[] = items.map((it, i) => {
    const raw = jsonBytes(it.json);
    return { table: "items", rowid: i + 1, values: { uuid: it.uuid, name: it.name, type: it.type, version: "J1", sz: raw.length, data: zlibSync(raw) } };
  });
  // The model item goes last, as Carbide Create keeps it, byte for byte.
  const last = items.length + 1;
  inserts.push({ table: "items", rowid: last, values: Object.fromEntries(cols.filter((c) => c !== "id").map((c) => [c, model!.values[cols.indexOf(c)]])) });

  const picture = previewSvg(job);
  const packed = zlibSync(picture);
  // An archive entry is kept compressed only when that is smaller (SQLite's sqlar rule).
  const data = packed.length < picture.length ? packed : picture;
  const param = (key: string, value: string): RowChange => ({ table: "params", rowid: rowOf(db, "params", key), set: { value } });
  const changes: RowChange[] = [
    param("width", paramNum(job.width)),
    param("height", paramNum(job.height)),
    param("thickness", paramNum(job.thickness)),
    param("num_toolpaths", String(job.toolpaths.length)),
    { table: "sqlite_sequence", rowid: rowOf(db, "sqlite_sequence", "items"), set: { seq: last } },
    ...["all.svg", "preview.svg"].map((n): RowChange => ({ table: "sqlar", rowid: rowOf(db, "sqlar", n), set: { sz: picture.length, data } })),
  ];
  const deletes: RowDelete[] = [{ table: "items", where: { column: "type", equals: "model" } }];
  const out = rewriteSqlite(blank, changes, deletes, inserts);

  // Read it back: every layer, shape and toolpath asked for, and nothing the reader cannot read.
  const m = decodeC2d(out);
  const same = m.unreadable.length === 0 && m.layers.length === job.layers.length + 1 && m.shapes.length === job.shapes.length && m.toolpaths.length === job.toolpaths.length;
  const depths = same && m.toolpaths.every((t, i) => t.name === job.toolpaths[i].name && t.enabled === job.toolpaths[i].enabled && t.depth !== null && Math.abs(t.depth - job.toolpaths[i].depth) <= 0.0006);
  if (!same || !depths || m.width === null || Math.abs(m.width - job.width) > 0.001 || m.thickness === null || Math.abs(m.thickness - job.thickness) > 0.001) refuse("the file written does not read back as the job asked for");
  return out;
}
