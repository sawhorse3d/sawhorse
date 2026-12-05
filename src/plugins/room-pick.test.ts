// The Pick tool's pure helpers: which wall the cursor is on, what it is called, the status line, and the length change
// the panel and the tool share (lengthChange). The L-shaped kitchen is the one room-closure.test.ts draws.
import { describe, expect, it } from "vitest";
import { emptyRoom, seg, type Room } from "../../plugins/room-layout/room.js";
import { lengthChange } from "../../plugins/room-layout/closure.js";
import { facesOf, lengthOf, nameOf, pickFrom, pickOf, pickStatus, wallUnder } from "../../plugins/room-layout/pick.js";

const IN = 0.0254;
const P = (x: number, y: number): [number, number] => [x * IN, y * IN];
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;
const fmt = (m: number) => `${inch(m)} in`;

// 12 ft along the bottom (wall 1), 4 ft up (2), 5 ft back (3), 7 ft up (4), 7 ft back (5), 11 ft down (6).
function lRoom(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [P(0, 0), P(144, 0), P(144, 48), P(84, 48), P(84, 132), P(0, 132)];
  r.walls.closed = true;
  return r;
}
/** A half wall of 60 in on the room's floor, 12 in in from the front wall, and an invisible one (no thickness). */
function withHalves(r: Room): Room {
  return {
    ...r,
    halves: [
      { id: 1, a: P(20, 60), b: P(80, 60), thickness: 4.5 * IN, height: 34.5 * IN },
      { id: 2, a: P(100, 90), b: P(120, 90), thickness: 0, height: 34.5 * IN },
    ],
  };
}

describe("the wall under the cursor", () => {
  it("is a room wall's index: the cursor just inside the second wall, halfway along it", () => {
    const r = lRoom();
    expect(wallUnder(r, P(140, 24), 12 * IN)).toBe(1);
    expect(wallUnder(r, P(72, 2), 12 * IN)).toBe(0);
  });

  it("is a half wall's face, which picks the half wall by its id", () => {
    const r = withHalves(lRoom());
    const key = wallUnder(r, P(50, 61), 12 * IN);
    expect(typeof key).toBe("string");
    expect(pickOf(r, key!)).toEqual({ half: 1 });
  });

  it("is an invisible wall too (the face it is drawn on is the one under the cursor)", () => {
    const r = withHalves(lRoom());
    const key = wallUnder(r, P(110, 91), 12 * IN);
    expect(pickOf(r, key!)).toEqual({ half: 2 });
  });

  it("is nothing when no wall is within reach", () => {
    expect(wallUnder(lRoom(), P(72, 66), 4 * IN)).toBeNull();
  });
});

describe("what a pick is", () => {
  it("names a room wall as the panel does, and a half wall or invisible wall by its id", () => {
    const r = withHalves(lRoom());
    expect(nameOf(r, { wall: 1 })).toBe("Wall 2");
    expect(nameOf(r, { half: 1 })).toBe("Half wall H1");
    expect(nameOf(r, { half: 2 })).toBe("Invisible wall H2");
  });

  it("has the length of the wall, and a half wall's two faces are both drawn", () => {
    const r = withHalves(lRoom());
    expect(inch(lengthOf(r, { wall: 1 })!)).toBeCloseTo(48, 6);
    expect(inch(lengthOf(r, { half: 1 })!)).toBeCloseTo(60, 6);
    expect(facesOf(r, { half: 1 })).toHaveLength(2);
    expect(facesOf(r, { wall: 1 })).toHaveLength(1);
  });

  it("is gone, with no length, once its wall is not in the room", () => {
    const r = withHalves(lRoom());
    expect(lengthOf(r, { wall: 9 })).toBeNull();
    expect(lengthOf(r, { half: 9 })).toBeNull();
  });

  it("is what the panel's selects hold, and nothing when they hold a wall that is gone", () => {
    const r = withHalves(lRoom());
    expect(pickFrom(r, "1", "")).toEqual({ wall: 1 });
    expect(pickFrom(r, "", "2")).toEqual({ half: 2 });
    expect(pickFrom(r, "", "")).toBeNull();
    expect(pickFrom(r, "9", "")).toBeNull();
    expect(pickFrom(r, "", "9")).toBeNull();
  });
});

describe("the status line", () => {
  it("says what is picked, what is under the cursor, or what to do, each under 70 characters", () => {
    const r = withHalves(lRoom());
    const lines = [
      pickStatus(r, { wall: 1 }, null),
      pickStatus(r, { half: 2 }, 0),
      pickStatus(r, null, 0),
      pickStatus(r, null, "h1a"),
      pickStatus(r, null, null),
    ];
    expect(lines[0]).toBe("Wall 2 picked: type its new length, Enter. Esc clears.");
    expect(lines[1]).toBe("Invisible wall H2 picked: type its new length, Enter. Esc clears.");
    expect(lines[2]).toBe("Wall 1: click to pick it, then type its length.");
    expect(lines[3]).toBe("Half wall H1: click to pick it, then type its length.");
    expect(lines[4]).toBe("Click a wall, half wall or invisible wall to pick it.");
    for (const l of lines) expect(l.length).toBeLessThan(70);
  });
});

describe("a typed length, through the one change the panel uses", () => {
  it("moves a room wall's end and the corners after it, as the Length field does", () => {
    const r = lRoom();
    // Wall 2 is the 48 in one up the right: 60 in, its end moves up 12 in.
    const x = lengthChange(r, { wall: 1 }, 60 * IN, fmt);
    if (!("room" in x)) throw new Error("refused");
    expect(x.title).toBe("Wall 2 60 in long");
    expect(inch(seg(x.room.walls, 1).len)).toBeCloseTo(60, 6);
    // The walls after it keep their lengths (60, 84, 84), except the closing one, the last, which takes the 12 in.
    expect([2, 3, 4, 5].map((i) => inch(seg(x.room.walls, i).len))).toEqual([60, 84, 84, 144]);
  });

  it("changes a half wall's length from its start, keeping its direction and its height", () => {
    const r = withHalves(lRoom());
    const x = lengthChange(r, { half: 1 }, 30 * IN, fmt);
    if (!("room" in x)) throw new Error("refused");
    expect(x.title).toBe("Change half wall H1");
    const h = x.room.halves[0];
    expect(inch(Math.hypot(h.b[0] - h.a[0], h.b[1] - h.a[1]))).toBeCloseTo(30, 6);
    expect(h.a).toEqual(r.halves[0].a);
    expect(h.height).toBe(r.halves[0].height);
    expect(h.b[1]).toBeCloseTo(r.halves[0].b[1], 9);
  });

  it("refuses a half wall shorter than the runs on it, with the reason in one line", () => {
    const r = withHalves(lRoom());
    r.runs = [{ id: "A", wall: "h1a", from: 0, to: 50 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 }];
    const x = lengthChange(r, { half: 1 }, 30 * IN, fmt);
    expect(x).toEqual({ error: "H1's runs reach 50 in along it: shorten them first." });
    expect("room" in lengthChange(r, { half: 1 }, 60 * IN, fmt)).toBe(true);
  });

  it("refuses a pick that is gone, with a line", () => {
    expect(lengthChange(withHalves(lRoom()), { half: 9 }, 10 * IN, fmt)).toEqual({ error: "That half wall is gone." });
  });
});
