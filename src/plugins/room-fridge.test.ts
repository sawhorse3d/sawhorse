import { describe, expect, it } from "vitest";
import { addAppliance, applianceChange, applianceSection, applianceState, overSpace } from "../../plugins/room-layout/appliances.js";
import { emptyRoom, frameOnRun, readHeights, readRoom, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";
import { fridgeParts, lookDiff, lookFor } from "../../plugins/room-layout/fridge.js";
import { FRIDGE_START, FRIDGE_STYLES } from "../../plugins/room-layout/appliancekinds.js";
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

describe("the fridge's style in the panel", () => {
  it("offers the style for a refrigerator and changes its doors, as one step", () => {
    const { room, cabs } = fridgeRoom();
    applianceState.edit = room.appliances![0].id;
    const controls = applianceSection(room, true);
    const style = controls.find((c: { id: string }) => c.id === "appStyle");
    expect(style.value).toBe("french");
    expect(style.options.map((o: { value: string }) => o.value)).toEqual([...FRIDGE_STYLES]);
    const x = applianceChange(room, cabs, "appStyle", "single", null);
    expect(x.room!.appliances![0].style).toBe("single");
    expect(x.title).toBe("Style · Refrigerator");
    applianceState.edit = 0;
  });

  it("says the door swings and the countertop continues, in plain words, and keeps its sources off the screen", () => {
    const { room } = fridgeRoom();
    applianceState.edit = room.appliances![0].id;
    const controls = applianceSection(room, true);
    const label = (id: string) => controls.find((c: { id: string }) => c.id === id);
    expect(label("appOpens").label).toBe("Door swings");
    expect(label("appOpens").options.map((o: { label: string }) => o.label)).toEqual(["into the room", "to the left", "to the right"]);
    expect(label("appCounter").options.map((o: { label: string }) => o.label)).toEqual(["stops at it", "continues over it"]);
    const note = label("appFNote");
    expect(note.text).toBe("Starting values. Type your model's sizes.");
    expect(JSON.stringify(note)).not.toContain("docs/research");
    applianceState.edit = 0;
  });

  it("does not offer a style for another kind of appliance", () => {
    const { room } = fridgeRoom();
    const range = { ...room, appliances: [{ ...room.appliances![0], id: 7, kind: "dishwasher" as const, name: "Dishwasher" }] };
    applianceState.edit = 7;
    expect(applianceSection(range, true).some((c: { id: string }) => c.id === "appStyle")).toBe(false);
    applianceState.edit = 0;
  });
});

describe("a refrigerator between two pantries", () => {
  // The owner's run: a 25 in pantry at the left end, a 25 in pantry from `p2` in, 24 in deep, on a 87 in tall run.
  function pantries(p2: number) {
    const room = wall(87);
    const A: Run = { id: "A", wall: 0, from: 0, to: 87 * IN, kind: "tall", depth: 24 * IN, height: 94.5 * IN, bottom: 0 };
    room.runs = [A];
    const cab = (id: number, name: string, t: number): Cab => {
      const box = { min: [0, 0, 0] as [number, number, number], max: [25 * IN, 23 * IN, 94.5 * IN] as [number, number, number] };
      return { id, name, ...box, world: frameOnRun(room, A, box, t * IN, 0) };
    };
    return { room, cabs: [cab(1, "Pantry 1", 0), cab(2, "Pantry 2", p2)] };
  }

  it("puts the fridge in a gap that fits it with its sides, and the panel says the gap fits", () => {
    const { room, cabs } = pantries(62); // a 37 in gap: 36 in fridge and 1/2 in either side
    const x = addAppliance(room, cabs, "refrigerator", "A");
    expect("room" in x).toBe(true);
    applianceState.kind = "refrigerator";
    applianceState.run = "A";
    const note = applianceSection(room, true, cabs).find((c: { id: string }) => c.id === "appGap");
    expect(note.text).toBe("Gap 37 in: fits a refrigerator (37 in with its sides).");
    expect(note.tone).toBe("info");
    applianceState.run = "";
  });

  it("the note does not count the fridge being changed as in its own way", () => {
    const { room, cabs } = pantries(62);
    const x = addAppliance(room, cabs, "refrigerator", "A");
    const placed = "room" in x ? x.room : room;
    applianceState.kind = "refrigerator";
    applianceState.run = "A";
    applianceState.edit = placed.appliances![0].id;
    const note = applianceSection(placed, true, cabs).find((c: { id: string }) => c.id === "appGap");
    expect(note.text).toBe("Gap 37 in: fits a refrigerator (37 in with its sides).");
    applianceState.run = "";
    applianceState.edit = 0;
  });

  it("refuses a gap that is too narrow in one line, with what to change", () => {
    const { room, cabs } = pantries(60); // a 35 in gap
    const x = addAppliance(room, cabs, "refrigerator", "A");
    expect("error" in x && x.error).toBe("Run A has a 35 in gap; a refrigerator with its sides needs 37 in: move a cabinet, or add it on another run.");
    applianceState.kind = "refrigerator";
    applianceState.run = "A";
    const note = applianceSection(room, true, cabs).find((c: { id: string }) => c.id === "appGap");
    expect(note.tone).toBe("warning");
    expect(note.text).toBe("Gap 35 in: too narrow, needs 37 in.");
    applianceState.run = "";
  });
});

describe("the space above a refrigerator", () => {
  // The project: a 96 in ceiling with a 1 1/2 in gap, so the upper top is 94 1/2 in.
  const heights = readHeights({ heights: { ceiling: 96 * IN, ceilingGap: 1.5 * IN, counter: 36 * IN, counterThickness: 1.5 * IN, ladder: 1.5 * IN, ladderStock: "plywood", upperBottom: 54 * IN } });

  it("gives the width between the pantries and the height from the fridge's top and clearance to the upper top", () => {
    const { room } = fridgeRoom();
    const id = room.appliances![0].id;
    const sp = overSpace(room, id, heights)!;
    expect(Math.round(sp.width / IN * 1000) / 1000).toBe(37);
    expect(Math.round(sp.height / IN * 1000) / 1000).toBe(23.5);
    applianceState.edit = id;
    const note = applianceSection(room, true, [], heights).find((c: { id: string }) => c.id === "appOverSpace");
    expect(note.text).toBe("Above it: 37 in wide, 23.5 in high.");
    applianceState.edit = 0;
  });

  it("says so, in the warning tone, when the project has no heights", () => {
    const { room } = fridgeRoom();
    applianceState.edit = room.appliances![0].id;
    const note = applianceSection(room, true, [], null).find((c: { id: string }) => c.id === "appOverSpace");
    expect(note.tone).toBe("warning");
    expect(note.text).toBe("Set the project's heights to see the space above it.");
    applianceState.edit = 0;
  });
});

// A saved fridge drawn before its details existed (no `look` key) must draw exactly as it did: its parts, their names,
// materials and corners, pinned as one digest per style. A change to the drawing shows here before it reaches a room.
describe("a saved fridge draws as it did before its details", () => {
  const digest = (parts: { name: string; mat: string; poly: number[][]; z0: number; z1: number }[]) => {
    const text = JSON.stringify(parts.map((p) => [p.name, p.mat, p.poly.map((v) => v.map((x) => Math.round(x * 1e9))), Math.round(p.z0 * 1e9), Math.round(p.z1 * 1e9)]));
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) >>> 0;
    return `${parts.length} parts, ${h.toString(16)}`;
  };
  const PINNED: [string | undefined, string][] = [
    [undefined, "9 parts, 920e8471"],
    ["french", "9 parts, 920e8471"],
    ["side", "7 parts, 71176a4e"],
    ["top", "7 parts, 8aca5f10"],
    ["bottom", "7 parts, 49303a08"],
    ["single", "5 parts, 1045c2cf"],
  ];
  it.each(PINNED)("style %s", (style, want) => {
    const { room } = fridgeRoom(style);
    // Saved before details existed: no `look` key, as a new fridge (`look: {}`) would not be.
    const { look: _look, ...saved } = room.appliances![0];
    expect(digest(fridgeParts(room, saved)!)).toBe(want);
  });
});

