import { describe, expect, it } from "vitest";
import { addAppliance, applianceAction, applianceFindings, applianceSection, applianceState, changeAppliance, gapsFor, overAppliance, PICK_RUN, removeAppliance, runFor, startSize } from "../../plugins/room-layout/appliances.js";
import { aKind, KINDS } from "../../plugins/room-layout/appliancekinds.js";
import { applianceBox, check, cutTop, emptyRoom, footprint, frameOnRun, membership, readHeights, readRoom, tops, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";
import { roomItems } from "../../plugins/room-layout/items.js";

// The fridge wall (the owner's): a tall pantry 25 in wide off the wall, room for a 36 in refrigerator with 1/2 in
// either side and 1 in above it, a second 25 in pantry, and a 24 in deep cabinet over the fridge from above its
// clearance up to the project's upper top. The room is 12 ft long on wall 0 and 8 ft high; the project has heights
// (ceiling 96 in, 1 1/2 in ceiling gap: upper top 94 1/2 in).

const IN = 0.0254;
const inch = (m: number) => Math.round((m / IN) * 1e6) / 1e6;
const fmt = (m: number) => `${inch(m)} in`;

const project = {
  heights: { ceiling: 96 * IN, ceilingGap: 1.5 * IN, counter: 36 * IN, counterThickness: 1.5 * IN, ladder: 1.5 * IN, ladderStock: "plywood", upperBottom: 54 * IN },
};
const heights = readHeights(project);
if (!heights) throw new Error("the test project has no heights");

/** A room of `len` in along wall 0 (its inside face on y = 0, the room on +y), 96 in high. */
function wall(len: number): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [len * IN, 0], [len * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  r.walls.height = 96 * IN;
  return r;
}
const run = (id: string, from: number, to: number, kind: Run["kind"], depth: number, height: number, bottom = 0): Run => ({ id, wall: 0, from: from * IN, to: to * IN, kind, depth: depth * IN, height: height * IN, bottom: bottom * IN });

/** A cabinet of w x d x h (in) standing on run `r` at `t` in from its left end, bottom at `z0` in. */
function cab(room: Room, r: Run, id: number, name: string, w: number, d: number, h: number, t: number, z0 = 0): Cab {
  const box = { min: [0, 0, 0] as [number, number, number], max: [w * IN, d * IN, h * IN] as [number, number, number] };
  return { id, name, ...box, world: frameOnRun(room, r, box, t * IN, z0 * IN) };
}

/** The owner's fridge wall: run A tall (floor to the upper top, 87 in), pantry P1 at its left end, the fridge, pantry P2 at its right end. */
function fridgeWall() {
  const room = wall(87);
  const A = run("A", 0, 87, "tall", 24, heights!.upperTop / IN);
  room.runs = [A];
  // Pantry 1 is placed first, so the fridge goes in the space beside it.
  const p1 = cab(room, A, 1, "Pantry 1", 25, 23, 94.5, 0);
  const added = addAppliance(room, [p1], "refrigerator", "A");
  if (!("room" in added)) throw new Error(added.error);
  return { room: added.room, A, fridge: added.appliance };
}

describe("a room saved before appliances", () => {
  it("opens with no appliances and no key for them", () => {
    const old = { v: 1, walls: { pts: [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN]], closed: false, flip: false, thickness: 0.1143, height: 2.4384 }, halves: [], top: { on: true, thickness: 0.0381, overhang: 0.0254 }, runs: [{ id: "A", wall: 0, from: 0, to: 2, kind: "base", depth: 0.6, height: 0.8763, bottom: 0 }], openings: [] };
    const read = readRoom(old);
    expect(read).not.toBeNull();
    expect("appliances" in read!).toBe(false);
    expect(read!.runs[0]).not.toHaveProperty("over");
  });

  it("keeps a valid appliance and drops a broken one", () => {
    const { room } = fridgeWall();
    const saved = JSON.parse(JSON.stringify(room));
    saved.appliances.push({ id: 9, kind: "nope", name: "x", run: "A", at: 0, width: 1, height: 1, depth: 1, bottom: 0, clear: { left: 0, right: 0, above: 0 }, counter: "stop", opens: "front" });
    const read = readRoom(saved);
    expect(read!.appliances!.map((a) => a.id)).toEqual([1]);
  });

  it("builds the same tops and check as before when it has no appliances", () => {
    const old = emptyRoom(false);
    old.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
    old.walls.closed = true;
    old.runs = [run("A", 0, 96, "base", 24, 34.5)];
    const cabs = [cab(old, old.runs[0], 1, "Base 1", 24, 23, 34.5, 0), cab(old, old.runs[0], 2, "Base 2", 24, 23, 34.5, 24)];
    const before = JSON.stringify([tops(old, cabs), check(old, cabs, fmt, project)]);
    const after = JSON.stringify([tops(readRoom(JSON.parse(JSON.stringify(old)))!, cabs), check(readRoom(JSON.parse(JSON.stringify(old)))!, cabs, fmt, project)]);
    expect(after).toBe(before);
  });
});

