// scripts/review-check.mjs, check by check: a packet that passes and one that fails each.
import { describe, expect, it } from "vitest";
import { clone, loadCheck, only, type Packet } from "./checker.testkit";
import { base, drawers, IN, kitchen, library, MM, room12x10, run, wallCab } from "./kitchen.testkit";
import { reviewPacket } from "./packet";

const A = run("A", 0, 0, 120);
const B = run("B", 0, 0, 120, "wall");
/** Packet of a kitchen on runs A (base) and B (uppers) of a 12 x 10 ft room. */
function pk(placed: Parameters<typeof kitchen>[1], runs = [A, B], extra: Parameters<typeof kitchen>[2] = {}): Packet {
  const rm = room12x10();
  rm.runs = runs;
  return reviewPacket(kitchen(rm, placed, extra));
}
const three = () => [
  { sizes: base({ name: "Base 1" }), run: A, t: 20 * IN },
  { sizes: drawers({ name: "Drawer base 2" }), run: A, t: 44 * IN },
  { sizes: base({ name: "Sink base 3", width: 36 * IN, doors: "two" }), run: A, t: 62 * IN },
];
const all = async (p: Packet) => (await loadCheck()).reviewCheck(p);

describe("a kitchen that is right", () => {
  it("has no errors and no doubts, only notes", async () => {
    const f = await all(pk([...three(), { sizes: wallCab({ name: "Wall 4" }), run: B, t: 20 * IN }]));
    expect(f.filter((x) => x.level !== "note")).toEqual([]);
  });
});

describe("run-fit", () => {
  it("passes when the cabinets fit, and says what is left over and where", async () => {
    const f = only(await all(pk(three())), "run-fit");
    expect(f).toHaveLength(1);
    expect(f[0].level).toBe("note");
    expect(f[0].text).toMatch(/left over at its left end/);
    expect((f[0].numbers as any).left).toBeCloseTo(120 * IN - 78 * IN - 0, 9);
  });

  it("is an error when the cabinets are longer than the run, by how much", async () => {
    const short = run("A", 0, 0, 60);
    const f = only(await all(pk(three().map((c, i) => ({ ...c, run: short, t: [0, 24, 42][i] * IN })), [short])), "run-fit", "error");
    expect(f).toHaveLength(1);
    expect(f[0].text).toMatch(/Run A is 457\.2 mm \(18 in\) short/);
    expect((f[0].numbers as any).over).toBeCloseTo(18 * IN, 9);
  });

  it("counts an appliance opening beside a cabinet", async () => {
    const run100 = run("A", 0, 0, 100);
    const placed = three().map((c, i) => ({ ...c, run: run100, t: [0, 24, 42][i] * IN }));
    placed[2] = { ...placed[2], sizes: base({ name: "Sink base 3", width: 36 * IN, doors: "two", openRight: "dw-ge", openRightWidth: 24 * IN }) };
    const f = only(await all(pk(placed, [run100])), "run-fit", "error");
    expect(f).toHaveLength(1);
    expect(f[0].text).toMatch(/50\.8 mm \(2 in\) short/);
  });

  it("does not count a filler twice: it is in the cabinet's box", async () => {
    const p = pk([{ sizes: base({ name: "Base 1", endLeft: "filler", fillerLeft: 3 * IN }), run: A, t: 0 }]);
    expect(p.cabinets[0].run.to - p.cabinets[0].run.from).toBeCloseTo(27 * IN, 9);
    expect((only(await all(p), "run-fit")[0].numbers as any).used).toBeCloseTo(27 * IN, 9);
  });

  it("flags a cabinet hanging past the run's end", async () => {
    const p = pk([{ sizes: base({ name: "Base 1" }), run: A, t: 100 * IN }]);
    const f = only(await all(p), "run-fit", "error");
    expect(f[0].text).toMatch(/101\.6 mm \(4 in\) past its right end \(A1 · Base 1\)/);
  });
});

describe("overlap", () => {
  it("passes for cabinets side by side, even touching", async () => {
    expect(only(await all(pk(three())), "overlap")).toEqual([]);
  });

  it("is an error for two cabinets in each other, and says by how much", async () => {
    const f = only(await all(pk([{ sizes: base({ name: "Base 1" }), run: A, t: 0 }, { sizes: base({ name: "Base 2" }), run: A, t: 12 * IN }])), "overlap", "error");
    expect(f).toHaveLength(1);
    expect(f[0].text).toMatch(/A1 · Base 1 and A2 · Base 2 are in each other by 304\.8 mm/);
  });

  it("passes for a base under a wall cabinet (no height in common)", async () => {
    const f = await all(pk([{ sizes: base({ name: "Base 1" }), run: A, t: 0 }, { sizes: wallCab({ name: "Wall 2" }), run: B, t: 0 }]));
    expect(only(f, "overlap")).toEqual([]);
  });
});

