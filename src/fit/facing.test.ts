// Tests for the facing faces between two pieces (src/fit/facing.ts): the rows of the plan's table for
// `mixed` (inch, band off), the pair count of `mixed`, the banded doors, and no negative gap for any
// preset in either unit with or without bands.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, PRESETS, type Part } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { facingsOf, type Facing } from "./facing";
import { piecesOf, type Piece } from "./pieces";

const planParts = (id: string, metric: boolean, band: boolean): Part[] => {
  const planned = planCabinet({ ...applyPreset(defaults(metric), id, metric), band }, metric);
  expect(planned.error, `${id} ${metric ? "metric" : "inch"} band=${band} is built`).toBeFalsy();
  return planned.parts as Part[];
};

const mixedPieces = (): Piece[] => piecesOf(planCabinet(applyPreset(defaults(false), "mixed", false), false).parts as Part[]);

const pieceNamed = (pieces: Piece[], name: string): Piece => {
  const found = pieces.find((p) => p.name === name);
  expect(found, `a piece named ${name}`).toBeDefined();
  return found!;
};

const MM = 1e-3;
const FACE_TOL = 1e-6;
const GAP_TOL = 1e-5;

/** One row of the table: a pair, an axis, and the faces (and gap) it should have, in mm. */
interface Row {
  a: string;
  b: string;
  axis: 0 | 1 | 2;
  faces: { low: number; high: number; gap: number }[];
}

// The table under "What is already known" in docs/ASSEMBLY-GUIDE-PLAN.md, mixed, inch defaults, in mm.
const ROWS: Row[] = [
  { a: "Left side", b: "Bottom", axis: 0, faces: [{ low: 11.906, high: 12.406, gap: 0.5 }] },
  {
    a: "Left side",
    b: "Bottom",
    axis: 2,
    faces: [
      { low: 101.409, high: 101.6, gap: 0.1905 },
      { low: 119.856, high: 120.047, gap: 0.1905 },
    ],
  },
  { a: "Left side", b: "Bottom", axis: 1, faces: [{ low: 12.7, high: 19.844, gap: 7.144 }] },
  { a: "Left side", b: "Back", axis: 0, faces: [{ low: 10.319, high: 11.112, gap: 0.794 }] },
  {
    a: "Left side",
    b: "Back",
    axis: 1,
    faces: [
      { low: 572.103, high: 572.294, gap: 0.1905 },
      { low: 577.85, high: 578.04, gap: 0.1905 },
    ],
  },
  { a: "Drawer 1 left", b: "Drawer 1 bottom", axis: 0, faces: [{ low: 33.303, high: 34.097, gap: 0.794 }] },
  {
    a: "Drawer 1 left",
    b: "Drawer 1 bottom",
    axis: 2,
    faces: [
      { low: 747.725, high: 747.916, gap: 0.1905 },
      { low: 753.472, high: 753.662, gap: 0.1905 },
    ],
  },
  { a: "Left side", b: "Shelf 1", axis: 0, faces: [{ low: 18.256, high: 19.05, gap: 0.794 }] },
  { a: "Left door", b: "Right door", axis: 0, faces: [{ low: 303.212, high: 306.387, gap: 3.175 }] },
  { a: "Left door", b: "Drawer 1 front", axis: 2, faces: [{ low: 719.137, high: 722.312, gap: 3.175 }] },
  { a: "Left side", b: "Drawer 1 left", axis: 0, faces: [{ low: 18.256, high: 27.35, gap: 9.094 }] },
];

describe("facingsOf on the rows of the plan's table (mixed, inch, band off)", () => {
  const pieces = mixedPieces();

  for (const row of ROWS) {
    const faceList = row.faces.map((f) => `${f.low} -> ${f.high}`).join(" and ");
    it(`${row.a}, ${row.b} on axis ${row.axis}: ${faceList}, gap ${row.faces.map((f) => f.gap).join(" and ")} mm`, () => {
      const facings = facingsOf(pieceNamed(pieces, row.a), pieceNamed(pieces, row.b));
      for (const want of row.faces) {
        const found: Facing | undefined = facings.find(
          (x) =>
            x.axis === row.axis &&
            Math.abs(x.lowFace - want.low * MM) < FACE_TOL &&
            Math.abs(x.highFace - want.high * MM) < FACE_TOL,
        );
        expect(found, `facing ${want.low} -> ${want.high} on axis ${row.axis}`).toBeDefined();
        expect(Math.abs(found!.gap - want.gap * MM)).toBeLessThan(GAP_TOL);
      }
    });
  }
});

describe("facingsOf on mixed as a whole", () => {
  it("finds facings for 54 pairs of its pieces (i < j)", () => {
    const pieces = mixedPieces();
    let pairs = 0;
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        if (facingsOf(pieces[i], pieces[j]).length > 0) pairs++;
      }
    }
    expect(pairs).toBe(54);
  });
});

describe("facingsOf on mixed with bands", () => {
  it("the two doors stand 3.175 mm apart on axis 0 (the bands are on their edges)", () => {
    const pieces = piecesOf(planParts("mixed", false, true));
    const facings = facingsOf(pieceNamed(pieces, "Left door"), pieceNamed(pieces, "Right door"));
    const onX = facings.filter((x) => x.axis === 0);
    const found = onX.find((x) => Math.abs(x.gap - 3.175 * MM) < GAP_TOL);
    expect(found, "a facing on axis 0 with a 3.175 mm gap").toBeDefined();
  });
});

describe("facingsOf for every preset", () => {
  for (const preset of PRESETS) {
    for (const metric of [false, true]) {
      for (const band of [false, true]) {
        it(`${preset.id} ${metric ? "metric" : "inch"} band=${band}: no facing is negative, and some are found`, () => {
          const pieces = piecesOf(planParts(preset.id, metric, band));
          let found = 0;
          for (let i = 0; i < pieces.length; i++) {
            for (let j = i + 1; j < pieces.length; j++) {
              const facings = facingsOf(pieces[i], pieces[j]);
              found += facings.length;
              for (const x of facings) {
                expect(x.gap, `${x.low} / ${x.high} on axis ${x.axis}`).toBeGreaterThanOrEqual(-1e-6);
              }
            }
          }
          expect(found).toBeGreaterThan(0);
        });
      }
    }
  }
});