describe("the fridge wall", () => {
  it("places the fridge in the gap beside the first pantry, with its clearance", () => {
    const { room, fridge } = fridgeWall();
    expect(fridge.name).toBe("Refrigerator");
    expect(fridge.at / IN).toBeCloseTo(25.5, 6);
    expect(fridge.width / IN).toBeCloseTo(36, 6);
    expect(fridge.height / IN).toBeCloseTo(70, 6);
    expect(room.appliances).toHaveLength(1);
  });

  it("packs two pantries round it, and nothing is in the way of either", () => {
    const { room, A } = fridgeWall();
    const p1 = cab(room, A, 1, "Pantry 1", 25, 23, 94.5, 0);
    const p2 = cab(room, A, 2, "Pantry 2", 25, 23, 94.5, 62);
    const cabs = [p1, p2];
    const findings = check(room, cabs, fmt, project).filter((f) => f.tone === "error");
    expect(findings).toEqual([]);
    const pack = membership(room, cabs).byRun.get("A")!;
    expect(pack.map((m) => m.label)).toEqual(["A1", "A2"]);
  });

  it("makes a 24 in deep cabinet run over the fridge, the width between the pantries, from above it to the upper top", () => {
    const { room, fridge } = fridgeWall();
    const x = overAppliance(room, fridge.id, 24 * IN, heights);
    if (!("run" in x)) throw new Error(x.error);
    const over = x.run;
    expect(over.kind).toBe("wall");
    expect(over.over).toBe(fridge.id);
    expect(inch(over.from)).toBeCloseTo(25, 6);
    expect(inch(over.to)).toBeCloseTo(62, 6);
    expect(inch(over.bottom)).toBeCloseTo(71, 6);
    expect(inch(over.bottom + over.height)).toBeCloseTo(94.5, 6);
    expect(inch(over.depth)).toBe(24);
  });

  it("checks the over-run's cabinet clean against the fridge and the pantries", () => {
    const { room: r0, A, fridge } = fridgeWall();
    const x = overAppliance(r0, fridge.id, 24 * IN, heights);
    if (!("run" in x)) throw new Error(x.error);
    const room = x.room;
    const over = x.run;
    const p1 = cab(room, A, 1, "Pantry 1", 25, 23, 94.5, 0);
    const p2 = cab(room, A, 2, "Pantry 2", 25, 23, 94.5, 62);
    const top = cab(room, over, 3, "Over fridge", 37, 24, 23.5, 0, 71);
    expect(top.name).toBe("Over fridge");
    const findings = check(room, [p1, p2, top], fmt, project).filter((f) => f.tone === "error");
    expect(findings).toEqual([]);
  });

  it("says a cabinet in the fridge is in the fridge, and one in its clearance is in the space", () => {
    const { room, A } = fridgeWall();
    const inFridge = cab(room, A, 4, "Stray", 10, 20, 20, 30, 10);
    const inSpace = cab(room, A, 5, "Edge", 0.6, 20, 20, 24.8, 10);
    const f = applianceFindings(room, [inFridge, inSpace], fmt);
    expect(f.find((x) => x.text.startsWith("Stray"))?.tone).toBe("error");
    expect(f.find((x) => x.text.startsWith("Edge"))?.tone).toBe("warning");
  });

  it("removing the fridge removes the cabinet run over it", () => {
    const { room, fridge } = fridgeWall();
    const x = overAppliance(room, fridge.id, 24 * IN, heights);
    if (!("run" in x)) throw new Error(x.error);
    const gone = removeAppliance(x.room, fridge.id);
    expect(gone.appliances).toEqual([]);
    expect(gone.runs.map((r) => r.id)).toEqual(["A"]);
  });

  it("a run made over a fridge that is gone is a finding", () => {
    const { room, fridge } = fridgeWall();
    const x = overAppliance(room, fridge.id, 24 * IN, heights);
    if (!("run" in x)) throw new Error(x.error);
    const broken = { ...x.room, appliances: [] };
    expect(applianceFindings(broken, [], fmt).map((f) => f.text).join(" ")).toContain("was made over an appliance that is gone");
  });
});

