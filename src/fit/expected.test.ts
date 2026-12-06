// Tests for what a joint or a gap should be (src/fit/expected.ts): the plan's numbers for `mixed`, `tall`
// and the wide back groove written out by hand in mm, every measured number of the rail dados, back
// grooves and drawer-bottom grooves of every preset against its expected one, and a check that a wrong
// setting makes the comparison fail.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, PRESETS, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { expectedFor, expectedGapFor, type Num } from "./expected";
import { gapFacings, jointsOf, type Joint } from "./joints";
import { piecesOf, type Piece } from "./pieces";

const MM = 1e-3;
const TOL = 1e-5;

const build = (id: string, metric = false, band = false, over: Partial<Sizes> = {}): { s: Sizes; pieces: Piece[] } => {
  const s = normalize({ ...applyPreset(defaults(metric), id, metric), band, ...over }, metric) as Sizes;
  const planned = planCabinet(s, metric);
  expect(planned.error, `${id} ${metric ? "metric" : "inch"} band=${band} is built`).toBeFalsy();
  return { s, pieces: piecesOf(planned.parts as Part[]) };
};

const jointOf = (joints: Joint[], tongue: string, socket: string): Joint => {
  const found = joints.find((j) => j.tongue === tongue && j.socket === socket);
  expect(found, `${tongue} in ${socket} is a joint`).toBeDefined();
  return found!;
};

const value = (n: Num | null, mm: number) => {
  expect(n, `an expected number of ${mm} mm`).not.toBeNull();
  expect(Math.abs(n!.value - mm * MM)).toBeLessThan(TOL);
};

/** Each measured number against its expected one: how many pairs were compared, and the ones that differ. */
function compare(j: Joint, pieces: Piece[], s: Sizes): { compared: number; bad: string[] } {
  const e = expectedFor(j, pieces, s);
  const bad: string[] = [];
  let compared = 0;
  const check = (what: string, got: number | null, want: Num | null) => {
    if (!want) return;
    compared++;
    if (got === null) {
      bad.push(`${j.tongue} in ${j.socket}: ${what} not found, expected ${want.value / MM}`);
      return;
    }
    if (Math.abs(got - want.value) > TOL) bad.push(`${j.tongue} in ${j.socket}: ${what} measured ${got / MM}, expected ${want.value / MM}`);
  };
  check("floor gap", j.floorGap, e.floorGap);
  check("depth", j.depth, e.depth);
  if (e.cheekAxis !== null && j.cheekAxis !== e.cheekAxis) bad.push(`${j.tongue} in ${j.socket}: cheeks on axis ${j.cheekAxis}, expected ${e.cheekAxis}`);
  else {
    check("cheek below", j.cheeks[0], e.cheeks[0]);
    check("cheek above", j.cheeks[1], e.cheeks[1]);
  }
  j.ends.forEach((end, i) => check(`end ${i}`, end.gap, e.ends[i]));
  return { compared, bad };
}

