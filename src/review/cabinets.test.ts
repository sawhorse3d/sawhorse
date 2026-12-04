import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize } from "../../plugins/cabinet-generator/cabinet.js";
import { SINK } from "../../plugins/cabinet-generator/sinkbase.js";
import { frontProud } from "../../plugins/cabinet-generator/trim.js";
import { pack } from "../../plugins/cabinet-generator/keep.js";
import { IDENTITY } from "../../plugins/cabinet-generator/row.js";
import { base, IN } from "./kitchen.testkit";
import { emptyRoom, footprint, frameOnRun, labelled, membership, type Room } from "../../plugins/room-layout/room.js";
import { boxUnder, cabinetsOf, roomCabsOf, type PacketDefinition, type PacketNode } from "./cabinets";

const move = (x: number, y: number, z = 0) => ({ linear: IDENTITY.linear, translation: [x, y, z] as [number, number, number] });
const node = (id: number, over: Partial<PacketNode> = {}): PacketNode => ({ id, kind: "instance", name: `N${id}`, label: `N${id}`, definition: id, parent: null, tag: null, visible: true, xform: move(0, 0), ...over });
const def = (id: number): PacketDefinition => ({ id, name: `D${id}`, min: [0, -0.01, 0], max: [0.6, 0.56, 0.87] });
const entry = (name = "Base 1", extra: object = {}) => ({ ...pack(base({ name }), false), frame: IDENTITY, ...extra });

describe("cabinetsOf", () => {
  it("finds an instance with an entry, with its settings, world frame and box", () => {
    const { made, notes } = cabinetsOf([node(10, { xform: move(1, 2) })], [def(10)], { n10: entry() }, false);
    expect(notes).toEqual([]);
    expect(made).toHaveLength(1);
    expect(made[0].sizes?.width).toBe(24 * IN);
    expect(made[0].name).toBe("N10");
    expect(made[0].sizes?.name).toBe("N10");
    expect(made[0].world.translation).toEqual([1, 2, 0]);
    expect(made[0].box).toEqual({ min: [1, 1.99, 0], max: [1.6, 2.56, 0.87] });
  });

  it("finds a copy of a cabinet by the entry of another instance of its component", () => {
    const { made } = cabinetsOf([node(10), node(11, { definition: 10, xform: move(3, 0) })], [def(10)], { n10: entry() }, false);
    expect(made.map((m) => m.id)).toEqual([10, 11]);
    expect(made[1].sizes?.width).toBe(24 * IN);
  });

  it("puts a cabinet inside a group where its parents' transforms take it, and applies the kept frame", () => {
    const nodes = [node(1, { kind: "group", definition: null, xform: move(10, 0) }), node(10, { parent: 1, xform: move(1, 0) })];
    const frame = { linear: IDENTITY.linear, translation: [0, 0, 0.1] as [number, number, number] };
    const { made } = cabinetsOf(nodes, [def(10)], { n10: entry("Base 1", { frame }) }, false);
    expect(made[0].world.translation).toEqual([11, 0, 0.1]);
    expect(made[0].box?.min).toEqual([11, -0.01, 0]);
  });

  it("an entry with no settings is listed with sizes null and a note", () => {
    const { made } = cabinetsOf([node(10)], [def(10)], { n10: { frame: null } }, false);
    expect(made[0].sizes).toBeNull();
    expect(made[0].note).toMatch(/No settings were kept/);
  });

  it("reads a metric cabinet in the units it was made in, whatever the document says now", () => {
    const m = { ...pack(defaults(true), true), frame: IDENTITY };
    const { made } = cabinetsOf([node(10)], [def(10)], { n10: m }, false);
    expect(made[0].metric).toBe(true);
    expect(made[0].sizes?.width).toBe(0.6);
  });

  it("never throws on a store or a node that makes no sense", () => {
    expect(cabinetsOf([node(10)], [def(10)], 5, false).notes).toHaveLength(1);
    expect(cabinetsOf([node(10)], [def(10)], [1], false).made).toEqual([]);
    expect(cabinetsOf([node(10)], [def(10)], { n10: "x", n11: null, n12: [] }, false).made).toEqual([]);
    const bad = node(10, { xform: { linear: [[NaN, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] } });
    const r = cabinetsOf([bad], [def(10)], { n10: entry() }, false);
    expect(r.made).toEqual([]);
    expect(r.notes).toHaveLength(1);
    expect(cabinetsOf([node(10, { definition: 99 })], [], { n10: entry() }, false).made[0].box).toBeNull();
  });

  it("keeps a setting this app's normalize does not know (blind) as it was kept", () => {
    const { made } = cabinetsOf([node(10)], [def(10)], { n10: { d: { ...pack(base(), false).d, zzNew: 1, blind: "right", blindWidth: 0.5 }, frame: IDENTITY } }, false);
    expect((made[0].sizes as unknown as Record<string, unknown>).blindWidth).toBe(0.5);
    expect((made[0].sizes as unknown as Record<string, unknown>).zzNew).toBeUndefined();
  });
});

describe("roomCabsOf", () => {
  it("takes top-level shown instances with a box, and not the room, test cuts, base frames or the hidden", () => {
    const nodes = [
      node(1, { kind: "group", definition: null }),
      node(10),
      node(11, { visible: false }),
      node(12, { tag: "Test cuts" }),
      node(13, { name: "Base frame 1", label: "Base frame 1" }),
      node(14, { parent: 10 }),
      node(15, { definition: 99 }),
      node(16, { tag: "Room tops" }),
    ];
    const defs = [10, 11, 12, 13, 14, 16].map(def);
    expect(roomCabsOf(nodes, defs, 1).map((c) => c.id)).toEqual([10]);
    const c = roomCabsOf(nodes, defs, 1)[0];
    expect(c).toMatchObject({ name: "N10", min: [0, -0.01, 0], max: [0.6, 0.56, 0.87] });
  });

  it("boxUnder takes the eight corners under a turn", () => {
    const quarter = { linear: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], translation: [0, 0, 0] as [number, number, number] };
    const b = boxUnder(quarter, [0, 0, 0], [2, 1, 3]);
    expect(b.min).toEqual([-1, 0, 0]);
    expect(b.max).toEqual([0, 2, 3]);
  });
});

