// #238: sheets and boards that come out the same are one diagram. Which ones do is decided on
// nestings from the real kernel (skipped, with a message, when it is not built, unless
// REQUIRE_KERNEL=1), each then made unlike by one thing at a time; the short form of the
// labels, the headings and the booklet's pages are read back.
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Nesting, Placement, StockPiece } from "../kernel/types";
import { readPdf, textWidth } from "../cutlist/pdf";
import { drawings, type Drawing } from "./alike";
import { nestingPdf } from "./booklet";
import { checkPdf } from "./checks";
import { boardPiece, gluedNesting, smallNesting } from "./fixture";
import { drawingCount, drawingNumber, drawingTitle, drawingYield, numbersText } from "./format";
import { kernelDoc, type TestPart } from "./kernelDoc";
import { placeLabel, shortTags } from "./labels";

const built = existsSync(path.resolve(__dirname, "../wasm/pkg/sawhorse_wasm_bg.wasm"));
if (!built && process.env.REQUIRE_KERNEL === "1") throw new Error("REQUIRE_KERNEL=1 but src/wasm/pkg is missing: run npm run wasm");

const IN = 0.0254;
const nest = async (parts: TestPart[], ops: object[] = []) => (await kernelDoc(parts, ops)).nest();
const seqs = (ds: Drawing[]) => ds.map((d) => d.pieces.map((p) => p.seq));
/** The label at each place of a diagram, in its short form. */
const labels = (d: Drawing) => d.parts.map((at) => shortTags(at.map((q) => q.tag)));
const leg = (copies: number): TestPart => ({ name: "Leg", size: [0.75, 3.5, 40], copies });

/** Every piece is in one diagram, once, and each place of a diagram has one part of each of
 * its pieces, where that piece has it. */
function checkWhole(n: Nesting, ds: Drawing[]) {
  expect(ds.flatMap((d) => d.pieces).sort((a, b) => a.index - b.index)).toEqual(n.pieces);
  expect(ds.map((d) => d.piece.index)).toEqual([...ds.map((d) => d.piece.index)].sort((a, b) => a - b));
  for (const d of ds) {
    expect(d.pieces[0]).toBe(d.piece);
    d.pieces.forEach((p, k) => expect(new Set(d.parts.map((at) => at[k]))).toEqual(new Set(p.placements)));
    for (const [i, at] of d.parts.entries())
      for (const q of at) {
        const first = d.piece.placements[i];
        expect([q.row, q.name, q.turned, q.strip]).toEqual([first.row, first.name, first.turned, first.strip]);
        for (const k of ["x", "y", "dx", "dy"] as const) expect(q[k]).toBeCloseTo(first[k], 9);
      }
  }
}

