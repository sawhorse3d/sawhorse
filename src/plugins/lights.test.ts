// Under-cabinet LED planning (plugins/room-layout/lights.js). The expected numbers are worked by
// hand here, from the formulas the sources give, not read back from the planner.
import { describe, expect, it } from "vitest";
import { emptyRoom, frameOnRun, membership, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";
import { class2Watts, DATA_M, driverWatts, END, gaugeFor, GAUGES, BOTTOM_PLATE, HEADER, litLengths, MARGIN, planLights, SILL, TOP_PLATES, SERVICE, SLACK, STRIPS, stripError, TIED_WHY, wirePath, type Strip } from "../../plugins/room-layout/lights.js";

const IN = 0.0254;
const FT = 12 * IN;
const BTF = STRIPS["btf-ws2814"];
/** Ohms per 1000 ft at 75 °C, stranded: the planner's basis (NEC Chapter 9 Table 8). */
const R = (awg: number) => GAUGES.find((g) => g.awg === awg)!.ohmsPerKft;

/** A room `w` x `d` in, 8 ft high, anticlockwise from the origin. Wall 0 runs along y = 0, x from
 * 0 to w. Facing it from inside, its left end is x = w: along the wall s = w - t. */
function kitchen(w = 144, d = 120): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [w * IN, 0], [w * IN, d * IN], [0, d * IN]];
  r.walls.closed = true;
  r.walls.height = 96 * IN;
  // Base run A, 34 1/2 in cabinets under a 1 1/2 in top: the counter is 36 in.
  // Uppers B, 19 1/2 in over the counter (55 1/2 in) and 38 in tall: their tops 2 1/2 in under the ceiling.
  r.runs = [
    { id: "A", wall: 0, from: 0, to: w * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 },
    { id: "B", wall: 0, from: 0, to: w * IN, kind: "wall", depth: 12 * IN, height: 38 * IN, bottom: 55.5 * IN },
  ];
  return r;
}
const box = (w: number, d: number, h: number) => ({ min: [0, -0.75 * IN, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] });
const cabOn = (rm: Room, r: Run, id: number, w: number, t: number, h: number, d: number, z0 = r.bottom): Cab => {
  const b = box(w, d, h);
  return { id, name: `Cab ${id}`, ...b, world: frameOnRun(rm, r, b, t * IN, z0) };
};
const sink = (rm: Room, t = 0) => cabOn(rm, rm.runs[0], 1, 36, t, 34.5, 23.25);
const uppers = (rm: Room, list: [number, number][], first = 2) => list.map(([w, t], k) => cabOn(rm, rm.runs[1], first + k, w, t, 38, 12));
/** Uppers 30 + 30, a 30 in hood gap, then 24 + 30; a 36 in sink base at the run's left end. */
function placed(rm = kitchen()) {
  const cabs = [sink(rm), ...uppers(rm, [[30, 0], [30, 30], [24, 90], [30, 114]])];
  return { rm, byRun: membership(rm, cabs).byRun };
}
const twelve: Strip = { label: "12 V strip", volts: 12, wPerM: 14.4, cutMm: 50, widthMm: 10, feedM: 5, reelM: 5, data: false, source: "" };
const five: Strip = { label: "5 V strip", volts: 5, wPerM: 9, cutMm: 33.3, widthMm: 10, feedM: 2, reelM: 5, data: false, source: "" };