describe("row-heights and row-depths", () => {
  it("passes when tops and depths agree", async () => {
    const f = await all(pk(three()));
    expect(only(f, "row-heights")).toEqual([]);
    expect(only(f, "row-depths")).toEqual([]);
  });

  it("doubts base cabinets whose tops differ", async () => {
    const placed = three();
    placed[1] = { ...placed[1], sizes: drawers({ name: "Drawer base 2", height: 36 * IN }) };
    const f = only(await all(pk(placed)), "row-heights", "doubt");
    expect(f).toHaveLength(1);
    expect(f[0].text).toMatch(/base cabinets on run A have different tops/);
    expect((f[0].numbers as any).apart).toBeCloseTo(1.5 * IN, 9);
  });

  it("doubts wall cabinets whose bottoms differ", async () => {
    const f = only(await all(pk([{ sizes: wallCab({ name: "Wall 1" }), run: B, t: 0 }, { sizes: wallCab({ name: "Wall 2" }), run: B, t: 30 * IN, z: 60 * IN }])), "row-heights", "doubt");
    expect(f.map((x) => x.text.match(/different (\w+)/)![1])).toEqual(["bottoms", "tops"]);
  });

  it("notes cabinets of different depths on one run", async () => {
    const placed = three();
    placed[0] = { ...placed[0], sizes: base({ name: "Base 1", depth: 20 * IN }) };
    const f = only(await all(pk(placed)), "row-depths", "note");
    expect(f).toHaveLength(1);
  });
});

describe("stock-thickness", () => {
  it("passes when every thickness has a sheet", async () => {
    expect(only(await all(pk(three())), "stock-thickness")).toEqual([]);
  });

  it("is an error for a thickness no sheet has: carcass, drawer box, back", async () => {
    const f = only(await all(pk(three(), [A, B], { library: library([0.019, 0.0127, 0.0064]) })), "stock-thickness", "error");
    const what = f.map((x) => x.text.match(/its ([a-z ]+) is/)![1]);
    expect(what).toContain("carcass");
    expect(what).toContain("drawer box");
    expect(what).toContain("back");
    expect(f.every((x) => x.cabinet)).toBe(true);
  });

  it("allows 0.1 mm either way, and no more", async () => {
    const t = (23 / 32) * IN;
    const near = pk([{ sizes: base({ name: "Base 1" }), run: A, t: 0 }], [A], { library: library([t + 0.09 * MM, (15 / 32) * IN, (7 / 32) * IN]) });
    expect(only(await all(near), "stock-thickness")).toEqual([]);
    const far = pk([{ sizes: base({ name: "Base 1" }), run: A, t: 0 }], [A], { library: library([t + 0.2 * MM, (15 / 32) * IN, (7 / 32) * IN]) });
    expect(only(await all(far), "stock-thickness", "error")).toHaveLength(1);
  });

  it("is skipped, with a note, when there is no stock list", async () => {
    const f = only(await all(pk(three(), [A, B], { library: null })), "stock-thickness");
    expect(f).toHaveLength(1);
    expect(f[0].level).toBe("note");
    expect(f[0].text).toMatch(/skipped/);
  });
});

describe("project-defaults", () => {
  const four = (odd: object = {}) => [0, 1, 2, 3].map((i) => ({ sizes: base({ name: `Base ${i + 1}`, ...(i === 3 ? odd : {}) }), run: A, t: (i * 24 + 20) * IN }));

  it("passes when they all agree, and when only two cabinets differ at all", async () => {
    expect(only(await all(pk(four())), "project-defaults")).toEqual([]);
    expect(only(await all(pk(four().slice(0, 2))), "project-defaults")).toEqual([]);
  });

  it("names the odd one out: kick height, front, gap, thickness, no kick", async () => {
    for (const [odd, what] of [[{ toeKick: 6 * IN }, "kick height"], [{ front: "inset" }, "front type"], [{ gap: 0.25 * IN }, "gap"], [{ thickness: 0.75 * IN }, "carcass thickness"], [{ base: "none", height: 30 * IN }, "toe kick"]] as const) {
      const f = only(await all(pk(four(odd))), "project-defaults", "doubt").filter((x) => x.text.includes(`its ${what} is`));
      expect(f, what).toHaveLength(1);
      expect(f[0].cabinet).toBe("A4 · Base 4");
      expect(f[0].text).toMatch(/where 3 of 4 base cabinets have/);
    }
  });

  it("does not compare wall cabinets with base cabinets", async () => {
    const f = await all(pk([...four(), { sizes: wallCab({ name: "Wall 5" }), run: B, t: 0 }]));
    expect(only(f, "project-defaults")).toEqual([]);
  });
});

