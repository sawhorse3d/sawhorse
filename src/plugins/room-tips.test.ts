// The opt-in design tips (plugins/room-layout/tips.js): each tip fires where its measure is short of the quoted limit, and does
// not fire at the limit. Rooms are built here from walls, runs and cabinets; inch rooms and metric rooms (the limits are the
// same lengths, the metric ones a few tenths of a millimetre inside a tape's reading).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { KINDS, type Appliance, type ApplianceKind } from "../../plugins/room-layout/appliancekinds.js";
import { check, emptyRoom, frameOnRun, runEnds, type Cab, type Room, type Run, type WallKey } from "../../plugins/room-layout/room.js";
import { MOST, tips } from "../../plugins/room-layout/tips.js";
import { WHY } from "../../plugins/room-layout/tipswhy.js";

const IN = 0.0254;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;

/** A room kit in inches (`metric` false) or millimetres: every length below is in that unit. */
function kit(metric: boolean) {
  const u = metric ? 0.001 : IN;
  const fmt = (m: number) => (metric ? `${Math.round(m * 1000)} mm` : `${r6(m / IN)} in`);
  // The box the cabinet generator makes: 23 1/4 in deep with a 3/4 in door in front (600 mm over all, in metric).
  const deep = metric ? 590 : 23.25;
  const door = metric ? 10 : 0.75;
  const h = metric ? 870 : 34.5;
  const depth = deep + door;
  /** A closed rectangle `w` x `d` drawn anticlockwise from the origin: wall 1 along y = 0, 2 up x = w, 3 along y = d, 4 down x = 0. The top is off. */
  const room = (w: number, d: number): Room => {
    const rm = emptyRoom(metric);
    rm.walls.pts = [[0, 0], [w * u, 0], [w * u, d * u], [0, d * u]];
    rm.walls.closed = true;
    rm.top = { ...rm.top, on: false };
    return rm;
  };
  const run = (id: string, wall: WallKey, from: number, to: number, kind: Run["kind"] = "base"): Run => ({ id, wall, from: from * u, to: to * u, kind, depth: depth * u, height: (kind === "tall" ? 84 * IN : h * u), bottom: 0 });
  /** The run's left end as a distance along it for a span starting `s0` along its wall (runs read left to right facing the wall). */
  const tOf = (rm: Room, r: Run, s0: number, w: number) => (runEnds(rm, r).forward ? s0 * u - r.from : r.to - (s0 + w) * u);
  let n = 0;
  /** A cabinet `w` wide standing on `r` from `s0` along its wall; `sink` gives it a bowl `from` to `to` across its width. */
  const cab = (rm: Room, r: Run, name: string, w: number, s0: number, sink?: [number, number]): Cab => {
    const box = { min: [0, -door * u, 0] as [number, number, number], max: [w * u, deep * u, h * u] as [number, number, number] };
    return { id: ++n, name, ...box, world: frameOnRun(rm, r, box, tOf(rm, r, s0, w), 0), ...(sink ? { sink: { min: [sink[0] * u, 2 * u, 0] as [number, number, number], max: [sink[1] * u, 20 * u, 0] as [number, number, number] } } : {}) };
  };
  /** A row of cabinets (names "Base", widths) from `s0`, touching. */
  const row = (rm: Room, r: Run, s0: number, widths: number[]) => widths.map((w, k) => cab(rm, r, "Base", w, s0 + widths.slice(0, k).reduce((a, b) => a + b, 0)));
  const app = (rm: Room, r: Run, kind: ApplianceKind, s0: number, w = KINDS[kind].width * (metric ? 25.4 : 1), clear = 0): Appliance => ({
    id: (rm.appliances?.length ?? 0) + 1, kind, name: KINDS[kind].label, run: r.id, at: tOf(rm, r, s0, w) + 0, width: w * u, height: KINDS[kind].height * IN, depth: KINDS[kind].depth * IN, bottom: 0,
    clear: { left: clear * u, right: clear * u, above: 0 }, counter: KINDS[kind].counter, opens: "front",
  });
  /** The same in this kit's unit: `inch(24)` is 24 in, or 610 mm (the NKBA's own figure, to the nearest millimetre). */
  const inch = (v: number, mm?: number) => (metric ? (mm ?? Math.round(v * 25.4)) : v);
  /** An ordinary length given in inches, in this kit's unit (so metric rooms are the same room). */
  const len = (v: number) => (metric ? v * 25.4 : v);
  return { u, fmt, depth, room, run, cab, row, app, inch, len, tOf };
}
const KITS = [["inch", false], ["metric", true]] as const;
/** The tips whose text starts with `word`. */
const named = <T extends { text: string }>(list: T[], word: string) => list.filter((t) => t.text.startsWith(word));

