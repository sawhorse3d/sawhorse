// The sheet DXF checker (dxfVerify.ts) on hand-written DXF text, one case per problem code, and on
// the writer's own output in both flavours. Everything is millimetres in the checker's text.
import { describe, expect, it } from "vitest";
import { checkSheetDxf, parseDxfEntities, type SheetCheckOptions } from "./dxfVerify";
import { nestingDxf, pocketOvercut } from "./dxf";
import { smallNesting, sheetPiece } from "./fixture";
import type { BlankFeatures } from "./machine";
import type { Nesting, Placement, StockPiece } from "../kernel/types";

type Flavour = "lwpolyline" | "r12";
type Pt = [number, number];

const SHEET = { length: 500, width: 250 };
const OPTS: SheetCheckOptions = { sheet: SHEET, profileBit: 6.35, overcut: 4.5 };
const codes = (text: string, o: SheetCheckOptions = OPTS) => checkSheetDxf(text, o).map((p) => p.code);

// Two 100 x 200 parts on a 500 x 250 sheet, the first at x 20..120 and the second `gap` mm further.
const A: Pt[] = [
  [20, 20],
  [120, 20],
  [120, 220],
  [20, 220],
];
const rectAt = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const bAt = (gap: number): Pt[] => rectAt(120 + gap, 20, 220 + gap, 220);

// ---- hand-written DXF --------------------------------------------------------------------------

/** One polyline in either flavour: LWPOLYLINE, or R12 POLYLINE with VERTEX entities and SEQEND. */
function poly(flav: Flavour, layer: string, pts: Pt[], closed = true): string[] {
  const flag = closed ? "1" : "0";
  if (flav === "lwpolyline") {
    return ["0", "LWPOLYLINE", "8", layer, "90", String(pts.length), "70", flag, ...pts.flatMap(([x, y]) => ["10", String(x), "20", String(y)])];
  }
  // The R12 header carries its own 10/20 (0,0): those are not vertices.
  return [
    "0", "POLYLINE", "8", layer, "66", "1", "10", "0", "20", "0", "70", flag,
    ...pts.flatMap(([x, y]) => ["0", "VERTEX", "8", layer, "10", String(x), "20", String(y)]),
    "0", "SEQEND", "8", layer,
  ];
}

function circle(layer: string, x: number, y: number, r: number): string[] {
  return ["0", "CIRCLE", "8", layer, "10", String(x), "20", String(y), "40", String(r)];
}

/** A whole file: the header (with $INSUNITS unless `units` is null) and the entities. */
function doc(ents: string[][], units: string | null = "4"): string {
  const header = ["0", "SECTION", "2", "HEADER"];
  if (units !== null) header.push("9", "$INSUNITS", "70", units);
  header.push("0", "ENDSEC");
  return [...header, "0", "SECTION", "2", "ENTITIES", ...ents.flat(), "0", "ENDSEC", "0", "EOF"].join("\n") + "\n";
}

/** The sheet's outline, then two parts `gap` mm apart on PROFILE_THRU. */
function twoParts(flav: Flavour, gap: number, profileLayer = "PROFILE_THRU"): string[][] {
  return [poly(flav, "STOCK", rectAt(0, 0, 500, 250)), poly(flav, profileLayer, A), poly(flav, profileLayer, bAt(gap))];
}

describe("parsing", () => {
  it("reads LWPOLYLINE: layer, closed flag, vertices", () => {
    const es = parseDxfEntities(doc([poly("lwpolyline", "PROFILE_THRU", A), poly("lwpolyline", "PROFILE_THRU", A.slice(0, 3), false)]));
    expect(es).toEqual([
      { layer: "PROFILE_THRU", kind: "poly", closed: true, points: A },
      { layer: "PROFILE_THRU", kind: "poly", closed: false, points: A.slice(0, 3) },
    ]);
  });

  it("reads R12 POLYLINE with its VERTEX entities, and ignores the header's 10/20 and SEQEND", () => {
    const es = parseDxfEntities(doc([poly("r12", "POCKET_6P35MM", A)]));
    expect(es).toEqual([{ layer: "POCKET_6P35MM", kind: "poly", closed: true, points: A }]);
    expect(parseDxfEntities(doc([poly("r12", "PROFILE_THRU", A, false)]))[0].closed).toBe(false);
  });

  it("reads CIRCLE and skips TEXT and the header", () => {
    const text = doc([["0", "TEXT", "8", "LABELS", "10", "5", "20", "5", "40", "3", "1", "A"], circle("DRILL_D5MM_THRU", 70, 70, 2.5)]);
    expect(parseDxfEntities(text)).toEqual([
      { layer: "DRILL_D5MM_THRU", kind: "circle", closed: true, points: [], center: [70, 70], radius: 2.5 },
    ]);
  });
});

