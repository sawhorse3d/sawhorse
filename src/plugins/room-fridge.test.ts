import { describe, expect, it } from "vitest";
import { addAppliance } from "../../plugins/room-layout/appliances.js";
import { emptyRoom, readRoom, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";
import { fridgeParts } from "../../plugins/room-layout/fridge.js";
import { FRIDGE_STYLES } from "../../plugins/room-layout/appliancekinds.js";
import { roomItems, type Item } from "../../plugins/room-layout/items.js";

// A fridge drawn like one: on a tall run 87 in long on wall 0, its box 36 in wide starting 26 in from the run's left end.

const IN = 0.0254;

function wall(len: number): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [len * IN, 0], [len * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  r.walls.height = 96 * IN;
  return r;
}

function fridgeRoom(style?: string): { room: Room; cabs: Cab[] } {
  const room = wall(87);
  const A: Run = { id: "A", wall: 0, from: 0, to: 87 * IN, kind: "tall", depth: 24 * IN, height: 94.5 * IN, bottom: 0 };
  room.runs = [A];
  const added = addAppliance(room, [], "refrigerator", "A", { at: 26 * IN });
  if (!("room" in added)) throw new Error(added.error);
  const out = style ? { ...added.room, appliances: added.room.appliances!.map((a) => ({ ...a, style: style as never })) } : added.room;
  return { room: out, cabs: [] };
}

const isFridge = (i: Item) => i.name.startsWith("Refrigerator");
const doorsOf = (items: Item[]) => items.filter((i) => i.mat === "appliance_door").length;

describe("a refrigerator in the room", () => {
  it("draws as parts on the appliances tag, and the rest of the room is the same as with no fridge", () => {
    const { room, cabs } = fridgeRoom();
    const without = { ...room, appliances: [] };
    const all = roomItems(room, cabs);
    const fridge = all.filter(isFridge);
    expect(fridge.length).toBeGreaterThan(1);
    for (const f of fridge) expect(f.tag).toBe("appliances");
    // The cut list (the cabinets' parts, the walls, runs and tops) is exactly what it is with no fridge.
    const rest = (items: Item[]) => JSON.stringify(items.filter((i) => !isFridge(i)));
    expect(rest(all)).toBe(rest(roomItems(without, cabs)));
  });

  it("keeps the solid count small in every style", () => {
    for (const style of [undefined, ...FRIDGE_STYLES]) {
      const { room, cabs } = fridgeRoom(style);
      expect(roomItems(room, cabs).filter(isFridge).length).toBeLessThanOrEqual(12);
    }
  });

  it("splits the doors for its style: French door has two doors and a freezer drawer", () => {
    const count = (style?: string) => doorsOf(roomItems(fridgeRoom(style).room, []).filter(isFridge));
    expect(count()).toBe(3);
    expect(count("french")).toBe(3);
    expect(count("side")).toBe(2);
    expect(count("top")).toBe(2);
    expect(count("bottom")).toBe(2);
    expect(count("single")).toBe(1);
  });

  it("puts a toe grille at the bottom, and a fridge with no style draws as a French door", () => {
    const { room, cabs } = fridgeRoom();
    const parts = roomItems(room, cabs).filter(isFridge);
    const grille = parts.find((i) => i.name.endsWith("toe grille"));
    expect(grille).toBeDefined();
    expect(Math.min(...grille!.positions.map((p) => p[2]))).toBeGreaterThan(0);
    expect(Math.min(...grille!.positions.map((p) => p[2]))).toBeLessThan(0.1);
    const unstyled = JSON.stringify(roomItems(room, cabs).filter(isFridge));
    expect(unstyled).toBe(JSON.stringify(roomItems(fridgeRoom("french").room, cabs).filter(isFridge)));
  });

  it("reads a saved style and drops an unknown one, and a fridge saved with no style keeps no style key", () => {
    const { room } = fridgeRoom();
    const plain = JSON.parse(JSON.stringify(room));
    expect(readRoom(plain)!.appliances![0]).not.toHaveProperty("style");
    const styled = JSON.parse(JSON.stringify(room));
    styled.appliances[0].style = "side";
    expect(readRoom(styled)!.appliances![0].style).toBe("side");
    const bad = JSON.parse(JSON.stringify(room));
    bad.appliances[0].style = "hovercraft";
    expect(readRoom(bad)!.appliances![0]).not.toHaveProperty("style");
  });

  it("returns no parts when its run is gone", () => {
    const { room } = fridgeRoom();
    const gone = { ...room, runs: [] };
    expect(fridgeParts(gone, room.appliances![0])).toBeNull();
  });
});