describe.each(KITS)("wall end (%s)", (_n, metric) => {
  const k = kit(metric);
  /** Wall 1 (144 in or 3600 mm long) with a run of three cabinets that stops `left` short of its far end. */
  const wallEnd = (left: number) => {
    const rm = k.room(k.inch(144, 3600), k.inch(120, 3000));
    const r = k.run("A", 0, 0, k.inch(144, 3600));
    rm.runs = [r];
    const wide = k.inch(144, 3600) - left;
    return { rm, cabs: k.row(rm, r, 0, [wide / 3, wide / 3, wide / 3]) };
  };
  const say = (left: number) => {
    const { rm, cabs } = wallEnd(left);
    return tips(rm, cabs, k.fmt);
  };

  it("tip 1: 2 in (50 mm) or less at a wall says scribe or fill, with the quotes under Why", () => {
    const list = say(metric ? 50 : 2);
    expect(list).toHaveLength(1);
    expect(list[0].text).toContain(`${metric ? "50 mm" : "2 in"} left at wall 1`);
    expect(list[0].text).toContain("a gap that small is scribed away. Cut the end cabinet's side, or a filler, to the wall's line.");
    expect(list[0].more).toBe(WHY.wallEnd);
    expect(say(metric ? 12 : 0.5)).toHaveLength(1);
  });
  it("tip 1 does not fire with no gap, and the next one up is tip 2, not tip 1", () => {
    expect(say(0)).toEqual([]);
    const over = say(metric ? 52 : 2.1);
    expect(over).toHaveLength(1);
    expect(over[0].text).toContain("filler there");
    expect(over[0].text).not.toContain("scribed away");
  });
  it("tip 2: from 2 in to under 9 in (230 mm) says a filler, or a wider end cabinet, and the door and drawer words", () => {
    const list = say(metric ? 200 : 8.9);
    expect(list).toHaveLength(1);
    expect(list[0].text).toContain(`${metric ? "200 mm" : "8.9 in"} left at wall 1: put a ${metric ? "200 mm" : "8.9 in"} filler there, or make the end cabinet ${metric ? "200 mm" : "8.9 in"} wider`);
    expect(list[0].text).toContain("A drawer takes the width; a door over 23 5/8 in (600 mm) wants an extra hinge.");
    expect(list[0].more).toBe(WHY.deadSpace);
    expect(list[0].more).toContain("No drawer width limit was found in any Blum, Grass or Hettich document that could be read.");
  });
  it("tip 2 does not fire at 9 in (230 mm): that is a cabinet's width", () => {
    expect(say(metric ? 230 : 9)).toEqual([]);
    expect(say(metric ? 400 : 16)).toEqual([]);
  });
  it("not at a door or a walkway in the gap, and not on a wall with nothing built", () => {
    const { rm, cabs } = wallEnd(metric ? 100 : 4);
    rm.openings = [{ id: 1, wall: 0, from: k.inch(143, 3560) * k.u, to: k.inch(144, 3600) * k.u, kind: "door", sill: 0, head: 80 * IN }];
    expect(tips(rm, cabs, k.fmt)).toEqual([]);
    rm.openings[0].kind = "window";
    expect(tips(rm, cabs, k.fmt)).toHaveLength(1);
    expect(tips(rm, [], k.fmt)).toEqual([]);
  });
  it("the near end too: a gap before the first cabinet names the same wall", () => {
    const rm = k.room(k.inch(144, 3600), k.inch(120, 3000));
    const r = k.run("A", 0, 0, k.inch(144, 3600));
    rm.runs = [r];
    const list = tips(rm, k.row(rm, r, metric ? 30 : 1.2, [k.inch(100, 2500)]), k.fmt);
    expect(named(list, metric ? "30 mm" : "1.2 in")).toHaveLength(1);
  });
});

