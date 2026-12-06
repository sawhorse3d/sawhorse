import { describe, expect, it } from "vitest";
import { afterRun, NO_WALL_TO_PLACE, noRoomLine, nothingNear, onlyLeftLine, overlapLine, placeLabel, placeMore, placeNo, roomStatus, spanStatus, topSetLine, uppersMadeLine } from "../../plugins/room-layout/words.js";
import { emptyRoom } from "../../plugins/room-layout/room.js";
import { paintRoom, type Stroke } from "../../plugins/room-layout/paint.js";

const IN = 0.0254;
const p = (x: number, y: number): [number, number] => [x * IN, y * IN];

describe("the Run and Opening tools' status", () => {
  const base = { walls: true, first: false, kindName: "base run", reach: "12 in" };
  it("asks for the first click, then the second, naming how to type a length", () => {
    expect(spanStatus(base)).toBe("Click on a wall where the base run starts.");
    expect(spanStatus({ ...base, first: true })).toBe("Click where the base run ends, or Tab, type its length, Enter. Esc starts over.");
  });
  it("says what to do when the click was nowhere near a wall, in the document's unit", () => {
    expect(spanStatus({ ...base, missed: true })).toBe("Nothing near: click within 12 in of a wall.");
    expect(spanStatus({ ...base, first: true, missed: true, reach: "300 mm" })).toBe("Nothing near: click within 300 mm of a wall.");
    expect(nothingNear("12 in")).toBe("Nothing near: click within 12 in of a wall.");
  });
  it("names uppers in the plural, as the person reads them", () => {
    expect(spanStatus({ ...base, kindName: "uppers", plural: true })).toBe("Click on a wall where the uppers start.");
    expect(spanStatus({ ...base, kindName: "uppers", plural: true, first: true })).toBe("Click where the uppers end, or Tab, type its length, Enter. Esc starts over.");
  });
  it("sends a person with no wall to draw one", () => {
    expect(spanStatus({ ...base, walls: false })).toBe("Click Wall in the Room panel first.");
  });
});

describe("a door or window top higher than the wall", () => {
  it("says the top was set to the wall's height", () => {
    expect(topSetLine("96 in")).toBe("Top set to the wall's 96 in.");
  });
  const line = (kind: "door" | "wall"): Stroke[] => [
    { kind: "wall", a: p(0, 0), b: p(60, 0) },
    { kind, a: p(60, 0), b: p(96, 0) },
    { kind: "wall", a: p(96, 0), b: p(144, 0) },
  ];
  const room = { ...emptyRoom(false) };
  const o = (head: number) => ({ closed: false, half: { thickness: 4 * IN, height: 36 * IN }, sizes: { door: { sill: 0, head: head * IN }, window: { sill: 36 * IN, head: head * IN }, walkway: { sill: 0, head: 80 * IN } } });
  it("paintRoom reports the wall's height when it cut a top down", () => {
    const x = paintRoom(room, line("door"), o(120));
    if ("error" in x) throw new Error(x.error);
    expect(x.clamped).toBe(x.room.walls.height);
    expect(x.room.openings[0].head).toBe(x.room.walls.height);
  });
  it("and reports nothing when the top fits", () => {
    const x = paintRoom(room, line("door"), o(80));
    if ("error" in x) throw new Error(x.error);
    expect(x.clamped).toBeNull();
    expect(x.room.openings[0].head).toBe(80 * IN);
  });
});

describe("refusals say what to do next", () => {
  it("the panel's first line says what to click, or that all is well", () => {
    expect(roomStatus({ planned: false, errors: 0, placed: 0, runs: 0 })).toBe("Click Wall, then click the room's inside corners.");
    expect(roomStatus({ planned: true, errors: 2, placed: 3, runs: 2 })).toBe("2 problems to fix before cutting.");
    expect(roomStatus({ planned: true, errors: 0, placed: 3, runs: 2 })).toBe("No problems. 3 cabinets on 2 runs.");
    expect(roomStatus({ planned: true, errors: 0, placed: 1, runs: 1 })).toBe("No problems. 1 cabinet on 1 run.");
    expect(roomStatus({ planned: true, errors: 0, placed: 0, runs: 1 })).toBe("No cabinets placed yet.");
    // A warning under the line: it does not say all is well.
    expect(roomStatus({ planned: true, errors: 0, warnings: 1, placed: 3, runs: 2 })).toBe("1 thing to check. 3 cabinets on 2 runs.");
    expect(roomStatus({ planned: true, errors: 0, warnings: 2, placed: 1, runs: 1 })).toBe("2 things to check. 1 cabinet on 1 run.");
    expect(roomStatus({ planned: true, errors: 1, warnings: 2, placed: 1, runs: 1 })).toBe("1 problem to fix before cutting.");
    expect(roomStatus({ planned: true, errors: 0, warnings: 0, placed: 1, runs: 1 })).toBe("No problems. 1 cabinet on 1 run.");
  });
  it("an opening over another names it, and a typed length past the wall says it stops", () => {
    expect(overlapLine("door", "1")).toBe("That overlaps the door on wall 1: start past it, or make it narrower.");
    expect(onlyLeftLine("30 in", "1", "run")).toBe("Only 30 in of wall 1 is left: the run stops at the wall's end.");
    expect(onlyLeftLine("30 in", "1", "window")).toBe("Only 30 in of wall 1 is left: the window stops at the wall's end.");
  });
  it("a cabinet that would stick out of its run is told to move along it", () => {
    expect(placeNo("Base 3", "past run A's end")).toBe("Base 3 would stick past run A's end: move it along the run.");
    expect(placeNo("Base 3", "in Pantry 17")).toBe("Base 3 would be in Pantry 17: move it along the run.");
  });
  it("no run with room says to narrow the cabinet or add a run", () => {
    expect(noRoomLine("36 in", "Base 3")).toBe("No run has 36 in free for Base 3: make it narrower, or add a run that long.");
  });
});

describe("the Room panel's place lines", () => {
  it("names the button for a cabinet on no run by its bare name", () => {
    expect(placeLabel("Pantry 30")).toBe("Place Pantry 30");
  });
  it("says to draw a wall first when there is none", () => {
    expect(NO_WALL_TO_PLACE).toBe("Draw a wall first: a cabinet is placed against one.");
  });
  it("counts the cabinets past the three buttons", () => {
    expect(placeMore(2)).toBe("2 more in Cabinets, below.");
  });
  it("says to fill the run from the top of the panel, or leave it empty; for several runs, to pick one", () => {
    expect(afterRun()).toBe("Fill it from the top of the Room panel, or leave it empty.");
    expect(afterRun(true)).toBe("Pick one in Runs to fill it from the top of this panel.");
  });
  it("says what Add uppers made: each run and its length, the sizes they were given, then what to do next", () => {
    const sizes = { depth: "12 in", height: "30 in", bottom: "54 in" };
    expect(uppersMadeLine([{ id: "D", length: "10 in" }], sizes)).toBe("Uppers D 10 in: 12 in deep, 30 in high, bottoms 54 in above the floor. Fill it from the top of the Room panel, or leave it empty.");
    expect(uppersMadeLine([{ id: "C", length: "36 in" }, { id: "D", length: "42 in" }], sizes)).toBe("Uppers C 36 in, D 42 in: 12 in deep, 30 in high, bottoms 54 in above the floor. Pick one in Runs to fill it from the top of this panel.");
  });
});
