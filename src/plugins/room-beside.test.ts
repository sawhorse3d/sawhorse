import { describe, expect, it } from "vitest";
import { beside, besideKinds, besideOffers } from "../../plugins/room-layout/beside.js";
import { shares } from "../../plugins/room-layout/besidegeo.js";
import { addAppliance, applianceFindings } from "../../plugins/room-layout/appliances.js";
import { applianceBox, check, emptyRoom, frameOnRun, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";

// An appliance beside a cabinet. Everything is written as you face wall 1 (its left to right, in inches from its left end), in
// both rooms a person can draw: `flip` false has the wall along +x, so facing it runs toward -x and a run's `from` is its right end;
// `flip` true has it along +y, so facing it runs along it. The answers are the same in both.

const IN = 0.0254;
const W = 120;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;
const fmt = (m: number) => `${inch(m)} in`;
type Kind = Run["kind"];

class Wall {
  constructor(readonly flip: boolean, readonly len = W) {}
  room(): Room {
    const r = emptyRoom(false);
    const L = this.len * IN;
    r.walls.pts = this.flip ? [[0, 0], [0, L], [120 * IN, L], [120 * IN, 0]] : [[0, 0], [L, 0], [L, 120 * IN], [0, 120 * IN]];
    r.walls.closed = true;
    r.walls.height = 96 * IN;
    return r;
  }
  /** From and to along the wall's own direction, for a span `x0` to `x1` as you face it. */
  s(x0: number, x1: number): [number, number] {
    return this.flip ? [x0, x1] : [this.len - x1, this.len - x0];
  }
  /** A run from `x0` to `x1` (as you face the wall). */
  run(id: string, x0: number, x1: number, kind: Kind, depth = 24, height = 34.5, bottom = 0): Run {
    const [from, to] = this.s(x0, x1);
    return { id, wall: 0, from: from * IN, to: to * IN, kind, depth: depth * IN, height: height * IN, bottom: bottom * IN };
  }
  /** A cabinet `w` wide at `x0` (as you face the wall), on run `r`. */
  cab(room: Room, r: Run, id: number, name: string, w: number, x0: number, h = 34.5, d = 23, z0 = 0): Cab {
    const box = { min: [0, 0, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] };
    const left = this.flip ? r.from : r.to;
    const t = x0 - (this.flip ? left / IN : this.len - left / IN);
    return { id, name, ...box, world: frameOnRun(room, r, box, t * IN, z0 * IN) };
  }
  hole(room: Room, kind: "door" | "walkway" | "window", x0: number, x1: number) {
    const [from, to] = this.s(x0, x1);
    room.openings.push({ id: room.openings.length + 1, wall: 0, from: from * IN, to: to * IN, kind, sill: kind === "window" ? 42 * IN : 0, head: (kind === "window" ? 78 : 80) * IN });
  }
  /** An appliance's box as you face the wall: [left, right] in inches. */
  box(room: Room, id: number): [number, number] {
    const xs = applianceBox(room, room.appliances!.find((a) => a.id === id)!)!.box.poly.map((p) => (this.flip ? p[1] : this.len * IN - p[0]) / IN);
    return [inch(Math.min(...xs) * IN), inch(Math.max(...xs) * IN)];
  }
  span(r: Run): [number, number] {
    return this.flip ? [inch(r.from), inch(r.to)] : [inch(this.len * IN - r.to), inch(this.len * IN - r.from)];
  }
}
const done = (x: ReturnType<typeof beside>) => {
  if ("error" in x) throw new Error(x.error);
  return x;
};
/** Every error the room's own check and the appliances' check find. */
const errors = (room: Room, cabs: Cab[]) => [...check(room, cabs, fmt), ...applianceFindings(room, cabs, fmt)].filter((f) => f.tone === "error");

describe.each([false, true])("beside a pantry on a tall run (corners drawn %s)", (flip) => {
  const w = new Wall(flip);
  /** Tall run A from 10 to 110, Pantry 29 (25 in) at `x0`. */
  const wallWithPantry = (x0: number, runFrom = 10, runTo = 110) => {
    const room = w.room();
    const A = w.run("A", runFrom, runTo, "tall", 24, 94.5);
    room.runs = [A];
    return { room, A, p: w.cab(room, A, 29, "A1 · Pantry 29", 25, x0, 94.5) };
  };

  it("right of a pantry: its box 1/2 in from the cabinet, the run's right end moved to the space it needs", () => {
    const { room, p } = wallWithPantry(50);
    const x = done(beside(room, [p], 29, "right", "refrigerator", fmt));
    expect([x.made, x.run.id, x.appliance.run, x.appliance.kind]).toEqual([false, "A", "A", "refrigerator"]);
    expect(w.box(x.room, x.appliance.id)).toEqual([75.5, 111.5]);
    expect(w.span(x.run)).toEqual([10, 112]);
    expect(inch(x.appliance.at)).toBe(65.5);
    expect(errors(x.room, [p])).toEqual([]);
  });

  it("left of a pantry, in the run's own length: the run is not changed", () => {
    const { room, A, p } = wallWithPantry(50);
    const x = done(beside(room, [p], 29, "left", "refrigerator", fmt));
    expect(w.box(x.room, x.appliance.id)).toEqual([13.5, 49.5]);
    expect(x.run).toEqual(A);
    expect(inch(x.appliance.at)).toBe(3.5);
  });

  it("left of a pantry past the run's left end: the end moves, and an appliance already on the run stands where it stood", () => {
    const { room, p } = wallWithPantry(45, 40, 110);
    const first = addAppliance(room, [p], "refrigerator", "A", { at: 30.5 * IN });
    if ("error" in first) throw new Error(first.error);
    const before = w.box(first.room, first.appliance.id);
    expect(before).toEqual([70.5, 106.5]);
    const x = done(beside(first.room, [p], 29, "left", "refrigerator", fmt));
    expect(w.span(x.run)).toEqual([8, 110]);
    expect(w.box(x.room, x.appliance.id)).toEqual([8.5, 44.5]);
    expect(inch(x.appliance.at)).toBe(0.5);
    // The one that was there: the same box, its `at` from the new left end.
    expect(w.box(x.room, first.appliance.id)).toEqual(before);
    expect(inch(x.room.appliances!.find((a) => a.id === first.appliance.id)!.at)).toBe(62.5);
    expect(errors(x.room, [p])).toEqual([]);
  });

  it("changes nothing in the room it was given", () => {
    const { room, p } = wallWithPantry(50);
    const copy = JSON.stringify(room);
    done(beside(room, [p], 29, "right", "refrigerator", fmt));
    beside(room, [p], 29, "left", "wine", fmt);
    expect(JSON.stringify(room)).toBe(copy);
  });

  it("makes a base run for a dishwasher beside it, with the Runs group's sizes", () => {
    const { room, p } = wallWithPantry(50, 10, 75);
    const x = done(beside(room, [p], 29, "right", "dishwasher", fmt));
    expect([x.made, x.run.id, x.run.kind, x.appliance.run]).toEqual([true, "B", "base", "B"]);
    expect(w.span(x.run)).toEqual([75, 99]);
    expect([inch(x.run.depth), inch(x.run.height), x.run.bottom]).toEqual([24, 34.5, 0]);
    expect(w.box(x.room, x.appliance.id)).toEqual([75, 99]);
    const wide = { ...beside(room, [p], 29, "right", "range", fmt, { base: { depth: 25 * IN, height: 36 * IN, bottom: 0 }, wall: { depth: 12 * IN, height: 30 * IN, bottom: 54 * IN }, tall: { depth: 24 * IN, height: 84 * IN, bottom: 0 } }) } as ReturnType<typeof beside> & { run: Run };
    expect([inch(wide.run.depth), inch(wide.run.height)]).toEqual([25, 36]);
  });

  it("takes a base run that ends where the appliance starts, and one that covers the place", () => {
    const { room, p } = wallWithPantry(50, 10, 75);
    room.runs.push(w.run("B", 75, 85, "base"));
    const x = done(beside(room, [p], 29, "right", "range", fmt));
    expect([x.made, x.run.id]).toEqual([false, "B"]);
    expect(w.span(x.run)).toEqual([75, 105]);
    const covered = { ...room, runs: [room.runs[0], w.run("B", 75, 120, "base")] };
    const y = done(beside(covered, [p], 29, "right", "range", fmt));
    expect([y.made, y.run.id]).toEqual([false, "B"]);
    expect(y.run).toEqual(covered.runs[1]);
    expect(w.box(y.room, y.appliance.id)).toEqual([75, 105]);
  });

  it("a base run left standing over the place is in the way", () => {
    const { room, p } = wallWithPantry(50);
    const x = beside(room, [p], 29, "right", "dishwasher", fmt);
    expect(x).toEqual({ error: "Run A is tall and stands where a dishwasher would go: shorten it (Change run).", more: "Base and tall runs share the floor, so they cannot overlap." });
  });

  it("is refused past the wall's end, a cabinet in the way, an appliance in the way, a door, a walkway and a window", () => {
    const short = new Wall(flip, 95);
    const a = short.room();
    a.runs = [short.run("A", 10, 90, "tall", 24, 94.5)];
    const pa = short.cab(a, a.runs[0], 29, "A1 · Pantry 29", 25, 50, 94.5);
    expect(beside(a, [pa], 29, "right", "refrigerator", fmt)).toMatchObject({ error: "Wall 1 ends 20 in right of Pantry 29; a refrigerator with its sides needs 37 in." });
    const pb = short.cab(a, a.runs[0], 28, "A1 · Pantry 28", 25, 20, 94.5);
    expect(beside(a, [pb], 28, "left", "refrigerator", fmt)).toMatchObject({ error: "Wall 1 ends 20 in left of Pantry 28; a refrigerator with its sides needs 37 in." });

    const { room, A, p } = wallWithPantry(50, 10, 115);
    const p30 = w.cab(room, A, 30, "A2 · Pantry 30", 25, 87, 94.5);
    expect(beside(room, [p, p30], 29, "right", "refrigerator", fmt)).toMatchObject({ error: "Pantry 30 stands 12 in right of Pantry 29; a refrigerator with its sides needs 37 in.", more: "Move Pantry 30 away (Place), or make the refrigerator narrower (Appliances)." });
    expect(beside(room, [p, p30], 30, "left", "refrigerator", fmt)).toMatchObject({ error: "Pantry 29 stands 12 in left of Pantry 30; a refrigerator with its sides needs 37 in." });
    const touching = w.cab(room, A, 31, "A3 · Pantry 31", 25, 75, 94.5);
    expect(beside(room, [p, touching], 29, "right", "refrigerator", fmt)).toMatchObject({ error: "Pantry 31 stands against Pantry 29; a refrigerator with its sides needs 37 in." });

    const first = done(beside(room, [p], 29, "right", "refrigerator", fmt));
    expect(beside(first.room, [p], 29, "right", "refrigerator", fmt)).toMatchObject({ error: "Refrigerator stands against Pantry 29; a refrigerator with its sides needs 37 in." });

    for (const [kind, word] of [["door", "stand in the door"], ["walkway", "stand in the walkway"], ["window", "cover the window"]] as const) {
      const r = { ...room, openings: [] };
      w.hole(r, kind, 90, 110);
      expect(beside(r, [p], 29, "right", "refrigerator", fmt)).toMatchObject({ error: `A refrigerator right of Pantry 29 would ${word} on wall 1.` });
    }
  });

  it("puts a range under a window and refuses a pantry in front of one in the same place", () => {
    const room = w.room();
    const B = w.run("B", 0, 24, "base");
    room.runs = [B];
    const b1 = w.cab(room, B, 1, "A1 · Base 1", 24, 0);
    w.hole(room, "window", 24, 54);
    expect("error" in beside(room, [b1], 1, "right", "range", fmt)).toBe(false);
    expect(beside(room, [b1], 1, "right", "refrigerator", fmt)).toMatchObject({ error: "A refrigerator right of Base 1 would cover the window on wall 1." });
    const t = w.room();
    t.runs = [w.run("B", 0, 24, "tall", 24, 94.5)];
    w.hole(t, "window", 24, 54);
    const b2 = w.cab(t, t.runs[0], 1, "A1 · Pantry 1", 24, 0, 94.5);
    expect(beside(t, [b2], 1, "right", "refrigerator", fmt)).toMatchObject({ error: "A refrigerator right of Pantry 1 would cover the window on wall 1." });
  });

  it("beside a base cabinet, a refrigerator gets a tall run of its own, or is refused while the base run goes on past the cabinet", () => {
    const room = w.room();
    const B = w.run("B", 0, 24, "base");
    room.runs = [B];
    const b1 = w.cab(room, B, 1, "A1 · Base 1", 24, 0);
    const x = done(beside(room, [b1], 1, "right", "refrigerator", fmt));
    expect([x.made, x.run.id, x.run.kind, inch(x.run.height), inch(x.run.depth)]).toEqual([true, "A", "tall", 84, 24]);
    expect(w.span(x.run)).toEqual([24, 61]);
    expect(errors(x.room, [b1])).toEqual([]);
    const long = { ...room, runs: [w.run("B", 0, 60, "base")] };
    expect(beside(long, [b1], 1, "right", "refrigerator", fmt)).toMatchObject({ error: "Run B is base and stands where a refrigerator would go: shorten it (Change run)." });
  });

  it("is refused for a cabinet on no run, and for a kind that does not go beside it", () => {
    const { room, p } = wallWithPantry(50);
    expect(beside({ ...room, runs: [] }, [p], 29, "right", "refrigerator", fmt)).toEqual({ error: "Place Pantry 29 first." });
    expect(beside(room, [p], 29, "right", "microwave", fmt)).toEqual({ error: "A microwave over the range does not go beside Pantry 29: run A is tall." });
  });
});

describe("beside an upper cabinet", () => {
  const w = new Wall(false);
  it("takes a microwave at the run's bottom, and only a microwave", () => {
    const room = w.room();
    const U = w.run("U", 10, 34, "wall", 12, 30, 54);
    room.runs = [U];
    const up = w.cab(room, U, 7, "A1 · Upper 1", 24, 10, 30, 12, 54);
    expect(besideKinds(room, [up], 7)).toEqual(["microwave"]);
    const x = done(beside(room, [up], 7, "right", "microwave", fmt));
    expect(x.appliance.bottom).toBe(54 * IN);
    expect(w.span(x.run)).toEqual([10, 64]);
    expect(beside(room, [up], 7, "right", "range", fmt)).toEqual({ error: "A range does not go beside Upper 1: run U is uppers." });
    w.hole(room, "door", 40, 70);
    expect(beside(room, [up], 7, "right", "microwave", fmt)).toMatchObject({ error: "A microwave over the range right of Upper 1 would stand in the door on wall 1." });
  });

  it("offers a base or tall cabinet every kind but the microwave, and a loose one all", () => {
    const room = w.room();
    room.runs = [w.run("B", 0, 24, "base")];
    const b = w.cab(room, room.runs[0], 1, "A1 · Base 1", 24, 0);
    expect(besideKinds(room, [b], 1)).toEqual(["range", "refrigerator", "dishwasher", "wine", "other"]);
    expect(besideKinds({ ...room, runs: [] }, [b], 1)).toHaveLength(6);
  });
});

describe("besideOffers", () => {
  it("says what a press would say, for each kind and side", () => {
    const w = new Wall(false);
    const room = w.room();
    const A = w.run("A", 0, 60, "tall", 24, 94.5);
    room.runs = [A];
    const p = w.cab(room, A, 29, "A1 · Pantry 29", 25, 0, 94.5);
    const kinds = besideKinds(room, [p], 29);
    const offers = besideOffers(room, [p], 29, kinds, fmt);
    for (const k of kinds)
      for (const side of ["left", "right"] as const) {
        const x = beside(room, [p], 29, side, k, fmt);
        expect(offers[k]![side]).toEqual("error" in x ? { ok: false, ...x } : { ok: true });
      }
    expect(offers.refrigerator!.left).toMatchObject({ ok: false });
    expect(offers.refrigerator!.right).toEqual({ ok: true });
  });
});

describe("which runs may overlap", () => {
  it("is the rule the check uses for two runs on one wall", () => {
    const w = new Wall(false);
    for (const a of ["base", "tall", "wall"] as const)
      for (const b of ["base", "tall", "wall"] as const) {
        const room = w.room();
        room.runs = [w.run("A", 0, 50, a), w.run("B", 25, 75, b)];
        const flagged = check(room, [], fmt).some((f) => f.tone === "error" && /overlap/.test(f.text));
        expect(shares(room.runs[0], room.runs[1]), `${a} and ${b}`).toBe(flagged);
      }
  });
});

describe.each([false, true])("a gap that holds the appliance but not its sides (corners drawn %s)", (flip) => {
  const w = new Wall(flip);
  /** Tall run A from 10 to 110; Pantry 29 at 20 to 45, Pantry 30 `gap` in right of it (the right is toward higher x as you face the wall). */
  const gapped = (gap: number) => {
    const room = w.room();
    const A = w.run("A", 10, 110, "tall", 24, 94.5);
    room.runs = [A];
    const p29 = w.cab(room, A, 29, "A1 · Pantry 29", 25, 20, 94.5);
    const p30 = w.cab(room, A, 30, "A2 · Pantry 30", 25, 45 + gap, 94.5);
    return { room, A, cabs: [p29, p30] };
  };
  // The neighbour is to the right as you face the wall (higher x), in both rooms.
  const side = "right";

  it("offers the owner's case at the gap less the sides, and the press places it 1/2 in from each neighbour", () => {
    const { room, cabs } = gapped(36);
    const kinds = besideKinds(room, cabs, 29);
    const o = besideOffers(room, cabs, 29, kinds, fmt).refrigerator!;
    const refused = o[side];
    if (refused.ok) throw new Error("it should be refused");
    expect(refused.error).toBe("Pantry 30 stands 36 in " + side + " of Pantry 29; a refrigerator with its sides needs 37 in.");
    expect(refused.fit!.label).toBe("35 in");
    expect(refused.fit!.width).toBeCloseTo(35 * IN, 9);
    const x = done(beside(room, cabs, 29, side, "refrigerator", fmt, undefined, refused.fit!.width));
    expect(inch(x.appliance.width)).toBe(35);
    expect(inch(x.appliance.clear.left)).toBe(0.5);
    expect(inch(x.appliance.clear.right)).toBe(0.5);
    expect(w.box(x.room, x.appliance.id)).toEqual([45.5, 80.5]);
    expect(x.made).toBe(false);
    expect(errors(x.room, cabs)).toEqual([]);
  });

  it("offers nothing for a gap narrower than the body, a gap at a wall's end, or another refusal", () => {
    const narrow = gapped(35);
    const o = besideOffers(narrow.room, narrow.cabs, 29, ["refrigerator"], fmt).refrigerator![side];
    expect(o.ok).toBe(false);
    expect("fit" in o).toBe(false);
    const { room, cabs } = gapped(60);
    // The wall's end (Pantry 29's other side is the wall at 0 in: 20 in away).
    const wallEnd = besideOffers(room, cabs, 29, ["refrigerator"], fmt).refrigerator!.left;
    expect(wallEnd.ok).toBe(false);
    expect("fit" in wallEnd).toBe(false);
    // Room for the kind with its sides: nothing to fit.
    expect(besideOffers(room, cabs, 29, ["refrigerator"], fmt).refrigerator![side]).toEqual({ ok: true });
    // A door in the way is refused without a fit.
    const door = gapped(36);
    w.hole(door.room, "door", 50, 70);
    const d = besideOffers(door.room, door.cabs, 29, ["refrigerator"], fmt).refrigerator![side];
    expect(d.ok).toBe(false);
    expect("fit" in d).toBe(false);
  });

  it("takes an appliance standing in the way as the neighbour, and the press agrees with the offer", () => {
    const room = w.room();
    const A = w.run("A", 10, 120, "tall", 24, 94.5);
    room.runs = [A];
    const p29 = w.cab(room, A, 29, "A1 · Pantry 29", 25, 20, 94.5);
    // The existing refrigerator's space (its sides too) starts 36 in from the pantry's side, at 81.
    const first = addAppliance(room, [p29], "refrigerator", "A", { at: 71.5 * IN });
    if ("error" in first) throw new Error(first.error);
    const o = besideOffers(first.room, [p29], 29, ["refrigerator"], fmt).refrigerator![side];
    if (o.ok || !o.fit) throw new Error("it should be offered");
    expect(o.error).toBe(`Refrigerator stands 36 in ${side} of Pantry 29; a refrigerator with its sides needs 37 in.`);
    const x = done(beside(first.room, [p29], 29, side, "refrigerator", fmt, undefined, o.fit.width));
    expect(w.box(x.room, x.appliance.id)).toEqual([45.5, 80.5]);
    expect(x.room.appliances).toHaveLength(2);
    expect(errors(x.room, [p29])).toEqual([]);
  });
});