describe.each(KITS)("corner (%s)", (_n, metric) => {
  const k = kit(metric);
  /** Run A on wall 1 (from the corner at the origin) and run B up wall 4 stopping where A's strip begins; A's cabinets start at `a0`. */
  const ell = (a0: number, names = "Base") => {
    const rm = k.room(k.inch(144, 3600), k.inch(120, 3000));
    const a = k.run("A", 0, 0, k.inch(144, 3600));
    const b = k.run("B", 3, 0, k.inch(120, 3000) - k.depth);
    rm.runs = [a, b];
    const first = k.cab(rm, a, names, k.inch(36, 900), a0);
    const rest = k.row(rm, a, a0 + k.inch(36, 900), [k.inch(36, 900)]);
    const bs = k.row(rm, b, 0, [k.inch(36, 900)]);
    return { rm, cabs: [first, ...rest, ...bs] };
  };
  it("tip 3: an empty corner, and a plain cabinet in it, both say what fills it", () => {
    for (const a0 of [k.depth, 0]) {
      const { rm, cabs } = ell(a0);
      const list = named(tips(rm, cabs, k.fmt), "Corner");
      expect(list).toHaveLength(1);
      expect(list[0].text).toContain("Corner between runs B and A");
      expect(list[0].text).toContain("nothing says what fills it. A blind corner or a lazy susan keeps the space; a dead corner (two fillers) gives it up on purpose, so the two runs' drawers do not meet.");
      expect(list[0].more).toBe(WHY.corner);
    }
  });
  it("tip 3 does not fire with a blind corner in it, but does just out of its reach", () => {
    const { rm, cabs } = ell(0, "Blind base");
    expect(named(tips(rm, cabs, k.fmt), "Corner")).toEqual([]);
    const away = ell(metric ? 40 : 1.6, "Blind base");
    expect(named(tips(away.rm, away.cabs, k.fmt), "Corner")).toHaveLength(1);
    const near = ell(metric ? 38 : 1.5, "Blind base");
    expect(named(tips(near.rm, near.cabs, k.fmt), "Corner")).toEqual([]);
  });
  it("tip 3 does not fire with an appliance in the corner, or with only one run", () => {
    const { rm, cabs } = ell(k.inch(30, 760));
    rm.appliances = [k.app(rm, rm.runs[0], "refrigerator", 0)];
    expect(named(tips(rm, cabs, k.fmt), "Corner")).toEqual([]);
    rm.appliances = [];
    rm.runs = [rm.runs[0]];
    expect(named(tips(rm, cabs.slice(0, 2), k.fmt), "Corner")).toEqual([]);
  });
});

