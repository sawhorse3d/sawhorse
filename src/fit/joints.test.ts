// Tests for the joints of a cabinet (src/fit/joints.ts): `mixed`, `tall` and `trash` (inch defaults)
// against the numbers of docs/ASSEMBLY-GUIDE-PLAN.md step 5, in mm; the gaps of pieces that are not
// joints; and every preset in both units, with and without bands.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, PRESETS, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { gapFacings, jointsOf, type Joint } from "./joints";
import { piecesOf, type Piece } from "./pieces";

const MM = 1e-3;
const TOL = 1e-5;

const build = (id: string, metric = false, band = false): { s: Sizes; pieces: Piece[] } => {
  const s = { ...applyPreset(defaults(metric), id, metric), band } as Sizes;
  const planned = planCabinet(s, metric);
  expect(planned.error, `${id} ${metric ? "metric" : "inch"} band=${band} is built`).toBeFalsy();
  return { s, pieces: piecesOf(planned.parts as Part[]) };
};

const jointOf = (joints: Joint[], tongue: string, socket: string): Joint => {
  const found = joints.find((j) => j.tongue === tongue && j.socket === socket);
  expect(found, `${tongue} in ${socket} is a joint`).toBeDefined();
  return found!;
};

const near = (got: number | null, mm: number) => {
  expect(got, `a number near ${mm} mm`).not.toBeNull();
  expect(Math.abs(got! - mm * MM)).toBeLessThan(TOL);
};

describe("mixed, inch", () => {
  const { pieces } = build("mixed");
  const joints = jointsOf(pieces);

  it("has 13 joints, each a tongue in a socket that are two different pieces", () => {
    expect(joints).toHaveLength(13);
    for (const j of joints) expect(j.tongue).not.toBe(j.socket);
  });

  it("finds the same tongue and socket whichever way round the pieces are listed", () => {
    const back = jointsOf([...pieces].reverse());
    expect(back).toHaveLength(joints.length);
    for (const j of joints) expect(jointOf(back, j.tongue, j.socket).entry).toBe(j.entry);
  });

  it("Bottom in Left side: x, 6.350 deep, 5.850 in, 0.500 at the floor, 0.1905 each side on z, one end of 7.144 on y", () => {
    const j = jointOf(joints, "Bottom", "Left side");
    expect(j.entry).toBe(0);
    near(j.depth, 6.35);
    near(j.engaged, 5.85);
    near(j.floorGap, 0.5);
    expect(j.cheekAxis).toBe(2);
    near(j.cheeks[0], 0.1905);
    near(j.cheeks[1], 0.1905);
    expect(j.lengthAxis).toBe(1);
    expect(j.ends).toHaveLength(1);
    expect(j.ends[0].low).toBe("Left side");
    near(j.ends[0].gap, 7.144);
  });

  it("the stretchers sit in a dado open at the top: one cheek, below, and the other open", () => {
    for (const name of ["Front stretcher", "Rear stretcher"]) {
      const j = jointOf(joints, name, "Left side");
      expect(j.entry).toBe(0);
      near(j.depth, 6.35);
      near(j.engaged, 5.85);
      near(j.floorGap, 0.5);
      near(j.cheeks[0], 0.1905);
      expect(j.cheeks[1]).toBeNull();
    }
  });

  it("Back in Left side: x, 7.938 deep, 7.144 in, 0.794 at the floor, 0.1905 each side on y", () => {
    const j = jointOf(joints, "Back", "Left side");
    expect(j.entry).toBe(0);
    near(j.depth, 7.938);
    near(j.engaged, 7.144);
    near(j.floorGap, 0.794);
    expect(j.cheekAxis).toBe(1);
    near(j.cheeks[0], 0.1905);
    near(j.cheeks[1], 0.1905);
  });

  it("Back in Bottom and in Rear stretcher go in along z", () => {
    for (const socket of ["Bottom", "Rear stretcher"]) {
      const j = jointOf(joints, "Back", socket);
      expect(j.entry).toBe(2);
      near(j.depth, 7.938);
      near(j.engaged, 7.144);
      near(j.floorGap, 0.794);
      expect(j.cheekAxis).toBe(1);
      near(j.cheeks[0], 0.1905);
      near(j.cheeks[1], 0.1905);
    }
  });

  it("Drawer 1 bottom: x in the sides, y in the sub-front, 5.953 deep, 5.159 in, 0.794 at the floor, 0.1905 each side on z", () => {
    for (const [socket, entry] of [["Drawer 1 left", 0], ["Drawer 1 right", 0], ["Drawer 1 sub-front", 1]] as const) {
      const j = jointOf(joints, "Drawer 1 bottom", socket);
      expect(j.entry).toBe(entry);
      near(j.depth, 5.953);
      near(j.engaged, 5.159);
      near(j.floorGap, 0.794);
      expect(j.cheekAxis).toBe(2);
      near(j.cheeks[0], 0.1905);
      near(j.cheeks[1], 0.1905);
    }
  });
});