describe("Class 2, drivers and wire", () => {
  it("Class 2 limits: 5 A and 5 x V to 20 V, 100 VA to 30 V; drivers sold at 25, 60 and 96 W", () => {
    expect(class2Watts(5)).toBe(25);
    expect(class2Watts(12)).toBe(60);
    expect(class2Watts(24)).toBe(100);
    expect(class2Watts(36)).toBe(0);
    expect(driverWatts(5)).toBe(25);
    expect(driverWatts(12)).toBe(60);
    expect(driverWatts(24)).toBe(96);
  });

  it("wire resistance as the NEC sizes it (75 °C, stranded): at or over Table 8's 1.98 (12 AWG) and 3.14 (14 AWG)", () => {
    expect(R(12)).toBeCloseTo(1.588 * 1.21615 * 1.026, 9);
    expect(R(12)).toBeGreaterThanOrEqual(1.98);
    expect(R(14)).toBeGreaterThanOrEqual(3.14);
    expect(R(18)).toBeCloseTo(7.966, 2);
    expect(GAUGES.map((g) => g.awg)).toEqual([18, 16, 14, 12]);
  });

  it("the thinnest gauge within 3% over both conductors, as Wired4Signs' table where it does not round up", () => {
    // 24 V, 5 A, 20 ft: 16 AWG 2 x 20 x 5.011 / 1000 x 5 = 1.002 V (4.2%); 14 AWG 0.630 V (2.6%). Their table: 14.
    expect(gaugeFor(20 * FT, 5, 24)!.awg).toBe(14);
    expect(gaugeFor(20 * FT, 5, 24)!.drop).toBeCloseTo((2 * 20 * R(14) * 5) / 1000, 9);
    // 12 V, 5 A, 15 ft: 14 AWG 0.473 V (3.9%), 12 AWG 0.297 V (2.5%). Their table: 12.
    expect(gaugeFor(15 * FT, 5, 12)!.awg).toBe(12);
    // 24 V, 3 A, 10 ft: 18 AWG 0.478 V (2.0%). Their table rounds up to 16 ("round up for safety").
    expect(gaugeFor(10 * FT, 3, 24)!.awg).toBe(18);
    // 12 V, 8 A, 30 ft: 12 AWG 0.951 V (7.9%): none.
    expect(gaugeFor(30 * FT, 8, 12)).toBeNull();
    expect(gaugeFor(Infinity, 1, 24)).toBeNull();
  });

  it("refuses a strip whose single segment is past a feed, a reel or a driver (it could never be planned)", () => {
    expect(stripError({ ...BTF, feedM: 0.05 })).toMatch(/longer than the 0\.05 m one feed runs/);
    // 5 V, 90 W/m: one 250 mm segment is 22.5 W, over a 25 W driver at 80% (20 W).
    expect(stripError({ ...five, wPerM: 90, cutMm: 250 })).toMatch(/One segment draws 22\.5 W/);
    expect(stripError({ ...twelve, volts: 48 })).toMatch(/5, 12 and 24 V/);
    expect(stripError({ ...twelve, feedM: 0 })).toMatch(/how far one feed runs/);
    expect(stripError({ ...BTF, feedM: Infinity })).toMatch(/not a number/);
    expect(stripError({ ...BTF, reelM: NaN })).toMatch(/not a number/);
    expect(stripError({ ...BTF, wPerM: 1e-320 })).toMatch(/Watts a metre: 0\.1 to 100/);
    expect(stripError({ ...BTF, cutMm: 1e-320 })).toMatch(/Cut interval: 1 to 1000 mm/);
    expect(stripError({ ...BTF, widthMm: 0 })).toMatch(/Width/);
    expect(planLights(kitchen(), new Map(), { strip: { ...BTF, feedM: 0.05 }, driverAt: "" }).error).toMatch(/longer than/);
  });
});