describe("placing an appliance", () => {
  it("refuses a kind on a run it does not go on", () => {
    const room = wall(144);
    room.runs = [run("A", 0, 96, "base", 24, 34.5)];
    const x = addAppliance(room, [], "refrigerator", "A");
    expect("error" in x && x.error).toContain("tall run");
  });

  it("says another appliance, not a other appliance, when the kind is other", () => {
    const room = wall(20);
    room.runs = [run("A", 0, 20, "base", 24, 34.5)];
    const x = addAppliance(room, [], "other", "A");
    expect("error" in x && x.error).toBe("Run A has a 20 in gap; another appliance with its sides needs 24 in: move a cabinet, or add it on another run.");
    expect("error" in x && x.error).not.toContain("a other");
  });

  it("refuses when there is no room with its clearance", () => {
    const room = wall(30);
    room.runs = [run("A", 0, 30, "tall", 24, 94.5)];
    const x = addAppliance(room, [], "refrigerator", "A");
    expect("error" in x && x.error).toBe("Run A has a 30 in gap; a refrigerator with its sides needs 37 in: move a cabinet, or add it on another run.");
  });

  it("puts a microwave in the uppers, at the run's bottom, and refuses it on a base run", () => {
    const room = wall(144);
    room.runs = [run("W", 0, 36, "wall", 12, 30, 54)];
    const x = addAppliance(room, [], "microwave", "W");
    if (!("appliance" in x)) throw new Error(x.error);
    expect(inch(x.appliance.bottom)).toBeCloseTo(54, 6);
    expect(inch(x.appliance.height)).toBeCloseTo(17, 6);
    const base = wall(144);
    base.runs = [run("A", 0, 96, "base", 24, 34.5)];
    expect("error" in addAppliance(base, [], "microwave", "A")).toBe(true);
  });

  it("keeps a cabinet out of an appliance's place when it is placed", () => {
    const room = wall(144);
    room.runs = [run("A", 0, 96, "base", 24, 34.5)];
    const c = cab(room, room.runs[0], 1, "Base 1", 24, 23, 34.5, 0);
    const x = addAppliance(room, [c], "dishwasher", "A");
    if (!("appliance" in x)) throw new Error(x.error);
    expect(inch(x.appliance.at)).toBeCloseTo(24, 6);
  });

  it("changing a size that would run into a cabinet is refused, and says so", () => {
    const { room, A, fridge } = fridgeWall();
    const p1 = cab(room, A, 1, "Pantry 1", 25, 23, 94.5, 0);
    const x = changeAppliance(room, [p1], fridge.id, { at: 20 * IN });
    expect("error" in x && x.error).toContain("would stand in a cabinet");
  });
});

describe("a kind's name in a sentence", () => {
  it("has its article, and a capital at a sentence's start", () => {
    expect(aKind("refrigerator")).toBe("a refrigerator");
    expect(aKind("refrigerator", true)).toBe("A refrigerator");
    expect(aKind("other")).toBe("another appliance");
    expect(aKind("other", true)).toBe("Another appliance");
  });
});

describe("the sizes the app starts from", () => {
  it("are the kinds' table, in metres, and each kind names its run", () => {
    for (const k of Object.keys(KINDS) as (keyof typeof KINDS)[]) {
      const s = startSize(k);
      expect(s.width).toBeCloseTo(KINDS[k].width * IN, 9);
      expect(["base", "tall", "wall"]).toContain(KINDS[k].run);
    }
    expect(KINDS.refrigerator.run).toBe("tall");
    expect(KINDS.dishwasher.counter).toBe("over");
    expect(KINDS.range.counter).toBe("stop");
  });

  it("a wine fridge is TCL's: its box and sides fill TCL's cut-out, and the countertop runs over it", () => {
    // TCL TRW052S3AS manual: unit 23.4 x 33.1 x 22.4 in (p. 10); cut-out more than 23.8 W x 33.2 H (p. 13).
    const w = KINDS.wine;
    expect(w.width + w.left + w.right).toBeCloseTo(23.8, 9);
    expect(w.height + w.above).toBeCloseTo(33.2, 9);
    expect([w.width, w.height, w.depth]).toEqual([23.4, 33.1, 22.4]);
    expect(w.counter).toBe("over");
  });

  it("the panel's kind and run are kept", () => {
    expect(applianceState.kind in KINDS).toBe(true);
  });
});