describe("tall, inch", () => {
  const { pieces } = build("tall");
  const joints = jointsOf(pieces);

  it("has 10 joints; Top in Left side has one cheek", () => {
    expect(joints).toHaveLength(10);
    const j = jointOf(joints, "Top", "Left side");
    near(j.cheeks[0], 0.1905);
    expect(j.cheeks[1]).toBeNull();
  });

  it("Top nailer in Left side: x, 6.350 deep, 0.500 at the floor, and 6.128 on y, in front of its face", () => {
    const j = jointOf(joints, "Top nailer", "Left side");
    expect(j.entry).toBe(0);
    near(j.depth, 6.35);
    near(j.floorGap, 0.5);
    expect(j.cheekAxis).toBe(1);
    near(j.cheeks[0], 6.128);
    expect(j.cheeks[1]).toBeNull();
    const widest = j.facings.filter((f) => f.axis === 1).sort((a, b) => b.area - a.area)[0];
    near(widest.gap, 6.128);
  });
});

describe("trash, inch", () => {
  const { pieces } = build("trash");
  const joints = jointsOf(pieces);

  it("has 15 joints", () => {
    expect(joints).toHaveLength(15);
  });

  it("the bin frame's tongue goes through a slot in the back: no entry axis, only its facings", () => {
    const j = jointOf(joints, "Drawer 1 bin frame", "Drawer 1 back");
    expect(j.entry).toBeNull();
    expect(j.depth).toBeNull();
    expect(j.floorGap).toBeNull();
    expect(j.cheekAxis).toBeNull();
    expect(j.cheeks).toEqual([null, null]);
    expect(j.facings.length).toBeGreaterThan(0);
  });

  it("the bin frame in the sub-front: y, 0.794 at the floor", () => {
    const j = jointOf(joints, "Drawer 1 bin frame", "Drawer 1 sub-front");
    expect(j.entry).toBe(1);
    near(j.floorGap, 0.794);
  });
});

describe("the gap between two pieces that are not a joint, on each axis", () => {
  const { pieces } = build("mixed");
  const pair = (a: string, b: string) => {
    const pa = pieces.find((p) => p.name === a)!;
    const pb = pieces.find((p) => p.name === b)!;
    expect(jointsOf([pa, pb]), `${a} and ${b} are not a joint`).toHaveLength(0);
    return gapFacings(pa, pb);
  };

  it("the doors are 3.175 apart on x, a door and a drawer front 3.175 on z, a shelf and a side 0.794, a drawer and its side 9.094", () => {
    for (const [a, b, axis, mm] of [["Left door", "Right door", 0, 3.175], ["Left door", "Drawer 1 front", 2, 3.175], ["Left side", "Shelf 1", 0, 0.794], ["Left side", "Drawer 1 left", 0, 9.094]] as const) {
      const f = pair(a, b).filter((x) => x.axis === axis);
      expect(f, `${a} and ${b} face on axis ${axis}`).toHaveLength(1);
      near(f[0].gap, mm);
    }
  });

  it("has at most one facing for each axis", () => {
    const axes = pair("Left door", "Right door").map((f) => f.axis);
    expect(new Set(axes).size).toBe(axes.length);
  });
});

describe("every preset, inch and metric, with and without bands", () => {
  it("each joint with an entry axis has a floor, a depth no less than the engaged length, and a cheek or end it can be read from", () => {
    let seen = 0;
    for (const p of PRESETS) {
      for (const metric of [false, true]) {
        for (const band of [false, true]) {
          const { pieces } = build(p.id, metric, band);
          for (const j of jointsOf(pieces)) {
            seen++;
            if (j.entry === null) {
              expect(j.depth).toBeNull();
              continue;
            }
            expect(j.floorGap, `${p.id}: ${j.tongue} in ${j.socket}`).not.toBeNull();
            expect(j.depth!, `${p.id}: ${j.tongue} in ${j.socket}`).toBeGreaterThanOrEqual(j.engaged! - 1e-9);
            expect(j.engaged!).toBeGreaterThan(0);
            expect(j.cheekAxis, `${p.id}: ${j.tongue} in ${j.socket}`).not.toBeNull();
            expect(j.cheekAxis).not.toBe(j.entry);
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(500);
  });
});