describe.each(KITS)("aisle and walkway (%s)", (_n, metric) => {
  const k = kit(metric);
  /** Base run A on wall 1 and, when `facing`, base run C on wall 3, in a room `d` deep (the top off: fronts are the cabinets' 24 in). */
  const across = (d: number, facing: boolean) => {
    const rm = k.room(k.inch(144, 3600), d);
    const a = k.run("A", 0, 0, k.inch(144, 3600));
    const c = k.run("C", 2, 0, k.inch(144, 3600));
    rm.runs = facing ? [a, c] : [a];
    const cabs = [...k.row(rm, a, 0, [k.inch(144, 3600)]), ...(facing ? k.row(rm, c, 0, [k.inch(144, 3600)]) : [])];
    return { rm, cabs };
  };
  const D = (gap: number) => gap + 2 * k.depth;
  it("tip 4: runs facing each other less than 42 in (1067 mm) apart front to front", () => {
    const { rm, cabs } = across(D(k.inch(41.9, 1066)), true);
    const list = tips(rm, cabs, k.fmt);
    expect(list).toHaveLength(1);
    expect(list[0].text).toBe(`Aisle between runs A and C is ${k.fmt(k.inch(41.9, 1066) * k.u)}: the kitchen planning guideline is 42 in (1067 mm) for one cook and 48 in (1219 mm) for two, counter edge to counter edge.`);
    expect(list[0].more).toBe(WHY.aisle);
  });
  it("tip 4 does not fire at 42 in (1067 mm), or with the runs facing past each other", () => {
    const at = across(D(k.inch(42, 1067)), true);
    expect(tips(at.rm, at.cabs, k.fmt)).toEqual([]);
    // Wall 3 is walked from x = 144 down, so C at 100 to 120 along it stands at x 24 to 44, none of it across from A's cabinets (x 100 to 144).
    const apart = across(D(k.inch(30, 760)), false);
    const c = k.run("C", 2, k.inch(100, 2500), k.inch(120, 3000));
    apart.rm.runs.push(c);
    const cabs = [k.cab(apart.rm, apart.rm.runs[0], "Base", k.inch(44, 1100), k.inch(100, 2500)), ...k.row(apart.rm, c, k.inch(100, 2500), [k.inch(20, 500)])];
    expect(tips(apart.rm, cabs, k.fmt)).toEqual([]);
  });
  it("tip 4 counts the top's overhang when the top is on", () => {
    const { rm, cabs } = across(D(k.inch(43, 1090)), true);
    expect(tips(rm, cabs, k.fmt)).toEqual([]);
    rm.top = { ...rm.top, on: true, overhang: k.inch(1, 25) * k.u };
    const list = tips(rm, cabs, k.fmt);
    expect(list).toHaveLength(1);
    expect(list[0].text).toContain(`is ${k.fmt(k.inch(41, 1040) * k.u)}`);
  });
  it("tip 5: a run's front less than 36 in (914 mm) from a wall facing it with no run on it", () => {
    const { rm, cabs } = across(k.depth + k.inch(35.9, 913), false);
    const list = tips(rm, cabs, k.fmt);
    expect(list).toHaveLength(1);
    expect(list[0].text).toBe(`Walkway from run A to wall 3 is ${k.fmt(k.inch(35.9, 913) * k.u)}: the kitchen planning guideline is 36 in (914 mm).`);
    expect(list[0].more).toBe(WHY.walkway);
  });
  it("tip 5 does not fire at 36 in (914 mm), and a run on that wall makes it an aisle instead", () => {
    const at = across(k.depth + k.inch(36, 914), false);
    expect(tips(at.rm, at.cabs, k.fmt)).toEqual([]);
    const near = across(k.depth + k.inch(30, 760), true);
    expect(named(tips(near.rm, near.cabs, k.fmt), "Walkway")).toEqual([]);
  });
});