describe.skipIf(!built)("which pieces of stock are one diagram, through the kernel (#238)", () => {
  it("boards cut the same are one, two equal parts on each are two places, and the last board on its own is not", async () => {
    const n = await nest([leg(9)]);
    expect(n.pieces.map((p) => p.placements.length)).toEqual([2, 2, 2, 2, 1]);
    const ds = drawings(n.pieces);
    checkWhole(n, ds);
    expect(seqs(ds)).toEqual([[1, 2, 3, 4], [5]]);
    expect(ds[0].parts.map((at) => at.map((q) => q.tag))).toEqual([["1a", "1c", "1e", "1g"], ["1b", "1d", "1f", "1h"]]);
    expect(labels(ds[0])).toEqual(["1a,c..g", "1b,d..h"]);
    expect(ds.map(drawingNumber)).toEqual(["Boards 1 to 4 of 5 · 4 the same", "Board 5 of 5"]);
    expect(ds.map(drawingCount)).toEqual(["2 parts on each", "1 part"]);
    expect(ds.map((d) => drawingYield(d, "sixteenth"))).toEqual(["72.9% used · 0.72 sq ft waste each", "36.5% used · 1.69 sq ft waste"]);
  });

  it("boards that are not neighbours, and the strips of glue-ups", async () => {
    // A 15 in top 60 in long takes two boards, one a strip: each kind of strip is a diagram.
    const n = await nest([{ name: "Top", size: [0.75, 15, 60], copies: 4 }]);
    const ds = drawings(n.pieces);
    checkWhole(n, ds);
    expect(seqs(ds)).toEqual([[1, 3, 5, 7], [2, 4, 6, 8]]);
    expect(ds.map(labels)).toEqual([["1a-d.1"], ["1a-d.2"]]);
    expect(ds.map(drawingNumber)).toEqual(["Boards 1, 3, 5 and 7 of 8 · 4 the same", "Boards 2, 4, 6 and 8 of 8 · 4 the same"]);
    expect(ds.map(drawingCount)).toEqual(["1 strip of 1a-d on each", "1 strip of 1a-d on each"]);
    // 40 in long, both strips share a board.
    const short = await nest([{ name: "Top", size: [0.75, 15, 40], copies: 4 }]);
    const [d, ...rest] = drawings(short.pieces);
    checkWhole(short, [d, ...rest]);
    expect(rest).toEqual([]);
    expect(labels(d)).toEqual(["1a-d.1", "1a-d.2"]);
    expect(drawingCount(d)).toBe("1 part in 2 strips on each");
  });

  it("thirty copies: the letters run past z", async () => {
    const n = await nest([{ name: "Rail", size: [0.75, 3.5, 60], copies: 30 }]);
    const ds = drawings(n.pieces);
    checkWhole(n, ds);
    expect(ds.map(drawingNumber)).toEqual(["Boards 1 to 30 of 30 · 30 the same"]);
    expect(labels(ds[0])).toEqual(["1a-ad"]);
  });

  it("sheets", async () => {
    const n = await nest([{ name: "Panel", size: [0.25, 23, 47], copies: 9 }]);
    expect(n.pieces.map((p) => [p.kind, p.placements.length])).toEqual([["sheet", 4], ["sheet", 4], ["sheet", 1]]);
    const ds = drawings(n.pieces);
    checkWhole(n, ds);
    expect(ds.map(drawingNumber)).toEqual(["Sheets 1 and 2 of 3 · 2 the same", "Sheet 3 of 3"]);
    expect(labels(ds[0])).toEqual(["1a,e", "1b,f", "1c,g", "1d,h"]);
  });

  it("parts of the same size but another row, or a sixteenth shorter, or of another wood, are not the same", async () => {
    const rail = (name: string, l: number): TestPart => ({ name, size: [0.75, 3.5, l] });
    expect(seqs(drawings((await nest([rail("Front", 60), rail("Back", 60)])).pieces))).toEqual([[1], [2]]);
    expect(seqs(drawings((await nest([rail("Front", 60), rail("Front", 59.9375)])).pieces))).toEqual([[1], [2]]);
    const doc = await kernelDoc([{ ...rail("Front", 60), copies: 2 }]);
    expect(seqs(drawings(doc.nest().pieces))).toEqual([[1, 2]]);
    const oak = await kernelDoc([rail("Front", 60), rail("Back", 60)]);
    oak.op({ op: "set_stock", part: oak.cutList().rows[0].target, stock: "Oak", sheet: false });
    const n = oak.nest();
    expect(n.pieces.map((p) => p.material)).toEqual(expect.arrayContaining(["Oak", null]));
    expect(seqs(drawings(n.pieces))).toEqual([[1], [1]]);
  });

  it("a shop's worth of parts, with a trim and with the tightest layout, loses nothing", async () => {
    for (const [trim, algorithm] of [[0, "guillotine"], [0, "maxrects"], [0.01, "guillotine"]]) {
      const doc = await kernelDoc([
        { name: "Side", size: [0.75, 11.25, 71.25], copies: 6 },
        { name: "Shelf", size: [0.75, 11, 34.5], copies: 13 },
        { name: "Toe kick", size: [0.75, 3.5, 34.5], copies: 3 },
        { name: "Back", size: [0.25, 34.5, 71.25], copies: 3 },
        { name: "Bottom", size: [0.25, 14, 20], copies: 11 },
        { name: "Wide top", size: [0.75, 24.25, 60], copies: 3 },
      ]);
      doc.op({ op: "set_nest_settings", settings: { kerf: IN / 8, trim, algorithm } });
      const n = doc.nest();
      expect(n.pieces.every((p) => p.trim === trim)).toBe(true);
      const ds = drawings(n.pieces);
      checkWhole(n, ds);
      expect(ds.length).toBeLessThan(n.pieces.length);
      checkPdf(n, "Shelves");
    }
  });

  // Two boards alike from the kernel; the second is then changed by one thing.
  const M = 1e-6; // a thousandth of a millimetre: ten times what counts as the same
  const board: [string, (p: StockPiece) => void][] = [
    ["stock", (p) => (p.stock = "4/4 x 4 x 95")],
    ["material", (p) => (p.material = "Oak")],
    ["row of what to buy", (p) => (p.group += 1)],
    ["kind", (p) => (p.kind = "sheet")],
    ["length", (p) => (p.length += M)],
    ["width", (p) => (p.width -= M)],
    ["thickness", (p) => (p.thickness += M)],
    ["trim", (p) => (p.trim += M)],
    ["kerf", (p) => (p.kerf += M)],
    ["grain", (p) => (p.grain = "none")],
    ["usable area", (p) => (p.usable[2] -= M)],
    ["not all straight cuts", (p) => (p.guillotine = false)],
    ["a part's row", (p) => (p.placements[0].row += 1)],
    ["a part's place along", (p) => (p.placements[1].x += M)],
    ["a part's place across", (p) => (p.placements[1].y += M)],
    ["a part's length", (p) => (p.placements[1].dx -= M)],
    ["a part's width", (p) => (p.placements[1].dy -= M)],
    ["a part's way round", (p) => (p.placements[0].turned = true)],
    ["a strip of a glue-up", (p) => (p.placements[0].strip = { n: 1, of: 2 })],
    ["a part more", (p) => p.placements.push({ ...p.placements[0], x: 2 })],
    ["a part less", (p) => p.placements.pop()],
    ["a cut less", (p) => p.cuts.pop()],
    ["the order of the cuts", (p) => ([p.cuts[0], p.cuts[1]] = [{ ...p.cuts[1], n: 1 }, { ...p.cuts[0], n: 2 }])],
    ["a cut's direction", (p) => (p.cuts[0].dir = p.cuts[0].dir === "rip" ? "crosscut" : "rip")],
    ["a cut's place", (p) => (p.cuts[1].at += M)],
    ["a cut's start", (p) => (p.cuts[1].from += M)],
    ["a cut's end", (p) => (p.cuts[1].to -= M)],
    ["a cut's size", (p) => (p.cuts[1].size += M)],
    ["a trim cut", (p) => (p.cuts[0].trim = true)],
  ];
  it.each(board)("not the same: %s", async (_, change) => {
    const n = await nest([leg(4)]);
    expect(drawings(n.pieces)).toHaveLength(1);
    change(n.pieces[1]);
    expect(seqs(drawings(n.pieces))).toEqual([[1], [2]]);
  });

  it("rounding in a computed length is no difference, nor the order the parts are listed in", async () => {
    const n = await nest([leg(4)]);
    const p = n.pieces[1];
    for (const q of p.placements) q.x += 1e-10;
    p.length -= 1e-10;
    p.cuts[0].at += 1e-10;
    p.placements.reverse();
    const ds = drawings(n.pieces);
    checkWhole(n, ds);
    expect(ds).toHaveLength(1);
    expect(labels(ds[0])).toEqual(["1a,c", "1b,d"]);
  });

  it("strips of one part on one board and of two parts on another are not the same", async () => {
    const n = await nest([{ name: "Top", size: [0.75, 15, 40], copies: 2 }]);
    expect(drawings(n.pieces)).toHaveLength(1);
    const strip = n.pieces[1].placements[1];
    strip.tag = strip.tag.replace("1b", "1c");
    expect(drawings(n.pieces)).toHaveLength(2);
    // Whichever of the two is met first.
    expect(drawings([...n.pieces].reverse())).toHaveLength(2);
  });
});

