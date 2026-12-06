import { beforeEach, describe, expect, it } from "vitest";
import { beside, besideKinds, besideOffers, besideSection as exported } from "../../plugins/room-layout/beside.js";
import { besidePress, besideSection, besideSelect, besideState, shownKind, type Beside } from "../../plugins/room-layout/besidepanel.js";
import { applianceState } from "../../plugins/room-layout/appliances.js";
import { emptyRoom, frameOnRun, readRoom, type Cab, type Room } from "../../plugins/room-layout/room.js";

// The Room panel's block for an appliance beside the selected cabinet: its fields, what it keeps, what a press says.

const IN = 0.0254;
const fmt = (m: number) => `${Math.round((m / IN) * 8) / 8} in`;

/** Wall 1 of `len` in, a tall run A from 10 in to 70 in (as you face the wall), Pantry 29 `t` in from its left end. */
function pantry(len = 120, t = 30) {
  const room = emptyRoom(false);
  room.walls.pts = [[0, 0], [len * IN, 0], [len * IN, 120 * IN], [0, 120 * IN]];
  room.walls.closed = true;
  room.walls.height = 96 * IN;
  const A = { id: "A", wall: 0, from: (len - 70) * IN, to: (len - 10) * IN, kind: "tall" as const, depth: 24 * IN, height: 94.5 * IN, bottom: 0 };
  room.runs = [A];
  const box = { min: [0, 0, 0] as [number, number, number], max: [25 * IN, 23 * IN, 94.5 * IN] as [number, number, number] };
  const cab: Cab = { id: 29, name: "A1 · Pantry 29", ...box, world: frameOnRun(room, A, box, t * IN, 0) };
  return { room, cab };
}
/** What main.js hands the block for the cabinet. */
function blockFor(room: Room, cab: Cab): Beside {
  const kinds = besideKinds(room, [cab], cab.id);
  return { id: cab.id, name: cab.name, tall: true, kinds, offers: besideOffers(room, [cab], cab.id, kinds, fmt) };
}
const make = (room: Room, cabs: Cab[], id: number, side: "left" | "right", kind: Parameters<typeof beside>[4]) => beside(room, cabs, id, side, kind, fmt);

beforeEach(() => {
  besideState.cab = 0;
  besideState.picked = null;
  besideState.why = "";
  applianceState.kind = "range";
});

describe("the block's fields", () => {
  it("is nothing without one cabinet, and is exported from beside.js", () => {
    expect(besideSection(null)).toEqual([]);
    expect(exported).toBe(besideSection);
  });

  it("starts at a refrigerator for a tall cabinet, and at the Appliances group's kind for another", () => {
    const { room, cab } = pantry();
    const b = blockFor(room, cab);
    expect(shownKind(b)).toBe("refrigerator");
    expect(shownKind({ ...b, tall: false })).toBe("range");
    applianceState.kind = "dishwasher";
    expect(shownKind({ ...b, tall: false })).toBe("dishwasher");
    besideState.picked = "wine";
    expect(shownKind(b)).toBe("wine");
    expect(shownKind({ ...b, kinds: ["microwave"], tall: true })).toBe("microwave");
  });

  it("shows the kind and one button for the side that can, with no note, and no button for the side that cannot", () => {
    const { room, cab } = pantry(90);
    const f = besideSection(blockFor(room, cab));
    expect(f.map((x) => x.id)).toEqual(["besideKind", "besideLeft"]);
    expect(f[0]).toMatchObject({ type: "select", label: "Appliance", value: "refrigerator" });
    expect(f[0].options.map((o: { label: string }) => o.label)).toEqual(["Range", "Refrigerator", "Dishwasher", "Wine fridge", "Other appliance"]);
    expect(f[1]).toEqual({ type: "button", id: "besideLeft", label: "Add refrigerator left of Pantry 29" });
  });

  it("says nothing at all when no kind can go on either side, even with the cabinet's reasons known", () => {
    const { room, cab } = pantry(65, 10);
    expect(besideSection(blockFor(room, cab))).toEqual([]);
    expect(besideSection(blockFor({ ...room, runs: [] }, cab))).toEqual([]);
  });
});

