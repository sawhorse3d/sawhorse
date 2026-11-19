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
    const off = (pts: Pt[]) => codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("NOTCH_THRU", NOTCH), poly("SCORE_1.5MM", pts), poly("SCORE_1.5MM", SHELF)));
    // (The side is notched, so a wrong score leaves it with none: both are said.)
    expect(off(rectAt(20, 20, 220, 120.02))).toEqual(["score", "score"]);
    expect(off(rectAt(20.5, 20, 220, 120))).toContain("score");
    // The notched outline itself is not a score: it is not the rectangle.
    expect(off(SIDE)).toContain("score");
    // Within 0.01 mm is on it.
    expect(off(rectAt(20.005, 20, 220, 119.995))).toEqual([]);
  });

  it("with scores in the file, a part with none is caught, notched or not", () => {
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("NOTCH_THRU", NOTCH), poly("SCORE_1.5MM", SIDE_BLANK)))).toEqual(["score"]);
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), poly("NOTCH_THRU", NOTCH), poly("SCORE_1.5MM", SHELF)))).toEqual(["score"]);
    // No scores and no notches at all: a file from before the setting.
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF)))).toEqual([]);
  });

  it("score lines obey the spacing rule: parts 5 mm apart are too close for a 1/4 in bit", () => {
    const near = rectAt(225, 20, 325, 120);
    const text = file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", near), poly("NOTCH_THRU", NOTCH), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", near));
    // Once for the profiles, once for the scores.
    expect(codes(text)).toEqual(["spacing", "spacing"]);
    // Parts far enough apart: nothing.
    const wide = rectAt(240, 20, 340, 120);
    expect(codes(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", wide), poly("NOTCH_THRU", NOTCH), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", wide)))).toEqual([]);
  });

  // ---- the notch's own checks ---------------------------------------------------------------------

  /** The good file with the notch replaced (null: left out). */
  const withNotch = (notch: Pt[][] | null, opts: SheetCheckOptions = OPTS) => checkSheetDxf(file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", SHELF), ...(notch ?? []).map((n) => poly("NOTCH_THRU", n)), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", SHELF)), opts).map((p) => p.code).filter((c, i, all) => all.indexOf(c) === i);

  it("a notch as wide as the overcut is still on its part (3/8 in bit, metric: overcut 5.5, notch 5.5 mm)", () => {
    // The part's notch region is 5.5 mm wide at its low left corner; drawn 5.5 mm past the edge, its
    // centre is on the part's edge.
    const side: Pt[] = [[25.5, 50], [25.5, 20], [220, 20], [220, 120], [20, 120], [20, 50]];
    const notch = rectAt(14.5, 14.5, 25.5, 50);
    const text = file(stock, poly("PROFILE_THRU", side), poly("PROFILE_THRU", SHELF), poly("NOTCH_THRU", notch), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", SHELF));
    expect(checkSheetDxf(text, { ...OPTS, overcut: 5.5 })).toEqual([]);
  });

  it("a notch moved into a neighbouring part, or cut deeper into its own, is caught", () => {
    expect(withNotch([rectAt(225, 20, 245, 40)])).toContain("intrudes");
    expect(withNotch([rectAt(20 - 4.5, 20 - 4.5, 70, 60)])).toContain("intrudes");
    // Narrower than a bit's overlap is not read: 0.1 mm is a sliver.
    expect(withNotch([rectAt(20 - 4.5, 20 - 4.5, 70, 50.1)])).toEqual([]);
  });

  it("a deleted notch is caught, whole or in part, as is one moved off its corner", () => {
    expect(withNotch(null)).toEqual(["notch"]);
    expect(withNotch([rectAt(20 - 4.5, 20 - 4.5, 40, 50)])).toEqual(["notch"]);
    expect(withNotch([rectAt(20 - 4.5, 20 - 4.5, 70, 40)])).toEqual(["notch"]);
  });

  it("a notch that stops at the edge, with no overcut, is caught", () => {
    expect(withNotch([rectAt(20, 20, 70, 50)])).toEqual(["notch"]);
    // Past one edge but not the other.
    expect(withNotch([rectAt(20 - 4.5, 20, 70, 50)])).toEqual(["notch"]);
    // Too far past is still the overcut's fault.
    expect(withNotch([rectAt(20 - 8, 20 - 8, 70, 50)])).toContain("overcut");
  });

  it("a notch on no part is an orphan, and the notch of a stepped outline is one polygon", () => {
    expect(withNotch([NOTCH, rectAt(400, 150, 430, 180)])).toContain("orphan");
    // An L: 50 x 30 at the corner and 20 x 60 along the edge.
    const step: Pt[] = [[20, 80], [40, 80], [40, 50], [70, 50], [70, 20], [220, 20], [220, 120], [20, 120]];
    const one = [[15.5, 15.5], [70, 15.5], [70, 50], [40, 50], [40, 80], [15.5, 80]] as Pt[];
    const file2 = (notches: Pt[][]) => file(stock, poly("PROFILE_THRU", step), poly("PROFILE_THRU", SHELF), ...notches.map((n) => poly("NOTCH_THRU", n)), poly("SCORE_1.5MM", SIDE_BLANK), poly("SCORE_1.5MM", SHELF));
    expect(checkSheetDxf(file2([one]), OPTS)).toEqual([]);
    // Half of it left out.
    expect(new Set(checkSheetDxf(file2([rectAt(15.5, 15.5, 70, 50)]), OPTS).map((p) => p.code))).toEqual(new Set(["notch"]));
  });
});

describe("a notch on a part with a slanted edge", () => {
  it("is a fault: such a part is cut by its profile, never notched", () => {
    const slanted: Pt[] = [[230, 20], [330, 20], [330, 120], [250, 120], [230, 100]];
    const text = file(stock, poly("PROFILE_THRU", SIDE), poly("PROFILE_THRU", slanted), poly("NOTCH_THRU", NOTCH), poly("SCORE_1.5MM", SIDE_BLANK), poly("NOTCH_THRU", rectAt(260, 50, 300, 80)));
    expect(codes(text)).toContain("intrudes");
  });
});