describe("the short form of several labels (#238)", () => {
  const letters = (k: number): string => (k > 26 ? letters(Math.floor((k - 1) / 26)) : "") + String.fromCharCode(97 + ((k - 1) % 26));
  const tags = (copies: number[], strip = "") => copies.map((k) => `2${letters(k)}${strip}`);
  it.each([
    [[1], "2a"],
    [[1, 2], "2a,b"],
    [[1, 2, 3], "2a-c"],
    [[1, 2, 3, 4], "2a-d"],
    [[1, 3], "2a,c"],
    [[1, 3, 5], "2a,c,e"],
    [[1, 3, 5, 7], "2a,c..g"],
    [[2, 5, 8, 11, 14], "2b,e..n"],
    [[1, 2, 3, 6], "2a-c,f"],
    [[1, 2, 5, 6, 7, 9], "2a,b,e-g,i"],
    [[1, 3, 5, 8], "2a,c,e,h"],
    [[25, 26, 27, 28], "2y-ab"],
    [[24, 26, 28, 30], "2x,z..ad"],
    [[7, 5, 6], "2e-g"],
  ])("copies %j: %s", (copies, text) => {
    expect(shortTags(tags(copies))).toBe(text);
  });
  it("a strip's number goes with each", () => {
    expect(shortTags(tags([1, 2, 3, 4], ".1"))).toBe("2a-d.1");
    expect(shortTags(tags([1, 3], ".2"))).toBe("2a.2,c.2");
    expect(shortTags(tags([1, 3, 5, 7], ".2"))).toBe("2a.2,c.2..g.2");
  });
  it("tags it cannot read are given as they are", () => {
    expect(shortTags(["2", "3"])).toBe("2,3");
    expect(shortTags(["2a", "3b"])).toBe("2a,3b");
    expect(shortTags(["2a.1", "2b.2"])).toBe("2a.1,2b.2");
  });

  // Read back: every set of up to eleven copies says exactly the copies it stands for.
  it("says every piece it stands for, and no other", () => {
    const read = (text: string): number[] => {
      const n = (s: string) => [...s].reduce((t, c) => t * 26 + c.charCodeAt(0) - 96, 0);
      const steps = /^2([a-z]+),([a-z]+)\.\.([a-z]+)$/.exec(text);
      if (steps) {
        const [a, b, z] = steps.slice(1).map(n);
        return Array.from({ length: (z - a) / (b - a) + 1 }, (_, i) => a + i * (b - a));
      }
      return text
        .slice(1)
        .split(",")
        .flatMap((run) => {
          const [a, z = a] = run.split("-").map(n);
          return Array.from({ length: z - a + 1 }, (_, i) => a + i);
        });
    };
    for (let set = 1; set < 1 << 11; set++) {
      const copies = Array.from({ length: 11 }, (_, i) => i + 20).filter((_, i) => set & (1 << i));
      expect(read(shortTags(tags(copies)))).toEqual(copies);
    }
  });

  it("where it would have to be too small to read, the label is the row's number", () => {
    const all = tags([1, 3, 5, 7]);
    // 0.62 of its size a character, in a place `w` wide and 20 high, 10 at the most.
    const at = (w: number, h = 20) => (text: string) => Math.min(10, h, w / (text.length * 0.62));
    expect(placeLabel(all, at(60), 9)).toBe("2a,c..g");
    // Smaller than it could be, and still at the smallest size.
    expect(placeLabel(all, at(7 * 0.62 * 9 + 1e-9), 9)).toBe("2a,c..g");
    expect(placeLabel(all, at(7 * 0.62 * 9 - 0.01), 9)).toBe("2");
    expect(placeLabel(tags([1, 3], ".2"), at(20), 9)).toBe("2.2");
    // A place too low for that size whatever is written there loses nothing by the whole of it.
    expect(placeLabel(all, at(60, 5), 9)).toBe("2a,c..g");
    // One board: its tag, however small, as before.
    expect(placeLabel(["2a"], at(1), 9)).toBe("2a");
  });
});

