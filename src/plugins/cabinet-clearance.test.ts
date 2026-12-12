import { describe, expect, it } from "vitest";
import { applyPreset, defaults, frontZones, normalize, plan, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { CLEARANCE, doorHit, drawerHit, frontLines, obstaclesOf, sideGap, type Leaf, type Obstacle, type Self } from "../../plugins/cabinet-generator/clearance.js";
import type { Cab } from "../../plugins/cabinet-generator/row.js";

const IN = 0.0254;
const say = (m: number) => `${Math.round((m / IN) * 1000) / 1000} in`;
const ID = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] as [number, number, number] };

/** An obstacle in the cabinet's axes, in inches. */
const ob = (name: string, x0: number, x1: number, y0: number, y1: number, z0 = 0, z1 = 40, extra: Partial<Obstacle> = {}): Obstacle => ({
  name,
  x0: x0 * IN,
  x1: x1 * IN,
  y0: y0 * IN,
  y1: y1 * IN,
  z0: z0 * IN,
  z1: z1 * IN,
  cab: false,
  turned: false,
  ...extra,
});

/** A front, in inches. */
const front = (x0: number, x1: number, z0: number, z1: number, y = 0) => ({ x0: x0 * IN, x1: x1 * IN, z0: z0 * IN, z1: z1 * IN, y: y * IN });
/** A leaf, in inches. */
const leaf = (hinge: "left" | "right", x0: number, x1: number, y = -0.75, z0 = 0, z1 = 30): Leaf => ({ ...front(x0, x1, z0, z1, y), hinge, pair: false, blind: false, no: 1 });

const self = (over: Partial<Self> = {}): Self => ({ name: "Base 2", zones: { leaves: [], drawers: [], doorBands: 0 }, travel: 0, runner: "", blind: null, ...over });

describe("drawer pulled out", () => {
  // A 15 in drawer, its face at y = 0; a wall 3 in in front of it, across the drawer's width; a 21 in runner.
  const wall = ob("Wall", -5, 20, -3.75, -3);
  it("meets a wall 3 in out, so 18 in of a 21 in travel is blocked", () => {
    const hit = drawerHit(front(0.5, 14.5, 4, 8), 21 * IN, [wall]);
    expect(hit?.ob.name).toBe("Wall");
    expect(hit!.at / IN).toBeCloseTo(3, 9);
    expect((21 * IN - hit!.at) / IN).toBeCloseTo(18, 9);
  });
  it("is clear when the travel stops at the wall (touching is not a clash)", () => {
    expect(drawerHit(front(0.5, 14.5, 4, 8), 3 * IN, [wall])).toBeNull();
    expect(drawerHit(front(0.5, 14.5, 4, 8), 2 * IN, [wall])).toBeNull();
  });
  it("is clear of a wall that stands beside the drawer, not in front", () => {
    expect(drawerHit(front(0.5, 14.5, 4, 8), 21 * IN, [ob("Wall", 15, 16, -30, 0)])).toBeNull();
  });
  it("is clear of a drawer that is above the wall's height", () => {
    expect(drawerHit(front(0.5, 14.5, 4, 8), 21 * IN, [ob("Wall", -5, 20, -3.75, -3, 10, 40)])).toBeNull();
  });
  it("names the runner's length in the line", () => {
    const lines = frontLines(self({ zones: { leaves: [], drawers: [front(0.5, 14.5, 4, 8)], doorBands: 0 }, travel: 21 * IN, runner: "563H5330B, 533 mm" }), [wall], say);
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toBe("Base 2: drawer 1 hits Wall when pulled out");
    expect(lines[0].why).toContain("563H5330B, 533 mm");
    expect(lines[0].why).toContain("3 in");
    expect(lines[0].why).toContain("18 in");
  });
});