describe("hand-written sheets, one problem code each", () => {
  it("a clean sheet in either flavour has no problems", () => {
    expect(checkSheetDxf(doc(twoParts("lwpolyline", 9.525)), OPTS)).toEqual([]);
    expect(checkSheetDxf(doc(twoParts("r12", 9.525)), OPTS)).toEqual([]);
  });

  it("units: not millimetres, or undeclared", () => {
    expect(codes(doc(twoParts("lwpolyline", 9.525), "3"))).toEqual(["units"]);
    expect(codes(doc(twoParts("lwpolyline", 9.525), null))).toEqual(["units"]);
  });

  it("stock: a sheet outline that is not the sheet, or no outline at all", () => {
    const wide = [poly("lwpolyline", "STOCK", rectAt(0, 0, 400, 250)), ...twoParts("lwpolyline", 9.525).slice(1)];
    expect(codes(doc(wide))).toEqual(["stock"]);
    expect(codes(doc(twoParts("lwpolyline", 9.525).slice(1)))).toEqual(["stock"]);
  });

  it("stock: an inner trim rectangle is the trim line; parts outside it are 'outside'", () => {
    const inset = (x: number) => [poly("lwpolyline", "STOCK", rectAt(0, 0, 500, 250)), poly("lwpolyline", "STOCK", rectAt(x, x, 500 - x, 250 - x))];
    expect(codes(doc([...inset(12.7), ...twoParts("lwpolyline", 9.525).slice(1)]))).toEqual([]);
    expect(codes(doc([...inset(10), ...twoParts("lwpolyline", 9.525).slice(1)]))).toEqual([]);
    // Both parts start at y 20, so both lie outside a trim line at 30.
    expect(codes(doc([...inset(30), ...twoParts("lwpolyline", 9.525).slice(1)]))).toEqual(["outside", "outside"]);
  });

  it("open: a polyline on a cutting layer that is not closed, or has under three vertices", () => {
    const openProfile = [poly("lwpolyline", "STOCK", rectAt(0, 0, 500, 250)), poly("lwpolyline", "PROFILE_THRU", A, false)];
    expect(codes(doc(openProfile))).toEqual(["open"]);
    const two = [poly("lwpolyline", "STOCK", rectAt(0, 0, 500, 250)), poly("r12", "POCKET_6P35MM", [[50, 50], [60, 60]])];
    expect(codes(doc(two))).toEqual(["open"]);
  });

  it("outside: a part that reaches past the sheet", () => {
    const off = [poly("lwpolyline", "STOCK", rectAt(0, 0, 500, 250)), poly("lwpolyline", "PROFILE_THRU", rectAt(480, 20, 580, 220))];
    expect(codes(doc(off))).toEqual(["outside"]);
  });

  it("spacing: 9.525 mm is enough, 3.175 mm and touching are not", () => {
    expect(codes(doc(twoParts("lwpolyline", 9.525)))).toEqual([]);
    expect(codes(doc(twoParts("lwpolyline", 3.175)))).toEqual(["spacing"]);
    expect(codes(doc(twoParts("lwpolyline", 0)))).toEqual(["spacing"]);
    const msg = checkSheetDxf(doc(twoParts("lwpolyline", 3.175)), OPTS)[0].text;
    expect(msg).toMatch(/3\.1[78] mm apart/);
    expect(msg).toContain("7.94 mm");
    expect(msg).toContain("PROFILE_THRU");
  });

  it("spacing: a tool suffix on the layer does not change the kind", () => {
    expect(codes(doc(twoParts("r12", 3.175, "PROFILE_THRU__MY_BIT_D6P35MM")))).toEqual(["spacing"]);
  });

  it("nested: one part inside another", () => {
    const inner = [poly("lwpolyline", "STOCK", rectAt(0, 0, 500, 250)), poly("lwpolyline", "PROFILE_THRU", A), poly("lwpolyline", "PROFILE_THRU", rectAt(50, 50, 60, 60))];
    expect(codes(doc(inner))).toContain("nested");
  });

  it("orphan: a pocket or a drill with no part around it", () => {
    const pocket = [...twoParts("lwpolyline", 9.525), poly("r12", "POCKET_6P35MM", rectAt(300, 100, 320, 110))];
    expect(codes(doc(pocket))).toEqual(["orphan"]);
    const drill = [...twoParts("lwpolyline", 9.525), circle("DRILL_D5MM_THRU", 300, 100, 2.5)];
    expect(codes(doc(drill))).toEqual(["orphan"]);
  });

  it("overcut: a pocket 4.5 mm past its part's edge is fine, 6 mm past is not", () => {
    const at = (x1: number) => [...twoParts("lwpolyline", 9.525), poly("lwpolyline", "POCKET_6.35MM", rectAt(60, 100, x1, 110))];
    expect(codes(doc(at(124.5)))).toEqual([]);
    expect(codes(doc(at(126)))).toEqual(["overcut"]);
  });

  it("overcut is measured square-wise: a pocket that ends at a part's corner, drawn past it in x and in y, is fine (4.4 mm each way is 6.2 mm as the crow flies)", () => {
    const corner = (e: number) => [...twoParts("lwpolyline", 9.525), poly("lwpolyline", "POCKET_6.35MM", rectAt(100, 200, 120 + e, 220 + e))];
    expect(codes(doc(corner(4.4)))).toEqual([]);
    expect(codes(doc(corner(4.5)))).toEqual([]);
    expect(codes(doc(corner(6)))).toEqual(["overcut"]);
  });

  it("intrudes: a pocket that reaches into the neighbouring part", () => {
    const into = [...twoParts("lwpolyline", 9.525), poly("lwpolyline", "POCKET_6.35MM", rectAt(60, 100, 131, 110))];
    expect(codes(doc(into))).toContain("intrudes");
  });

  it("hole: an opening that runs out of its part, or a round one that does", () => {
    const rect = [...twoParts("lwpolyline", 9.525), poly("lwpolyline", "CUTOUT_THRU", rectAt(100, 100, 125, 110))];
    expect(codes(doc(rect))).toEqual(["hole"]);
    const round = [...twoParts("lwpolyline", 9.525), circle("CUTOUT_THRU", 118, 100, 5)];
    expect(codes(doc(round))).toEqual(["hole"]);
    const fine = [...twoParts("lwpolyline", 9.525), circle("CUTOUT_THRU", 70, 100, 5), circle("DRILL_D10MM_THRU", 70, 70, 2.5)];
    expect(codes(doc(fine))).toEqual([]);
    const drillOut = [...twoParts("lwpolyline", 9.525), circle("DRILL_D5MM_10MM", 118.5, 100, 2.5)];
    expect(codes(doc(drillOut))).toEqual(["hole"]);
  });

  it("intrudes: a drill hole near the next part", () => {
    const near = [...twoParts("lwpolyline", 9.525), circle("DRILL_D5MM_THRU", 127, 100, 2.5)];
    expect(codes(doc(near))).toContain("intrudes");
  });

  it("a hundred parts in a grid are checked, and a tight pair among them is found", () => {
    const grid: Pt[][] = [];
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 10; c++) {
        const x = 20 + c * (50 + 9.525);
        const y = 20 + r * (50 + 9.525);
        grid.push(rectAt(x, y, x + 50, y + 50));
      }
    }
    const ents = [poly("lwpolyline", "STOCK", rectAt(0, 0, 1000, 1000)), ...grid.map((g) => poly("lwpolyline", "PROFILE_THRU", g))];
    const big = { ...OPTS, sheet: { length: 1000, width: 1000 } };
    const t0 = Date.now();
    expect(codes(doc(ents), big)).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(5000);
    // Move the part at column 1, row 0 left so it sits 3.175 mm from column 0.
    const moved = rectAt(20 + 50 + 3.175, 20, 20 + 100 + 3.175, 70);
    const tight = [ents[0], ents[1], poly("lwpolyline", "PROFILE_THRU", moved), ...ents.slice(3)];
    expect(codes(doc(tight), big)).toContain("spacing");
  });
});

