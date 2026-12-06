import { describe, expect, it } from "vitest";
import { emptyRoom, runLeft, type Room, type Run } from "../../plugins/room-layout/room.js";
import type { Appliance } from "../../plugins/room-layout/appliancekinds.js";

const IN = 0.0254;

/** A room of `len` in along wall 0, 96 in high (its inside face on y = 0). */
function wall(len: number): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [len * IN, 0], [len * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  r.walls.height = 96 * IN;
  return r;
}
/** A base run A from `from` to `to` (in) along wall 0. */
const runA = (from: number, to: number): Run => ({ id: "A", wall: 0, from: from * IN, to: to * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 });
/** A refrigerator of `width` (in) at `at` (in) on run A, with 1 in clearance either side. */
const fridge = (at: number, width: number): Appliance => ({ id: 1, kind: "refrigerator", name: "Refrigerator", run: "A", at: at * IN, width: width * IN, height: 70 * IN, depth: 24 * IN, bottom: 0, clear: { left: IN, right: IN, above: IN }, counter: "stop", opens: "front" });
/** A cabinet of `width` (in) at `t` (in) from the run's left end. */
const cab = (t: number, width: number) => ({ t0: t * IN, t1: (t + width) * IN });

describe("runLeft", () => {
  it("is the run's length with no cabinets and no appliances", () => {
    const rm = wall(120);
    const r = runA(0, 60);
    rm.runs = [r];
    expect(runLeft(rm, r, [])).toBeCloseTo(60 * IN, 9);
  });

  it("is the length less the widths of its cabinets", () => {
    const rm = wall(120);
    const r = runA(0, 60);
    rm.runs = [r];
    expect(runLeft(rm, r, [cab(0, 24), cab(24, 18)])).toBeCloseTo(18 * IN, 9);
  });

  it("is the length less an appliance's width and both its clearances", () => {
    const rm = wall(120);
    const r = runA(0, 60);
    rm.runs = [r];
    rm.appliances = [fridge(10, 35)];
    // 35 in wide with 1 in on each side: 37 in taken.
    expect(runLeft(rm, r, [])).toBeCloseTo(23 * IN, 9);
  });

  it("is the length less its cabinets and its appliance together", () => {
    const rm = wall(120);
    const r = runA(0, 100);
    rm.runs = [r];
    rm.appliances = [fridge(60, 35)];
    // 24 in of cabinets and 37 in of refrigerator space: 39 in left.
    expect(runLeft(rm, r, [cab(0, 24)])).toBeCloseTo(39 * IN, 9);
  });

  it("is never under 0 when what is taken is longer than the run", () => {
    const rm = wall(120);
    const r = runA(0, 40);
    rm.runs = [r];
    rm.appliances = [fridge(0, 35)];
    expect(runLeft(rm, r, [cab(0, 30)])).toBe(0);
  });
});