describe("the box and the space it needs", () => {
  it("is the box along its run, the space its clearance wider, and up to the space above", () => {
    const { room, fridge } = fridgeWall();
    const b = applianceBox(room, fridge)!;
    expect(b.box.poly.map((p) => [inch(p[0]), inch(p[1])])).toEqual([[25.5, 0], [61.5, 0], [61.5, 29], [25.5, 29]]);
    expect(inch(b.box.z1)).toBeCloseTo(70, 6);
    expect(inch(b.space.z1)).toBeCloseTo(71, 6);
    expect(inch(b.space.poly[0][0])).toBeCloseTo(25, 6);
    expect(inch(b.space.poly[1][0])).toBeCloseTo(62, 6);
    expect(b.opens).toBe("front");
  });
});

describe("countertops against an appliance", () => {
  it("cuts a top where a range stops it", () => {
    expect(cutTop(0, 96 * IN, [[30 * IN, 60 * IN]], []).map(([a, b]) => [inch(a), inch(b)])).toEqual([[0, 30], [60, 96]]);
  });

  it("passes a top over a dishwasher, and reaches across one at the end of a run", () => {
    expect(cutTop(0, 96 * IN, [], [[30 * IN, 60 * IN]]).length).toBe(1);
    expect(cutTop(0, 72 * IN, [], [[72 * IN, 96 * IN]]).map(([a, b]) => [inch(a), inch(b)])).toEqual([[0, 96]]);
  });

  it("gives a run with a range two tops, named by piece", () => {
    const room = wall(144);
    const A = run("A", 0, 96, "base", 24, 34.5);
    room.runs = [A];
    const x = addAppliance(room, [], "range", "A", { at: 30 * IN });
    if (!("room" in x)) throw new Error(x.error);
    const cabs = [cab(x.room, A, 1, "Base 1", 30, 23, 34.5, 0), cab(x.room, A, 2, "Base 2", 30, 23, 34.5, 66)];
    const t = tops(x.room, cabs);
    expect(t.map((s) => s.name)).toEqual(["Top A", "Top A (2)"]);
  });

  it("gives a dishwasher's run one top across it", () => {
    const room = wall(144);
    const A = run("A", 0, 96, "base", 24, 34.5);
    room.runs = [A];
    const x = addAppliance(room, [], "dishwasher", "A", { at: 24 * IN });
    if (!("room" in x)) throw new Error(x.error);
    const cabs = [cab(x.room, A, 1, "Base 1", 24, 23, 34.5, 0), cab(x.room, A, 2, "Base 2", 24, 23, 34.5, 48)];
    expect(tops(x.room, cabs).map((s) => s.name)).toEqual(["Top A"]);
  });
});