// ---- the writer's own output -------------------------------------------------------------------

/** Two parts on one sheet (piece 0), as the writer's `piece` option takes them: the sheet 500 x 250 mm
 * with a 12.7 mm trim margin, the parts 100 x 200 mm, and `kerf` (metres) between them. */
function writerNesting(kerf: number): { n: Nesting; piece: StockPiece } {
  const place = (tag: string, x: number): Placement => ({
    row: 0,
    copy: 1,
    tag,
    name: `Part ${tag}`,
    item: { node: 1 },
    x,
    y: 0.0127,
    dx: 0.1,
    dy: 0.2,
    turned: false,
    grain: "length",
    size: [0.0127, 0.2, 0.1],
  });
  const xA = 0.0127;
  const xB = xA + 0.1 + kerf;
  const piece: StockPiece = {
    ...sheetPiece(),
    index: 1,
    length: 0.5,
    width: 0.25,
    kerf,
    trim: 0.0127,
    usable: [0.0127, 0.0127, 0.4873, 0.2373],
    placements: [place("A", xA), place("B", xB)],
    cuts: [],
  };
  return { n: { ...smallNesting(), pieces: [piece], unplaced: [] }, piece };
}

/** Measured features for each part: a pocket along its left edge, one along its right edge (both
 * reach the edge, so the writer's overcut applies), a pocket inside, and a drill. Blank metres. */
