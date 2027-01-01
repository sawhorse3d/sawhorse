// #237: what a diagram writes on each part, and that it fits. Widths are the real ones:
// Helvetica's for the booklet (`textWidth`), an upper bound of the monospace fonts for the
// pane (`monoWidth`).
import { describe, expect, it } from "vitest";
import type { Placement } from "../kernel/types";
import { readPdf, textWidth } from "../cutlist/pdf";
import { nestingPdf } from "./booklet";
import { boardPiece, gluedNesting, sheetPiece, smallNesting } from "./fixture";
import { monoWidth, partLines, partText, type LineOptions, type PartText, type TextLine } from "./labels";

const pane = (over: Partial<LineOptions> = {}): LineOptions => ({ label: 13, max: 11, min: 9, pad: 3, width: monoWidth, ...over });
const paper = (over: Partial<LineOptions> = {}): LineOptions => ({ label: 8, max: 8, min: 6, pad: 3, width: (s, size, role) => textWidth(s, size, role === "label"), ...over });
/** The lines as read: "4a 34 1/2 | Leg". */
const read = (lines: TextLine[]) => lines.map((l) => l.words.map((t) => t.text).join(" ")).join(" | ");
const leg: PartText = { label: "4a", size: "34 1/2", name: "Leg" };

describe("what a part says (#237)", () => {
  const q = boardPiece().placements[0];
  it("its length on a board, its width x length on a sheet or lying across a board, as the list under it has them", () => {
    expect(partText({ kind: "board" }, q, "sixteenth")).toEqual({ label: "1a", size: "34 1/2", name: "Shelf" });
    expect(partText({ kind: "sheet" }, sheetPiece().placements[0], "sixteenth")).toEqual({ label: "2", size: "34 1/2 × 71 1/4", name: "Back panel" });
    expect(partText({ kind: "board" }, { ...q, turned: true }, "sixteenth").size).toBe("11 × 34 1/2");
  });
  it("in millimetres and in decimal inches, and a glue-up's strip at the strip's width", () => {
    expect(partText({ kind: "board" }, q, "half_mm").size).toBe("876.5");
    expect(partText({ kind: "board" }, q, { r: "sixteenth", style: "decimal" }).size).toBe("34.5");
    const strip: Placement = { ...gluedNesting().pieces[0].placements[1], turned: true };
    expect(partText({ kind: "board" }, strip, "sixteenth")).toEqual({ label: "1a.2", size: "3 1/8 × 34 1/2", name: "Shelf" });
  });
});