describe("planner-refused, fit-check, unplaced", () => {
  it("planner-refused: an error for a plan with an error, nothing for the rest", async () => {
    const p = pk(three());
    expect(only(await all(p), "planner-refused")).toEqual([]);
    p.cabinets[1].plan.error = "The drawers are too narrow.";
    const f = only(await all(p), "planner-refused", "error");
    expect(f).toHaveLength(1);
    expect(f[0].cabinet).toBe("A2 · Drawer base 2");
  });

  it("fit-check: repeats every error of the room check, and not its warnings or infos", async () => {
    const p = pk(three());
    expect(only(await all(p), "fit-check", "error")).toEqual([]);
    p.fitCheck.room.push({ tone: "error", text: "Run A is 2 in short." }, { tone: "warning", text: "Labels out of date." });
    const f = only(await all(p), "fit-check", "error");
    expect(f.map((x) => x.text)).toEqual(["The app's own check: Run A is 2 in short."]);
  });

  it("fit-check: a real error from the room check comes through (a cabinet in a wall)", async () => {
    const f = only(await all(pk([{ sizes: base({ name: "Base 1" }), run: A, t: 0, z: 0 }, { sizes: base({ name: "Base 2" }), run: A, t: 12 * IN }])), "fit-check", "error");
    expect(f.some((x) => / overlap: move one/.test(x.text))).toBe(true);
  });

  it("unplaced: an error for each part the nesting could not place, grouped", async () => {
    const p = pk(three());
    p.nesting = { unplaced: [{ name: "Left side", reason: "thickness", why: "no sheet of its thickness", size: [0.018, 0.5, 0.8], material: "Cabinet plywood", stock: null }, { name: "Left side", reason: "thickness", why: "no sheet of its thickness", size: [0.018, 0.5, 0.8], material: "Cabinet plywood", stock: null }] };
    const f = only(await all(p), "unplaced", "error");
    expect(f).toHaveLength(1);
    expect(f[0].text).toMatch(/Left side could not be placed on any sheet \(2 pieces\): no sheet of its thickness/);
    p.nesting.unplaced = [];
    expect(only(await all(p), "unplaced")).toEqual([]);
  });
});

describe("missing sections", () => {
  it("is a note per skipped check, never a crash", async () => {
    const { reviewCheck } = await loadCheck();
    for (const p of [{}, { format: "sawhorse-review/1" }, { cabinets: "x", room: 5, fitCheck: 3, nesting: {} }, { cabinets: [null, 3, {}], room: { runs: [{}] } }]) {
      const f = reviewCheck(p);
      expect(f.every((x) => ["error", "doubt", "note"].includes(x.level))).toBe(true);
      expect(f.filter((x) => x.level === "error")).toEqual([]);
    }
    const f = reviewCheck({ format: "sawhorse-review/1" });
    expect(f.map((x) => x.id)).toEqual(["run-fit", "overlap", "row-heights", "row-depths", "front-plane", "stock-thickness", "project-defaults", "project-settings", "door-sheet", "hinge-side", "corner-blocked", "wall-tight", "drawer-travel", "door-swing", "planner-refused", "fit-check", "unplaced"]);
    expect(f.every((x) => x.level === "note" && /skipped/.test(x.text))).toBe(true);
  });

  it("says when it is not a packet at all", async () => {
    const { reviewCheck } = await loadCheck();
    expect(reviewCheck(null)[0]).toMatchObject({ id: "packet", level: "error" });
    expect(reviewCheck({ format: "other" })[0]).toMatchObject({ id: "packet", level: "note" });
  });

  it("a copy of a packet with its room taken out skips the room's checks only", async () => {
    const p = clone(pk(three()));
    p.room = null;
    const f = await all(p);
    expect(f.filter((x) => /skipped/.test(x.text)).map((x) => x.id)).toEqual(expect.arrayContaining(["run-fit", "row-heights", "hinge-side", "wall-tight"]));
    expect(only(f, "overlap")).toEqual([]);
  });
});
