// The packet's `finished` block and the checker's front-plane and door-sheet checks.
import { describe, expect, it } from "vitest";
import { clone, loadCheck, only } from "./checker.testkit";
import { base, IN, kitchen, MM, room12x10, run } from "./kitchen.testkit";
import { reviewPacket } from "./packet";

const A = run("A", 0, 0, 120);
type Over = Parameters<typeof base>[0];
function pk(a: Over, b: Over = {}, extra: Parameters<typeof kitchen>[2] = {}) {
  const rm = room12x10();
  rm.runs = [A];
  return reviewPacket(kitchen(rm, [{ sizes: base({ name: "Base 1", ...a }), run: A, t: 0 }, { sizes: base({ name: "Base 2", ...b }), run: A, t: 40 * IN }], extra));
}
const one = (o: Over) => pk(o).cabinets[0] as any;

describe("finished", () => {
  it("a Base: 24 in wide, 23 1/4 in box, 23 31/32 in with a 23/32 in door", () => {
    const f = one({ doorThickness: (23 / 32) * IN, front: "overlay" }).finished;
    expect(f.width).toBeCloseTo(24 * IN, 12);
    expect(f.depth).toBeCloseTo(23.25 * IN, 12);
    expect(f.depthWithFronts).toBeCloseTo((23 + 31 / 32) * IN, 12);
    expect(f.laminate).toEqual({ left: 0, right: 0 });
    expect(Object.keys(f)).toEqual(["width", "height", "depth", "depthWithFronts", "laminate"]);
  });

  it("an inset cabinet's fronts do not stand out", () => {
    const f = one({ front: "inset" }).finished;
    expect(f.depthWithFronts).toBe(f.depth);
  });

  it("a laminated right side leaves the width as typed", () => {
    const f = one({ endRight: "laminate", endLaminate: 0.9 * MM }).finished;
    expect(f.width).toBeCloseTo(24 * IN, 12);
    expect(f.laminate).toEqual({ left: 0, right: 0.9 * MM });
  });

  it("doors of another thickness reach out by theirs", () => {
    const f = one({ front: "overlay", doorThickness: 19 * MM }).finished;
    expect(f.depthWithFronts).toBeCloseTo(f.depth + 19 * MM, 12);
  });

  it("is named in the readme", () => {
    const p = pk({});
    expect(p.readme.join("\n")).toMatch(/`finished`/);
    expect(p.readme.length).toBeLessThanOrEqual(20);
  });
});

describe("front-plane", () => {
  it("passes when the fronts are in one plane, and flags the odd one out against the most common", async () => {
    const { reviewCheck } = await loadCheck();
    expect(only(reviewCheck(pk({}, {})), "front-plane")).toEqual([]);
    const thick = (23 / 32) * IN;
    const p = pk({}, { doorThickness: thick + 4 * MM });
    const f = only(reviewCheck(p), "front-plane", "doubt");
    expect(f).toHaveLength(1);
    expect(f[0].text).toMatch(/Base 2/);
    expect(f[0].text).not.toMatch(/Base 1 /);
    expect(f[0].numbers).toMatchObject({ run: "A" });
  });

  it("allows 0.5 mm", async () => {
    const { reviewCheck } = await loadCheck();
    expect(only(reviewCheck(pk({}, { doorThickness: (23 / 32) * IN + 0.4 * MM })), "front-plane")).toEqual([]);
  });

  it("an older packet without finished is still checked, and an inset front counts no thickness", async () => {
    const { reviewCheck } = await loadCheck();
    const p = clone(pk({}, { doorThickness: (23 / 32) * IN + 4 * MM }));
    for (const c of p.cabinets) delete (c as any).finished;
    expect(only(reviewCheck(p), "front-plane", "doubt")).toHaveLength(1);
    const inset = clone(pk({ front: "inset" }, { front: "inset" }));
    for (const c of inset.cabinets) delete (c as any).finished;
    expect(only(reviewCheck(inset), "front-plane")).toEqual([]);
  });

  it("leaves out a cabinet deeper than its run (a peninsula's deep cabinet)", async () => {
    const { reviewCheck } = await loadCheck();
    const p = pk({}, { depth: 30 * IN });
    expect(only(reviewCheck(p), "front-plane")).toEqual([]);
  });

  it("is a note, not a crash, when the packet has no room", async () => {
    const { reviewCheck } = await loadCheck();
    const f = only(reviewCheck({ format: "sawhorse-review/1" }), "front-plane");
    expect(f.map((x) => x.level)).toEqual(["note"]);
  });
});

describe("door-sheet", () => {
  const project = (...ts: number[]) => ({ projectStore: { v: 1, stocks: ts.map((t, i) => ({ name: `Sheet ${i}`, thickness: t })), base: "toekick", facing: null, box: null, back: null } });
  const T = base().thickness;

  it("passes for doors on one of the project's sheets, or with no door sheet of their own", async () => {
    const { reviewCheck } = await loadCheck();
    expect(only(reviewCheck(pk({}, {}, project(T))), "door-sheet")).toEqual([]);
    expect(only(reviewCheck(pk({ doorThickness: 19 * MM }, {}, project(T, 19.05 * MM))), "door-sheet")).toEqual([]);
  });

  it("doubts a door thickness that is none of the project's sheets, beyond 0.1 mm", async () => {
    const { reviewCheck } = await loadCheck();
    const f = only(reviewCheck(pk({ doorThickness: 19 * MM }, {}, project(T, 19.2 * MM))), "door-sheet", "doubt");
    expect(f).toHaveLength(1);
    expect(f[0].cabinet).toMatch(/Base 1/);
  });

  it("is skipped, with a note, when no project was applied", async () => {
    const { reviewCheck } = await loadCheck();
    expect(only(reviewCheck(pk({ doorThickness: 19 * MM })), "door-sheet").map((x) => x.level)).toEqual(["note"]);
  });
});