describe("a run with more than one space that holds the appliance", () => {
  type Field = { id: string; type: string; label?: string; text?: string; disabled?: boolean };
  const state = (kind: "range" | "refrigerator", runId = "") => Object.assign(applianceState, { kind, run: runId, edit: 0 });
  const buttons = (room: Room, cabs: Cab[]) => (applianceSection(room, true, cabs, heights) as Field[]).filter((f) => f.type === "button" && f.id !== "appPlace").map((f) => [f.id, f.label]);
  const inches = (gs: { a: number; b: number; where: string }[]) => gs.map((g) => [inch(g.a), inch(g.b), g.where]);
  /** A 144 in base run with 24 in base cabinets standing at each of `at` (in from its left end). */
  function baseRun(...at: number[]) {
    const room = wall(144);
    const A = run("A", 0, 144, "base", 24, 34.5);
    room.runs = [A];
    return { room, A, cabs: at.map((t, k) => cab(room, A, k + 1, `Base ${k + 1}`, 24, 23, 34.5, t)) };
  }

  it("asks which: a button for each space, its place and width on it, and the note says what the range needs", () => {
    // One cabinet from 60 to 84 in: 60 in free on each side, and a range takes 30.
    const { room, cabs } = baseRun(60);
    state("range");
    expect(inches(gapsFor(room, cabs, "range", "A"))).toEqual([[0, 60, "at its left end"], [84, 144, "at its right end"]]);
    expect(buttons(room, cabs)).toEqual([["appAdd_0", "Add range at its left end (60 in)"], ["appAdd_1", "Add range at its right end (60 in)"]]);
    const fields = applianceSection(room, true, cabs, heights) as Field[];
    expect(fields.find((f) => f.id === "appGap")?.text).toBe("A range needs 30 in with its sides.");
  });

  it("the button pressed puts it in that space, at the space's left; the first space is no longer taken for the person", () => {
    const { room, cabs } = baseRun(60);
    state("range");
    const right = applianceAction(room, cabs, "appAdd_1", heights) as { room: Room; title: string };
    expect(right.title).toBe("Add Range");
    expect(right.room.appliances!.map((a) => [a.run, inch(a.at), inch(a.width)])).toEqual([["A", 84, 30]]);
    state("range");
    const left = applianceAction(room, cabs, "appAdd_0", heights) as { room: Room };
    expect(left.room.appliances!.map((a) => inch(a.at))).toEqual([0]);
    applianceState.edit = 0;
  });

  it("a refrigerator stands its side clearance in from the space's edge", () => {
    // Tall run, 144 in; a 25 in pantry from 50 to 75 in. A refrigerator with its sides takes 37 in: both spaces hold it.
    const room = wall(144);
    const A = run("A", 0, 144, "tall", 24, 94.5);
    room.runs = [A];
    const cabs = [cab(room, A, 1, "Pantry 1", 25, 23, 94.5, 50)];
    state("refrigerator");
    expect(buttons(room, cabs).slice(0, 2)).toEqual([["appAdd_0", "Add refrigerator at its left end (50 in)"], ["appAdd_1", "Add refrigerator at its right end (69 in)"]]);
    const x = applianceAction(room, cabs, "appAdd_1", heights) as { room: Room };
    expect(x.room.appliances!.map((a) => inch(a.at))).toEqual([75.5]);
    applianceState.edit = 0;
  });

  it("a space between two cabinets is named by them, and one too narrow is not offered", () => {
    // Cabinets at 40 to 64 and 100 to 124 in: 40 in at the left end, 36 in between them, 20 in at the right end (under a range's 30).
    const { room, cabs } = baseRun(40, 100);
    state("range");
    const gs = gapsFor(room, cabs, "range", "A");
    expect(inches(gs).map(([a, b]) => [a, b])).toEqual([[0, 40], [64, 100]]);
    expect(gs.map((g) => g.where)).toEqual(["at its left end", "between A1 and A2"]);
    expect(buttons(room, cabs)).toEqual([["appAdd_0", "Add range at its left end (40 in)"], ["appAdd_1", "Add range between A1 and A2 (36 in)"]]);
  });

  it("with one space that holds it, or an empty run, the one Add button is what it was", () => {
    // 20 in at the left end is under a range's 30: only the right holds it.
    const one = baseRun(20);
    state("range");
    expect(buttons(one.room, one.cabs)).toEqual([["appAdd", "Add range"]]);
    const x = applianceAction(one.room, one.cabs, "appAdd", heights) as { room: Room };
    expect(x.room.appliances!.map((a) => inch(a.at))).toEqual([44]);
    const none = baseRun();
    state("range");
    expect(buttons(none.room, none.cabs)).toEqual([["appAdd", "Add range"]]);
    expect((applianceSection(none.room, true, none.cabs, heights) as Field[]).some((f) => f.id === "appGap")).toBe(false);
    applianceState.edit = 0;
  });

  it("a space that is gone when the button is pressed is refused, and a run that does not take the kind has none", () => {
    const { room, cabs } = baseRun(60);
    state("range");
    expect(applianceAction(room, cabs, "appAdd_2", heights)).toEqual({ error: "That space is not free any more: pick again." });
    expect(gapsFor(room, cabs, "refrigerator", "A")).toEqual([]);
    expect(gapsFor(room, cabs, "range", "Z")).toEqual([]);
  });

  it("an appliance already on the run is not a space, and the space beside it is named by it", () => {
    const { room, cabs } = baseRun(60);
    state("range");
    const first = applianceAction(room, cabs, "appAdd_0", heights) as { room: Room };
    applianceState.edit = 0;
    // The range stands 0 to 30 in: 30 in between it and the cabinet, 60 in at the right end.
    expect(inches(gapsFor(first.room, cabs, "range", "A")).map(([a, b]) => [a, b])).toEqual([[30, 60], [84, 144]]);
    expect(gapsFor(first.room, cabs, "range", "A").map((g) => g.where)).toEqual(["between Range and A1", "at its right end"]);
  });
});