describe("mixed, inch: the plan's numbers, by hand", () => {
  const { s, pieces } = build("mixed");
  const joints = jointsOf(pieces);

  it("a rail in the side: 0.1905 each side, 0.5 at the floor, 6.35 deep, the front notch 7.144 past the stop", () => {
    for (const rail of ["Bottom", "Front stretcher", "Rear stretcher"]) {
      for (const side of ["Left side", "Right side"]) {
        const e = expectedFor(jointOf(joints, rail, side), pieces, s);
        expect(e.kind).toBe("rail-dado");
        expect(e.cheekAxis).toBe(2);
        value(e.cheeks[0], 0.1905);
        // A stretcher's top is level with the side's top: its dado is open above, so no cheek there.
        if (rail === "Bottom") value(e.cheeks[1], 0.1905);
        else expect(e.cheeks[1], `${rail} in ${side}: open above`).toBeNull();
        value(e.floorGap, 0.5);
        value(e.depth, 6.35);
      }
    }
    const e = expectedFor(jointOf(joints, "Bottom", "Left side"), pieces, s);
    expect(e.ends).toHaveLength(1);
    value(e.ends[0], 7.14375);
  });

  it("the Rear stretcher reaches the rear and has no end", () => {
    expect(expectedFor(jointOf(joints, "Rear stretcher", "Left side"), pieces, s).ends).toEqual([]);
  });

  it("the back: 0.1905 each side on y, 1/32 in at the floor, 5/16 in deep", () => {
    for (const socket of ["Left side", "Right side", "Bottom", "Rear stretcher"]) {
      const e = expectedFor(jointOf(joints, "Back", socket), pieces, s);
      expect(e.kind).toBe("back-groove");
      expect(e.cheekAxis).toBe(1);
      value(e.cheeks[0], 0.1905);
      value(e.cheeks[1], 0.1905);
      value(e.floorGap, 0.79375);
      value(e.depth, 7.9375);
    }
  });

  it("a drawer bottom: 0.1905 each side on z, 1/32 in at the floor, 5.953 deep (the side is 15/32 in: half of it is the less)", () => {
    for (const socket of ["Drawer 1 left", "Drawer 1 right", "Drawer 1 sub-front"]) {
      const e = expectedFor(jointOf(joints, "Drawer 1 bottom", socket), pieces, s);
      expect(e.kind).toBe("bottom-groove");
      expect(e.cheekAxis).toBe(2);
      value(e.cheeks[0], 0.1905);
      value(e.cheeks[1], 0.1905);
      value(e.floorGap, 0.79375);
      value(e.depth, 5.953125);
    }
  });

  it("gives every number a source in plain words, with no research key", () => {
    let numbers = 0;
    for (const j of joints) {
      const e = expectedFor(j, pieces, s);
      for (const n of [...e.cheeks, e.floorGap, e.depth, ...e.ends]) {
        if (!n) continue;
        numbers++;
        expect(n.source.length).toBeGreaterThan(20);
        expect(n.source).not.toMatch(/\b[A-Z]{2,}-[A-Z0-9]{2,}/);
      }
    }
    expect(numbers).toBeGreaterThan(40);
  });

  it("every measured number of every dado and groove is its expected number, to 1e-5 m, and every joint is one of the three kinds", () => {
    let compared = 0;
    for (const j of joints) {
      const kind = expectedFor(j, pieces, s).kind;
      expect(["rail-dado", "back-groove", "bottom-groove"], `${j.tongue} in ${j.socket}`).toContain(kind);
      const r = compare(j, pieces, s);
      expect(r.bad).toEqual([]);
      compared += r.compared;
    }
    expect(compared).toBeGreaterThanOrEqual(52);
  });

  it("a wrong setting is caught: a Fit of 0.5 mm more moves every expected cheek out of tolerance", () => {
    const wrong = { ...s, fit: s.fit + 0.5 * MM } as Sizes;
    const r = compare(jointOf(joints, "Bottom", "Left side"), pieces, wrong);
    expect(r.bad.length).toBeGreaterThan(0);
  });
});

describe("tall, inch: the nailer", () => {
  const { s, pieces } = build("tall");
  const joints = jointsOf(pieces);

  it("Top in Left side: 0.1905 below and nothing to compare above (it is open)", () => {
    const j = jointOf(joints, "Top", "Left side");
    expect(j.cheeks[1]).toBeNull();
    const e = expectedFor(j, pieces, s);
    value(e.cheeks[0], 0.1905);
    expect(e.cheeks[1], "the top is level with the side's top: open above").toBeNull();
  });

  it("a rail that is not level with the side's end has a cheek on both sides, and a missing one is a mismatch", () => {
    const j = jointOf(joints, "Bottom", "Left side");
    expect(compare(j, pieces, s).bad).toEqual([]);
    const open: Joint = { ...j, cheeks: [j.cheeks[0], null] };
    expect(compare(open, pieces, s).bad).toHaveLength(1);
  });

  it("Top nailer in Left side: 0.5 at the floor, 6.35 deep, and 6.128 in front of its face (the back's groove front wall)", () => {
    const j = jointOf(joints, "Top nailer", "Left side");
    const e = expectedFor(j, pieces, s);
    expect(e.kind).toBe("nailer-dado");
    expect(e.cheekAxis).toBe(1);
    // 0.7337 in (back inset, t + fit) + 7/32 in (back) + 0.0075 in (half the fit) - 0.7187 in (stock): 6.128 mm.
    value(e.cheeks[0], 6.128);
    expect(e.cheeks[1]).toBeNull();
    value(e.floorGap, 0.5);
    value(e.depth, 6.35);
    expect(compare(j, pieces, s).bad).toEqual([]);
    expect(compare(j, pieces, s).compared).toBeGreaterThanOrEqual(4);
  });
});

