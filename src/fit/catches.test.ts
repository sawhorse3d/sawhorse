// The fit report catches a wrong part: on `mixed` (inch), each test moves a copy of one piece and asks for
// the rows a person would need. The unchanged cabinet has none of those rows. A moved part may give other
// rows too; only the ones named are asked for. The pieces of `piecesOf` are never changed: a moved piece is a copy.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import type { V3 } from "../plugins/solid";
import { piecesOf, type Piece } from "./pieces";
import { fitReport, type Row } from "./report";

const MM = 0.001;
const s = normalize({ ...applyPreset(defaults(false), "mixed", false), band: false }, false) as Sizes;
const planned = planCabinet(s, false);
const original = piecesOf(planned.parts as Part[]);
const unchanged = fitReport("mixed", planned, s);

/** A copy of the pieces with one piece's every solid shifted by `by` (metres). */
function moved(name: string, by: V3): Piece[] {
  if (!original.some((p) => p.name === name)) throw new Error(`no piece ${name}`);
  return original.map((p) => (p.name === name ? { ...p, solids: p.solids.map((sol) => ({ ...sol, at: [sol.at[0] + by[0], sol.at[1] + by[1], sol.at[2] + by[2]] as V3 })) } : p));
}
const report = (pieces: Piece[], sizes: Sizes = s) => fitReport("mixed", planned, sizes, pieces);
const names = (x: Row) => [x.a, x.b].sort().join("|");
const pair = (a: string, b: string) => [a, b].sort().join("|");
const show = (rows: Row[]) => rows.map((x) => `${x.id} ${x.level} ${x.a} / ${x.b}: ${x.text}`);

/** The rows of one kind of a pair (either order) at a level. */
const between = (rows: Row[], id: string, a: string, b: string, level?: string) => rows.filter((x) => x.id === id && names(x) === pair(a, b) && (level === undefined || x.level === level));

describe("the unchanged cabinet", () => {
  it("has no error row", () => {
    expect(show(unchanged.rows.filter((x) => x.level === "error"))).toEqual([]);
  });
});

