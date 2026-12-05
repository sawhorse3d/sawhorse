import { describe, expect, it } from "vitest";
import type { Appliance } from "../../plugins/room-layout/appliancekinds.js";
import { emptyRoom, type Room } from "../../plugins/room-layout/room.js";
import { base, kitchen, run } from "../review/kitchen.testkit";
import { elevation } from "./elevation";
import { factsOf } from "./facts";
import { lengths } from "./units";
import { installPlan } from "./walls";

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;

/** The owner's fridge wall, as the plan sees it: wall 0 144 in long, a tall run from 0 to 87 in, a 25 in pantry at its left end (the
 * cabinet that makes the room a group the plan reads), and a 36 in refrigerator at 25 1/2 in (1/2 in either side, 1 in above). */
function fridgeWall(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 144 * IN], [0, 144 * IN]];
  r.walls.closed = true;
  r.runs = [run("A", 0, 0, 87, "tall")];
  const fridge: Appliance = { id: 1, kind: "refrigerator", name: "Refrigerator", run: "A", at: 25.5 * IN, width: 36 * IN, height: 70 * IN, depth: 29 * IN, bottom: 0, clear: { left: 0.5 * IN, right: 0.5 * IN, above: 1 * IN }, counter: "stop", opens: "front" };
  r.appliances = [fridge];
  return r;
}

describe("an appliance in the wall plan", () => {
  const input = kitchen(fridgeWall(), [{ sizes: base({ name: "Pantry 1", width: 25 * IN }), run: fridgeWall().runs[0], t: 0 }]);
  const plan = installPlan(input, factsOf(input));
  const w = plan.walls[0];

  it("is on its wall's plan with its box, from the wall's left end", () => {
    expect(w.appliances?.map((a) => a.name)).toEqual(["Refrigerator"]);
    const a = w.appliances![0];
    // The run is drawn from its right end here (the wall runs the other way), so its left end is at 144 - 87 = 57 in: the fridge is 25 1/2 in from it.
    expect([inch(a.x0), inch(a.x1)]).toEqual([82.5, 118.5]);
    expect([inch(a.z0), inch(a.z1)]).toEqual([0, 70]);
    expect([inch(a.space.x0), inch(a.space.x1), inch(a.space.z1)]).toEqual([82, 119, 71]);
  });

  it("has its edges in the running dimensions, and its top in the heights", () => {
    expect(w.dims.map(inch)).toContain(82.5);
    expect(w.dims.map(inch)).toContain(118.5);
    expect(w.levels.map((l) => l.label).join(" | ")).toContain("Top of refrigerator");
  });

  it("the run's leftover space leaves out the fridge and its clearance", () => {
    const left = w.runs[0].leftover.map(([a, b]) => [inch(a), inch(b)]);
    expect(left).toEqual([[119, 144]]);
  });

  it("is drawn in the elevation as a box, with its space dashed round it", () => {
    const e = elevation(w, lengths({ units: "frac-in" }), { x: 36, y: 80, w: 720, h: 0 }, 330);
    const tags = e.shapes.map((s) => s.tag);
    expect(tags).toContain("appliance:Refrigerator");
    expect(tags).toContain("space:Refrigerator");
  });

  it("a wall with no appliance has none in its plan (nothing changes for it)", () => {
    const r = fridgeWall();
    delete r.appliances;
    const input2 = kitchen(r, [{ sizes: base({ name: "Pantry 1", width: 25 * IN }), run: r.runs[0], t: 0 }]);
    const p = installPlan(input2, factsOf(input2));
    expect(p.walls[0].appliances).toBeUndefined();
  });
});
