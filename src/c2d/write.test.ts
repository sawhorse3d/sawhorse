// The whole-file writer, with Node's own SQLite as the judge of the file and the shop's real
// Carbide Create files as the judge of every item's form: each kind of item written here has
// exactly the keys Carbide Create 876 wrote for that kind, in the same JSON layout.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkC2d } from "./check";
import { decodeC2d, readSource } from "./model";
import { dump, integrity, withDb } from "./sqlite-oracle.testutil";
import { CannotWriteError, writeC2d, type WriteJob, type WriteTool, type WriteToolpath } from "./write";

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const fixtures = readdirSync(dir).filter((f) => f.endsWith(".c2d")).map((f) => new Uint8Array(readFileSync(path.join(dir, f))));

const small: WriteTool = { number: 1, name: "1/8 in end mill", diameter: 3.175, flutes: 2, cuttingLength: 12.7 };
const big: WriteTool = { number: 2, name: "1/4 in down-cut", diameter: 6.35, flutes: 2, cuttingLength: 19.05 };
const PROFILE = "PROFILE_THRU__PROFILE_WITH_1_4_IN_DOWN_CUT_D6P35MM";
const POCKET = "POCKET_6.35MM__POCKET_WITH_1_4_IN_DOWN_CUT_D6P35MM";
const HOLES = "DRILL_D5MM_13MM__POCKET_WITH_1_8_IN_END_MILL_D3P175MM";
const PINS = "DRILL_D3.18MM_10MM__POCKET_WITH_1_8_IN_END_MILL_D3P175MM";
const SCORE = "SCORE_1.59MM__PROFILE_WITH_1_4_IN_DOWN_CUT_D6P35MM";
const OPENING = "CUTOUT_THRU__PROFILE_WITH_1_4_IN_DOWN_CUT_D6P35MM";
const T = 19.05;

const path_ = (o: Partial<WriteToolpath> & Pick<WriteToolpath, "name" | "group" | "layer" | "kind" | "depth" | "tool">): WriteToolpath => ({
  enabled: true, feed: o.tool === small ? 1524 : 1905, plunge: 381, rpm: 18000, passDepth: o.tool === small ? 1.143 : 1.524, ...o,
});
const rect = (layer: string, x0: number, y0: number, x1: number, y1: number) => ({ layer, kind: "poly" as const, points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as [number, number][] });

/** A sheet finished on the saw: two parts, a dado, holes, an opening, the outlines scored and their cut switched off. */
function job(): WriteJob {
  return {
    width: 1219.2, height: 1219.2, thickness: T,
    layers: [["STOCK", 128], [PROFILE, 0], [OPENING, 0], [SCORE, 0], [POCKET, 0], [HOLES, 0], [PINS, 0]].map(([name, c]) => ({ name: name as string, rgb: [c as number, 128, 0] })),
    shapes: [
      rect("STOCK", 0, 0, 1219.2, 1219.2),
      rect(PROFILE, 12.7, 12.7, 600, 900), rect(PROFILE, 620, 12.7, 1200, 900),
      rect(SCORE, 12.7, 12.7, 600, 900), rect(SCORE, 620, 12.7, 1200, 900),
      rect(OPENING, 700, 300, 900, 500),
      rect(POCKET, 100, 300, 500, 319.45),
      { layer: HOLES, kind: "circle", center: [300, 600], radius: 2.5 },
      { layer: PINS, kind: "circle", center: [300, 700], radius: 1.5875 },
    ],
    groups: ["1 - 1/8 in end mill", "2 - CHANGE BIT - 1/4 in down-cut", "3 - OPTIONAL - or finish on the saw"],
    toolpaths: [
      path_({ name: "1. Holes 5 mm - pocket 13 mm deep", group: 0, layer: HOLES, kind: "pocket", depth: 13, tool: small }),
      path_({ name: "2. Holes 3.18 mm - drill 10 mm deep", group: 0, layer: PINS, kind: "drill", depth: 10, tool: small }),
      path_({ name: "3. Dados and grooves - pocket 6.35 mm deep", group: 1, layer: POCKET, kind: "pocket", depth: 6.35, tool: big }),
      path_({ name: "4. Openings - inside, through 19.55 mm", group: 1, layer: OPENING, kind: "contour", side: "inside", depth: T + 0.5, tool: big }),
      path_({ name: "5. Score the outlines - outside, 1.59 mm deep", group: 1, layer: SCORE, kind: "contour", side: "outside", depth: 1.59, tool: big }),
      path_({ name: "6. OFF - Outlines through, 19.55 mm", group: 2, layer: PROFILE, kind: "cutout", depth: T + 0.5, breakThrough: 0.5, tool: big, enabled: false }),
    ],
  };
}

