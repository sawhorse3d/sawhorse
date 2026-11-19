// The sheet checker (dxfVerify.ts) on hand-written files for a sheet finished on the saw:
// NOTCH_THRU is a pocket against the part's outer rectangle, and SCORE_ lines are each a part's
// outer rectangle, closed, spaced like the profiles. Millimetres throughout.
import { describe, expect, it } from "vitest";
import { checkSheetDxf, type SheetCheckOptions } from "./dxfVerify";

type Pt = [number, number];
const OPTS: SheetCheckOptions = { sheet: { length: 500, width: 250 }, profileBit: 6.35, overcut: 4.5 };
const rectAt = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

const poly = (layer: string, pts: Pt[], closed = true) => ["0", "LWPOLYLINE", "8", layer, "90", String(pts.length), "70", closed ? "1" : "0", ...pts.flatMap(([x, y]) => ["10", String(x), "20", String(y)])];
const file = (...ents: string[][]) => ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES", ...ents.flat(), "0", "ENDSEC", "0", "EOF"].join("\n") + "\n";
const codes = (text: string) => checkSheetDxf(text, OPTS).map((p) => p.code);

// A 200 x 100 part at (20, 20) with a 50 x 30 notch at its low left corner, and a plain part 10 mm
// to its right.
const SIDE: Pt[] = [[20, 50], [70, 50], [70, 20], [220, 20], [220, 120], [20, 120]].map(([x, y]) => [x, y] as Pt);
const SIDE_BLANK = rectAt(20, 20, 220, 120);
const NOTCH = rectAt(20 - 4.5, 20 - 4.5, 70, 50);
const SHELF = rectAt(230, 20, 330, 120);
const stock = poly("STOCK", rectAt(0, 0, 500, 250));
const good = () => file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("NOTCH_THRU", NOTCH), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", SHELF));

describe("a sheet finished on the saw", () => {
  it("a clean file has no problems, labelled layers included", () => {
    expect(checkSheetDxf(good(), OPTS)).toEqual([]);
    const labelled = file(stock, poly("PROFILE_THRU__PROFILE_WITH_X_D6P35MM", SIDE), poly("PROFILE_THRU__PROFILE_WITH_X_D6P35MM", SHELF), poly("NOTCH_THRU__POCKET_WITH_Y_D6P35MM", NOTCH), poly("SCORE_1.5MM__PROFILE_WITH_X_D6P35MM", SIDE_BLANK), poly("SCORE_1.5MM__PROFILE_WITH_X_D6P35MM", SHELF));
    expect(checkSheetDxf(labelled, OPTS)).toEqual([]);
  });

  it("a notch is held to the overcut: 4.5 mm past the part passes, 6 mm does not", () => {
    const far = file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("NOTCH_THRU", rectAt(20 - 6, 20 - 6, 70, 50)), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", SHELF));
    expect(codes(far)).toEqual(["overcut"]);
  });

  it("a notch that runs into the next part is caught", () => {
    const into = file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("NOTCH_THRU", rectAt(200, 90, 232, 120)), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", SHELF));
    expect(codes(into)).toContain("intrudes");
  });

  it("a notch on no part is an orphan; one that is not closed is open", () => {
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("NOTCH_THRU", rectAt(400, 150, 430, 180)), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", SHELF)))).toContain("orphan");
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("NOTCH_THRU", NOTCH, false), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", SHELF)))).toContain("open");
  });

  it("a score that is not closed is open", () => {
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("SCORE_1.5MM", SIDE_BLANK, false), poly("SCORE_1.5MM", SHELF)))).toContain("open");
  });

  it("a score that is not a part's outer rectangle is caught, whichever way it is off", () => {
    const off = (pts: Pt[]) => codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("SCORE_1.5MM", pts), poly("SCORE_1.5MM", SHELF)));
    expect(off(rectAt(20, 20, 220, 120.02))).toEqual(["score"]);
    expect(off(rectAt(20.5, 20, 220, 120))).toContain("score");
    // The notched outline itself is not a score: it is not the rectangle.
    expect(off(SIDE)).toContain("score");
    // Within 0.01 mm is on it.
    expect(off(rectAt(20.005, 20, 220, 119.995))).toEqual([]);
  });

  it("with scores in the file, a rectangular part with none is caught; a notched one is not asked for", () => {
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("NOTCH_THRU", NOTCH), poly("SCORE_1.5MM", SIDE_BLANK)))).toEqual(["score"]);
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("SCORE_1.5MM", SHELF)))).toEqual([]);
    // No scores at all: a file from before the setting.
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF)))).toEqual([]);
  });

  it("score lines obey the spacing rule: parts 5 mm apart are too close for a 1/4 in bit", () => {
    const near = rectAt(225, 20, 325, 120);
    const text = file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", near), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", near));
    // Once for the profiles, once for the scores.
    expect(codes(text)).toEqual(["spacing", "spacing"]);
    // Parts far enough apart: nothing.
    const wide = rectAt(240, 20, 340, 120);
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", wide), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", wide)))).toEqual([]);
  });
});