describe("the lit lengths", () => {
  it("cabinets that touch are one length; the hood gap starts another; a cabinet left out splits one", () => {
    const { rm, byRun } = placed();
    const L = litLengths(rm, byRun);
    expect(L.map((l) => l.labels)).toEqual([["B1", "B2"], ["B3", "B4"]]);
    expect(L.map((l) => Math.round((l.t1 - l.t0) / IN))).toEqual([60, 54]);
    expect(litLengths(rm, byRun, new Set(["B2"])).map((l) => l.labels)).toEqual([["B1"], ["B3", "B4"]]);
  });

  it("a stacked upper (one standing on another) has no underside to light", () => {
    const rm = kitchen();
    const B = rm.runs[1];
    // Three 30 in uppers 30 in tall at 55.5 in, three more on them at 85.5 in.
    const lower = [0, 30, 60].map((t, k) => cabOn(rm, B, 2 + k, 30, t, 30, 12));
    const upper = [0, 30, 60].map((t, k) => cabOn(rm, B, 5 + k, 30, t, 8, 12, 85.5 * IN));
    const L = litLengths(rm, membership(rm, [sink(rm), ...lower, ...upper]).byRun);
    expect(L.length).toBe(1);
    expect(Math.round((L[0].t1 - L[0].t0) / IN)).toBe(90);
  });

  it("an upper row hung with a gap above the lower row lights nothing", () => {
    const rm = kitchen();
    const B = rm.runs[1];
    const lower = [0, 30, 60].map((t, k) => cabOn(rm, B, 2 + k, 30, t, 30, 12));
    const upper = [0, 30, 60].map((t, k) => cabOn(rm, B, 5 + k, 30, t, 6, 12, 87 * IN));
    const L = litLengths(rm, membership(rm, [sink(rm), ...lower, ...upper]).byRun);
    expect(L.length).toBe(1);
    expect(L[0].labels).toEqual(["B1", "B3", "B5"]);
  });

  it("bottoms within 1/4 in of the neighbour's are level, either way along the run", () => {
    const rm = kitchen();
    const B = rm.runs[1];
    const at = (zs: number[]) => litLengths(rm, membership(rm, [sink(rm), ...zs.map((z, k) => cabOn(rm, B, 2 + k, 30, 30 * k, 38, 12, z * IN))]).byRun).length;
    expect(at([55.5, 55.3, 55.1, 54.9])).toBe(1);
    expect(at([54.9, 55.1, 55.3, 55.5])).toBe(1);
    expect(at([55.5, 55.5, 55.0, 55.0])).toBe(2);
  });

  it("touching uppers at different heights (a cabinet over the range) are separate lengths", () => {
    const rm = kitchen();
    const B = rm.runs[1];
    const cabs = [sink(rm), cabOn(rm, B, 2, 30, 0, 38, 12), cabOn(rm, B, 3, 30, 30, 21.5, 12, 72 * IN), cabOn(rm, B, 4, 30, 60, 38, 12)];
    const byRun = membership(rm, cabs).byRun;
    expect(litLengths(rm, byRun).map((l) => l.labels)).toEqual([["B1"], ["B2"], ["B3"]]);
    const p = planLights(rm, byRun, { strip: BTF, driverAt: "A1" });
    // 30 in less 1 in = 0.7366 m: 11 segments each, three feeds, six end caps.
    expect(p.lit.map((l) => l.pieces)).toEqual([11, 11, 11]);
    expect(p.buy.find((b) => b.item === "Channel end caps")!.qty).toBe("6");
  });
});

describe("the plan, for the BTF strip", () => {
  const { rm, byRun } = placed();
  const p = planLights(rm, byRun, { strip: BTF, driverAt: "A1" });

  it("strips cut to whole 62.5 mm segments, 1/2 in short of each end", () => {
    expect(p.error).toBeNull();
    const [a, b] = p.lit;
    // 60 in less 1 in = 1.4986 m: 23 segments, 1.4375 m. 54 less 1 = 1.3462 m: 21, 1.3125 m.
    expect(a.pieces).toBe(23);
    expect(a.strip).toBeCloseTo(1.4375, 12);
    expect(b.pieces).toBe(21);
    expect(b.strip).toBeCloseTo(1.3125, 12);
    expect(a.watts).toBeCloseTo(1.4375 * 22, 9);
    expect(a.amps).toBeCloseTo((1.4375 * 22) / 24, 9);
    expect(END).toBeCloseTo(0.5 * IN, 12);
  });

  it("each length one feed, from its end nearer the driver; the wire's length and gauge by hand", () => {
    const [a, b] = p.lit;
    expect(a.sections.length).toBe(1);
    expect(b.sections.length).toBe(1);
    // The driver: A1's middle, t = 18, s = 144 - 18 = 126 in, 17.25 in up. B1-B2's ends are s = 144
    // and 84: the left (18 in away) is nearer. Its feed 1/2 in in: s = 143.5, 17.5 in along,
    // 55.5 - 17.25 = 38.25 in up; (17.5 + 38.25) x 1.1 + 2 x 18 = 97.325 in.
    expect(a.feedEnd).toBe("left");
    expect(a.sections[0].wire).toBeCloseTo(97.325 * IN, 9);
    const amps = (1.4375 * 22) / 24;
    expect(a.sections[0].gauge!.awg).toBe(18);
    expect(a.sections[0].gauge!.drop).toBeCloseTo(((2 * 97.325 * R(18)) / 12000) * amps, 9);
    // B3-B4: ends s = 54 (t = 90) and 0; 72 in from the driver is nearer. Feed at s = 53.5:
    // (72.5 + 38.25) x 1.1 + 36 = 157.825 in.
    expect(b.feedEnd).toBe("left");
    expect(b.sections[0].wire).toBeCloseTo(157.825 * IN, 9);
    expect(b.sections[0].gauge!.awg).toBe(18);
    expect(SLACK).toBe(1.1);
    expect(SERVICE).toBeCloseTo(18 * IN, 12);
  });

  it("a data wire over 2 m is said: 97.3 in is 2.47 m", () => {
    const [a, b] = p.lit;
    expect(a.data).toBeCloseTo(97.325 * IN, 9);
    expect(DATA_M).toBe(2);
    expect(a.warnings.join()).toMatch(/data wire is 2\.5 m, over the 2 m/);
    expect(b.warnings.join()).toMatch(/data wire is 4\.0 m/);
  });

  it("one 96 W Class 2 driver carries both (60.5 W, under 80% of it); one reel", () => {
    expect(p.driverWatts).toBe(96);
    expect(p.drivers.length).toBe(1);
    expect(p.drivers[0].load).toBeCloseTo((1.4375 + 1.3125) * 22, 9);
    expect(p.drivers[0].load).toBeLessThanOrEqual(96 * MARGIN);
    expect(p.reels).toBe(1);
  });

  it("the clearances: 19 1/2 in over the counter, 2 1/2 in under the ceiling", () => {
    const [a] = p.lit;
    expect(a.overCounter! / IN).toBeCloseTo(19.5, 9);
    expect(a.underCeiling / IN).toBeCloseTo(2.5, 9);
  });

  it("what to buy: one reel, the channel, a driver and its controller, the wire", () => {
    const items = p.buy.map((b) => b.item).join("\n");
    expect(p.buy[0].qty).toBe("1 × 5 m reel");
    expect(items).toMatch(/at least 12 mm inside/);
    expect(items).toMatch(/CL2-rated cable, 18 AWG/);
    expect(p.buy.find((b) => /SPI pixel controller/.test(b.item))!.qty).toBe("1");
  });

  it("no driver picked: lengths planned, no wire sized", () => {
    const q = planLights(rm, byRun, { strip: BTF, driverAt: "" });
    expect(q.error).toBeNull();
    expect(q.lit[0].sections[0].gauge).toBeNull();
    expect(planLights(rm, byRun, { strip: BTF, driverAt: "Z9" }).error).toMatch(/No cabinet labelled Z9/);
  });
});