describe("a back in a rabbet, and a nailer on the bottom", () => {
  const plain = (over: Partial<Sizes>): { s: Sizes; pieces: Piece[] } => {
    const s = { ...defaults(false), ...over } as Sizes;
    const planned = planCabinet(s, false);
    expect(planned.error).toBeFalsy();
    return { s, pieces: piecesOf(planned.parts as Part[]) };
  };

  it("back inset 0: the back went in across, 1/32 in at the floor, the groove's depth, half the Fit in front and nothing behind", () => {
    const { s, pieces } = plain({ backInset: 0 });
    const joints = jointsOf(pieces);
    for (const socket of ["Left side", "Right side"]) {
      const j = jointOf(joints, "Back", socket);
      expect(j.entry).toBe(0);
      expect(j.cheekAxis).toBe(1);
      expect(j.cheeks[1], "open at the rear edge").toBeNull();
      const e = expectedFor(j, pieces, s);
      expect(e.kind).toBe("back-groove");
      value(e.cheeks[0], 0.1905);
      expect(e.cheeks[1]).toBeNull();
      value(e.floorGap, 0.79375);
      value(e.depth, 7.9375);
      const r = compare(j, pieces, s);
      expect(r.bad).toEqual([]);
      expect(r.compared).toBeGreaterThanOrEqual(3);
    }
  });

  it("nailers both: the bottom nailer's dado runs into the Bottom's, so the wood below it is the stock and half the Fit away", () => {
    const { s, pieces } = plain({ nailers: "both" });
    const joints = jointsOf(pieces);
    for (const socket of ["Left side", "Right side"]) {
      const j = jointOf(joints, "Bottom nailer", socket);
      const e = expectedFor(j, pieces, s);
      expect(e.kind).toBe("nailer-dado");
      const below = j.ends.findIndex((f) => f.axis === 2 && f.low === socket);
      expect(below, "wood below the bottom nailer").toBeGreaterThanOrEqual(0);
      // 0.7187 in (the stock) + 0.0075 in (half the Fit): 18.446 mm.
      value(e.ends[below], 18.446);
      const above = j.ends.findIndex((f) => f.axis === 2 && f.high === socket);
      expect(above, "wood above the bottom nailer").toBeGreaterThanOrEqual(0);
      value(e.ends[above], 0.1905);
      expect(compare(j, pieces, s).bad).toEqual([]);
    }
  });
});

describe("the wide back groove", () => {
  it("base: the groove is the bit (1/4 in) plus 1/64 in, the 7/32 in back sits in the middle: 0.0234375 in, 0.595 mm, each side", () => {
    const { s, pieces } = build("base", false, false, { wideGroove: true });
    const joints = jointsOf(pieces);
    const j = jointOf(joints, "Back", "Left side");
    const e = expectedFor(j, pieces, s);
    value(e.cheeks[0], 0.595312);
    value(e.cheeks[1], 0.595312);
    near(j.cheeks[0], 0.595312);
    near(j.cheeks[1], 0.595312);
    expect(compare(j, pieces, s).bad).toEqual([]);
  });

  it("drawers keep the Fit on the bottom's groove, and the rails keep it on their dados", () => {
    const { s, pieces } = build("drawers", false, false, { wideGroove: true });
    const joints = jointsOf(pieces);
    value(expectedFor(jointOf(joints, "Drawer 1 bottom", "Drawer 1 left"), pieces, s).cheeks[0], 0.1905);
    value(expectedFor(jointOf(joints, "Bottom", "Left side"), pieces, s).cheeks[0], 0.1905);
    for (const j of joints) expect(compare(j, pieces, s).bad).toEqual([]);
  });
});

function near(got: number | null, mm: number) {
  expect(got).not.toBeNull();
  expect(Math.abs(got! - mm * MM)).toBeLessThan(TOL);
}

describe("joints that are not compared", () => {
  it("the bin frame is `other` or `unrecognised`: nothing expected", () => {
    const trash = build("trash");
    const tj = jointsOf(trash.pieces);
    const frameBack = expectedFor(jointOf(tj, "Drawer 1 bin frame", "Drawer 1 back"), trash.pieces, trash.s);
    expect(frameBack.kind).toBe("unrecognised");
    const frameSub = expectedFor(jointOf(tj, "Drawer 1 bin frame", "Drawer 1 sub-front"), trash.pieces, trash.s);
    expect(frameSub.kind).toBe("other");
    for (const e of [frameBack, frameSub]) {
      expect(e.cheeks).toEqual([null, null]);
      expect(e.floorGap).toBeNull();
      expect(e.depth).toBeNull();
    }
  });

  it("a divider is a rail: the pantry's is compared on both cheeks, the floor and the depth", () => {
    const pantry = build("pantry");
    const dividers = jointsOf(pantry.pieces).filter((j) => /^Divider \d+$/.test(j.tongue) && /^(Left|Right) side$/.test(j.socket));
    expect(dividers.length).toBeGreaterThanOrEqual(2);
    for (const j of dividers) {
      const e = expectedFor(j, pantry.pieces, pantry.s);
      expect(e.kind).toBe("rail-dado");
      value(e.cheeks[0], 0.1905);
      value(e.cheeks[1], 0.1905);
      const r = compare(j, pantry.pieces, pantry.s);
      expect(r.bad).toEqual([]);
      expect(r.compared).toBeGreaterThanOrEqual(4);
    }
  });

  it("with no dados, no rail has an expected number", () => {
    const { s, pieces } = build("mixed");
    const j = jointOf(jointsOf(pieces), "Bottom", "Left side");
    expect(expectedFor(j, pieces, { ...s, dados: false } as Sizes).kind).toBe("other");
  });
});