describe("a part moved is caught", () => {
  it("1: the Bottom up 0.3 mm: in each other with the Left side, and a cheek error on the Bottom", () => {
    expect(between(unchanged.rows, "in-each-other", "Left side", "Bottom")).toEqual([]);
    expect(unchanged.rows.filter((x) => x.id === "cheek" && x.level === "error" && x.a === "Bottom")).toEqual([]);
    const r = report(moved("Bottom", [0, 0, 0.3 * MM]));
    expect(between(r.rows, "in-each-other", "Left side", "Bottom", "error").length, show(r.rows.filter((x) => x.level === "error")).join("\n")).toBeGreaterThan(0);
    expect(r.rows.some((x) => x.id === "cheek" && x.level === "error" && x.a === "Bottom"), show(r.rows.filter((x) => x.level === "error")).join("\n")).toBe(true);
  });

  it("2: the Back 1 mm to the right: in each other with the Right side", () => {
    expect(between(unchanged.rows, "in-each-other", "Right side", "Back")).toEqual([]);
    const r = report(moved("Back", [1 * MM, 0, 0]));
    expect(between(r.rows, "in-each-other", "Right side", "Back", "error").length, show(r.rows.filter((x) => x.level === "error")).join("\n")).toBeGreaterThan(0);
  });

  it("3: with a Fit of 0.2 mm every cheek of the rails in the sides is an error, at least 8", () => {
    const rail = (x: Row) => x.id === "cheek" && x.expected !== null && (x.b === "Left side" || x.b === "Right side") && ["Bottom", "Front stretcher", "Rear stretcher"].includes(x.a);
    const before = unchanged.rows.filter(rail);
    expect(before.length).toBeGreaterThanOrEqual(8);
    expect(before.filter((x) => x.level === "error")).toEqual([]);
    const r = report(original, { ...s, fit: 0.0002 });
    const cheeks = r.rows.filter(rail);
    expect(cheeks.length).toBeGreaterThanOrEqual(8);
    expect(show(cheeks.filter((x) => x.level !== "error"))).toEqual([]);
  });

  it("4: Drawer 1 bottom 10 mm toward the front: in each other with the Drawer 1 sub-front", () => {
    expect(between(unchanged.rows, "in-each-other", "Drawer 1 sub-front", "Drawer 1 bottom")).toEqual([]);
    const r = report(moved("Drawer 1 bottom", [0, -10 * MM, 0]));
    expect(between(r.rows, "in-each-other", "Drawer 1 sub-front", "Drawer 1 bottom", "error").length, show(r.rows.filter((x) => x.level === "error")).join("\n")).toBeGreaterThan(0);
  });

  it("5: the Left door 4 mm to the right: in each other with the Right door", () => {
    expect(between(unchanged.rows, "in-each-other", "Left door", "Right door")).toEqual([]);
    const r = report(moved("Left door", [4 * MM, 0, 0]));
    expect(between(r.rows, "in-each-other", "Left door", "Right door", "error").length, show(r.rows.filter((x) => x.level === "error")).join("\n")).toBeGreaterThan(0);
  });

  it("6: Drawer 1 left 3 mm to the left: a runner-space error; 10 mm: in each other with the Left side, and the drawer does not leave by the front", () => {
    expect(between(unchanged.rows, "runner-space", "Left side", "Drawer 1 left", "error")).toEqual([]);
    expect(between(unchanged.rows, "in-each-other", "Left side", "Drawer 1 left")).toEqual([]);
    expect(unchanged.rows.filter((x) => x.id === "leaves-by-front" && x.group === "drawer-1")).toEqual([]);
    const near = report(moved("Drawer 1 left", [-3 * MM, 0, 0]));
    expect(between(near.rows, "runner-space", "Left side", "Drawer 1 left", "error").length, show(near.rows.filter((x) => x.level === "error")).join("\n")).toBeGreaterThan(0);
    const far = report(moved("Drawer 1 left", [-10 * MM, 0, 0]));
    const why = show(far.rows.filter((x) => x.level === "error")).join("\n");
    expect(between(far.rows, "in-each-other", "Left side", "Drawer 1 left", "error").length, why).toBeGreaterThan(0);
    expect(far.rows.some((x) => x.id === "leaves-by-front" && x.level === "error" && x.group === "drawer-1"), why).toBe(true);
  });

  // Two more, for what a planner fault could do. (a) A Bottom cut 1 mm too wide to the right, or its dado
  // 1 mm too shallow on the right, puts the tongue deeper into the Right side than its dado: the Bottom is
  // in the Right side, and the gap at the Left side's dado floor is 1.5 mm, not the 0.5 mm of the settings.
  it("7a: the Bottom 1 mm to the right: in each other with the Right side, and a floor error at the Left side", () => {
    expect(between(unchanged.rows, "in-each-other", "Bottom", "Right side")).toEqual([]);
    expect(unchanged.rows.filter((x) => x.id === "floor" && x.level === "error" && x.a === "Bottom" && x.b === "Left side")).toEqual([]);
    const r = report(moved("Bottom", [1 * MM, 0, 0]));
    const why = show(r.rows.filter((x) => x.level === "error")).join("\n");
    expect(between(r.rows, "in-each-other", "Bottom", "Right side", "error").length, why).toBeGreaterThan(0);
    expect(r.rows.some((x) => x.id === "floor" && x.level === "error" && x.a === "Bottom" && x.b === "Left side"), why).toBe(true);
  });

  // (b) A shelf pin or a shelf cut 0.5 mm too wide on one side: the shelf is no longer 1/32 in from its side.
  it("7b: Shelf 1 0.5 mm to the left: a shelf-side error at the Left side", () => {
    expect(unchanged.rows.filter((x) => x.id === "shelf-side" && x.level === "error")).toEqual([]);
    const r = report(moved("Shelf 1", [-0.5 * MM, 0, 0]));
    expect(between(r.rows, "shelf-side", "Left side", "Shelf 1", "error").length, show(r.rows.filter((x) => x.level === "error")).join("\n")).toBeGreaterThan(0);
  });
});
