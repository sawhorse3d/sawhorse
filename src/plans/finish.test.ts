import { describe, expect, it } from "vitest";
import { base, drawers, IN } from "../review/kitchen.testkit";
import { finishOf } from "./finish";
import { lengths } from "./units";

const L = lengths({ units: "frac-in" });

describe("finishOf", () => {
  it("adds the doors to a base's box depth: 23 1/4 + 23/32 is 23 31/32, not ~ 24", () => {
    const f = finishOf(base(), L);
    expect(f.depth).toBe("23 31/32 deep with the doors");
    expect(f.width).toBe("");
  });
  it("says drawer fronts for a drawer base", () => {
    expect(finishOf(drawers(), L).depth).toMatch(/^23 \d+\/\d+ deep with the drawer fronts$/);
  });
  it("adds nothing for inset fronts or open shelves", () => {
    expect(finishOf(base({ front: "inset" }), L)).toEqual({ depth: "", width: "" });
    expect(finishOf(base({ layout: "shelves" }), L)).toEqual({ depth: "", width: "" });
  });
  it("adds doors of another thickness to the box, written exactly", () => {
    const s = base({ doorThickness: 0.78 * IN, thickness: 0.709 * IN, depth: 23.25 * IN });
    expect(finishOf(s, L).depth).toBe("24.03 deep with the doors");
  });
  it("names a hand-laminated side, or both", () => {
    const right = finishOf(base({ endRight: "laminate", endLaminate: 0.0009 }), L);
    expect(right.width).toMatch(/^width includes [\d./ ]+ laminate on the right$/);
    expect(right.width).toContain(L.exact(0.0009));
    expect(finishOf(base({ endLeft: "laminate", endRight: "laminate", endLaminate: 0.0009 }), L).width).toMatch(/laminate on both sides$/);
    expect(finishOf(base({ endLeft: "laminate", endLaminate: 0.0009 }), L).width).toMatch(/laminate on the left$/);
  });
});