describe("a press", () => {
  it("gives the room with the appliance, its undo step's name and the line to say", () => {
    const { room, cab } = pantry();
    besideSelect(29);
    const x = besidePress(room, [cab], blockFor(room, cab), "left", make);
    if ("error" in x) throw new Error(x.error);
    expect(x.title).toBe("Add refrigerator left of Pantry 29");
    expect(x.said).toBe("Refrigerator added left of Pantry 29, on run A.");
    expect(x.room.appliances).toHaveLength(1);
    expect(x.edit).toBe(x.room.appliances![0].id);
  });

  it("keeps a refusal to show under the buttons, until the cabinet changes", () => {
    const { room, cab } = pantry(90);
    besideSelect(29);
    const b = blockFor(room, cab);
    const x = besidePress(room, [cab], b, "right", make);
    expect(x).toMatchObject({ error: expect.stringContaining("Wall 1 ends") });
    expect(besideState.why).toBe((x as { error: string }).error);
    expect(besideSection(b).some((f) => f.id === "besideWhy")).toBe(true);
    besideSelect(29);
    expect(besideState.why).not.toBe("");
    besideSelect(30);
    expect(besideState).toMatchObject({ cab: 30, picked: null, why: "" });
  });
});

describe("a room that nothing is pressed in", () => {
  it("is read back as it was saved, with no appliances key and no run changed", () => {
    const { room } = pantry();
    const saved = JSON.parse(JSON.stringify(room));
    expect(readRoom(saved)).toEqual(readRoom(JSON.parse(JSON.stringify(saved))));
    expect("appliances" in readRoom(saved)!).toBe(false);
    // Reading the block's offers for a cabinet changes nothing.
    const { cab } = pantry();
    besideOffers(room, [cab], 29, besideKinds(room, [cab], 29), fmt);
    expect(JSON.stringify(room)).toBe(JSON.stringify(saved));
  });
});

describe("a gap that holds the appliance but not its sides", () => {
  /** Pantry 29 and Pantry 30 on one tall run, 36 in apart (as you face the wall, 30 to the right of 29). */
  function gap(between: number) {
    const { room, cab } = pantry(120, 20);
    const A = room.runs[0];
    const box = { min: [0, 0, 0] as [number, number, number], max: [25 * IN, 23 * IN, 94.5 * IN] as [number, number, number] };
    const other: Cab = { id: 30, name: "A2 · Pantry 30", ...box, world: frameOnRun(room, A, box, (20 + 25 + between) * IN, 0) };
    return { room, cabs: [cab, other] };
  }
  const makeIn = () => (r: Room, c: Cab[], id: number, side: "left" | "right", kind: Parameters<typeof beside>[4], width?: number) => beside(r, c, id, side, kind, fmt, undefined, width);
  const blockIn = (room: Room, cabs: Cab[]): Beside => {
    const kinds = besideKinds(room, cabs, 29);
    return { id: 29, name: cabs[0].name, tall: true, kinds, offers: besideOffers(room, cabs, 29, kinds, fmt) };
  };

  it("shows one button for the side that takes a fit, labelled with the width and the side, and the note says why", () => {
    const { room, cabs } = gap(36);
    const f = besideSection(blockIn(room, cabs));
    expect(f.map((x) => x.id)).toEqual(["besideKind", "besideFit_right", "besideWhy"]);
    expect(f[1]).toEqual({ type: "button", id: "besideFit_right", label: "Add a 35 in refrigerator right of Pantry 29" });
    expect(f[2]).toMatchObject({ type: "note", id: "besideWhy", tone: "info", text: "Pantry 30 stands 36 in right of Pantry 29; a refrigerator with its sides needs 37 in." });
  });

  it("shows none for a gap narrower than the body: no kind can stand there, so the block is gone", () => {
    const { room, cabs } = gap(35);
    expect(besideSection(blockIn(room, cabs)).some((x) => String(x.id).startsWith("besideFit"))).toBe(false);
    expect(besideSection(blockIn(room, cabs))).toEqual([]);
  });

  it("the press agrees with the offer: one room with the appliance 35 in wide, the step and the line named for it", () => {
    const { room, cabs } = gap(36);
    besideSelect(29);
    const x = besidePress(room, cabs, blockIn(room, cabs), "right", makeIn(), true);
    if ("error" in x) throw new Error(x.error);
    expect(x.title).toBe("Add 35 in refrigerator right of Pantry 29");
    expect(x.said).toBe("Refrigerator added right of Pantry 29, 35 in wide: set its real width in Appliances.");
    expect(x.room.appliances).toHaveLength(1);
    expect(Math.round(x.room.appliances![0].width / IN)).toBe(35);
    expect(x.edit).toBe(x.room.appliances![0].id);
    // The same press on a side with no fit is refused.
    expect(besidePress(room, cabs, blockIn(room, cabs), "left", makeIn(), true)).toEqual({ error: "That gap does not take it." });
  });
});

