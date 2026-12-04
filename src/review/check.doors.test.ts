// scripts/review-check.mjs: the checks about doors and corners (hinge-side, corner-blocked, wall-tight).
import { describe, expect, it } from "vitest";
import { placeNext } from "../../plugins/cabinet-generator/row.js";
import { trimEnds } from "../../plugins/cabinet-generator/trim.js";
import type { Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { clone, loadCheck, only, type Packet } from "./checker.testkit";
import { applyPreset, defaults } from "../../plugins/cabinet-generator/cabinet.js";
import { base, IN, kitchen, room12x10, run } from "./kitchen.testkit";
import { reviewPacket } from "./packet";

const all = async (p: Packet) => (await loadCheck()).reviewCheck(p);

/** A on run A at `t`, with B round the corner at A's right end (the room's corner when the run goes to its end). */
function corner(a: Sizes, runA: ReturnType<typeof run>, t: number, b: Sizes, where: "cornerRight" | "cornerLeft" = "cornerRight"): Packet {
  const rm = room12x10();
  rm.runs = [runA];
  const first = kitchen(rm, [{ sizes: a, run: runA, t: t * IN }]);
  const world = first.nodes[1].xform;
  const anchor = { id: 100, name: a.name, width: a.width, depth: a.depth, height: a.height, world, ends: trimEnds(a) };
  const at = placeNext(anchor, { width: b.width, depth: b.depth, ends: trimEnds(b) }, where, 3 * IN);
  return reviewPacket(kitchen(rm, [{ sizes: a, run: runA, t: t * IN }, { sizes: b, run: runA, t: 0, world: at }]));
}
const alone = (s: Sizes, t: number, runA = run("A", 0, 0, 120)): Packet => {
  const rm = room12x10();
  rm.runs = [runA];
  return reviewPacket(kitchen(rm, [{ sizes: s, run: runA, t: t * IN }]));
};

describe("hinge-side, at a wall end", () => {
  // Run A goes from x = 0 (the corner) to 120 in; facing the wall, its right end is the corner.
  it("is a doubt for a door hinged away from the wall it stands against", async () => {
    const f = only(await all(alone(base({ name: "Base 1", hingeSide: "left" }), 96)), "hinge-side", "doubt");
    expect(f).toHaveLength(1);
    expect(f[0].text).toMatch(/hinged on the left, away from the wall at its right end/);
  });

  it("passes when it is hinged on the wall side", async () => {
    expect(only(await all(alone(base({ name: "Base 1", hingeSide: "right" }), 96)), "hinge-side")).toEqual([]);
  });

  it("passes for a cabinet nowhere near a wall end, and for a pair of doors", async () => {
    expect(only(await all(alone(base({ name: "Base 1", hingeSide: "left" }), 40)), "hinge-side")).toEqual([]);
    expect(only(await all(alone(base({ name: "Base 1", width: 36 * IN, doors: "two" }), 84)), "hinge-side")).toEqual([]);
  });

  it("passes with a wall at both ends (no side is right)", async () => {
    const p = alone(base({ name: "Base 1", hingeSide: "left" }), 0, run("A", 0, 0, 24));
    // Walls end the run at x = 0 only: a run ending mid-wall is no wall end.
    expect(only(await all(p), "hinge-side")).toHaveLength(1);
    const q = clone(p);
    q.room.runs[0].leftEnd = q.room.walls.points[1];
    expect(only(await all(q), "hinge-side")).toEqual([]);
  });
});

describe("wall-tight", () => {
  it("is a doubt for a door cabinet hard against a wall end with no filler", async () => {
    const f = only(await all(alone(base({ name: "Base 1" }), 96)), "wall-tight", "doubt");
    expect(f).toHaveLength(1);
    expect(f[0].text).toMatch(/right side is hard against a wall with no filler or scribe/);
  });

  it("passes with a filler beside it, away from a wall, and for open shelves", async () => {
    expect(only(await all(alone(base({ name: "Base 1", endRight: "filler", fillerRight: 3 * IN }), 93)), "wall-tight")).toEqual([]);
    expect(only(await all(alone(base({ name: "Base 1" }), 50)), "wall-tight")).toEqual([]);
    expect(only(await all(alone(base({ name: "Base 1", layout: "shelves", shelves: 2 }), 96)), "wall-tight")).toEqual([]);
  });

  it("passes for a blind cabinet at the wall it is blind on", async () => {
    const p = alone(base({ name: "Base 1", width: 42 * IN }), 78);
    expect(only(await all(p), "wall-tight")).toHaveLength(1);
    p.cabinets[0].settings.blind = "right";
    expect(only(await all(p), "wall-tight")).toEqual([]);
  });
});

describe("corner-blocked", () => {
  // Run A stops 10 in short of the corner (its right end is x = 10 in), so no wall end is involved; B stands round the corner at A's right end.
  const short = run("A", 0, 10, 120);
  const make = () => corner(base({ name: "Base 1", width: 42 * IN, hingeSide: "left" }), short, 68, base({ name: "Base 2" }));

  it("is an error for a cabinet turned a quarter in front of another's doors", async () => {
    const f = only(await all(make()), "corner-blocked", "error");
    expect(f).toHaveLength(1);
    expect(f[0].cabinet).toBe("A1 · Base 1");
    expect(f[0].text).toMatch(/Base 2 stands in front of A1 · Base 1's fronts, 76\.2 mm \(3 in\) off them, over 608\.8 mm \(23 31\/32 in\) of its right end, and it is not blind at its right end/);
    // Base 2's depth, 23 1/4 in, and how far its doors stand out, 23/32 in.
    expect((f[0].numbers as any).covers).toBeCloseTo((23.25 + 23 / 32) * IN, 9);
    expect((f[0].numbers as any).gap).toBeCloseTo(3 * IN, 9);
  });

  it("passes when that cabinet is blind on that side with a blind width that covers it", async () => {
    const p = make();
    p.cabinets[0].settings.blind = "right";
    p.cabinets[0].settings.blindWidth = 24 * IN;
    expect(only(await all(p), "corner-blocked")).toEqual([]);
    p.cabinets[0].settings.blindWidth = (23.25 + 23 / 32) * IN - 1e-9;
    expect(only(await all(p), "corner-blocked")).toEqual([]);
    p.cabinets[0].settings.blindWidth = 26.25 * IN;
    expect(only(await all(p), "corner-blocked")).toEqual([]);
  });

  it("is an error when the blind width falls short, or the blindness is on the other side, or the field is missing", async () => {
    const p = make();
    p.cabinets[0].settings.blind = "right";
    p.cabinets[0].settings.blindWidth = 20 * IN;
    expect(only(await all(p), "corner-blocked", "error")[0].text).toMatch(/blind width is 508 mm \(20 in\), less than the 608\.8 mm \(23 31\/32 in\) it needs/);
    p.cabinets[0].settings.blind = "left";
    p.cabinets[0].settings.blindWidth = 26.25 * IN;
    expect(only(await all(p), "corner-blocked", "error")).toHaveLength(1);
    delete p.cabinets[0].settings.blind;
    delete p.cabinets[0].settings.blindWidth;
    expect(only(await all(p), "corner-blocked", "error")).toHaveLength(1);
  });

  it("passes for the plugin's own blind corner base, and fails once it is not blind", async () => {
    const blind = { ...applyPreset(defaults(false), "blind", false), name: "Blind base 1" };
    for (const hingeSide of ["left", "right"] as const) {
      const p = corner({ ...blind, hingeSide }, short, 68, base({ name: "Base 2" }));
      expect(p.cabinets[0].settings.blind).toBe("right");
      expect(only(await all(p), "corner-blocked")).toEqual([]);
      expect(only(await all(p), "hinge-side")).toEqual([]);
    }
    const plain = corner({ ...blind, blind: "none" }, short, 68, base({ name: "Base 2" }));
    expect(only(await all(plain), "corner-blocked", "error")).toHaveLength(1);
  });

  it("passes for cabinets in a row, and for one turned a quarter that is clear of the fronts", async () => {
    const rm = room12x10();
    const A = run("A", 0, 0, 120);
    rm.runs = [A];
    const turned = { linear: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]] as number[][], translation: [0.5, 2.5, 0] as [number, number, number] };
    const p = reviewPacket(kitchen(rm, [{ sizes: base({ name: "Base 1" }), run: A, t: 0 }, { sizes: base({ name: "Base 2" }), run: A, t: 24 * IN }, { sizes: base({ name: "Island" }), run: A, t: 0, world: turned }]));
    expect(only(await all(p), "corner-blocked")).toEqual([]);
  });

  it("works round a left corner too", async () => {
    const left = run("A", 0, 10, 120);
    const f = only(await all(corner(base({ name: "Base 1", width: 42 * IN }), left, 0, base({ name: "Base 2" }), "cornerLeft")), "corner-blocked", "error");
    expect(f).toHaveLength(1);
    expect(f[0].text).toMatch(/of its left end/);
  });
});

describe("hinge-side, toward a corner neighbour", () => {
  const short = run("A", 0, 10, 120);
  it("is a doubt for a door hinged toward the cabinet standing in front of that end, and passes the other way", async () => {
    const toward = corner(base({ name: "Base 1", width: 24 * IN, hingeSide: "right" }), short, 86, base({ name: "Base 2" }));
    const f = only(await all(toward), "hinge-side", "doubt");
    expect(f).toHaveLength(1);
    expect(f[0].text).toMatch(/hinged on the right, toward .*Base 2.*stands in front of that end/);
    const away = corner(base({ name: "Base 1", width: 24 * IN, hingeSide: "left" }), short, 86, base({ name: "Base 2" }));
    expect(only(await all(away), "hinge-side")).toEqual([]);
  });

  it("is not a doubt when the cabinet is blind enough on that side", async () => {
    const p = corner(base({ name: "Base 1", width: 24 * IN, hingeSide: "right" }), short, 86, base({ name: "Base 2" }));
    p.cabinets[0].settings.blind = "right";
    p.cabinets[0].settings.blindWidth = 24 * IN;
    expect(only(await all(p), "hinge-side")).toEqual([]);
  });
});
