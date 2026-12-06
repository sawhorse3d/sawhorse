import { describe, expect, it } from "vitest";
import { nothingNear, spanStatus, topSetLine } from "../../plugins/room-layout/words.js";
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
    expect(spanStatus({ ...base, walls: false })).toContain("Sketch a wall first");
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