describe("the buttons and the note, by the rules", () => {
  // A block by hand: the offers for each kind, left and right (the kinds are the keys, in the order given).
  type Side = { ok: true } | { ok: false; error: string; more?: string; fit?: { width: number; label: string } };
  const block = (offers: Record<string, Record<"left" | "right", Side>>): Beside =>
    ({ id: 29, name: "A1 · Pantry 29", tall: true, kinds: Object.keys(offers) as Beside["kinds"], offers: offers as Beside["offers"] });
  const ok: Side = { ok: true };
  const no = (error: string): Side => ({ ok: false, error });
  const WALL = "Wall 1 ends 30 in left of Pantry 29; a refrigerator with its sides needs 37 in.";
  const POST = "Pantry 30 stands 36 in right of Pantry 29; a refrigerator with its sides needs 37 in.";
  const ids = (f: { id?: string }[]) => f.map((x) => x.id);

  it("both sides ok: the kind, a button each side, no note", () => {
    const f = besideSection(block({ refrigerator: { left: ok, right: ok } }));
    expect(f).toEqual([
      { type: "select", id: "besideKind", label: "Appliance", value: "refrigerator", options: [{ value: "refrigerator", label: "Refrigerator" }] },
      { type: "button", id: "besideLeft", label: "Add refrigerator left of Pantry 29" },
      { type: "button", id: "besideRight", label: "Add refrigerator right of Pantry 29" },
    ]);
  });

  it("left cannot, right ok: the kind and the right button only, no note", () => {
    const { room, cab } = pantry(120, 20);
    const f = besideSection(blockFor(room, cab));
    expect(ids(f)).toEqual(["besideKind", "besideRight"]);
    expect(f[1]).toEqual({ type: "button", id: "besideRight", label: "Add refrigerator right of Pantry 29" });
  });

  it("left cannot, right fits a narrower one: the fit button for the right, and the note is the right side's reason only", () => {
    const f = besideSection(block({ refrigerator: { left: no(WALL), right: { ok: false, error: POST, fit: { width: 0.889, label: "35 in" } } } }));
    expect(f).toEqual([
      { type: "select", id: "besideKind", label: "Appliance", value: "refrigerator", options: [{ value: "refrigerator", label: "Refrigerator" }] },
      { type: "button", id: "besideFit_right", label: "Add a 35 in refrigerator right of Pantry 29" },
      { type: "note", id: "besideWhy", text: POST, tone: "info" },
    ]);
  });

  it("neither side takes the shown kind, another kind takes one side: the kind and a note with both reasons, no button", () => {
    const f = besideSection(block({ refrigerator: { left: no(WALL), right: no(POST) }, range: { left: ok, right: no("Other") } }));
    expect(f).toEqual([
      { type: "select", id: "besideKind", label: "Appliance", value: "refrigerator", options: [{ value: "refrigerator", label: "Refrigerator" }, { value: "range", label: "Range" }] },
      { type: "note", id: "besideWhy", text: `${WALL} ${POST}`, tone: "info" },
    ]);
  });

  it("no kind can go on either side: nothing at all", () => {
    expect(besideSection(block({ refrigerator: { left: no(WALL), right: no(POST) }, range: { left: no("a"), right: no("b") } }))).toEqual([]);
  });

  it("a refused press with a side still not ok: the note is the press's line, with no button for the side that cannot", () => {
    besideState.why = "That press was refused.";
    const f = besideSection(block({ refrigerator: { left: no(WALL), right: ok } }));
    expect(f).toEqual([
      { type: "select", id: "besideKind", label: "Appliance", value: "refrigerator", options: [{ value: "refrigerator", label: "Refrigerator" }] },
      { type: "button", id: "besideRight", label: "Add refrigerator right of Pantry 29" },
      { type: "note", id: "besideWhy", text: "That press was refused.", tone: "info" },
    ]);
  });

  it("no field anywhere has a disabled key", () => {
    const all = [
      besideSection(block({ refrigerator: { left: ok, right: ok } })),
      besideSection(block({ refrigerator: { left: no(WALL), right: no(POST) }, range: { left: ok, right: no("Other") } })),
      besideSection(block({ refrigerator: { left: no(WALL), right: { ok: false, error: POST, fit: { width: 0.889, label: "35 in" } } } })),
    ];
    for (const f of all) for (const x of f) expect(x).not.toHaveProperty("disabled");
  });
});