describe("roomCabsOf for a cabinet the generator built turned, under an identity transform", () => {
  const rm: Room = (() => {
    const r = emptyRoom(false);
    r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
    r.walls.closed = true;
    r.runs = [
      { id: "A", wall: 0, from: 0, to: 144 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 },
      { id: "B", wall: 1, from: 0, to: 120 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 },
    ];
    return r;
  })();
  const own = { min: [0, -0.75 * IN, 0] as [number, number, number], max: [24 * IN, 23.25 * IN, 34.5 * IN] as [number, number, number] };

  it.each([0, 1])("is on run %s with its label when the kept frame is where it stands", (w) => {
    // Standing on the run, true frame T; its parts are built there, so its component's box is the box under T and its transform is identity.
    const T = frameOnRun(rm, rm.runs[w], own, 30 * IN, 0);
    const box = boxUnder(T, own.min, own.max);
    const nodes = [node(10, { name: "Base 2", label: "Base 2" })];
    const defs: PacketDefinition[] = [{ id: 10, name: "Base 2", min: box.min, max: box.max }];
    const { made } = cabinetsOf(nodes, defs, { n10: entry("Base 2", { frame: T }) }, false);
    // Without the kept frame it is read as unturned, not on this run: the old flaw.
    const old = roomCabsOf(nodes, defs, null);
    if (w === 1) expect(membership(rm, old).byRun.get("B") ?? []).toEqual([]);
    const cabs = roomCabsOf(nodes, defs, null, made);
    const on = membership(rm, cabs);
    expect(on.loose).toEqual([]);
    const m = on.byRun.get(rm.runs[w].id)!;
    expect(m).toHaveLength(1);
    expect(labelled(m[0].label, "Base 2")).toBe(`${rm.runs[w].id}1 · Base 2`);
    expect(m[0].t0).toBeCloseTo(30 * IN, 9);
    // The same four corners as a cabinet made apart and placed there (its box under T).
    const key = (c: { min: number[]; max: number[]; world: typeof T }) => footprint(c as never).corners.map(([x, y]) => `${Math.round(x * 1e4) / 1e4},${Math.round(y * 1e4) / 1e4}`).sort();
    expect(key(cabs[0])).toEqual(key({ ...own, world: T }));
  });

  it("is today's reading for a cabinet with no kept entry, or a kept frame that matches its transform", () => {
    const nodes = [node(10, { xform: move(1, 2) })];
    const defs = [def(10)];
    const { made } = cabinetsOf(nodes, defs, { n10: entry() }, false);
    const [c] = roomCabsOf(nodes, defs, null, made);
    expect(c).toMatchObject({ min: [0, -0.01, 0], max: [0.6, 0.56, 0.87], world: move(1, 2) });
    expect(roomCabsOf(nodes, defs, null)[0]).toEqual(c);
  });
});

describe("a farmhouse sink drawn in its cabinet", () => {
  const sizes = normalize({ ...applyPreset(defaults(false), "farmhouse", false) }, false);
  const kept = { ...pack(sizes, false), frame: IDENTITY };
  const own = { min: [0, -2.25 * IN, 0] as [number, number, number], max: [sizes.width, sizes.depth, sizes.height] as [number, number, number] };

  it.each([0, 1, 2, 3])("is left out of the cabinet's box, built turned %i quarter turn(s)", (q) => {
    const [c, s] = [[1, 0], [0, 1], [-1, 0], [0, -1]][q];
    const T = { linear: [[c, -s, 0], [s, c, 0], [0, 0, 1]], translation: [1, 2, 0] } as typeof IDENTITY;
    const box = boxUnder(T, own.min, own.max);
    for (const [nodes, defs, entry] of [
      [[node(10)], [{ id: 10, name: "Sink", ...box }], { ...kept, frame: T }],
      [[node(10, { xform: T })], [{ id: 10, name: "Sink", ...own }], kept],
    ] as [PacketNode[], PacketDefinition[], typeof kept][]) {
      const { made } = cabinetsOf(nodes, defs, { n10: entry }, false);
      const [r] = roomCabsOf(nodes, defs, null, made);
      const at = footprint(r).corners;
      const want = footprint({ ...r, world: T, min: [0, -frontProud(sizes), 0], max: own.max }).corners;
      at.flat().forEach((n, i) => expect(n).toBeCloseTo(want.flat()[i], 9));
    }
  });

  it("has the name the room plugin leaves out", () => {
    expect(readFileSync("plugins/room-layout/main.js", "utf8")).toContain(`x.name !== "${SINK.name}"`);
  });
});
