import { describe, expect, it } from "vitest";
import { base, drawers, IN, kitchen, room12x10, run, wallCab } from "./kitchen.testkit";
import { packetFileName, packetJson, reviewPacket } from "./packet";

const A = run("A", 0, 0, 120);
const B = run("B", 0, 0, 120, "wall");
function six() {
  const rm = room12x10();
  rm.runs = [A, B];
  return kitchen(rm, [
    { sizes: base({ name: "Base 1" }), run: A, t: 0 },
    { sizes: drawers({ name: "Drawer base 2" }), run: A, t: 24 * IN },
    { sizes: base({ name: "Sink base 3", width: 36 * IN, doors: "two" }), run: A, t: 42 * IN },
    { sizes: wallCab({ name: "Wall 4" }), run: B, t: 0 },
    { sizes: wallCab({ name: "Wall 5" }), run: B, t: 30 * IN },
    { sizes: wallCab({ name: "Wall 6" }), run: B, t: 60 * IN },
  ]);
}

describe("packetFileName", () => {
  it("is the title, review and the date", () => {
    expect(packetFileName("Kitchen", new Date(2026, 11, 3))).toBe("Kitchen review 2026-12-03.json");
    expect(packetFileName('A/B: "c"', new Date(2026, 0, 9))).toBe("A B c review 2026-01-09.json");
    expect(packetFileName("  ", new Date(2026, 0, 9))).toBe("Untitled review 2026-01-09.json");
  });
});

describe("reviewPacket", () => {
  const p = reviewPacket(six());

  it("has the top-level layout, in order", () => {
    expect(Object.keys(p)).toEqual(["format", "made", "app", "title", "units", "readme", "project", "room", "cabinets", "others", "fitCheck", "cutList", "nesting", "notes"]);
    expect(p.format).toBe("sawhorse-review/1");
    expect(p.made).toBe("2026-12-03");
    expect(p.readme.length).toBeGreaterThanOrEqual(10);
    expect(p.readme.length).toBeLessThanOrEqual(20);
    expect(p.notes).toEqual([]);
  });

  it("writes the room with run ends in plan", () => {
    expect(p.room?.walls.points).toHaveLength(4);
    const a = p.room!.runs.find((r) => r.id === "A")!;
    expect(a.length).toBeCloseTo(120 * IN, 12);
    // Facing wall 0 from inside (looking toward -y), the left end is at x = 144 in.
    expect(a.leftEnd[0]).toBeCloseTo(120 * IN, 12);
    expect(a.rightEnd[0]).toBeCloseTo(0, 12);
    expect(a.facing[0]).toBeCloseTo(0, 12);
    expect(a.facing[1]).toBeCloseTo(1, 12);
  });

  it("lists each cabinet with its settings, place, run, row and plan", () => {
    expect(p.cabinets.map((c) => c.name)).toEqual(["Base 1", "Drawer base 2", "Sink base 3", "Wall 4", "Wall 5", "Wall 6"]);
    const c = p.cabinets[1];
    expect(c.label).toBe("A2");
    expect(c.settings?.width).toBe(18 * IN);
    expect(c.run).toEqual({ id: "A", kind: "base", from: 24 * IN, to: 42 * IN });
    expect(c.row).toEqual(["Base 1", "Drawer base 2", "Sink base 3"]);
    // Against wall 0 of a room drawn anticlockwise, its front faces +y: turned half a turn.
    expect(Math.abs(c.stand.turnDegrees)).toBeCloseTo(180, 9);
    expect(c.stand.upright).toBe(true);
    expect(c.plan?.error).toBeNull();
    expect(c.plan?.drawerFronts).toHaveLength(3);
    expect(c.box!.min[2]).toBe(0);
    expect(p.cabinets[3].run?.kind).toBe("wall");
    expect(p.cabinets[3].stand.origin[2]).toBeCloseTo(54 * IN, 12);
  });

  it("gives each door its width, height, hinge side and hinge count", () => {
    const one = p.cabinets[0].plan!.doors;
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ name: "Door", hinge: "left", hinges: 2 });
    expect(one[0].width).toBeGreaterThan(0.5);
    const pair = p.cabinets[2].plan!.doors;
    expect(pair.map((d) => [d.name, d.hinge])).toEqual([["Left door", "left"], ["Right door", "right"]]);
  });

  it("totals the hardware, and carries the planner's own warnings", () => {
    const hw = p.cabinets[1].plan!.hardware;
    expect(hw.some((h) => /runner|T51/i.test(h.item + (h.sku ?? "")))).toBe(true);
    for (const c of p.cabinets) expect(Array.isArray(c.plan!.warnings)).toBe(true);
  });

  it("repeats the app's own checks, verbatim", () => {
    expect(p.fitCheck.room).not.toBeNull();
    // 120 in of run, 78 in of base cabinets: the room check says what is left over.
    expect(p.fitCheck.room!.some((f) => f.tone === "info" && /left over/.test(f.text))).toBe(true);
  });

  it("is plain JSON, and the same every time", () => {
    const a = packetJson(p);
    expect(JSON.parse(a)).toEqual(JSON.parse(JSON.stringify(p)));
    expect(packetJson(reviewPacket(six()))).toBe(a);
  });

  it("stays small: a 6 cabinet kitchen is well under 150 KB", () => {
    const n = packetJson(p).length;
    console.log(`6-cabinet kitchen packet: ${n} bytes`);
    expect(n).toBeLessThan(150_000);
  });
});

