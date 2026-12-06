import { describe, expect, it } from "vitest";
import { closure } from "../../plugins/room-layout/closure.js";
import { roomItems } from "../../plugins/room-layout/items.js";
import { paintRoom, type PaintKind, type Stroke } from "../../plugins/room-layout/paint.js";
import { at, emptyRoom, readRoom, seg, segs, wallCount, type Room, type V2 } from "../../plugins/room-layout/room.js";
import { addWalls } from "../../plugins/room-layout/walledit.js";

const IN = 0.0254;
const sizes = { door: { sill: 0, head: 80 * IN }, window: { sill: 42 * IN, head: 78 * IN }, walkway: { sill: 0, head: 80 * IN } };
const o = { closed: false, half: { thickness: 4.5 * IN, height: 34.5 * IN }, sizes };
/** A painted line through these corners (inches), each stretch its kind. */
function line(start: V2, ...legs: [PaintKind, V2][]): Stroke[] {
  const out: Stroke[] = [];
  let a: V2 = [start[0] * IN, start[1] * IN];
  for (const [kind, p] of legs) {
    const b: V2 = [p[0] * IN, p[1] * IN];
    out.push({ kind, a, b });
    a = b;
  }
  return out;
}
const ok = (x: ReturnType<typeof paintRoom>) => {
  if ("error" in x) throw new Error(x.error);
  return x;
};
const inches = (r: Room) => segs(r.walls).map((g) => +(g.len / IN).toFixed(6));
const key = (p: V2) => p.map((v) => (v / IN).toFixed(4)).join(",");

describe("the wall painter", () => {
  it("a wall, a door in line with it, a wall: one wall with the door in it", () => {
    const x = ok(paintRoom(emptyRoom(false), line([0, 0], ["wall", [30, 0]], ["door", [66, 0]], ["wall", [120, 0]]), o));
    expect(inches(x.room)).toEqual([120]);
    expect(x.room.openings).toEqual([{ id: 1, wall: 0, from: 30 * IN, to: 66 * IN, kind: "door", sill: 0, head: 80 * IN }]);
    // It builds, and reads back from the document as it was.
    expect(roomItems({ ...x.room, sketch: true }).length).toBeGreaterThan(0);
    expect(readRoom(JSON.parse(JSON.stringify(x.room)))).toEqual(x.room);
  });

  it("a closed room with a window in wall 2: four walls, closed", () => {
    const x = ok(paintRoom(emptyRoom(false), line([0, 0], ["wall", [144, 0]], ["wall", [144, 30]], ["window", [144, 66]], ["wall", [144, 120]], ["wall", [0, 120]], ["wall", [0, 0]]), { ...o, closed: true }));
    expect(x.room.walls.closed).toBe(true);
    expect(inches(x.room)).toEqual([144, 120, 144, 120]);
    expect(x.room.openings).toEqual([{ id: 1, wall: 1, from: 30 * IN, to: 66 * IN, kind: "window", sill: 42 * IN, head: 78 * IN }]);
  });

  it("the kitchen-demo sketch painted in one go: square, two pieces of wall, three invisible walls, a walkway left open", () => {
    // Up the left side, along the top with an invisible stretch, down the right, back along the bottom: invisible,
    // a walkway, invisible. Corners in inches from the demo's, on the 1/2 in step.
    const strokes = line([0, 138], ["wall", [0, 0]], ["wall", [26, 0]], ["line", [57, 0]], ["wall", [128, 0]], ["wall", [128, 138]], ["line", [57.5, 138]], ["walkway", [26, 138]], ["line", [0, 138]]);
    const x = ok(paintRoom(emptyRoom(false), strokes, { ...o, closed: true }));
    expect(wallCount(x.room.walls)).toBe(4);
    expect(x.room.walls.more).toHaveLength(1);
    expect(x.room.halves.map((h) => [key(h.a), key(h.b), h.thickness])).toEqual([
      ["26.0000,0.0000", "57.0000,0.0000", 0],
      ["128.0000,138.0000", "57.5000,138.0000", 0],
      ["26.0000,138.0000", "0.0000,138.0000", 0],
    ]);
    expect(x.room.openings).toEqual([]);
    // Every wall square to the floor's axes.
    for (const g of segs(x.room.walls)) expect(Math.min(Math.abs(g.dir[0]), Math.abs(g.dir[1]))).toBe(0);
  });

  it("a walkway round a corner between two walls is a wall that is all walkway, so the walls still join", () => {
    const x = ok(paintRoom(emptyRoom(false), line([0, 0], ["wall", [100, 0]], ["walkway", [100, 36]], ["wall", [0, 36]], ["wall", [0, 0]]), { ...o, closed: true }));
    expect(x.room.walls.closed).toBe(true);
    expect(closure({ ...x.room, sketch: true }).closed).toBe(true);
    expect(x.room.openings).toEqual([{ id: 1, wall: 1, from: 0, to: 36 * IN, kind: "walkway", sill: 0, head: 80 * IN }]);
  });

  it("a wall painted onto the start of a wall already there joins it, and its door stays where it was painted", () => {
    const before = addWalls(emptyRoom(false), [[0, 0], [4, 0]], false);
    const x = ok(paintRoom(before, line([0, 0], ["wall", [0, 20]], ["door", [0, 56]], ["wall", [0, 100]]), o));
    // One piece: the new wall was turned round to run into the old one's start.
    expect(x.room.walls.more).toBeUndefined();
    const d = x.room.openings[0];
    const g = seg(x.room.walls, d.wall);
    expect(new Set([key(at(g, d.from)), key(at(g, d.to))])).toEqual(new Set(["0.0000,20.0000", "0.0000,56.0000"]));
  });

  it("half walls and invisible walls in the line are half walls, at the panel's size", () => {
    const x = ok(paintRoom(emptyRoom(false), line([0, 0], ["half", [60, 0]], ["line", [60, 30]]), o));
    expect(wallCount(x.room.walls)).toBe(0);
    expect(x.halves).toEqual([1, 2]);
    expect(x.room.halves.map((h) => [h.thickness, h.height])).toEqual([[4.5 * IN, 34.5 * IN], [0, 34.5 * IN]]);
  });

  it("a window whose top is not above its sill is refused", () => {
    const bad = { ...sizes, window: { sill: 80 * IN, head: 78 * IN } };
    expect(paintRoom(emptyRoom(false), line([0, 0], ["window", [30, 0]]), { ...o, sizes: bad })).toEqual({ error: "Raise the window's top, or lower its sill." });
  });

  it("nothing painted changes nothing", () => {
    const before = addWalls(emptyRoom(false), [[0, 0], [4, 0], [4, 3]], false);
    expect(ok(paintRoom(before, [], o)).room).toEqual(before);
  });
});
