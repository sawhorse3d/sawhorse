import { describe, expect, it } from "vitest";
import { check, defaults, emptyRoom, frameOnRun, readHeights, runsOff, runWants, snapRuns, withProject, type Cab, type Room, type Run, type WallKey } from "../../plugins/room-layout/room.js";

// The project's heights: the reader, the room's starting sizes, snapping runs, cabinets against the bounds.

const IN = 0.0254;
const MM = 0.001;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
const fmt = (m: number) => {
  const q = Math.round((m / IN) * 16);
  const whole = Math.floor(q / 16);
  const f = q % 16;
  if (!f) return `${whole}`;
  let [n, d] = [f, 16];
  while (n % 2 === 0) [n, d] = [n / 2, d / 2];
  return whole ? `${whole} ${n}/${d}` : `${n}/${d}`;
};
const heights = { ceiling: 96 * IN, ceilingGap: 3 * IN, counter: 36 * IN, counterThickness: 30 * MM, ladder: 3.5 * IN, ladderStock: "plywood", upperBottom: 54 * IN };
const project = { v: 1, base: "toekick", heights };
const room = (): Room => {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
};
const run = (id: string, wall: WallKey, from: number, to: number, kind: Run["kind"] = "base", over: Partial<Run> = {}): Run => ({ id, wall, from: from * IN, to: to * IN, kind, depth: kind === "wall" ? 12 * IN : 24 * IN, height: kind === "wall" ? 30 * IN : kind === "tall" ? 84 * IN : 34.5 * IN, bottom: kind === "wall" ? 54 * IN : 0, ...over });
const box = (w: number, h: number) => ({ min: [0, -0.75 * IN, 0] as [number, number, number], max: [w * IN, 23.25 * IN, h * IN] as [number, number, number] });
const cabOn = (rm: Room, r: Run, id: number, name: string, h: number, t: number, z0 = r.bottom): Cab => {
  const b = box(24, h);
  return { id, name, ...b, world: frameOnRun(rm, r, b, t * IN, z0) };
};

describe("readHeights", () => {
  it("the worked numbers", () => {
    const h = readHeights(project)!;
    expect(r4(h.cabinetTop / IN)).toBe(34.8189);
    expect(r4(h.upperTop / IN)).toBe(93);
    expect(r4(h.upperHeight / IN)).toBe(39);
  });
  it("no project, no heights, null heights: not used", () => {
    for (const raw of [null, undefined, 3, "x", [], {}, { heights: null }, { heights: [] }, { heights: 5 }]) expect(readHeights(raw)).toBeNull();
  });
  it("bad objects are ignored whole", () => {
    const bad: Record<string, unknown>[] = [
      { ceiling: 0 }, { ceiling: -1 }, { ceiling: NaN }, { ceiling: Infinity }, { ceiling: "96" }, { ceilingGap: 0 }, { counter: 0 }, { counterThickness: 0 }, { ladder: 0 }, { upperBottom: 0 },
      { ceilingGap: 96 * IN }, { ceilingGap: 100 * IN }, { upperBottom: 36 * IN }, { upperBottom: 30 * IN }, { upperBottom: 93 * IN }, { upperBottom: 95 * IN },
      { counterThickness: 36 * IN }, { ladderStock: "steel" }, { ladderStock: undefined },
    ];
    for (const b of bad) expect(readHeights({ v: 1, heights: { ...heights, ...b } }), JSON.stringify(b)).toBeNull();
  });
});

describe("withProject", () => {
  it("the worked numbers, in inches", () => {
    const d = withProject(defaults(false), project);
    expect(d.wallHeight / IN).toBeCloseTo(96, 6);
    expect(r4(d.base.height / IN)).toBe(34.8189);
    expect(r4(d.wall.bottom / IN)).toBe(54);
    expect(r4(d.wall.height / IN)).toBe(39);
    expect(r4(d.tall.height / IN)).toBe(93);
    expect(d.top.thickness).toBeCloseTo(0.03, 9);
    expect(r4((d.base.height + d.top.thickness) / IN)).toBe(36);
    // The rest is as it was.
    expect(d.door).toEqual(defaults(false).door);
    expect(d.base.depth).toBe(24 * IN);
    expect(d.top.overhang).toBe(1 * IN);
  });
  it("without heights it is the plain defaults (the same object)", () => {
    const d = defaults(false);
    for (const p of [null, undefined, { v: 1, base: "frame" }, { heights: null }, { heights: { ...heights, ceiling: 0 } }]) expect(withProject(d, p)).toBe(d);
  });
  it("defaults() itself is not changed", () => {
    withProject(defaults(false), project);
    expect(defaults(false).base.height).toBe(34.5 * IN);
  });
});