describe("the wire's path in the wall", () => {
  it("over a door between the driver and the strip: above its header (12 in over its head), sized for it", () => {
    // Wall 0 330 in. Sink base centred at s = 42 (t = 288). A door at s = 150 to 186, 80 in high.
    // Uppers at s = 200 to 320 (t = 10 to 130).
    const rm = kitchen(330, 120);
    rm.openings = [{ id: 1, wall: 0, from: 150 * IN, to: 186 * IN, kind: "door", sill: 0, head: 80 * IN }];
    const cabs = [sink(rm, 270), ...uppers(rm, [[30, 10], [30, 40], [30, 70], [30, 100]])];
    const byRun = membership(rm, cabs).byRun;
    const p = planLights(rm, byRun, { strip: BTF, driverAt: "A1" });
    const [a] = p.lit;
    // The right end is nearer. 48 segments, 3.0 m (118.110 in), from t = 10.5: its right end, the
    // feed, at t = 128.610, s = 330 - 128.610 = 201.390: 159.390 in along. Over the door's header at
    // 92 in: (92 - 17.25) + (92 - 55.5) = 111.25 in. (159.390 + 111.25) x 1.1 + 36 = 333.704 in.
    const along = 330 - (10 + 0.5 + 3 / IN) - 42;
    const wire = (along + 111.25) * 1.1 + 36;
    expect(wire).toBeCloseTo(333.704, 3);
    expect(a.feedEnd).toBe("right");
    expect(a.sections[0].wire).toBeCloseTo(wire * IN, 9);
    // 66 W, 2.75 A: 16 AWG drops 3.19%, 14 AWG 2.01%.
    expect(a.watts).toBeCloseTo(66, 9);
    expect(a.sections[0].gauge!.awg).toBe(14);
    expect(a.sections[0].gauge!.drop).toBeCloseTo(((2 * wire * R(14)) / 12000) * 2.75, 9);
    expect(HEADER).toBeCloseTo(12 * IN, 12);
    // A door whose header reaches the top plates (head 82 in + 12 > 96 - 3): no way past it in the wall.
    rm.openings[0].head = 82 * IN;
    rm.walls.closed = false;
    expect(planLights(rm, byRun, { strip: BTF, driverAt: "A1" }).lit[0].error).toMatch(/no way in the wall .* through the ceiling or floor/);
  });

  it("past a window: under its sill (2 in) when that is on the way, else the nearer of under and over", () => {
    const rm = kitchen(330, 120);
    rm.openings = [{ id: 1, wall: 0, from: 150 * IN, to: 186 * IN, kind: "window", sill: 42 * IN, head: 78 * IN }];
    expect(SILL).toBeCloseTo(2 * IN, 12);
    // 17.25 in up to 55.5 in: under the sill (40 in) is on the way: straight, 38.25 in.
    expect(wirePath(rm, 42 * IN, 17.25 * IN, 200 * IN, 55.5 * IN) / IN).toBeCloseTo(158 + 38.25, 9);
    // Both ends at 60 in, inside the window's height: down to 40 (20 + 20) or up to 90 (30 + 30).
    expect(wirePath(rm, 42 * IN, 60 * IN, 200 * IN, 60 * IN) / IN).toBeCloseTo(158 + 40, 9);
    // Between the plates: never under 1 1/2 in or over 96 - 3 = 93 in.
    expect(BOTTOM_PLATE).toBeCloseTo(1.5 * IN, 12);
    expect(TOP_PLATES).toBeCloseTo(3 * IN, 12);
  });

  it("uppers over a backsplash window: each piece fed from its own end, clear of the window", () => {
    // Wall 144 in, a window at s = 36 to 108, sill 38, head 53: the wall is blocked from 36 to 65 in there.
    // The sink base centred under it (s = 72). Uppers the whole wall: 143 in, 58 segments, 79.75 W:
    // two pieces of 29 (1.8125 m, 71.36 in). Their inner ends (s = 72.1) are over the window, in its
    // header: each is fed from its outer end. The left piece at t = 0.5, s = 143.5: down past the
    // window's edge, 71.5 in along, 38.25 in up: (71.5 + 38.25) x 1.1 + 36 = 156.725 in. The right
    // piece at the strip's end, t = 0.5 + 3.625 m (142.717 in) = 143.217, s = 0.783: 71.217 in along,
    // 156.413 in.
    const rm = kitchen(144, 120);
    rm.openings = [{ id: 1, wall: 0, from: 36 * IN, to: 108 * IN, kind: "window", sill: 38 * IN, head: 53 * IN }];
    const cabs = [sink(rm, 54), ...uppers(rm, [[36, 0], [36, 36], [36, 72], [36, 108]])];
    const p = planLights(rm, membership(rm, cabs).byRun, { strip: BTF, driverAt: "A1" });
    const [a] = p.lit;
    expect(a.error).toBeNull();
    expect(a.parts).toBe(2);
    expect(a.feedEnd).toBe("both");
    expect(a.sections.map((x) => x.end)).toEqual(["left", "right"]);
    expect(a.sections[0].wire / IN).toBeCloseTo(156.725, 6);
    expect(a.sections[1].wire / IN).toBeCloseTo((72 - (144 - 0.5 - 3.625 / IN) + 38.25) * 1.1 + 36, 6);
    // Straight up from the sink into the window's header: no way, in the wall alone.
    expect(wirePath(rm, 72 * IN, 17.25 * IN, 72.5 * IN, 55.5 * IN)).toBe(Infinity);
  });

  it("uppers only over the window: the wire comes out of the wall inside the cabinet, above the header", () => {
    // Window band 36 to 65 in at s = 36 to 108; the sink centred at s = 72; 60 in of uppers at
    // t = 42 to 102 (s = 102 to 42), 38 in tall. 23 segments, one feed, at t = 42.5 (s = 101.5):
    // along under the band to s = 108 (36 in), up to 65 (47.75), back to s = 101.5 (6.5), out of the
    // wall into the cabinet and down inside it to its bottom (9.5): 99.75 in; x 1.1 + 36 = 145.725.
    const rm = kitchen(144, 120);
    rm.openings = [{ id: 1, wall: 0, from: 36 * IN, to: 108 * IN, kind: "window", sill: 38 * IN, head: 53 * IN }];
    const cabs = [sink(rm, 54), ...uppers(rm, [[30, 42], [30, 72]])];
    const p = planLights(rm, membership(rm, cabs).byRun, { strip: BTF, driverAt: "A1" });
    const [a] = p.lit;
    expect(a.error).toBeNull();
    expect(a.feedEnd).toBe("left");
    expect(a.sections[0].wire / IN).toBeCloseTo(145.725, 6);
    expect(a.warnings.join()).toMatch(/inside the cabinet, above the window's header/);
    expect(wirePath(rm, 72 * IN, 17.25 * IN, 101.5 * IN, 55.5 * IN, 38 * IN) / IN).toBeCloseTo(99.75, 9);
  });

  it("between the plates: never along the wall under 1 1/2 in; an end past an open chain's end is fed from its end", () => {
    const rm = kitchen(144, 120);
    rm.openings = [{ id: 1, wall: 0, from: 40 * IN, to: 60 * IN, kind: "window", sill: 3 * IN, head: 60 * IN }];
    // Band 1 to 72 in. From 0.5 in up: not under it (below the plate), so over: 71.5 + 90 + 16.5.
    expect(wirePath(rm, 10 * IN, 0.5 * IN, 100 * IN, 55.5 * IN) / IN).toBeCloseTo(178, 9);
    rm.walls.closed = false;
    rm.openings = [];
    expect(wirePath(rm, -0.01 * IN, 17.25 * IN, 50 * IN, 55.5 * IN) / IN).toBeCloseTo(50 + 38.25, 9);
  });

  it("round the room the shorter way, past the last corner", () => {
    // 330 x 120: walls at s 0-330, 330-450, 450-780, 780-900. A door on wall 2 (s 550 to 586).
    // From s = 10 to s = 880: straight is 870 in and over the door; the other way 30 in, clear.
    const rm = kitchen(330, 120);
    rm.openings = [{ id: 1, wall: 2, from: 100 * IN, to: 136 * IN, kind: "door", sill: 0, head: 80 * IN }];
    expect(wirePath(rm, 10 * IN, 17.25 * IN, 880 * IN, 55.5 * IN) / IN).toBeCloseTo(30 + 38.25, 9);
    // A door at the start of wall 0 (s = 0 to 5) is on the short way: over it there.
    rm.openings.push({ id: 2, wall: 0, from: 0, to: 5 * IN, kind: "door", sill: 0, head: 80 * IN });
    // Over its header at 92: (92 - 17.25) + (92 - 55.5) = 111.25.
    expect(wirePath(rm, 10 * IN, 17.25 * IN, 880 * IN, 55.5 * IN) / IN).toBeCloseTo(30 + 111.25, 9);
  });
});

describe("long lengths, Class 2 drivers kept apart, and 5 or 12 V", () => {
  /** One wall of uppers: lengths given as [from t, inches], each of cabinets 36 in or less, touching. */
  function wall(lengths: [number, number][], w = 400) {
    const rm = kitchen(w, 120);
    const cabs: Cab[] = [sink(rm)];
    let id = 2;
    for (const [from, inches] of lengths) {
      let t = 0;
      while (t < inches - 1e-9) {
        const cw = Math.min(36, inches - t);
        cabs.push(cabOn(rm, rm.runs[1], id++, cw, from + t, 38, 12));
        t += cw;
      }
    }
    return [rm, membership(rm, cabs).byRun] as const;
  }

  it("24 V, 240 in: over one driver's share, so two pieces wired apart, each on its own driver and controller", () => {
    const [rm, byRun] = wall([[0, 240]]);
    const p = planLights(rm, byRun, { strip: BTF, driverAt: "A1" });
    const [a] = p.lit;
    expect(a.error).toBeNull();
    // 239 in = 6.0706 m: 97 segments, 133.4 W. A driver at 80% takes 76.8 W, 55 segments (75.6 W).
    // Two pieces: 49 and 48 segments, 67.4 and 66 W.
    expect(a.pieces).toBe(97);
    expect(a.parts).toBe(2);
    expect(a.sections.map((s) => s.length)).toEqual([49 * 0.0625, 48 * 0.0625]);
    expect(a.sections[1].from).toBeCloseTo(49 * 0.0625, 12);
    expect(p.drivers.length).toBe(2);
    expect(new Set(a.sections.map((s) => s.driver)).size).toBe(2);
    expect(a.warnings.join()).toMatch(/2 pieces, each on its own driver and controller/);
    // The code citation is the reason, folded under "Why?": not in the line itself.
    expect(a.warnings.join()).not.toContain("NEC");
    expect(TIED_WHY).toContain("NEC 725.121(B)");
    expect(p.buy.find((b) => /SPI pixel controller/.test(b.item))!.qty).toBe("2");
    // Two pieces, 3.0625 and 3.0 m: one reel each (the 2 m left of a reel takes neither).
    expect(p.reels).toBe(2);
  });

  it("two short lengths share a driver", () => {
    // 60 in and 60 in: 23 segments each, 31.6 W each: one driver.
    const [rm, byRun] = wall([[0, 60], [90, 60]]);
    expect(planLights(rm, byRun, { strip: BTF, driverAt: "A1" }).drivers.length).toBe(1);
  });

  it("reels: three 3 m pieces take three 5 m reels, not two", () => {
    const [rm, byRun] = wall([[0, 120], [150, 120], [300, 120]], 500);
    const p = planLights(rm, byRun, { strip: BTF, driverAt: "A1" });
    expect(p.lit.map((l) => l.strip)).toEqual([3, 3, 3]);
    expect(p.reels).toBe(3);
    expect(p.buy[0].qty).toBe("3 × 5 m reel");
  });

  it("a piece longer than its reel is spliced, and said", () => {
    const [rm, byRun] = wall([[0, 240]]);
    // 24 V at 6 W/m, 10 m feed, 2 m reels: 239 in = 6.0706 m, 60 segments of 0.1 m, 36 W: one 6 m piece, three reels.
    const p = planLights(rm, byRun, { strip: { ...twelve, volts: 24, wPerM: 6, cutMm: 100, feedM: 10, reelM: 2 }, driverAt: "A1" });
    expect(p.lit[0].parts).toBe(1);
    expect(p.reels).toBe(3);
    expect(p.buy[0].item).toMatch(/2 splices/);
  });

  it("12 V: one feed while it fits a 60 W driver at 80% (48 W, 3.33 m at 14.4 W/m); past that refused, not split", () => {
    // 120 in: 119 in = 3.0226 m, 60 segments of 50 mm, 3.0 m, 43.2 W: one feed.
    const ok = planLights(...wall([[0, 120]]), { strip: twelve, driverAt: "A1" });
    expect(ok.lit[0].error).toBeNull();
    expect(ok.lit[0].sections.length).toBe(1);
    expect(ok.lit[0].watts).toBeCloseTo(3 * 14.4, 9);
    // 144 in: 143 in = 3.6322 m, 72 segments, 3.6 m, 51.8 W, over 48: two feeds at 12 V. Refused.
    const no = planLights(...wall([[0, 144]]), { strip: twelve, driverAt: "A1" });
    expect(no.lit[0].error).toMatch(/needs 2 feeds at 12 V\. Use a 24 V strip/);
    // A refused length draws no driver, reel or wire.
    expect(no.drivers.length).toBe(0);
    expect(no.reels).toBe(0);
    expect(no.buy).toEqual([]);
    // The same strip at 24 V (same watts a metre, twice the feed run): 51.8 W under 76.8 W, one feed.
    const at24 = planLights(...wall([[0, 144]]), { strip: { ...twelve, volts: 24, feedM: 10 }, driverAt: "A1" });
    expect(at24.lit[0].error).toBeNull();
    expect(at24.lit[0].sections.length).toBe(1);
  });

  it("5 V: a 25 W driver at 80% is 20 W, 2.2 m at 9 W/m; its own feed run is 2 m", () => {
    // 72 in: 71 in = 1.8034 m, 54 segments of 33.3 mm = 1.7982 m, 16.2 W: one feed.
    expect(planLights(...wall([[0, 72]]), { strip: five, driverAt: "A1" }).lit[0].error).toBeNull();
    // 96 in: 95 in = 2.413 m, 72 segments = 2.3976 m: over the 2 m feed. Refused.
    expect(planLights(...wall([[0, 96]]), { strip: five, driverAt: "A1" }).lit[0].error).toMatch(/needs 2 feeds at 5 V\. Use a 24 V strip/);
  });

  it("a length whose wire cannot be sized loads no driver", () => {
    // 12 V at 14.4 W/m, 120 in (3.6 A). Wall 520 in; the driver at s = 502, the strip at s = 20 to 140:
    // (362 + 38.25) x 1.1 + 36 = 476.3 in, 12.1 m. 12 AWG drops 0.566 V, 4.7%: none.
    const [rm, byRun] = wall([[380, 120]], 520);
    const p = planLights(rm, byRun, { strip: twelve, driverAt: "A1" });
    expect(p.lit[0].error).toMatch(/even in 12 AWG/);
    expect(p.drivers.length).toBe(0);
  });
});