// The details: the starting values, what a panel change saves, what is refused, and the drawing that follows.
describe("a refrigerator's details", () => {
  const field = (room: Room, id: string, value: number) => applianceChange(room, [], id, value, value);
  const ids = (room: Room) => applianceSection(room, true, [], null).map((c: { id: string }) => c.id);

  it("starts at the starting values, and a new fridge saves none of them", () => {
    const { room } = fridgeRoom();
    expect(room.appliances![0].look).toEqual({});
    expect(lookFor(room.appliances![0])).toEqual(FRIDGE_START);
    expect(lookDiff(FRIDGE_START)).toEqual({});
  });

  it("shows each detail for the styles it applies to, and a side-by-side's freezer as its own share", () => {
    const { room } = fridgeRoom();
    applianceState.edit = room.appliances![0].id;
    expect(ids(room)).toEqual(expect.arrayContaining(["appFDoor", "appFGap", "appFGrille", "appFHandle", "appFOut", "appFFreezer", "appStyle"]));
    expect(ids(room)).not.toContain("appFSideFreezer");
    const side = fridgeRoom("side").room;
    applianceState.edit = side.appliances![0].id;
    expect(ids(side)).toContain("appFSideFreezer");
    expect(ids(side)).not.toContain("appFFreezer");
    const single = fridgeRoom("single").room;
    applianceState.edit = single.appliances![0].id;
    expect(ids(single)).not.toContain("appFFreezer");
    expect(ids(single)).not.toContain("appFSideFreezer");
    applianceState.edit = 0;
  });

  it("saves a change as one step, and only what differs from the start", () => {
    const { room, cabs } = fridgeRoom();
    const id = room.appliances![0].id;
    applianceState.edit = id;
    const x = field(room, "appFDoor", 0.5 * IN);
    expect(x.error).toBeUndefined();
    expect(x.title).toBe("Door thickness · Refrigerator");
    expect(x.room!.appliances![0].look).toEqual({ door: 0.5 * IN });
    const share = applianceChange(room, cabs, "appFFreezer", 40, 40);
    expect(share.room!.appliances![0].look).toEqual({ freezer: 0.4 });
    applianceState.edit = 0;
  });

  it("draws the saved detail: a thicker grille, handles that stand out further, a freezer door narrower", () => {
    const { room } = fridgeRoom("side");
    const id = room.appliances![0].id;
    applianceState.edit = id;
    const narrow = applianceChange(room, [], "appFSideFreezer", 25, 25).room!;
    applianceState.edit = 0;
    const width = (parts: ReturnType<typeof fridgeParts>, name: string) => {
      const xs = parts!.find((p) => p.name.endsWith(name))!.poly.map((v) => v[0]);
      return Math.max(...xs) - Math.min(...xs);
    };
    const before = fridgeParts(room, room.appliances![0])!;
    const after = fridgeParts(narrow, narrow.appliances![0])!;
    expect(width(after, "door 1")).toBeLessThan(width(before, "door 1"));
    expect(width(after, "door 2")).toBeGreaterThan(width(before, "door 2"));
    // By hand: 36 in wide, a freezer door 25% of it (9 in) less the 1/8 in gap, and the fridge door the rest less the gap.
    expect(Math.round((width(after, "door 1") / IN) * 1000) / 1000).toBe(8.875);
    expect(Math.round((width(after, "door 2") / IN) * 1000) / 1000).toBe(26.875);
  });

  it("refuses a value that cannot be, in one line, and leaves the room as it was", () => {
    const { room, cabs } = fridgeRoom();
    applianceState.edit = room.appliances![0].id;
    const cases: [string, number, RegExp][] = [
      ["appFHandle", 80 * IN, /longer than the door/],
      ["appFGap", 20 * IN, /half a front or more/],
      ["appFDoor", 12 * IN, /Door thickness: type between 0 and/],
      ["appFFreezer", 0, /between 0% and 100%/],
      ["appFFreezer", 100, /between 0% and 100%/],
      ["appFOut", 0, /stands out between 0 and half the depth/],
      ["appFGrille", 40 * IN, /half the height or more/],
    ];
    for (const [id, v, text] of cases) {
      const x = applianceChange(room, cabs, id, v, v);
      expect(x.room).toBeUndefined();
      expect(x.error).toMatch(text);
      expect(x.error).not.toMatch(/\n/);
    }
    applianceState.edit = 0;
  });

  it("refuses a style whose doors cannot take the handle the fridge has", () => {
    const { room, cabs } = fridgeRoom("side");
    const tall = { ...room, appliances: room.appliances!.map((a) => ({ ...a, look: { handle: 50 * IN } })) };
    applianceState.edit = tall.appliances![0].id;
    const x = applianceChange(tall, cabs, "appStyle", "top", null);
    expect(x.room).toBeUndefined();
    expect(x.error).toMatch(/longer than the door/);
    applianceState.edit = 0;
  });

  it("gives a saved fridge with no details the side-by-side's old half width, and keeps it when a detail changes", () => {
    const { room, cabs } = fridgeRoom("side");
    const legacy = { ...room, appliances: room.appliances!.map(({ look: _look, ...a }) => a) };
    expect(lookFor(legacy.appliances![0]).sideFreezer).toBe(0.5);
    applianceState.edit = legacy.appliances![0].id;
    const x = applianceChange(legacy, cabs, "appFDoor", 0.5 * IN, 0.5 * IN);
    expect(x.room!.appliances![0].look).toEqual({ door: 0.5 * IN, sideFreezer: 0.5 });
    applianceState.edit = 0;
  });

  it("reads back only the details in range, and a fridge's details are dropped from any other kind", () => {
    const { room } = fridgeRoom();
    const raw = JSON.parse(JSON.stringify(room));
    raw.appliances[0].look = { door: 0.5 * IN, gap: -1, freezer: 1.5, sideFreezer: 0.4, handle: "long" };
    expect(readRoom(raw)!.appliances![0].look).toEqual({ door: 0.5 * IN, sideFreezer: 0.4 });
    raw.appliances[0].kind = "dishwasher";
    raw.appliances[0].name = "Dishwasher";
    expect(readRoom(raw)!.appliances![0]).not.toHaveProperty("look");
  });

  it("is refused for another appliance: the detail fields are not offered for a dishwasher", () => {
    const { room } = fridgeRoom();
    const dish = { ...room, appliances: [{ ...room.appliances![0], id: 9, kind: "dishwasher" as const, name: "Dishwasher" }] };
    applianceState.edit = 9;
    expect(ids(dish)).not.toContain("appFDoor");
    applianceState.edit = 0;
  });
});