describe("the gap between two pieces that are not a joint", () => {
  const { s, pieces } = build("mixed");
  const piece = (n: string) => pieces.find((p) => p.name === n)!;

  it("reveal 3.175 (the Gap) between the doors on x and a door and a drawer front on z", () => {
    const a = expectedGapFor(piece("Left door"), piece("Right door"), s);
    expect(a.kind).toBe("reveal");
    value(a.gap[0], 3.175);
    expect(a.gap[1]).toBeNull();
    const b = expectedGapFor(piece("Left door"), piece("Drawer 1 front"), s);
    expect(b.kind).toBe("reveal");
    value(b.gap[2], 3.175);
  });

  it("an inset front is not compared", () => {
    expect(expectedGapFor(piece("Left door"), piece("Right door"), { ...s, front: "inset" } as Sizes).kind).toBe("gap");
  });

  it("a shelf on pins is 1/32 in (0.794) from the side", () => {
    expect(s.shelfType).toBe("adjustable");
    const e = expectedGapFor(piece("Left side"), piece("Shelf 1"), s);
    expect(e.kind).toBe("shelf-side");
    value(e.gap[0], 0.79375);
    expect(expectedGapFor(piece("Left side"), piece("Shelf 1"), { ...s, shelfType: "fixed" } as Sizes).kind).toBe("gap");
  });

  it("a TANDEM drawer is 21 mm less its side (11.906) from the side: 9.094; MOVENTO is measured only", () => {
    const e = expectedGapFor(piece("Left side"), piece("Drawer 1 left"), s);
    expect(e.kind).toBe("runner-space");
    value(e.gap[0], 9.09375);
    expect(e.gap[0]!.source).toMatch(/TANDEM/);
    const m = expectedGapFor(piece("Left side"), piece("Drawer 1 left"), { ...s, slides: "movento" } as Sizes);
    expect(m.kind).toBe("runner-space");
    expect(m.gap).toEqual([null, null, null]);
  });

  it("every one of these gaps on every preset is its expected number", () => {
    let compared = 0;
    for (const p of PRESETS) {
      for (const metric of [false, true]) {
        for (const band of [false, true]) {
          const c = build(p.id, metric, band);
          for (let i = 0; i < c.pieces.length; i++) {
            for (let k = i + 1; k < c.pieces.length; k++) {
              if (jointsOf([c.pieces[i], c.pieces[k]]).length) continue;
              const e = expectedGapFor(c.pieces[i], c.pieces[k], c.s);
              if (e.kind === "gap") continue;
              for (const f of gapFacings(c.pieces[i], c.pieces[k])) {
                const want = e.gap[f.axis];
                if (!want) continue;
                compared++;
                expect(Math.abs(f.gap - want.value), `${p.id} ${e.kind}: ${f.low} and ${f.high}`).toBeLessThan(TOL);
              }
            }
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(100);
  });
});

describe("every preset, inch and metric, with and without bands", () => {
  it("every measured number of every rail dado, nailer dado, back groove and drawer-bottom groove is its expected number", () => {
    const kinds = new Set<string>();
    let compared = 0;
    for (const p of PRESETS) {
      for (const metric of [false, true]) {
        for (const band of [false, true]) {
          const { s, pieces } = build(p.id, metric, band);
          for (const j of jointsOf(pieces)) {
            kinds.add(expectedFor(j, pieces, s).kind);
            const r = compare(j, pieces, s);
            expect(r.bad, `${p.id} ${metric ? "metric" : "inch"} band=${band}`).toEqual([]);
            compared += r.compared;
          }
        }
      }
    }
    expect([...kinds].sort()).toEqual(["back-groove", "bottom-groove", "nailer-dado", "other", "rail-dado", "unrecognised"]);
    expect(compared).toBeGreaterThan(2000);
  });
});