describe("numbers in words (#238)", () => {
  it.each([
    [[1, 2, 3, 4], "1 to 4"],
    [[1, 2], "1 and 2"],
    [[1, 2, 5], "1, 2 and 5"],
    [[1, 2, 3, 5], "1 to 3 and 5"],
    [[1, 2, 3, 5, 7, 8, 9], "1 to 3, 5 and 7 to 9"],
    [[3], "3"],
  ])("%j: %s", (ns, text) => {
    expect(numbersText(ns)).toBe(text);
  });
});

/** The fixture's oak board `count` times over, the ones in `other` with a shorter second
 * shelf, then its sheet. */
function boards(count: number, other: number[]): Nesting {
  const n = smallNesting();
  const sheet = n.pieces[1];
  let copy = 0;
  const pieces = Array.from({ length: count }, (_, k): StockPiece => {
    const p = boardPiece();
    const placements = p.placements.map((q): Placement => ({ ...q, copy: ++copy, tag: `1${String.fromCharCode(96 + copy)}`, item: { node: 100 + copy } }));
    if (other.includes(k + 1)) placements[1] = { ...placements[1], row: 5, tag: `6${String.fromCharCode(97 + k)}`, name: "Cleat", dx: 0.2 };
    return { ...p, index: k + 1, seq: k + 1, count, placements };
  });
  n.pieces = [...pieces, { ...sheet, index: count + 1 }];
  return n;
}

