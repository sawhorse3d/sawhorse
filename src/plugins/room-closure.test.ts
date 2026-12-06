import { describe, expect, it } from "vitest";
import { emptyRoom, seg, type Room } from "../../plugins/room-layout/room.js";
import { closeGap, closure, disagree, setWallLength, sketchFindings } from "../../plugins/room-layout/closure.js";

// An L-shaped kitchen drawn from a tape, counter-clockwise from the corner: 12 ft along the bottom (wall 1), 4 ft
// up the right (2), 5 ft back left (3: x 144 to 84), 7 ft up (4), 7 ft back left to the corner (5: x 84 to 0), and
// 11 ft down (6) to the start. Inches in, metres inside.
const IN = 0.0254;
const P = (x: number, y: number): [number, number] => [x * IN, y * IN];
function lRoom(closed = true): Room {
  const r = emptyRoom(false);
  r.walls.pts = [P(0, 0), P(144, 0), P(144, 48), P(84, 48), P(84, 132), P(0, 132)];
  r.walls.closed = closed;
  return r;
}
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;

describe("closure", () => {
  it("a closed L closes, and its walls are what the tape said", () => {
    const r = lRoom();
    expect(closure(r)).toEqual({ closed: true, gap: 0, by: null });
    // 144, 48, 60, 84, 84, 132 inches: summing the vectors by hand gives zero.
    expect([0, 1, 2, 3, 4, 5].map((i) => inch(seg(r.walls, i).len))).toEqual([144, 48, 60, 84, 84, 132]);
  });

  it("an open chain says how far its last corner is from the first: 3 over and 4 up is 5 in", () => {
    const r = lRoom(false);
    r.walls.pts[5] = P(3, 4);
    expect(inch(closure(r).gap!)).toBeCloseTo(5, 6);
    expect(closure(r).closed).toBe(false);
  });

  it("a half or invisible wall from the last corner to the first closes it", () => {
    const r = lRoom(false);
    r.walls.pts = [P(0, 0), P(100, 0), P(100, 80), P(0, 80)];
    expect(closure(r).closed).toBe(false);
    r.halves = [{ id: 7, a: P(0, 80), b: P(0, 0), thickness: 0, height: 34.5 * IN }];
    expect(closure(r)).toMatchObject({ closed: true, by: 7 });
    r.halves[0] = { ...r.halves[0], b: P(0, 20) };
    expect(closure(r).closed).toBe(false);
  });

  it("one or two corners make no claim", () => {
    const r = emptyRoom(false);
    r.walls.pts = [P(0, 0), P(10, 0)];
    expect(closure(r)).toEqual({ closed: false, gap: null, by: null });
  });
});

describe("opposite walls of a rectangular room", () => {
  const rect = (w: number, h: number, w2 = w, h2 = h) => {
    const r = emptyRoom(false);
    r.walls.pts = [P(0, 0), P(w, 0), P(w2, h), P(0, h2)];
    r.walls.closed = true;
    return r;
  };
  it("agree on a true rectangle", () => expect(disagree(rect(144, 120))).toEqual([]));
  it("flag the two that differ: 144 against 143 1/2 in", () => {
    // Right-hand wall and left-hand wall 120 in and 120 in; top 143.5 against bottom 144: corners within 2 degrees of square.
    const d = disagree(rect(144, 120, 143.5, 120));
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ a: 1, b: 3 });
    expect(inch(d[0].la)).toBe(144);
    expect(inch(d[0].lb)).toBeCloseTo(143.5, 6);
  });
  it("say nothing when it is not a rectangle: an L, or a corner 10 degrees off", () => {
    expect(disagree(lRoom())).toEqual([]);
    expect(disagree(rect(144, 120, 144, 100))).toEqual([]); // the left wall is 20 in short: the top edge leans about 8 degrees
    // Top-right corner pushed so the right wall leans 10 degrees: not square.
    const lean = emptyRoom(false);
    lean.walls.pts = [P(0, 0), P(144, 0), P(144 + 120 * Math.tan((10 * Math.PI) / 180), 120), P(0, 120)];
    lean.walls.closed = true;
    expect(disagree(lean)).toEqual([]);
  });
});