describe("the app's actions", () => {
  it("adds a fridge on the only tall run (nothing to pick) and makes its cabinet run over it", () => {
    const room = wall(144);
    room.runs = [run("A", 0, 144, "tall", 24, 94.5)];
    applianceState.kind = "refrigerator";
    applianceState.run = "";
    applianceState.edit = 0;
    const a = applianceAction(room, [], "appAdd", heights);
    expect("room" in a && a.room?.appliances?.length).toBe(1);
    const id = (a as { room: Room }).room.appliances![0].id;
    applianceState.edit = id;
    const o = applianceAction((a as { room: Room }).room, [], "appOver", heights);
    expect("room" in o && o.room?.runs.length).toBe(2);
  });

  it("with two tall runs and none picked, Add refuses and the panel says to pick; the picked run is used", () => {
    const room = wall(144);
    room.runs = [run("A", 0, 60, "tall", 24, 94.5), run("B", 84, 144, "tall", 24, 94.5)];
    applianceState.kind = "refrigerator";
    applianceState.run = "";
    applianceState.edit = 0;
    expect(applianceAction(room, [], "appAdd", heights)).toEqual({ error: PICK_RUN });
    expect(runFor(room, "refrigerator", "")).toBeNull();
    expect(runFor(room, "refrigerator", "B")).toBe("B");
    expect(runFor(room, "refrigerator", "Z")).toBeNull();
    const fields = applianceSection(room, true, [], heights) as { id: string; text?: string; disabled?: boolean; value?: unknown }[];
    expect(fields.find((f) => f.id === "appAdd")?.disabled).toBe(true);
    expect(fields.find((f) => f.id === "appPick")?.text).toBe(PICK_RUN);
    applianceState.run = "B";
    const a = applianceAction(room, [], "appAdd", heights);
    expect("room" in a && a.room?.appliances?.[0].run).toBe("B");
    applianceState.run = "";
  });

  it("with no tall run, Add says to draw one; a base run does not count for a fridge", () => {
    const room = wall(144);
    room.runs = [run("A", 0, 144, "base", 24, 34.5)];
    applianceState.kind = "refrigerator";
    applianceState.run = "A";
    expect(applianceAction(room, [], "appAdd", heights)).toEqual({ error: "Draw a tall run first: a refrigerator goes on one." });
    const fields = applianceSection(room, true, [], heights) as { id: string; text?: string }[];
    // The note points at Place, which needs no run: it makes one where the refrigerator is put.
    expect(fields.find((f) => f.id === "appNoRun")?.text).toBe("No tall run yet: Place makes one where you put it.");
    expect(fields.find((f) => f.id === "appPlace")).toMatchObject({ type: "button", label: "Place a refrigerator", primary: true });
    applianceState.run = "";
  });

  it("refuses an over-run with no project heights, and says what to set", () => {
    const { room, fridge } = fridgeWall();
    const x = overAppliance(room, fridge.id, 24 * IN, null);
    expect("error" in x && x.error).toContain("Set the project's heights first");
  });
});

describe("the room items", () => {
  it("draws each appliance as a box on its own tag, and the box is not in the room's walls or runs", () => {
    const { room, fridge } = fridgeWall();
    const items = roomItems(room, []).filter((i) => i.name === fridge.name);
    expect(items).toHaveLength(1);
    expect(items[0].tag).toBe("appliances");
  });
});

describe("footprint helper", () => {
  it("is the box's floor corners (sanity for the overlap tests)", () => {
    const room = wall(144);
    const A = run("A", 0, 96, "base", 24, 34.5);
    room.runs = [A];
    const c = cab(room, A, 1, "Base 1", 24, 23, 34.5, 0);
    expect(footprint(c).corners).toHaveLength(4);
  });
});

describe("a cabinet run over an appliance that has moved", () => {
  it("says the run no longer spans the space its appliance needs", () => {
    const { room: r0, fridge } = fridgeWall();
    const x = overAppliance(r0, fridge.id, 24 * IN, heights);
    if (!("run" in x)) throw new Error(x.error);
    const moved = { ...x.room, appliances: x.room.appliances!.map((a) => ({ ...a, at: a.at + 2 * IN })) };
    const f = applianceFindings(moved, [], fmt);
    expect(f.map((g) => g.text).join(" ")).toContain("no longer spans the space");
    expect(applianceFindings(x.room, [], fmt).some((g) => g.text.includes("no longer spans"))).toBe(false);
  });
});