describe("the booklet (#238)", () => {
  it("one page for boards cut the same, with every label, and one entry in its index", () => {
    const n = boards(6, [3, 4, 6]);
    const pdf = readPdf(nestingPdf(n, "Shop", "sixteenth"));
    checkPdf(n, "Shop");
    // The summary, then boards 1, 2 and 5, boards 3, 4 and 6 (the same but for the letters),
    // and the sheet.
    expect(pdf.pages).toBe(4);
    const [first, a, b, sheet] = pdf.text;
    expect([a, b, sheet].map((t) => t[0])).toEqual([
      "Shop: Boards 1, 2 and 5 of 6 · 3 the same · 4/4 x 12 x 96 · Oak",
      "Shop: Boards 3, 4 and 6 of 6 · 3 the same · 4/4 x 12 x 96 · Oak",
      "Shop: Sheet 1 of 1 · 4 x 8 sheet, 1/4",
    ]);
    expect([a, b, sheet].map((t) => t[1])).toEqual(["1 / 3", "2 / 3", "3 / 3"]);
    expect(a[2]).toContain("65.9% used · 2.73 sq ft waste each");
    expect(sheet[2]).not.toContain("each");
    // On the parts, and in the list under them.
    const drawn = a.slice(0, a.indexOf("Parts (2 on each)"));
    expect(drawn).toEqual(expect.arrayContaining(["1a,c,i", "1b,d,j", "34 1/2"]));
    expect(a).toEqual(expect.arrayContaining(["1a, 1c, 1i  Shelf  11 × 34 1/2 in", "1b, 1d, 1j  Shelf  11 × 34 1/2 in", "Cut sequence (4)"]));
    expect(sheet).toContain("Parts (1)");
    // The index: one line for each page, numbered as its corner is.
    const index = first.slice(first.indexOf("Stock pieces") + 1).join("\n");
    expect(index).toContain("1. Boards 1, 2 and 5 of 6 · 3 the same · 4/4 x 12 x 96 · Oak\n2 parts on each\n65.9% used · 2.73 sq ft waste each");
    expect(index).toContain("3. Sheet 1 of 1 · 4 x 8 sheet, 1/4\n1 part\n");
    expect(index.match(/^\d+\. /gm)).toEqual(["1. ", "2. ", "3. "]);
    // What to buy counts every board.
    expect(first.slice(0, first.indexOf("Stock pieces"))).toEqual(readPdf(nestingPdf({ ...n, pieces: n.pieces.slice(5) }, "Shop", "sixteenth")).text[0].slice(0, first.indexOf("Stock pieces")));
  });

  it("a long heading and a long list of labels take more lines, whole, inside the page", () => {
    const n = boards(1, []);
    const one = n.pieces[0];
    // Every other board of 120: too many numbers for a line.
    n.pieces = Array.from({ length: 120 }, (_, k) => ({ ...one, index: k + 1, seq: k + 1, count: 120, placements: one.placements.map((q, i) => ({ ...q, row: k % 2 ? 7 : 0, tag: `${k % 2 ? 8 : 1}${"abcdefghijklmnopqrstuvwxyz"[(2 * k + i) % 26]}` })) }));
    const pdf = readPdf(nestingPdf(n, "Shop", "sixteenth"));
    checkPdf(n, "Shop");
    expect(pdf.pages).toBe(3);
    const page = pdf.text[1];
    const heading = page.slice(0, page.indexOf("1 / 2")).join(" ");
    expect(heading).toBe(`Shop: ${drawingTitle(drawings(n.pieces)[0])}`);
    expect(page.indexOf("1 / 2")).toBeGreaterThan(1);
    for (const l of page.slice(0, page.indexOf("1 / 2"))) expect(textWidth(l, 14, true)).toBeLessThan(712 - 50 + 1e-9);
    expect(page.some((t) => t.endsWith("..."))).toBe(false);
    expect(pdf.text[0].join(" ")).toContain(drawingTitle(drawings(n.pieces)[0]));
    expect(pdf.text[0].some((t) => t.endsWith("..."))).toBe(false);
  });

  it("a glue-up's board on its own reads as it did", () => {
    const n = gluedNesting();
    expect(drawings(n.pieces).map(drawingTitle)).toEqual(["Board 1 of 1 · 4/4 x 12 x 96 · Oak", "Sheet 1 of 1 · 4 x 8 sheet, 1/4"]);
    expect(drawings(n.pieces).map(drawingCount)).toEqual(["2 parts in 3 pieces", "1 part"]);
  });
});
