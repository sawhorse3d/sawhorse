import { describe, expect, it } from "vitest";
import { tallButton, tallLine, tallOnBase, toTallRun } from "../../plugins/room-layout/tallrun.js";
import { addAppliance } from "../../plugins/room-layout/appliances.js";
import { applianceBox, check, emptyRoom, frameOnRun, membership, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";

// A tall cabinet standing on a base run: said once, and mended by one change. Everything is written as you face wall 1 (left to
// right, in inches from its left end), in both rooms a person can draw: `flip` false has the wall along +x, so a run's `from` is its
// right end as you face it; `flip` true has it along +y. The answers are the same in both.
//
// The first room is the owner's fridge wall of 2026-12-06: a 139 in wall, tall run A from 0 to 60 (a pantry, then a refrigerator),
// base run B from 82 to 139, and a second pantry from 60 to 84 that the room counted as B1.

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;
const fmt = (m: number) => `${inch(m)} in`;

class Wall {
  constructor(readonly flip: boolean, readonly len = 139) {}
  room(...runs: Run[]): Room {
    const r = emptyRoom(false);
    const L = this.len * IN;
    r.walls.pts = this.flip ? [[0, 0], [0, L], [120 * IN, L], [120 * IN, 0]] : [[0, 0], [L, 0], [L, 120 * IN], [0, 120 * IN]];
    r.walls.closed = true;
    r.walls.height = 96 * IN;
    return { ...r, runs };
  }
  s(x0: number, x1: number): [number, number] {
    return this.flip ? [x0, x1] : [this.len - x1, this.len - x0];
  }
  run(id: string, x0: number, x1: number, kind: Run["kind"]): Run {
    const [from, to] = this.s(x0, x1);
    return { id, wall: 0, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: (kind === "tall" ? 84 : 34.5) * IN, bottom: 0 };
  }
  /** A cabinet `w` wide at `x0` (as you face the wall), its back on the wall, placed by run `r`'s frame. */
  cab(room: Room, r: Run, id: number, name: string, w: number, x0: number, h = 34.5, d = 23): Cab {
    const box = { min: [0, 0, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] };
    const left = this.flip ? r.from : r.to;
    const t = x0 - (this.flip ? left / IN : this.len - left / IN);
    return { id, name, ...box, world: frameOnRun(room, r, box, t * IN, 0) };
  }
  span(r: Run): [number, number] {
    return this.flip ? [inch(r.from), inch(r.to)] : [inch(this.len * IN - r.to), inch(this.len * IN - r.from)];
  }
  box(room: Room, id: number): [number, number] {
    const xs = applianceBox(room, room.appliances!.find((a) => a.id === id)!)!.box.poly.map((p) => (this.flip ? p[1] : this.len * IN - p[0]) / IN);
    return [inch(Math.min(...xs) * IN), inch(Math.max(...xs) * IN)];
  }
}
const done = (x: ReturnType<typeof toTallRun>) => {
  if ("error" in x) throw new Error(x.error);
  return x;
};
const runOf = (room: Room, id: string) => room.runs.find((r) => r.id === id)!;
const labels = (room: Room, cabs: Cab[]) => [...membership(room, cabs).byRun].flatMap(([, list]) => list.map((m) => `${m.label} ${m.cab.name}`)).sort();

for (const flip of [false, true]) {
  const w = new Wall(flip);
  describe(`a tall cabinet on a base run (wall ${flip ? "along y" : "along x"})`, () => {
    /** The owner's wall. */
    function fridgeWall() {
      const A = w.run("A", 0, 60, "tall");
      const B = w.run("B", 82, 139, "base");
      const room = w.room(A, B);
      const cabs = [w.cab(room, A, 1, "A1 · Pantry 29", 24, 0, 84, 25), w.cab(room, B, 2, "A1 · Pantry 30", 24, 60, 84, 25)];
      return { room, cabs };
    }

    it("is said once, with its button, in place of the base run's three lines about it", () => {
      const { room, cabs } = fridgeWall();
      // The room counts Pantry 30 on base run B (it overlaps it by 2 in).
      expect(tallOnBase(room, cabs).map((x) => [x.cab.id, x.run.id, x.label])).toEqual([[2, "B", "B1"]]);
      const found = check(room, cabs, fmt);
      const mine = found.filter((f) => /Pantry 30|B1/.test(f.text) && !/labels/.test(f.text));
      expect(mine).toEqual([{ tone: "warning", text: "Pantry 30 is tall and stands on base run B.", fix: { kind: "tall", cab: 2, what: "Pantry 30" } }]);
      expect(mine[0].text).toBe(tallLine("Pantry 30", "B"));
      expect(tallButton("Pantry 30")).toBe("Put Pantry 30 on a tall run");
      // Not: "B1 sticks out past run B's end", "B1 is 25 in deep, deeper than run B", nor a Close gaps button for run B.
      expect(found.some((f) => /sticks out|deeper than run B/.test(f.text))).toBe(false);
      expect(found.some((f) => f.fix?.kind === "pack")).toBe(false);
      // A tall cabinet on a tall run is still told it is deeper than its run.
      expect(found.some((f) => f.text === "A1 is 25 in deep, deeper than run A (24 in).")).toBe(true);
    });

    it("the fix: tall run A is lengthened under it, base run B starts at its side, and it is A2", () => {
      const { room, cabs } = fridgeWall();
      const x = done(toTallRun(room, cabs, 2, fmt));
      expect(w.span(runOf(x.room, "A"))).toEqual([0, 84]);
      expect(w.span(runOf(x.room, "B"))).toEqual([84, 139]);
      expect(x.room.runs.map((r) => r.id)).toEqual(["A", "B"]);
      expect([x.run.id, x.made, x.title, x.said]).toEqual(["A", false, "Put Pantry 30 on tall run A", "Pantry 30 is on tall run A. Run B is 55 in now."]);
      expect(labels(x.room, cabs)).toEqual(["A1 A1 · Pantry 29", "A2 A1 · Pantry 30"]);
      expect(tallOnBase(x.room, cabs)).toEqual([]);
      expect(check(x.room, cabs, fmt).some((f) => /tall and stands|sticks out|overlap/.test(f.text))).toBe(false);
      // The room given is not changed.
      expect(w.span(runOf(room, "A"))).toEqual([0, 60]);
    });

    it("no tall run touches it: one is made exactly under it", () => {
      const B = w.run("B", 0, 60, "base");
      const room = w.room(B);
      const cabs = [w.cab(room, B, 1, "Pantry 1", 24, 0, 84), w.cab(room, B, 2, "Base 2", 30, 24)];
      const x = done(toTallRun(room, cabs, 1, fmt));
      // The first free letter.
      expect([x.run.id, x.run.kind, x.made]).toEqual(["A", "tall", true]);
      expect(w.span(x.run)).toEqual([0, 24]);
      expect(w.span(runOf(x.room, "B"))).toEqual([24, 60]);
      expect(x.said).toBe("Pantry 1 is on tall run A, made for it. Run B is 36 in now.");
      expect(labels(x.room, cabs)).toEqual(["A1 Pantry 1", "B1 Base 2"]);
    });

    it("a run made for a deep pantry is as deep as the pantry, so the room does not at once call it deeper than its run", () => {
      const B = w.run("B", 0, 60, "base");
      const room = w.room(B);
      // 25 3/4 in deep (the owner's pantry, with its doors); a new tall run starts 24 in deep.
      const deep = [w.cab(room, B, 1, "Pantry 1", 24, 0, 84, 25.75), w.cab(room, B, 2, "Base 2", 30, 24)];
      const x = done(toTallRun(room, deep, 1, fmt));
      expect(x.made).toBe(true);
      expect(inch(x.run.depth)).toBe(25.75);
      expect(check(x.room, deep, fmt).some((f) => /deeper than run/.test(f.text))).toBe(false);
      // A pantry no deeper than a new tall run: the run starts as every new tall run does.
      const plain = [w.cab(room, B, 1, "Pantry 1", 24, 0, 84, 23), w.cab(room, B, 2, "Base 2", 30, 24)];
      expect(inch(done(toTallRun(room, plain, 1, fmt)).run.depth)).toBe(24);
    });

    it("at the run's right end, with a tall run further along that does not touch: a new run, the base run stops at it", () => {
      const B = w.run("B", 0, 60, "base");
      const T = w.run("T", 70, 100, "tall");
      const room = w.room(B, T);
      const cabs = [w.cab(room, B, 1, "Pantry 1", 24, 36, 84)];
      const x = done(toTallRun(room, cabs, 1, fmt));
      expect(x.made).toBe(true);
      expect(w.span(x.run)).toEqual([36, 60]);
      expect(w.span(runOf(x.room, "B"))).toEqual([0, 36]);
      expect(w.span(runOf(x.room, "T"))).toEqual([70, 100]);
    });

    it("what is left of an empty base run is under 9 in: the run goes", () => {
      const B = w.run("B", 0, 30, "base");
      const room = w.room(B);
      const cabs = [w.cab(room, B, 1, "Pantry 1", 24, 0, 84)];
      const x = done(toTallRun(room, cabs, 1, fmt));
      expect(x.room.runs.map((r) => r.id)).toEqual([x.run.id]);
      expect(x.said).toBe(`Pantry 1 is on tall run ${x.run.id}, made for it. Run B was empty and is gone.`);
    });

    it("refused in the middle of the run, and when the run left would be too short for what stands on it", () => {
      const B = w.run("B", 0, 80, "base");
      const room = w.room(B);
      const cabs = [w.cab(room, B, 1, "Pantry 1", 24, 20, 84)];
      expect(toTallRun(room, cabs, 1, fmt)).toEqual({ error: "Pantry 1 stands in the middle of run B: move it to an end of the run first (Place)." });
      const S = w.run("S", 0, 30, "base");
      const small = w.room(S);
      const dw = addAppliance(small, [], "dishwasher", "S", { at: 0 });
      if ("error" in dw) throw new Error(dw.error);
      // A pantry over the dishwasher's run's start cannot be, but the rule is checked all the same: 6 in would be left.
      const tall = [w.cab(dw.room, S, 1, "Pantry 1", 24, 0, 84)];
      const no = toTallRun(dw.room, tall, 1, fmt);
      expect("error" in no && no.error).toBe("Run S would be 6 in long with an appliance on it: move it first.");
      expect(toTallRun(room, cabs, 99, fmt)).toEqual({ error: "That cabinet is not a tall cabinet on a base run: the check is out of date." });
    });

    it("an appliance stays where it stands when its run's left end moves", () => {
      const B = w.run("B", 60, 139, "base");
      const room0 = w.room(B);
      // 40 in from the run's left end as you face the wall: from 100 on the wall.
      const dw = addAppliance(room0, [], "dishwasher", "B", { at: 40 * IN });
      if ("error" in dw) throw new Error(dw.error);
      const id = dw.appliance.id;
      const before = w.box(dw.room, id);
      // The pantry at the run's left end as you face the wall (60 to 84), clear of the dishwasher.
      const cabs = [w.cab(dw.room, B, 1, "Pantry 1", 24, 60, 84)];
      expect(before[0]).toBeGreaterThanOrEqual(84);
      const x = done(toTallRun(dw.room, cabs, 1, fmt));
      expect(w.span(runOf(x.room, "B"))).toEqual([84, 139]);
      expect(w.box(x.room, id)).toEqual(before);
    });

    it("the uppers run over the base run stops at its side too (the owner's wall has one), and an empty one left under 9 in goes", () => {
      const { room, cabs } = fridgeWall();
      const C = { ...w.run("C", 82, 139, "wall"), depth: 12 * IN, height: 30 * IN, bottom: 54 * IN };
      const x = done(toTallRun({ ...room, runs: [...room.runs, C] }, cabs, 2, fmt));
      expect(x.room.runs.map((r) => [r.id, ...w.span(r)])).toEqual([["A", 0, 84], ["B", 84, 139], ["C", 84, 139]]);
      expect(x.said).toBe("Pantry 30 is on tall run A. Run B is 55 in now. Run C is 55 in now.");
      expect(check(x.room, cabs, fmt).some((f) => /overlap|tall and stands/.test(f.text))).toBe(false);
      const short = { ...C, ...(() => { const [from, to] = w.s(82, 90); return { from: from * IN, to: to * IN }; })() };
      const y = done(toTallRun({ ...room, runs: [...room.runs, short] }, cabs, 2, fmt));
      expect(y.room.runs.map((r) => r.id)).toEqual(["A", "B"]);
      expect(y.said).toBe("Pantry 30 is on tall run A. Run B is 55 in now. Run C was empty and is gone.");
    });

    it("two base runs under it: both stop at its sides", () => {
      const B = w.run("B", 0, 50, "base");
      const D = w.run("D", 50, 100, "base");
      const room = w.room(B, D);
      // 40 to 64: 14 in on run D, 10 in on run B, so the room counts it on D; it stands at D's start and at B's end.
      const cabs = [w.cab(room, D, 1, "Pantry 1", 24, 40, 84)];
      expect(tallOnBase(room, cabs).map((x) => x.run.id)).toEqual(["D"]);
      const x = done(toTallRun(room, cabs, 1, fmt));
      expect(x.room.runs.map((r) => [r.id, r.kind, ...w.span(r)])).toEqual([["B", "base", 0, 40], ["D", "base", 64, 100], ["A", "tall", 40, 64]]);
    });

    it("refused when another tall run, or a run it stands in the middle of, is in the way", () => {
      const B = w.run("B", 0, 60, "base");
      const U = { ...w.run("U", 0, 100, "wall"), bottom: 54 * IN, height: 30 * IN };
      const room = w.room(B, U);
      const cabs = [w.cab(room, B, 1, "Pantry 1", 24, 36, 84)];
      expect(toTallRun(room, cabs, 1, fmt)).toEqual({ error: "Pantry 1 stands in the middle of run U: shorten the run to one side of it first (Change run)." });
    });
  });
}

describe("a room with no tall cabinet on a base run", () => {
  it("has no such line, and a base cabinet past its run's end is still told so", () => {
    const w = new Wall(true);
    const B = w.run("B", 0, 40, "base");
    const room = w.room(B);
    const cabs = [w.cab(room, B, 1, "Base 1", 30, 20)];
    const found = check(room, cabs, fmt);
    expect(found.some((f) => /tall and stands/.test(f.text))).toBe(false);
    expect(found.some((f) => f.text === "B1 sticks out past run B's end.")).toBe(true);
  });
});