describe.each(KITS)("countertop beside a sink, a range, a refrigerator (%s)", (_n, metric) => {
  const k = kit(metric);
  const W = k.len(36);
  const off = k.len(6);
  const end = k.len(30);
  const wall = () => {
    const rm = k.room(k.inch(144, 3600), k.inch(120, 3000));
    const a = k.run("A", 0, 0, k.inch(144, 3600));
    rm.runs = [a];
    return { rm, a };
  };
  /** Countertop `l` to the sink's left bowl edge and `r` to its right one, along run A. */
  const sink = (l: number, r: number) => {
    const { rm, a } = wall();
    const x = l - off;
    const pad = r - (W - end);
    return { rm, cabs: [...(x > 0 ? [k.cab(rm, a, "Base", x, 0)] : []), k.cab(rm, a, "Sink base", W, Math.max(x, 0), [off, end]), ...(pad > 0 ? [k.cab(rm, a, "Base", pad, Math.max(x, 0) + W)] : [])] };
  };
  const sinks = (l: number, r: number) => {
    const { rm, cabs } = sink(l, r);
    return named(tips(rm, cabs, k.fmt), "Sink");
  };
  it("tip 6: 24 in (610 mm) on one side and 18 in (457 mm) on the other is enough, either way round", () => {
    expect(sinks(k.inch(24, 610), k.inch(18, 457))).toEqual([]);
    expect(sinks(k.inch(18, 457), k.inch(24, 610))).toEqual([]);
    expect(sinks(k.len(40), k.len(60))).toEqual([]);
  });
  it("tip 6 fires with 24 or 18 just short, or none at all on one side", () => {
    const short = sinks(k.inch(23.9, 609), k.inch(18, 457));
    expect(short).toHaveLength(1);
    expect(short[0].text).toBe(`Sink in A2: ${k.fmt(k.inch(23.9, 609) * k.u)} of countertop on one side, ${k.fmt(k.inch(18, 457) * k.u)} on the other. The kitchen planning guideline wants a landing area (a place to set things down) of 24 in (610 mm) on one side and 18 in (457 mm) on the other.`);
    expect(short[0].more).toBe(WHY.sink);
    expect(sinks(k.inch(24, 610), k.inch(17.9, 456))).toHaveLength(1);
    expect(sinks(k.inch(17.9, 456), k.inch(24, 610))).toHaveLength(1);
    expect(sinks(k.len(40), 0)).toHaveLength(1);
  });
  /** Run A from the corner at the origin with a sink; run B up wall 4, `ret` of countertop on the return; `left` of countertop from the bowl to the inside corner. */
  const atCorner = (left: number, ret: number) => {
    const { rm, a } = wall();
    const b = k.run("B", 3, k.inch(120, 3000) - k.depth - ret, k.inch(120, 3000) - k.depth);
    rm.runs = [a, b];
    const c1 = left + k.depth - off;
    const cabs = [k.cab(rm, a, "Base", c1, 0), k.cab(rm, a, "Sink base", W, c1, [off, end]), k.cab(rm, a, "Base", k.len(12), c1 + W), k.cab(rm, b, "Base", ret, b.from / k.u)];
    return named(tips(rm, cabs, k.fmt), "Sink");
  };
  it("tip 6: 3 in (76 mm) to the inside corner counts as the 24 when the return has 21 in (533 mm) or less", () => {
    expect(atCorner(k.inch(3, 76), k.inch(21, 533))).toEqual([]);
  });
  it("tip 6 fires with the corner side 2.9 in, or the return 22 in", () => {
    expect(atCorner(k.inch(2.9, 75), k.inch(21, 533))).toHaveLength(1);
    expect(atCorner(k.inch(3, 76), k.inch(22, 534))).toHaveLength(1);
  });

  /** A range 30 in wide with `l` of countertop on one side and `r` on the other. */
  const range = (l: number, r: number) => {
    const { rm, a } = wall();
    const w = k.len(30);
    rm.appliances = [k.app(rm, a, "range", l, w)];
    const cabs = [...(l > 0 ? [k.cab(rm, a, "Base", l, 0)] : []), ...(r > 0 ? [k.cab(rm, a, "Base", r, l + w)] : [])];
    return named(tips(rm, cabs, k.fmt), "Range");
  };
  it("tip 7: 12 in (305 mm) on one side and 15 in (381 mm) on the other, either way round, is enough", () => {
    expect(range(k.inch(12, 305), k.inch(15, 381))).toEqual([]);
    expect(range(k.inch(15, 381), k.inch(12, 305))).toEqual([]);
    expect(range(k.len(30), k.len(30))).toEqual([]);
  });
  it("tip 7 fires with either side just short", () => {
    const list = range(k.inch(11.9, 304), k.inch(15, 381));
    expect(list).toHaveLength(1);
    expect(list[0].text).toBe(`Range: ${k.fmt(k.inch(11.9, 304) * k.u)} of countertop on one side, ${k.fmt(k.inch(15, 381) * k.u)} on the other. The kitchen planning guideline wants a landing area (a place to set a pan down) of 12 in (305 mm) on one side and 15 in (381 mm) on the other.`);
    expect(list[0].more).toBe(WHY.cooktop);
    expect(range(k.inch(12, 305), k.inch(14.9, 380))).toHaveLength(1);
    expect(range(0, k.len(40))).toHaveLength(1);
  });
});