describe("guards", () => {
  it("makes a packet with no room, nesting or setup", () => {
    const p = reviewPacket(kitchen(null, [{ sizes: base({ name: "Base 1" }), run: A, t: 0, world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [1, 2, 0] } }]));
    expect(p.room).toBeNull();
    expect(p.fitCheck.room).toBeNull();
    expect(p.cabinets[0].run).toBeNull();
    expect(p.nesting).toBeNull();
    expect(p.cutList).toBeNull();
    expect(p.project.setup).toBeNull();
  });

  it("turns a storage shape that makes no sense into a note", () => {
    const input = six();
    const p = reviewPacket({ ...input, cabinetStore: [1, 2], roomStore: "x" });
    expect(p.cabinets).toEqual([]);
    expect(p.room).toBeNull();
    expect(p.notes.length).toBe(2);
  });

  it("lists a cabinet whose kept settings are unreadable with settings null and a note", () => {
    const input = six();
    (input.cabinetStore as Record<string, unknown>).n100 = { frame: null };
    const p = reviewPacket(input);
    const c = p.cabinets.find((x) => x.id === 100)!;
    expect(c.settings).toBeNull();
    expect(c.plan).toBeNull();
    expect(c.note).toMatch(/No settings were kept/);
  });

  it("does not throw on a room that cannot be read, or an empty store entry", () => {
    const input = six();
    (input.roomStore as Record<string, unknown>).g1 = { v: 1, walls: "nope" };
    const p = reviewPacket(input);
    expect(p.room).toBeNull();
    expect(p.notes.some((n) => /not one the Room layout plugin can read/.test(n))).toBe(true);
    expect(p.cabinets).toHaveLength(6);
  });

  it("lists what is not a generator cabinet in others, with its box", () => {
    const input = six();
    input.definitions.push({ id: 900, name: "Fridge", min: [0, 0, 0], max: [0.9, 0.7, 1.8] });
    input.nodes.push({ id: 900, kind: "instance", name: "Fridge", label: "Fridge", definition: 900, parent: null, tag: null, visible: true, xform: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [2, 1, 0] } });
    const p = reviewPacket(input);
    expect(p.others).toEqual([{ id: 900, kind: "instance", name: "Fridge", tag: null, visible: true, box: { min: [2, 1, 0], max: [2.9, 1.7, 1.8] } }]);
  });
});