/** The keys of every item of a kind, at every depth ("tool.diameter"), from a file's JSON. */
function keysOf(file: Uint8Array): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const walk = (v: unknown, at: string, into: Set<string>) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return;
    for (const [k, x] of Object.entries(v)) {
      into.add(at + k);
      walk(x, `${at}${k}.`, into);
    }
  };
  for (const it of readSource(file).items) {
    if (!it.json) continue;
    const kind = it.type === "toolpath" ? `toolpath:${String(it.json.type)}` : it.type;
    if (!out.has(kind)) out.set(kind, new Set());
    walk(it.json, "", out.get(kind)!);
  }
  return out;
}

describe("writeC2d", () => {
  const out = writeC2d(job());

  it("is a database real SQLite reads, with its indexes answering and nothing left over", () => {
    expect(out.length % 4096).toBe(0);
    withDb(out, (db) => {
      expect(integrity(db)).toEqual(["ok"]);
      expect(db.prepare("PRAGMA freelist_count").get()).toEqual({ freelist_count: 0 });
      const items = dump(db, "items") as { rid: number; uuid: string; type: string; version: string; sz: number; data: Uint8Array }[];
      expect(items.map((r) => r.rid)).toEqual(items.map((_, i) => i + 1));
      expect(items[items.length - 1]).toMatchObject({ uuid: "MODEL", type: "model", version: "model_2" });
      expect(db.prepare("SELECT seq FROM sqlite_sequence WHERE name='items'").get()).toEqual({ seq: items.length });
      for (const r of items) {
        expect(db.prepare("SELECT id FROM items WHERE uuid = ?").get(r.uuid)).toEqual({ id: r.rid });
        if (r.type !== "model") expect(unzlibSync(r.data).length).toBe(r.sz);
      }
      const params = Object.fromEntries(db.prepare("SELECT key, value FROM params").all().map((r) => [r.key, r.value]));
      expect(params).toMatchObject({ width: "1219.2", height: "1219.2", thickness: "19.05", num_toolpaths: "6", build_num: "876", zero_x: "0.0", zero_y: "0.0", zero_z: "0.0" });
      expect(db.prepare("SELECT name FROM sqlar ORDER BY name").all().map((r) => r.name)).toEqual(["all.svg", "background.png", "debug.txt", "notes.txt", "preview.svg"]);
      const svg = db.prepare("SELECT sz, data FROM sqlar WHERE name='all.svg'").get() as { sz: number; data: Uint8Array };
      const text = new TextDecoder().decode(unzlibSync(svg.data));
      expect(text.length).toBe(svg.sz);
      expect(text.match(/<path /g)?.length).toBe(9);
      expect(text).toContain('<path d="M0 4608 L4608 4608 L4608 0 L0 0 L0 4608 Z " stroke="black" stroke-width="1" fill="none" />');
    });
  });

  it("every item has exactly the keys Carbide Create writes for its kind", () => {
    const real = new Map<string, Set<string>>();
    for (const f of fixtures) for (const [k, v] of keysOf(f)) real.set(k, new Set([...(real.get(k) ?? []), ...v]));
    const mine = keysOf(out);
    expect([...mine.keys()].sort()).toEqual(["element", "layer", "toolpath:contour", "toolpath:cutout", "toolpath:drilling_toolpath", "toolpath:pocket_toolpath", "toolpath_group"]);
    for (const [kind, keys] of mine) expect([...keys].sort(), kind).toEqual([...real.get(kind)!].sort());
  });

  it("keeps each item's JSON in Carbide Create's layout: sorted keys, 4 spaces, a last newline", () => {
    const row = withDb(out, (db) => db.prepare("SELECT data FROM items WHERE type='toolpath_group' LIMIT 1").get()) as { data: Uint8Array };
    const text = new TextDecoder().decode(unzlibSync(row.data));
    expect(text).toMatch(/^\{\n    "enabled": true,\n    "expanded": true,\n    "name": "1 - 1\/8 in end mill",\n    "uuid": "\{[0-9a-f-]{36}\}"\n\}\n$/);
  });

  it("reads back as the job: the layers, shapes and toolpaths, their bits, depths, sides and order", () => {
    const m = decodeC2d(out);
    expect(m.unreadable).toEqual([]);
    expect([m.width, m.height, m.thickness]).toEqual([1219.2, 1219.2, T]);
    expect(m.layers.map((l) => l.name)).toEqual(["DEFAULT", "STOCK", PROFILE, OPENING, SCORE, POCKET, HOLES, PINS]);
    expect(m.shapes.map((s) => s.layerName)).toEqual(["STOCK", PROFILE, PROFILE, SCORE, SCORE, OPENING, POCKET, HOLES, PINS]);
    expect(m.toolpaths.map((t) => [t.name, t.type, t.enabled, t.toolDiameter, t.depth, t.offsetDir, t.stockToLeave, t.toolNumber, t.toolVendor])).toEqual([
      ["1. Holes 5 mm - pocket 13 mm deep", "pocket_toolpath", true, 3.175, 13, null, 0, "1", "Sawhorse"],
      ["2. Holes 3.18 mm - drill 10 mm deep", "drilling_toolpath", true, 3.175, 10, null, 0, "1", "Sawhorse"],
      ["3. Dados and grooves - pocket 6.35 mm deep", "pocket_toolpath", true, 6.35, 6.35, null, 0, "2", "Sawhorse"],
      ["4. Openings - inside, through 19.55 mm", "contour", true, 6.35, 19.55, -1, 0, "2", "Sawhorse"],
      ["5. Score the outlines - outside, 1.59 mm deep", "contour", true, 6.35, 1.59, 1, 0, "2", "Sawhorse"],
      ["6. OFF - Outlines through, 19.55 mm", "cutout", false, 6.35, 19.55, null, 0, "2", "Sawhorse"],
    ]);
    expect(m.toolpaths.map((t) => [t.feed, t.plunge, t.rpm, t.passDepth, t.stepover])).toEqual([
      [1524, 381, 18000, 1.143, 1.5875], [1524, 381, 18000, 1.143, 1.5875], [1905, 381, 18000, 1.524, 3.175], [1905, 381, 18000, 1.524, 3], [1905, 381, 18000, 1.524, 3], [1905, 381, 18000, 1.524, null],
    ]);
    expect(m.toolpaths[5].breakThrough).toBe(0.5);
  });

  it("draws a shape as Carbide Create does: a closed run of lines, and a circle as four curves", () => {
    const m = decodeC2d(out);
    expect(m.shapes[1]).toMatchObject({ points: [[12.7, 12.7], [600, 12.7], [600, 900], [12.7, 900], [12.7, 12.7], [12.7, 12.7]], pointType: [0, 1, 1, 1, 1, 4], position: [0, 0], tabs: 0 });
    const c = m.shapes[7];
    expect(c.pointType).toEqual([0, 3, 3, 3, 3, 4]);
    expect(c.points).toEqual([[302.5, 600], [300, 602.5], [297.5, 600], [300, 597.5], [302.5, 600], [302.5, 600]]);
    expect(c.cp1[1][1]).toBeCloseTo(600 + 2.5 * 0.5522847498, 9);
  });

  it("passes Sawhorse's own check: the outline it leaves switched off is scored, so it is left for the saw", () => {
    const r = checkC2d(out, { hold: "skin", through: 0.5, chips: true });
    expect(r.ready).toBe(true);
    expect(r.warnings).toEqual([{ layer: "PROFILE_THRU", text: "no toolpath cuts the outlines: they are left for the saw, and every part is scored", fix: "Cut each part on the part side of its score line" }]);
  });

  it("writes new ids every time, and the same job otherwise", () => {
    const again = decodeC2d(writeC2d(job()));
    const first = decodeC2d(out);
    expect(again.shapes.map((s) => s.id)).not.toEqual(first.shapes.map((s) => s.id));
    expect(again.toolpaths.map((t) => ({ ...t, layers: [] }))).toEqual(first.toolpaths.map((t) => ({ ...t, layers: [] })));
  });

  it("refuses a job it cannot write exactly", () => {
    const bad = (change: (j: WriteJob) => void, why: RegExp) => {
      const j = job();
      change(j);
      expect(() => writeC2d(j)).toThrow(why);
      expect(() => writeC2d(j)).toThrow(CannotWriteError);
    };
    bad((j) => (j.thickness = 0), /size and thickness/);
    bad((j) => (j.layers[1].name = "STOCK"), /empty, taken or DEFAULT/);
    bad((j) => j.shapes.push(rect("NOPE", 0, 0, 1, 1)), /not one of the job's layers/);
    bad((j) => (j.shapes[1] = { layer: PROFILE, kind: "poly", points: [[0, 0], [1, 1]] }), /not a closed outline/);
    bad((j) => (j.toolpaths[0].layer = "NOPE"), /not one of the job's layers/);
    bad((j) => (j.toolpaths[0].group = 7), /in no group/);
    bad((j) => (j.toolpaths[0].feed = 0), /not more than 0/);
    bad((j) => (j.toolpaths[0].passDepth = Number.NaN), /not more than 0/);
    bad((j) => (j.toolpaths[5].depth = 25), /not the sheet plus its break-through/);
    bad((j) => j.toolpaths.reverse(), /order of their groups/);
  });
});