describe("snapping runs to the project", () => {
  const h = readHeights(project)!;
  it("what each kind wants, and nothing within 0.5 mm", () => {
    expect(runWants(run("A", 0, 0, 10), h)).toEqual({ height: h.cabinetTop });
    expect(runWants(run("B", 0, 0, 10, "wall"), h)).toEqual({ height: h.upperHeight });
    expect(runWants(run("B", 0, 0, 10, "wall", { bottom: 50 * IN, height: 40 * IN }), h)).toEqual({ bottom: h.upperBottom, height: h.upperHeight });
    expect(runWants(run("C", 0, 0, 10, "tall"), h)).toEqual({ height: h.upperTop });
    expect(runWants(run("A", 0, 0, 10, "base", { height: h.cabinetTop + 0.4 * MM }), h)).toEqual({});
    expect(runWants(run("A", 0, 0, 10, "base", { height: h.cabinetTop + 0.6 * MM }), h)).toEqual({ height: h.cabinetTop });
  });
  it("the runs off, the finding and its fix", () => {
    const rm = room();
    rm.runs = [run("A", 0, 0, 40), run("B", 0, 0, 40, "wall", { bottom: h.upperBottom, height: h.upperHeight }), run("C", 0, 50, 80, "tall")];
    expect(runsOff(rm, h).map((r) => r.id)).toEqual(["A", "C"]);
    const f = check({ ...rm, top: { ...rm.top, thickness: h.counterThickness } }, [], fmt, project).find((x) => x.fix?.kind === "heights");
    expect(f).toMatchObject({ tone: "info", text: "Runs A, C are not at the project's heights." });
    // The one button also sets the countertop's thickness: when that is off too (the starting top is), the line says so.
    expect(check(rm, [], fmt, project).find((x) => x.fix?.kind === "heights")).toMatchObject({ text: "Runs A, C and the countertop are not at the project's heights." });
    rm.runs = [run("A", 0, 0, 40)];
    expect(check(rm, [], fmt, project).find((x) => x.fix?.kind === "heights")).toMatchObject({ text: "Run A and the countertop are not at the project's heights." });
  });
  it("snapRuns sets heights and bottoms of the off runs and the slab, and nothing else", () => {
    const rm = room();
    rm.runs = [run("A", 0, 0, 40), run("B", 0, 0, 40, "wall"), run("C", 0, 50, 80, "tall")];
    const next = snapRuns(rm, h);
    expect(next.runs.map((r) => [r.height, r.bottom])).toEqual([[h.cabinetTop, 0], [h.upperHeight, h.upperBottom], [h.upperTop, 0]]);
    expect(next.runs.map(({ height, bottom, ...r }) => r)).toEqual(rm.runs.map(({ height, bottom, ...r }) => r));
    expect({ ...next, runs: [] }).toEqual({ ...rm, top: { ...rm.top, thickness: h.counterThickness }, runs: [] });
    expect(next.runs[0].height + next.top.thickness).toBeCloseTo(h.counter, 9);
    expect(next.runs.every((r) => r.bottom + r.height <= h.upperTop + 1e-9)).toBe(true);
    expect(runsOff(next, h)).toEqual([]);
    expect(check(next, [], fmt, project).some((x) => x.fix?.kind === "heights")).toBe(false);
  });
  it("says when only the countertop is off, and the same button settles it", () => {
    const rm = room();
    rm.runs = [run("A", 0, 0, 40, "base", { height: h.cabinetTop })];
    rm.top = { ...rm.top, thickness: 1.5 * IN };
    const f = check(rm, [], fmt, project).find((x) => x.fix?.kind === "heights");
    expect(f?.text).toMatch(/^The countertop is 1 1\/2 thick/);
    expect(check(snapRuns(rm, h), [], fmt, project).some((x) => x.fix?.kind === "heights")).toBe(false);
  });
});

