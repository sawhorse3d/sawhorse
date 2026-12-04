import { describe, expect, it } from "vitest";
import { emptyRoom, type Room } from "../../plugins/room-layout/room.js";
import { planPicture } from "../../plugins/room-layout/plan.js";

// The panel's plan of the L-shaped kitchen (144 x 132 in, counter-clockwise from the origin), 276 px wide, at most 360 high.
// Hand-derived: the room spans 144 by 132 in, the padding is 40 px, so the scale is the lesser of (276 - 80) / 144 = 1.3611
// and (360 - 80) / 132 = 2.12 px per inch: 1.3611. The plan is 132 x 1.3611 + 80 = 259.67 high, 196 wide, so centred it starts at x = 40.
const IN = 0.0254;
const P = (x: number, y: number): [number, number] => [x * IN, y * IN];
const fmt = (m: number) => `${Math.round(m / IN)}`;
const L = (): Room => {
  const r = emptyRoom(false);
  r.walls.pts = [P(0, 0), P(144, 0), P(144, 48), P(84, 48), P(84, 132), P(0, 132)];
  r.walls.closed = true;
  return r;
};
const S = 196 / 144;
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe("the plan", () => {
  it("is nothing when nothing is drawn", () => expect(planPicture(emptyRoom(false), 276, 360, fmt)).toBeNull());
  it("puts the first wall along the bottom: y up becomes y down", () => {
    const p = planPicture(L(), 276, 360, fmt)!;
    expect(p.width).toBe(276);
    expect(p.height).toBe(Math.round(132 * S + 80));
    const walls = p.lines.filter((l) => l.style === "wall");
    expect(walls).toHaveLength(6);
    near(walls[0].a[0], 40);
    near(walls[0].a[1], 40 + 132 * S);
    near(walls[0].b[0], 40 + 144 * S);
    near(walls[0].b[1], 40 + 132 * S);
    // The left wall's top end is the plan's top-left corner.
    near(walls[5].a[1], 40);
    expect(p.lines.some((l) => l.style === "gap")).toBe(false);
  });
  it("writes every wall's number and length outside it: wall 1 under its middle", () => {
    const p = planPicture(L(), 276, 360, fmt)!;
    const t = p.texts.find((x) => x.text === "1: 144")!;
    near(t.x, 40 + 72 * S);
    near(t.y, 40 + 132 * S + 12 + 3);
    expect(p.texts.filter((x) => /^\d: /.test(x.text)).map((x) => x.text)).toEqual(["1: 144", "2: 48", "3: 60", "4: 84", "5: 84", "6: 132"]);
  });
  it("draws a half wall dotted and an invisible wall dashed, with their lengths", () => {
    const r = L();
    r.halves = [{ id: 1, a: P(30, 0), b: P(30, 90), thickness: 4.5 * IN, height: 34.5 * IN }, { id: 2, a: P(50, 0), b: P(50, 60), thickness: 0, height: 34.5 * IN }];
    const p = planPicture(r, 276, 360, fmt)!;
    expect(p.lines.filter((l) => l.style === "half")).toHaveLength(1);
    expect(p.lines.filter((l) => l.style === "invisible")).toHaveLength(1);
    expect(p.texts.map((t) => t.text)).toEqual(expect.arrayContaining(["H1: 90", "H2: 60"]));
  });
  it("breaks a wall across its door and draws a window thin", () => {
    const r = L();
    r.openings = [{ id: 1, wall: 0, from: 20 * IN, to: 50 * IN, kind: "door", sill: 0, head: 80 * IN }, { id: 2, wall: 0, from: 100 * IN, to: 120 * IN, kind: "window", sill: 42 * IN, head: 78 * IN }];
    const p = planPicture(r, 276, 360, fmt)!;
    // Wall 1 is two pieces, 0 to 20 and 50 to 144 in: the door's 30 in clear.
    const w1 = p.lines.filter((l) => l.style === "wall" && Math.abs(l.a[1] - (40 + 132 * S)) < 1e-6 && Math.abs(l.b[1] - (40 + 132 * S)) < 1e-6);
    expect(w1).toHaveLength(2);
    near(w1[0].b[0], 40 + 20 * S);
    near(w1[1].a[0], 40 + 50 * S);
    expect(p.lines.filter((l) => l.style === "window")).toHaveLength(1);
  });
  it("shows a red gap where the walls do not close, and lettered runs", () => {
    const r = L();
    r.walls.closed = false;
    r.walls.pts[5] = P(0, 100);
    r.runs = [{ id: "A", wall: 0, from: 0, to: 144 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 }];
    const p = planPicture(r, 276, 360, fmt)!;
    expect(p.lines.filter((l) => l.style === "gap")).toHaveLength(1);
    expect(p.fills).toHaveLength(1);
    expect(p.texts.some((t) => t.text === "A 144")).toBe(true);
  });
  it("fits a tall narrow room in the height given", () => {
    const r = emptyRoom(false);
    r.walls.pts = [P(0, 0), P(40, 0), P(40, 400), P(0, 400)];
    r.walls.closed = true;
    const p = planPicture(r, 276, 360, fmt)!;
    expect(p.height).toBeLessThanOrEqual(360);
  });
});
