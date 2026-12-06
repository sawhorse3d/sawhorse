import { describe, expect, it } from "vitest";
import { roomItems } from "../../plugins/room-layout/items.js";
import { at, emptyRoom, face, readRoom, seg, segs, wallCount, type Room, type Run, type V2 } from "../../plugins/room-layout/room.js";
import { addWalls, flipWalls, goesLine, removeRoomLine, removeWall, standingOn } from "../../plugins/room-layout/walledit.js";

const base = (id: string, wall: number | string, from: number, to: number): Run => ({ id, wall, from, to, kind: "base", depth: 0.6, height: 0.9, bottom: 0 });
/** Where a run's two ends are on the floor, in no order: what must not move when walls are renumbered. */
const ends = (room: Room, id: string) => {
  const r = room.runs.find((x) => x.id === id)!;
  const g = face(room, r.wall);
  const key = (p: V2) => p.map((v) => v.toFixed(4)).join(",");
  return { ends: [key(at(g, r.from)), key(at(g, r.to))].sort(), front: key(at(g, (r.from + r.to) / 2, r.depth)) };
};
const lengths = (r: Room) => segs(r.walls).map((g) => +g.len.toFixed(4));

describe("walls drawn one at a time", () => {
  it("a wall, then another elsewhere: both stay, with the half walls and runs", () => {
    let r: Room = addWalls(emptyRoom(false), [[0, 0], [4, 0]], false);
    r = { ...r, halves: [{ id: 1, a: [1, 2], b: [3, 2], thickness: 0, height: 0.9 }], runs: [base("A", 0, 1, 3), base("B", "h1a", 0, 2)] };
    const before = ends(r, "A");
    r = addWalls(r, [[0, 5], [4, 5]], false);
    expect(lengths(r)).toEqual([4, 4]);
    expect(r.runs).toHaveLength(2);
    expect(r.halves).toHaveLength(1);
    expect(ends(r, "A")).toEqual(before);
    // The new wall faces what is already drawn: its room side is down, toward the first.
    expect(seg(r.walls, 1).n[1]).toBeCloseTo(-1);
    // Both are built, and the room reads back from the document as it was.
    expect(new Set(roomItems(r).filter((i) => i.tag === "walls").map((i) => i.name))).toEqual(new Set(["Wall 1", "Wall 2", "Invisible wall H1"]));
    expect(readRoom(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it("four walls drawn apart, in any order and direction, join into one closed room", () => {
    const w: [V2, V2][] = [[[0, 0], [4, 0]], [[4, 3], [4, 0]], [[0, 3], [0, 0]], [[0, 3], [4, 3]]];
    for (const order of [[0, 1, 2, 3], [0, 3, 1, 2], [3, 2, 0, 1], [1, 2, 0, 3]]) {
      let r: Room = emptyRoom(false);
      for (const i of order) r = addWalls(r, w[i], false);
      expect(r.walls.more, `${order}`).toBeUndefined();
      expect(r.walls.closed).toBe(true);
      expect(lengths(r).sort()).toEqual([3, 3, 4, 4]);
      // Every wall faces the middle.
      for (const g of segs(r.walls)) expect((2 - g.a[0]) * g.n[0] + (1.5 - g.a[1]) * g.n[1]).toBeGreaterThan(0);
    }
  });

  it("what stands on a wall stays where it is when walls join, close, renumber or turn round", () => {
    let r: Room = addWalls(emptyRoom(false), [[0, 0], [4, 0]], false);
    r = addWalls(r, [[4, 3], [0, 3]], false);
    r = { ...r, runs: [base("A", 0, 0.5, 1.5), base("B", 1, 1, 3)], openings: [{ id: 1, wall: 1, from: 0.1, to: 0.9, kind: "door", sill: 0, head: 2 }] };
    const was = [ends(r, "A"), ends(r, "B")];
    for (const next of [[[0, 3], [0, 0]], [[4, 3], [4, 0]]] as [V2, V2][]) {
      r = addWalls(r, next, false);
      expect([ends(r, "A"), ends(r, "B")]).toEqual(was);
      expect(r.openings).toHaveLength(1);
    }
    expect(r.walls.closed).toBe(true);
    expect(wallCount(r.walls)).toBe(4);
    // One wall out: the room opens there, and the rest stays.
    const b = r.runs.find((x) => x.id === "B")!.wall as number;
    const a = r.runs.find((x) => x.id === "A")!;
    const open = removeWall(r, b);
    expect(wallCount(open.walls)).toBe(3);
    expect(open.runs.map((x) => x.id)).toEqual([a.id]);
    expect(open.openings).toEqual([]);
    expect(ends(open, "A")).toEqual(was[0]);
  });

  it("the middle wall out of three leaves two pieces; turning one round keeps the other's run", () => {
    let r: Room = addWalls(emptyRoom(false), [[0, 0], [4, 0], [4, 3], [0, 3]], false);
    r = { ...r, runs: [base("A", 0, 1, 2), base("B", 2, 1, 2)] };
    const was = [ends(r, "A"), ends(r, "B")];
    r = removeWall(r, 1);
    expect([ends(r, "A"), ends(r, "B")]).toEqual(was);
    expect(r.walls.more).toHaveLength(1);
    const f = flipWalls(r, 1);
    expect(f.runs.map((x) => x.id)).toEqual(["A"]);
    expect(seg(f.walls, 1).n[1]).toBeCloseTo(-seg(r.walls, 1).n[1]);
    expect(removeWall(removeWall(r, 1), 0).walls.pts).toEqual([]);
  });

  it("a room drawn in one go is stored exactly as before", () => {
    const r = addWalls(emptyRoom(false), [[0, 0], [4, 0], [4, 3], [0, 3]], true);
    const e = emptyRoom(false);
    expect(JSON.stringify(r)).toBe(JSON.stringify({ ...e, walls: { ...e.walls, pts: [[0, 0], [4, 0], [4, 3], [0, 3]], closed: true } }));
  });
});

describe("what a destructive click removes is said first", () => {
  const door = (id: number, wall: number, kind: "door" | "window" | "walkway" = "door") => ({ id, wall, from: 0.5, to: 1.4, kind, sill: 0, head: 2 });
  /** Two pieces: walls 1-2 (an L), and wall 3 alone; a run on a half wall stands on neither. */
  const two = (): Room => {
    let r: Room = addWalls(emptyRoom(false), [[0, 0], [4, 0], [4, 3]], false);
    r = addWalls(r, [[0, 5], [4, 5]], false);
    return { ...r, halves: [{ id: 1, a: [1, 2], b: [3, 2], thickness: 0, height: 0.9 }], runs: [base("A", 0, 1, 3), base("B", 1, 0, 2), base("C", 2, 0, 2), base("H", "h1a", 0, 2)], openings: [door(1, 1, "window"), door(2, 2)] };
  };

  it("turning a piece round takes everything on its walls; one wall alone takes only its own", () => {
    const r = two();
    const flip = standingOn(r, 0);
    expect(flip.runs.map((x) => x.id)).toEqual(["A", "B"]);
    expect(flip.openings.map((o) => o.id)).toEqual([1]);
    const one = standingOn(r, 1, true);
    expect(one.runs.map((x) => x.id)).toEqual(["B"]);
    expect(one.openings.map((o) => o.id)).toEqual([1]);
    // What the line names is what flipWalls and removeWall take away.
    expect(flipWalls(r, 0).runs.map((x) => x.id)).toEqual(["C", "H"]);
    expect(removeWall(r, 1).runs.map((x) => x.id).sort()).toEqual(["A", "C", "H"]);
  });

  it("the confirm's line names each run and opening, and is empty when nothing stands there", () => {
    const r = two();
    expect(goesLine(r, 0)).toBe("Run A, run B and the window on wall 2 go too. Undo brings them back. Cabinets stay.");
    expect(goesLine(r, 1, true)).toBe("Run B and the window on wall 2 go too. Undo brings them back. Cabinets stay.");
    expect(goesLine({ ...r, openings: [] }, 1, true)).toBe("Run B goes too. Undo brings it back. Cabinets stay.");
    expect(goesLine(r, 2)).toBe("Run C and the door on wall 3 go too. Undo brings them back. Cabinets stay.");
    expect(goesLine({ ...r, runs: [], openings: [] }, 0)).toBe("");
    expect(goesLine({ ...r, runs: [base("H", "h1a", 0, 2)], openings: [] }, 0, true)).toBe("");
  });

  it("removing the room names its appliances", () => {
    const r = two();
    expect(removeRoomLine(r)).toBe("Walls, half walls, runs, doors and windows go. Undo brings them back. Cabinets stay.");
    const fridge = { id: 1, kind: "refrigerator" as const, name: "Refrigerator", run: "A", at: 0, width: 0.9, height: 1.8, depth: 0.7, bottom: 0, clear: { left: 0, right: 0, above: 0 }, counter: "stop" as const, opens: "front" as const };
    expect(removeRoomLine({ ...r, appliances: [fridge] })).toBe("Walls, half walls, runs, doors and windows, and Refrigerator, go. Undo brings them back. Cabinets stay.");
    expect(removeRoomLine({ ...r, appliances: [fridge, { ...fridge, id: 2, kind: "range", name: "Range" }] })).toBe("Walls, half walls, runs, doors and windows, and Refrigerator and Range, go. Undo brings them back. Cabinets stay.");
  });
});