describe.each(KITS)("refrigerator (%s)", (_n, metric) => {
  const k = kit(metric);
  /** A refrigerator 36 in wide in a tall run with `l` of countertop on its left and `r` on its right; wall 3 gets a counter run across when `d` (the room's depth). */
  const fridge = (l: number, r: number, d = k.inch(120, 3000)) => {
    const rm = k.room(k.inch(144, 3600), d);
    const clear = k.len(0.5);
    const w = k.len(36);
    const a = k.run("A", 0, 0, l);
    const t = k.run("T", 0, l, l + w + 2 * clear, "tall");
    const b = k.run("B", 0, l + w + 2 * clear, l + w + 2 * clear + r);
    rm.runs = [a, t, b];
    rm.appliances = [k.app(rm, t, "refrigerator", l + clear, w, clear)];
    const cabs = [...(l > 0 ? k.row(rm, a, 0, [l]) : []), ...(r > 0 ? k.row(rm, b, l + w + 2 * clear, [r]) : [])];
    return { rm, cabs };
  };
  const fridges = (l: number, r: number, d?: number) => {
    const { rm, cabs } = fridge(l, r, d);
    return named(tips(rm, cabs, k.fmt), "Refrigerator");
  };
  it("tip 8: 15 in (381 mm) on either side is enough, since the handle side is not known", () => {
    expect(fridges(k.inch(15, 381), 0)).toEqual([]);
    expect(fridges(0, k.inch(15, 381))).toEqual([]);
  });
  it("tip 8 fires with less than 15 in on both sides, and says which quote", () => {
    const list = fridges(k.inch(14.9, 380), k.inch(14.9, 380));
    expect(list).toHaveLength(1);
    expect(list[0].text).toContain("The kitchen planning guideline wants a 15 in (381 mm) landing area on the handle side; the room does not know the handle side, so either side counts.");
    expect(list[0].more).toBe(WHY.fridge);
    expect(fridges(0, 0)).toHaveLength(1);
  });
  it("tip 8 does not fire with a 15 in counter across within 48 in (1219 mm) of its front, and does just past that", () => {
    const withAcross = (d: number) => {
      const { rm, cabs } = fridge(k.inch(14.9, 380), k.inch(14.9, 380), d);
      const c = k.run("C", 2, k.inch(84, 2100), k.inch(124, 3100));
      rm.runs.push(c);
      return named(tips(rm, [...cabs, ...k.row(rm, c, k.inch(84, 2100), [k.inch(40, 1000)])], k.fmt), "Refrigerator");
    };
    expect(withAcross(k.inch(77, 1955))).toEqual([]);
    expect(withAcross(k.inch(77.1, 1957))).toHaveLength(1);
  });
});

describe.each(KITS)("dishwasher (%s)", (_n, metric) => {
  const k = kit(metric);
  const dw = (dwAt: number, withSink = true) => {
    const rm = k.room(k.inch(144, 3600), k.inch(120, 3000));
    const a = k.run("A", 0, 0, k.inch(144, 3600));
    rm.runs = [a];
    const w = k.len(24);
    rm.appliances = [k.app(rm, a, "dishwasher", dwAt, w)];
    const first = withSink ? k.cab(rm, a, "Sink base", k.len(36), 0, [k.len(6), k.len(30)]) : k.cab(rm, a, "Base", k.len(36), 0);
    const cabs = [first, k.cab(rm, a, "Base", dwAt - k.len(36), k.len(36))];
    return named(tips(rm, cabs, k.fmt), "Dishwasher");
  };
  const bowlEnd = k.len(30);
  it("tip 9: within 36 in (914 mm) of the nearest sink edge is enough", () => {
    expect(dw(bowlEnd + k.inch(36, 914))).toEqual([]);
  });
  it("tip 9 fires farther than that, and not with no sink to measure from", () => {
    const list = dw(bowlEnd + k.inch(36.1, 916));
    expect(list).toHaveLength(1);
    expect(list[0].text).toContain(`${k.fmt(k.inch(36.1, 916) * k.u)} from the nearest sink`);
    expect(list[0].text).toContain("The kitchen planning guideline puts a dishwasher within 36 in (914 mm) of the sink, with 21 in (533 mm) of standing space clear of the cabinets at a right angle to it.");
    expect(list[0].more).toBe(WHY.dishwasher);
    expect(dw(bowlEnd + k.inch(36.1, 916), false)).toEqual([]);
  });
  /** Run A from the corner with a dishwasher `room` of standing space past run B's front (B up wall 4, its cabinet 21 in wide at its end). */
  const corner = (standing: number) => {
    const rm = k.room(k.inch(144, 3600), k.inch(120, 3000));
    const a = k.run("A", 0, 0, k.inch(144, 3600));
    const bTo = k.inch(120, 3000) - k.depth;
    const b = k.run("B", 3, bTo - k.len(21), bTo);
    rm.runs = [a, b];
    const at = k.depth + standing;
    rm.appliances = [k.app(rm, a, "dishwasher", at, k.len(24))];
    const cabs = [k.cab(rm, a, "Base", at, 0), k.cab(rm, a, "Sink base", k.len(36), at + k.len(24), [k.len(6), k.len(30)]), k.cab(rm, b, "Base", k.len(21), b.from / k.u)];
    return named(tips(rm, cabs, k.fmt), "Dishwasher");
  };
  it("tip 9: 21 in (533 mm) of standing room to a run at a right angle is enough, less fires", () => {
    expect(corner(k.inch(21, 533))).toEqual([]);
    const list = corner(k.inch(20.9, 532));
    expect(list).toHaveLength(1);
    expect(list[0].text).toContain(`${k.fmt(k.inch(20.9, 532) * k.u)} of standing room to the cabinet at a right angle`);
  });
});