describe("which lines fit (#237)", () => {
  it("one line on a long thin board, more lines where there is height", () => {
    expect(read(partLines(121, 17, leg, pane()))).toBe("4a 34 1/2 Leg");
    expect(read(partLines(121, 34, leg, pane()))).toBe("4a 34 1/2 | Leg");
    expect(read(partLines(121, 60, leg, pane()))).toBe("4a | 34 1/2 | Leg");
    expect(read(partLines(250, 120, { label: "2", size: "34 1/2 × 71 1/4", name: "Back panel" }, pane()))).toBe("2 | 34 1/2 × 71 1/4 | Back panel");
  });
  it("leaves out the name before the length, and each of them whole", () => {
    expect(read(partLines(90, 17, leg, pane()))).toBe("4a 34 1/2");
    expect(read(partLines(40, 17, leg, pane()))).toBe("4a");
    const long = { ...leg, name: "Adjustable shelf, left-hand carcass, upper bay" };
    expect(read(partLines(121, 60, long, pane()))).toBe("4a | 34 1/2");
    // The length has no room, the name has.
    expect(read(partLines(60, 60, { label: "2", size: "34 1/2 × 71 1/4", name: "Back" }, pane()))).toBe("2 | Back");
  });
  it("at the edge: a line goes in at exactly its width and its padding, and not a hair under", () => {
    const need = monoWidth("4a", 13) + monoWidth("34 1/2", 9) + 0.9 * 13 + 6;
    const nameless = { ...leg, name: "" };
    expect(read(partLines(need + 1e-6, 17, nameless, pane()))).toBe("4a 34 1/2");
    expect(read(partLines(need - 1e-3, 17, nameless, pane()))).toBe("4a");
  });
  it("writes the rest no larger than the label, and nothing but the label where that is under the smallest size", () => {
    const small = partLines(121, 12.2, leg, pane({ label: 9.8 }));
    expect(read(small)).toBe("4a 34 1/2 Leg");
    expect(Math.max(...small[0].words.map((t) => t.size))).toBe(9.8);
    expect(read(partLines(121, 10, leg, pane({ label: 8 })))).toBe("4a");
  });
  it("a part with no name says the rest", () => {
    expect(read(partLines(121, 60, { ...leg, name: "" }, pane()))).toBe("4a | 34 1/2");
  });
  it("keeps clear of what is written already", () => {
    const at = { x: 1.5, y: 1, w: 3, h: 5.5 };
    const w = textWidth("4a", 8, true) + textWidth("34 1/2", 6) + 0.9 * 8 + 7;
    expect(read(partLines(w, 10, { ...leg, name: "" }, paper()))).toBe("4a 34 1/2");
    expect(read(partLines(w, 10, { ...leg, name: "" }, paper({ avoid: [at] })))).toBe("4a");
  });

  // Every size of part, short and long texts, both widths: the label is there at its size, and
  // nothing else is under the smallest size, past an edge, over another line, or cut.
  it("whatever the part's size, every line is whole and inside it", () => {
    const texts: PartText[] = [leg, { label: "12ab", size: "876.5", name: "Side" }, { label: "104b.2", size: "23 15/16 × 95 31/32", name: "Adjustable shelf, left-hand carcass" }, { label: "7", size: "609.5 × 1219", name: "抽屉侧板" }];
    let more = 0;
    for (const base of [pane(), paper()])
      for (const t of texts)
        for (let w = 2; w < 330; w += 7)
          for (let h = 2; h < 130; h += 3) {
            const label = Math.min(base.label, (w * 0.9) / (t.label.length * 0.62), h * 0.8);
            const o = { ...base, label };
            const lines = partLines(w, h, t, o);
            const words = lines.flatMap((l) => l.words);
            expect(words[0]).toMatchObject({ role: "label", text: t.label, size: label });
            for (const x of words) expect(x.text).toBe(t[x.role]);
            if (words.length === 1) continue;
            more++;
            let bottom = 0;
            for (const l of lines) {
              const s = Math.max(...l.words.map((x) => x.size));
              expect(l.y - 0.74 * s).toBeGreaterThanOrEqual(bottom - 1e-9);
              bottom = l.y + 0.22 * s;
              expect(bottom).toBeLessThanOrEqual(h);
              let left = o.pad - 1e-9;
              for (const x of l.words) {
                expect(x.x).toBeGreaterThanOrEqual(left);
                left = x.x + o.width(x.text, x.size, x.role);
                if (x.role !== "label") expect(x.size).toBeGreaterThanOrEqual(o.min);
                expect(x.size).toBeLessThanOrEqual(label);
              }
              expect(left).toBeLessThanOrEqual(w - o.pad + 1e-6);
            }
          }
    expect(more).toBeGreaterThan(1000);
    // About 16,000 labels: 2.2 s when it runs alone, over the usual 5 s beside the whole suite.
  }, 20_000);
});

describe("the booklet's diagrams (#237)", () => {
  it("each part has its label, its length and its name; a long name is left out whole", () => {
    const n = smallNesting();
    n.pieces[0].placements[1].name = "A shelf with a name far too long to go on any part of a board this size, in one line or in three of them, at any size";
    const pages = readPdf(nestingPdf(n, "Bookshelf", "sixteenth")).text;
    const board = pages.find((t) => t[0].startsWith("Bookshelf: Board"))!;
    const drawn = board.slice(0, board.indexOf("Parts (2)"));
    expect(drawn.filter((t) => ["1a", "1b", "34 1/2", "Shelf"].includes(t))).toEqual(["1a", "34 1/2", "Shelf", "1b", "34 1/2"]);
    expect(drawn.some((t) => t.includes("A shelf") || t.includes("..."))).toBe(false);
    const sheet = pages.find((t) => t[0].startsWith("Bookshelf: Sheet"))!;
    expect(sheet.slice(0, sheet.indexOf("Parts (1)"))).toEqual(expect.arrayContaining(["2", "34 1/2 × 71 1/4", "Back panel"]));
  });
});