describe("door swing", () => {
  // A door 18 in wide, hinged on the left at x = 0, closed at y = -0.75 in. A fridge 6 in proud of the
  // cabinet's front stands on the swing side: its face nearest the cabinet is at y = -6 in.
  const fridge = ob("Refrigerator", -6, 12, -40, -6, 0, 60);
  it("hits a fridge 6 in proud: 5 1/4 in from the hinge edge, within the 18 in swing", () => {
    const hit = doorHit(leaf("left", 0, 18), [fridge]);
    expect(hit?.ob.name).toBe("Refrigerator");
    expect(hit!.dist / IN).toBeCloseTo(5.25, 9);
    expect(hit!.radius / IN).toBeCloseTo(18, 9);
  });
  it("is still hit hinged the other way: no hinge fix is offered for it", () => {
    expect(doorHit(leaf("right", 0, 18), [fridge])).not.toBeNull();
  });
  it("is not hit by a wall beside the pull edge, outside the swing's reach", () => {
    expect(doorHit(leaf("left", 0, 18), [ob("Wall", 18.5, 19.25, -40, 0)])).toBeNull();
  });
  it("is not hit by a box whose nearest point is just past the 18 in swing", () => {
    expect(doorHit(leaf("left", 0, 18), [ob("Tall", 18, 20, -40, -6)])).toBeNull();
  });
  it("offers the hinge fix when the other side clears the swing, and names what it hits otherwise", () => {
    // A cabinet 12 in in front of the hinge, at the left hinge's side: the left hinge hits it (11 1/4 in out),
    // the right hinge clears it (its nearest corner is 16 in from that hinge, 19 1/2 in out).
    const turnedAtLeft = ob("Base 4", 0, 2, -30, -12, 0, 60, { cab: true, turned: true });
    const lines = frontLines(self({ zones: { leaves: [leaf("left", 0, 18)], drawers: [], doorBands: 1 } }), [turnedAtLeft], say);
    expect(lines[0].text).toBe("Base 2: Door hits Base 4 when opened");
    expect(lines[0].fix).toBe("hinge");
  });
  it("skips the door check of a blind corner's blind end", () => {
    // A cabinet standing in front of the blind end (x 15 to 24) is the corner neighbour, not a clash.
    const lines = frontLines(self({ zones: { leaves: [leaf("left", 0, 15)], drawers: [], doorBands: 1 }, blind: { x0: 15 * IN, x1: 24 * IN } }), [ob("Base 4", 15, 24, -30, -6, 0, 60, { cab: true, turned: true })], say);
    expect(lines).toEqual([]);
  });
});

describe("pull side and hinge side", () => {
  // A single door 18 in wide hinged on the left, a wall 1/2 in past its pull edge, 40 in deep.
  const wall = ob("Wall", 18.5, 19.25, -40, 0, 0, 60);
  it("warns about the pull side 1/2 in from a wall and offers the hinge fix when the other side clears", () => {
    const lines = frontLines(self({ zones: { leaves: [leaf("left", 0, 18)], drawers: [], doorBands: 1 } }), [wall], say);
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toBe("Base 2: Door's pull side is 0.5 in from Wall");
    expect(lines[0].why).toContain("2.5 in");
    expect(lines[0].fix).toBe("hinge");
  });
  it("warns about the hinge side 1/2 in from a deeper cabinet and asks for a filler, with no fix", () => {
    const left = ob("Pantry", -20, -0.5, -6, 23, 0, 60, { cab: true });
    const lines = frontLines(self({ zones: { leaves: [leaf("left", 0, 18)], drawers: [], doorBands: 1 } }), [left], say);
    expect(lines.map((l) => l.text)).toEqual(["Base 2: Door's hinge side is 0.5 in from Pantry: add a filler"]);
    expect(lines[0].fix).toBeUndefined();
  });
  it("is clear with the pull 3 in from a wall (the clearance is 2 1/2 in)", () => {
    const lines = frontLines(self({ zones: { leaves: [leaf("left", 0, 18)], drawers: [], doorBands: 1 } }), [ob("Wall", 21, 22, -40, 0, 0, 60)], say);
    expect(lines).toEqual([]);
  });
  it("measures the gap from the sideGap edge, and returns the nearest", () => {
    const g = sideGap(leaf("left", 0, 18), "right", [ob("Far", 22, 23, -40, 0), ob("Near", 19, 20, -40, 0)], false);
    expect(g?.ob.name).toBe("Near");
    expect(g!.gap / IN).toBeCloseTo(1, 9);
  });
});

describe("inside corner", () => {
  it("warns when a cabinet turned across stands 1/2 in from a front, and names the clearance", () => {
    const turned = ob("Base 4", 18.5, 20, -30, 0, 0, 60, { cab: true, turned: true });
    const lines = frontLines(self({ zones: { leaves: [leaf("left", 0, 18)], drawers: [], doorBands: 1 } }), [turned], say);
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toBe("Base 2: Base 4 stands at the inside corner, 0.5 in from its door");
    expect(lines[0].why).toContain("2.5 in");
    expect(CLEARANCE / IN).toBeCloseTo(2.5, 12);
  });
  it("is clear with the app's 3 in corner filler: measured to the turned cabinet's carcass, not its 23/32 in fronts", () => {
    // Base 4's carcass front is 3 in from this door's edge (x = 21); its fronts stand 23/32 in out of it, to x = 21 - 23/32.
    const t = 23 / 32;
    const turned = ob("Base 4", 18 + 3 - t, 30, -30, 0, 0, 60, { cab: true, turned: true, proud: t * IN });
    expect(frontLines(self({ zones: { leaves: [leaf("left", 0, 18)], drawers: [], doorBands: 1 } }), [turned], say)).toEqual([]);
  });
  it("warns with a 2 in filler, and gives the carcass gap", () => {
    const t = 23 / 32;
    const turned = ob("Base 4", 18 + 2 - t, 30, -30, 0, 0, 60, { cab: true, turned: true, proud: t * IN });
    const lines = frontLines(self({ zones: { leaves: [leaf("left", 0, 18)], drawers: [], doorBands: 1 } }), [turned], say);
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toBe("Base 2: Base 4 stands at the inside corner, 2 in from its door");
    expect(lines[0].why).toContain("carcass");
  });
  it("is not a corner for a cabinet turned across but a wall away", () => {
    const turned = ob("Base 4", 21, 22, -30, 0, 0, 60, { cab: true, turned: true });
    expect(frontLines(self({ zones: { leaves: [leaf("left", 0, 18)], drawers: [], doorBands: 1 } }), [turned], say)).toEqual([]);
  });
});