describe("a typed length", () => {
  it("moves the wall's end and everything after it, so the other walls keep their lengths", () => {
    // Wall 3 (x 144 to 84 at y 48) shortened from 60 to 54 in ends at (90, 48); the points after it shift 6 in toward +x:
    // (90, 132) and (6, 132). Walls 4 and 5 stay 84; the closing wall is now hypot(6, 132) from (6, 132) to (0, 0).
    const n = setWallLength(lRoom(), 2, 54 * IN)!;
    expect([0, 1, 2, 3, 4].map((i) => inch(seg(n.walls, i).len))).toEqual([144, 48, 54, 84, 84]);
    expect(inch(seg(n.walls, 5).len)).toBeCloseTo(Math.hypot(6, 132), 6);
    expect(n.walls.closed).toBe(true);
  });
  it("on the closing wall of a closed room moves its start point, leaving every other point", () => {
    const r = lRoom();
    const n = setWallLength(r, 5, 140 * IN)!; // from (0, 132) down to (0, 0): now 140 long, so it starts at (0, 140)
    expect(n.walls.pts.slice(0, 5)).toEqual(r.walls.pts.slice(0, 5));
    expect(inch(n.walls.pts[5][1])).toBeCloseTo(140, 6);
    expect(inch(seg(n.walls, 5).len)).toBeCloseTo(140, 6);
  });
  it("is refused for a wall that is not there or a length of nothing", () => {
    expect(setWallLength(lRoom(), 9, 1)).toBeNull();
    expect(setWallLength(lRoom(), 0, 0)).toBeNull();
  });
});
describe("closing the last gap", () => {
  it("joins the last corner to the first", () => {
    const r = lRoom(false);
    const c = closeGap(r);
    expect("room" in c && c.room.walls.closed).toBe(true);
  });
  it("refuses when runs would end up on the other side of the walls", () => {
    // Drawn clockwise: open, the room is to the chain's left (outside); closed, it is inside, on the right.
    const r = emptyRoom(false);
    r.walls.pts = [P(0, 0), P(0, 100), P(100, 100), P(100, 0)];
    r.runs = [{ id: "A", wall: 0, from: 0, to: 50 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 }];
    expect(closeGap(r)).toEqual({ error: expect.stringContaining("other side") });
    r.runs = [];
    expect("room" in closeGap(r)).toBe(true);
  });
  it("needs three corners", () => {
    const r = emptyRoom(false);
    r.walls.pts = [P(0, 0), P(10, 0)];
    expect("error" in closeGap(r)).toBe(true);
  });
});

describe("what a sketch says", () => {
  const fmt = (m: number) => `${inch(m)} in`;
  it("says the walls close, or by how much they do not, with the fix", () => {
    expect(sketchFindings({ ...lRoom(), sketch: true }, fmt)).toEqual([{ tone: "info", text: "The walls close." }]);
    const open = lRoom(false);
    open.walls.pts[5] = P(3, 4);
    expect(sketchFindings({ ...open, sketch: true }, fmt)).toEqual([{ tone: "info", text: "The walls do not close: the last corner is 5 in from the first.", fix: { kind: "close" } }]);
  });
  it("flags opposite walls that disagree", () => {
    const r = emptyRoom(false);
    r.sketch = true;
    r.walls.pts = [P(0, 0), P(144, 0), P(143.5, 120), P(0, 120)];
    r.walls.closed = true;
    expect(sketchFindings(r, fmt).map((f) => f.text)).toEqual(["The walls close.", "Walls 1 and 3 are meant to be the same length: 144 in and 143.5 in. Change one with Pick."]);
  });
  it("says nothing for a raised room, or under two walls", () => {
    expect(sketchFindings(lRoom(), fmt)).toEqual([]);
    const one = emptyRoom(false);
    one.sketch = true;
    one.walls.pts = [P(0, 0), P(10, 0)];
    expect(sketchFindings(one, fmt)).toEqual([]);
  });
});
