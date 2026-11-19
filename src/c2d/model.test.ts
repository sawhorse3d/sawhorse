import { readFileSync } from "node:fs";
import path from "node:path";
import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { decodeC2d, NotC2dError } from "./model";

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const load = (n: string) => new Uint8Array(readFileSync(path.join(dir, n)));

/** Offsets of the zlib streams in a file (78 01 is the header Carbide Create writes). */
function streams(b: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < b.length; i++) if (b[i] === 0x78 && b[i + 1] === 0x01) out.push(i);
  return out;
}
/** The offset of the item whose JSON contains `needle`. */
function find(b: Uint8Array, needle: string): number {
  for (const at of streams(b)) {
    try {
      if (new TextDecoder().decode(unzlibSync(b.subarray(at, at + 4000))).includes(needle)) return at;
    } catch {
      /* not a stream */
    }
  }
  throw new Error(`no item with ${needle}`);
}

describe("decodeC2d on a real file", () => {
  it("reads the stock, the layers, the shapes and the toolpaths in list order", () => {
    const m = decodeC2d(load("test-3-4-01.c2d"));
    expect([m.width, m.height, m.thickness]).toEqual([1219.2, 1219.2, 19.075]);
    expect(m.unreadable).toEqual([]);
    expect(m.layers.map((l) => l.name.split("__")[0])).toEqual(["DEFAULT", "STOCK", "PROFILE_THRU", "POCKET_7.94MM", "POCKET_6.35MM", "DRILL_D5MM_11.5MM", "DRILL_D5MM_13MM"]);
    expect(m.shapes.length).toBe(26);
    expect(m.toolpaths.map((t) => [t.id, t.type, t.enabled, t.depth, Number(t.stockToLeave.toFixed(3)), t.toolDiameter])).toEqual([
      [35, "drilling_toolpath", true, 11.5, 0.508, 3.175],
      [36, "drilling_toolpath", true, 13, 0.381, 3.175],
      [37, "pocket_toolpath", true, 7.94, 0.5, 6.35],
      [38, "pocket_toolpath", true, 6.35, 0.5, 6.35],
      [39, "cutout", true, 19.075, 0, 6.35],
    ]);
    const layer = new Map(m.layers.map((l) => [l.key, l.name.split("__")[0]]));
    expect(m.toolpaths.map((t) => t.layers.map((k) => layer.get(k)))).toEqual([["DRILL_D5MM_11.5MM"], ["DRILL_D5MM_13MM"], ["POCKET_7.94MM"], ["POCKET_6.35MM"], ["PROFILE_THRU"]]);
  });

  it("a cutout's depth is its cut depth plus its breakthrough; a disabled toolpath says so", () => {
    expect(decodeC2d(load("shifted-batch01.c2d")).toolpaths[4].depth).toBeCloseTo(19.0754, 6);
    const v3 = decodeC2d(load("hlaf-inve-v3.c2d"));
    expect(v3.toolpaths.map((t) => t.enabled)).toEqual([false, true, true]);
  });

  it("reads every fixture without leaving anything unreadable", () => {
    for (const f of ["2of3", "3of3-3-4", "half-inch", "half-inch-rotated", "hlaf-inve-v3", "quarter-inch", "rotated", "shifted-batch01", "test-3-4-01"]) {
      const m = decodeC2d(load(`${f}.c2d`));
      expect(m.unreadable, f).toEqual([]);
      expect(m.thickness, f).toBeGreaterThan(0);
    }
  });
});

describe("decodeC2d fails closed", () => {
  it("refuses a file that is not SQLite, or is SQLite without Carbide Create's tables", () => {
    expect(() => decodeC2d(new TextEncoder().encode("G21\n".repeat(300)))).toThrow(NotC2dError);
    expect(() => decodeC2d(load("synthetic.sqlite"))).toThrow(NotC2dError);
    expect(() => decodeC2d(new Uint8Array(0))).toThrow(NotC2dError);
  });

  it("an item whose zlib stream is damaged is listed, not skipped", () => {
    const b = load("quarter-inch.c2d");
    const at = find(b, '"type": "contour"');
    b[at + 6] ^= 0xff;
    b[at + 7] ^= 0xff;
    const m = decodeC2d(b);
    expect(m.unreadable).toEqual([expect.stringMatching(/^item \d+ \(toolpath\) cannot be read$/)]);
    expect(m.toolpaths).toEqual([]);
  });
});