describe("cabinets against the bounds", () => {
  const h = readHeights(project)!;
  const texts = (rm: Room, cabs: Cab[], p: unknown = project) => check(rm, cabs, fmt, p).map((f) => f.text);
  it("an upper too high, with its bottom off", () => {
    const rm = room();
    const w = run("B", 0, 0, 100, "wall", { bottom: 52 * IN, height: 42.5 * IN });
    rm.runs = [w];
    const c = cabOn(rm, w, 2, "B1 · Wall 1", 42.5, 10, 52 * IN);
    const t = texts(rm, [c]);
    expect(t).toContain("B1 is 1 1/2 above the project's upper top (93, where the uppers stop).");
    expect(t).toContain("B1's bottom is at 52, the project's uppers start at 54.");
  });
  it("a tall cabinet above the bound", () => {
    const rm = room();
    const r = run("C", 0, 0, 100, "tall", { height: 95 * IN });
    rm.runs = [r];
    expect(texts(rm, [cabOn(rm, r, 2, "C1 · Tall 1", 95, 10)])).toContain("C1 is 2 above the project's upper top (93, where the uppers stop).");
  });
  it("a base cabinet whose top is off", () => {
    const rm = room();
    const r = run("A", 0, 0, 100);
    rm.runs = [r];
    expect(texts(rm, [cabOn(rm, r, 1, "A1 · Base 1", 34.5, 10)])).toContain("A1's top is at 34 1/2, the project's base cabinets stop at 34 13/16.");
  });
  it("nothing when they are at the project's heights", () => {
    const rm = room();
    rm.top = { ...rm.top, thickness: h.counterThickness };
    const a = run("A", 0, 0, 40, "base", { height: h.cabinetTop });
    const w = run("B", 0, 0, 40, "wall", { bottom: h.upperBottom, height: h.upperHeight });
    rm.runs = [a, w];
    const t = texts(rm, [cabOn(rm, a, 1, "A1 · Base 1", h.cabinetTop / IN, 5), cabOn(rm, w, 2, "B1 · Wall 2", h.upperHeight / IN, 5, h.upperBottom)]);
    expect(t.filter((x) => /project/.test(x))).toEqual([]);
  });
  it("nothing without project heights", () => {
    const rm = room();
    const r = run("A", 0, 0, 100);
    const w = run("B", 0, 0, 100, "wall", { bottom: 52 * IN, height: 42.5 * IN });
    rm.runs = [r, w];
    const cabs = [cabOn(rm, r, 1, "A1 · Base 1", 34.5, 10), cabOn(rm, w, 2, "B1 · Wall 2", 42.5, 10, 52 * IN)];
    for (const p of [null, undefined, { v: 1 }, { heights: null }, { heights: { ...heights, upperBottom: 0 } }]) expect(check(rm, cabs, fmt, p).map((f) => f.text).filter((x) => /project/.test(x))).toEqual([]);
  });
});

describe("no project: every check result is as before", () => {
  it("the findings are the same with a null project, and with none", () => {
    const rm = room();
    const r = run("A", 0, 0, 100);
    const w = run("B", 0, 0, 100, "wall");
    rm.runs = [r, w, run("C", 0, 90, 130, "tall")];
    const cabs = [cabOn(rm, r, 1, "A1 · Base 1", 34.5, 10), cabOn(rm, r, 2, "A2 · Base 2", 34.5, 60), cabOn(rm, w, 3, "B1 · Wall 3", 30, 10)];
    const plain = check(rm, cabs, fmt);
    expect(plain.length).toBeGreaterThan(0);
    expect(check(rm, cabs, fmt, null)).toEqual(plain);
    expect(check(rm, cabs, fmt, { v: 1, base: "frame", heights: null })).toEqual(plain);
  });
});
