import { beforeEach, describe, expect, it } from "vitest";
import { caliperKey, caliperProblems, confirmedSheets, rememberSheets } from "./caliper";
import { smallNesting } from "./fixture";
import { isBlocking } from "./cnc";

const IN = 0.0254;

describe("measured with calipers", () => {
  beforeEach(() => localStorage.clear());

  const sheets = () => {
    const n = smallNesting();
    const board = n.pieces[0];
    n.pieces = [
      { ...board, kind: "sheet", stock: "4 x 4 sheet, 3/4", thickness: (23 / 32) * IN },
      { ...board, kind: "sheet", index: 2, stock: "4 x 4 sheet, 3/4", thickness: (23 / 32) * IN },
      { ...board, kind: "sheet", index: 3, stock: "4 x 4 sheet, 1/2", thickness: (15 / 32) * IN },
      { ...board, kind: "board", index: 4 },
      { ...board, kind: "sheet", index: 5, stock: "4 x 8 saw sheet", saw: true },
    ];
    return n;
  };

  it("lists each router sheet stock and thickness once, in decimals, as a blocking question", () => {
    const { problems, keys } = caliperProblems(sheets(), "sixteenth");
    expect(problems.map((p) => p.text)).toEqual(["4 x 4 sheet, 3/4 = 0.719 in", "4 x 4 sheet, 1/2 = 0.469 in"]);
    expect(keys).toHaveLength(2);
    expect(isBlocking(problems)).toBe(true);
    expect(caliperProblems(sheets(), "half_mm").problems[0].text).toBe("4 x 4 sheet, 3/4 = 18.26 mm");
  });

  it("is asked once: a remembered stock and thickness is not asked again, a changed thickness is", () => {
    const n = sheets();
    rememberSheets(caliperProblems(n, "sixteenth").keys);
    expect(caliperProblems(n, "sixteenth").problems).toEqual([]);
    n.pieces[0].thickness = 0.75 * IN;
    n.pieces[1].thickness = 0.75 * IN;
    expect(caliperProblems(n, "sixteenth").problems.map((p) => p.text)).toEqual(["4 x 4 sheet, 3/4 = 0.750 in"]);
    expect(confirmedSheets().has(caliperKey("4 x 4 sheet, 3/4", (23 / 32) * IN))).toBe(true);
  });

  it("works with storage blocked", () => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = () => {
      throw new Error("blocked");
    };
    try {
      expect(caliperProblems(sheets(), "sixteenth").problems).toHaveLength(2);
    } finally {
      Storage.prototype.getItem = orig;
    }
  });
});