describe("obstaclesOf", () => {
  it("a door hung at 71 in clears a 70 in fridge but catches a taller one", () => {
    const upper: Cab = { id: 1, name: "Upper", width: 37 * IN, depth: 26 * IN, height: 22 * IN, world: { ...ID, translation: [0, 0, 71 * IN] } };
    const fridge = (h: number) => obstaclesOf(upper, [], [{ name: "Fridge", min: [0, -4 * IN, 0], max: [36 * IN, 26 * IN, h * IN] }]);
    expect(doorHit(leaf("left", 0, 18), fridge(70))).toBeNull();
    expect(doorHit(leaf("left", 0, 18), fridge(72))).not.toBeNull();
  });
  it("maps a neighbour beside the cabinet into its axes, with its front and turned flag", () => {
    const own = { id: 1, name: "Base 1", width: 15 * IN, depth: 23 * IN, height: 34 * IN, world: ID, ends: { left: [], right: [] } } as Cab;
    // A cabinet 15 in wide at x = 16 in, turned a quarter (its front faces +x).
    const turned = { linear: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], translation: [0, 0, 0] as [number, number, number] };
    const other = { id: 2, name: "Base 2", width: 15 * IN, depth: 23 * IN, height: 34 * IN, world: { linear: ID.linear, translation: [16 * IN, 0, 0] as [number, number, number] }, ends: { left: [], right: [] }, sizes: undefined } as Cab;
    const [a] = obstaclesOf(own, [other], []);
    expect(a.name).toBe("Base 2");
    expect(a.cab).toBe(true);
    expect(a.turned).toBe(false);
    expect(a.x0 / IN).toBeCloseTo(16, 9);
    const rotated = obstaclesOf(own, [{ ...other, world: { linear: turned.linear, translation: [16 * IN, 0, 0] as [number, number, number] } } as Cab], []);
    expect(rotated[0].turned).toBe(true);
  });
  it("maps a wall solid into the cabinet's axes (the model is the room's)", () => {
    const own = { id: 1, name: "Base 1", width: 15 * IN, depth: 23 * IN, height: 34 * IN, world: ID, ends: { left: [], right: [] } } as Cab;
    const [w] = obstaclesOf(own, [], [{ name: "Wall A", min: [18 * IN, -40 * IN, 0], max: [19 * IN, 0, 96 * IN] }]);
    expect(w.name).toBe("Wall A");
    expect(w.cab).toBe(false);
    expect(w.x0 / IN).toBeCloseTo(18, 9);
    expect(w.y1 / IN).toBeCloseTo(0, 9);
  });
});

describe("frontZones agrees with the cuts", () => {
  const make = (o: Partial<Sizes> = {}, metric = false) => normalize({ ...applyPreset(defaults(metric), "base", metric), ...o }, metric);
  it("gives one leaf per door, hinged as settings say, and one drawer per drawer front", () => {
    const one = frontZones(make({ layout: "doors", doors: "one", hingeSide: "right", width: 18 * IN }), false);
    expect(one?.leaves).toHaveLength(1);
    expect(one?.leaves[0].hinge).toBe("right");
    expect(one?.leaves[0].pair).toBe(false);
    const two = frontZones(make({ layout: "doors", doors: "two", width: 24 * IN }), false);
    expect(two?.leaves.map((l) => l.hinge)).toEqual(["left", "right"]);
    expect(two?.leaves.every((l) => l.pair)).toBe(true);
    const drawers = frontZones(make({ layout: "drawers", drawers: 3 }), false);
    expect(drawers?.drawers).toHaveLength(3);
    expect(plan(make({ layout: "drawers", drawers: 3 }), false).error).toBeNull();
  });
  it("puts the overlay door's leaf in front of the carcass, half a gap in from each side", () => {
    const s = make({ layout: "doors", doors: "one", width: 18 * IN, gap: IN / 16, hardware: false });
    const z = frontZones(s, false)!;
    expect(z.leaves[0].y).toBeCloseTo(-(s.doorThickness > 0 ? s.doorThickness : s.thickness), 9);
    expect(z.leaves[0].x0).toBeCloseTo(IN / 32, 9);
    expect(z.leaves[0].x1).toBeCloseTo(18 * IN - IN / 32, 9);
  });
});