function features(): BlankFeatures {
  return {
    profile: null,
    cutouts: [],
    skipped: false,
    flip: { pockets: [], drills: [] },
    pockets: [
      { loop: [[0.0, 0.12], [0.03, 0.12], [0.03, 0.14], [0.0, 0.14]], depth: 0.006 },
      { loop: [[0.07, 0.05], [0.1, 0.05], [0.1, 0.07], [0.07, 0.07]], depth: 0.006 },
      { loop: [[0.03, 0.02], [0.05, 0.02], [0.05, 0.04], [0.03, 0.04]], depth: 0.006 },
    ],
    drills: [{ loop: [], center: [0.05, 0.1], diameter: 0.005, depth: 0.012, through: false }],
  };
}

function writerOpts(piece: StockPiece): SheetCheckOptions {
  return { sheet: SHEET, profileBit: 6.35, overcut: pocketOvercut(piece) * 1000 };
}

describe("the writer's own output", () => {
  for (const flav of ["lwpolyline", "r12"] as const) {
    it(`${flav}: with features, kerf 9.525 mm is clean and 3.175 mm has a spacing problem`, () => {
      const wide = writerNesting(0.009525);
      const text = nestingDxf(wide.n, flav, new Map([["A", features()], ["B", features()]]), { piece: 0, overcut: true });
      expect(parseDxfEntities(text).filter((e) => e.layer === "PROFILE_THRU")).toHaveLength(2);
      expect(checkSheetDxf(text, writerOpts(wide.piece))).toEqual([]);

      const tight = writerNesting(0.003175);
      const text2 = nestingDxf(tight.n, flav, new Map([["A", features()], ["B", features()]]), { piece: 0, overcut: true });
      expect(checkSheetDxf(text2, writerOpts(tight.piece)).map((p) => p.code)).toEqual(["spacing"]);
    });

    it(`${flav}: rectangles only (no features) at kerf 9.525 mm is clean`, () => {
      const { n, piece } = writerNesting(0.009525);
      expect(checkSheetDxf(nestingDxf(n, flav, undefined, { piece: 0, overcut: true }), writerOpts(piece))).toEqual([]);
    });
  }
});