describe("the tips as a whole", () => {
  const k = kit(false);
  /** An L with a 2 in gap at wall 1's far end, a plain cabinet in one corner and an empty one in the other, and a run across from run A 22 in away: three kinds of tip, six cabinets. */
  const kitchen = () => {
    const rm = k.room(144, 70);
    const a = k.run("A", 0, 0, 144);
    const b = k.run("B", 3, 0, 70 - 24);
    const c = k.run("C", 2, 0, 144);
    rm.runs = [a, b, c];
    return { rm, cabs: [...k.row(rm, a, 0, [36, 36, 70]), ...k.row(rm, b, 0, [24]), ...k.row(rm, c, 0, [40, 40])] };
  };
  it("is empty for a room with no runs, and for runs with nothing built", () => {
    expect(tips(emptyRoom(false), [], (m) => `${m}`)).toEqual([]);
    const { rm } = kitchen();
    expect(tips(rm, [], k.fmt)).toEqual([]);
  });
  it("lists wall ends, then corners, then aisles, one note each with its Why", () => {
    const { rm, cabs } = kitchen();
    const list = tips(rm, cabs, k.fmt);
    expect(list.map((t) => t.text.split(":")[0])).toEqual(["2 in left at wall 1", "Corner between runs C and B", "Corner between runs B and A", "Aisle between runs A and C is 22 in"]);
    for (const t of list) {
      expect(t.text.length).toBeLessThan(260);
      expect(t.more).toContain("docs/DESIGN-TIPS.md");
      // No research key (a maker's initials, a dash, a short code) where a person reads.
      expect(t.more).not.toMatch(/\b(NKBA|AWS|BK|JLC|BLUM)-[A-Z0-9]+\b/);
      expect(t.text).not.toMatch(/\b(NKBA|AWS|BK|JLC|BLUM)-[A-Z0-9]+\b/);
    }
    expect(MOST).toBe(6);
  });
  it("changes nothing: the room, the cabinets and the check's findings are as they were, and a second call says the same", () => {
    const { rm, cabs } = kitchen();
    const before = JSON.stringify({ rm, cabs });
    const found = check(rm, cabs, k.fmt);
    const first = tips(rm, cabs, k.fmt);
    expect(JSON.stringify({ rm, cabs })).toBe(before);
    expect(check(rm, cabs, k.fmt)).toEqual(found);
    expect(tips(rm, cabs, k.fmt)).toEqual(first);
  });
  it("every quote under Why is in the research file, word for word", () => {
    const file = readFileSync(join(process.cwd(), "docs/research/design-tips-sources.md"), "utf8");
    let quotes = 0;
    for (const [key, why] of Object.entries(WHY)) {
      for (const line of why.split("\n").filter((l) => l.includes(': "'))) {
        for (const q of line.slice(line.indexOf(': "') + 3, line.lastIndexOf('"')).split('" and "')) {
          quotes++;
          expect(file.includes(q), `${key}: ${q}`).toBe(true);
        }
      }
    }
    expect(quotes).toBeGreaterThan(15);
  });
  it("is quick: a six-cabinet room", () => {
    const { rm, cabs } = kitchen();
    expect(cabs).toHaveLength(6);
    const runs = 500;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) tips(rm, cabs, k.fmt);
    const ms = (performance.now() - t0) / runs;
    console.log(`tips() on a 6-cabinet room: ${ms.toFixed(3)} ms a call (mean of ${runs})`);
    expect(ms).toBeLessThan(25);
  });
});
