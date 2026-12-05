// The install plan's data, in metres, before any drawing: for each wall (and half-wall face) that
// has a run with cabinets, where everything stands as you face it: x from the wall's left end, z
// up from the floor. Read from the room (its own functions: runEnds, membership, obstacleCabs,
// spansLeft) and the packet's cabinet entries; nothing is rounded or invented here.
import { blindOn } from "../../plugins/cabinet-generator/blind.js";
import { face, halfOf, membership, obstacleCabs, runEnds, spansLeft, wallName, type Room, type Run, type WallKey } from "../../plugins/room-layout/room.js";
import type { Appliance } from "../../plugins/room-layout/appliancekinds.js";
import { isMetric } from "../../plugins/cabinet-generator/cabinet.js";
import { cabinetsOf, roomCabsOf } from "../review/cabinets";
import type { ReviewInput } from "../review/packet";
import type { Fact, Facts } from "./facts";
import { wallMarks } from "./levels";

/** A solid drawn in the elevation (the carcass, an end panel, a filler): metres. */
export interface Block {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
export interface End {
  side: "left" | "right";
  kind: "panel" | "filler" | "opening";
  label: string;
  width: number;
}
export interface CabItem extends Block {
  fact: Fact;
  run: string;
  kind: Run["kind"];
  depth: number;
  /** The carcass has its settings; false: only its box is known, and it is drawn as that. */
  known: boolean;
  /** What it takes along the run, end panels and fillers included. */
  span: [number, number];
  pieces: (Block & { label: string })[];
  ends: End[];
  /** Appliance openings beside it, outside its box. */
  openings: (Block & { label: string })[];
  blind: (Block & { side: "left" | "right" }) | null;
}
/** A room appliance drawn in the elevation (a placeholder box, never cut): its box, and the space it needs round it (its sides and
 * the space above). As you face the wall, from the wall's left end: metres. */
export interface ApplianceItem {
  name: string;
  kind: Appliance["kind"];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  space: { x0: number; x1: number; z1: number };
  opens: Appliance["opens"];
}
export interface RunItem {
  id: string;
  kind: Run["kind"];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  leftover: [number, number][];
  /** Other runs' cabinets standing in this run's way. */
  blocked: { name: string; x0: number; x1: number }[];
}
export interface WallPlan {
  key: WallKey;
  title: string;
  length: number;
  height: number;
  openings: { kind: "door" | "window" | "walkway"; x0: number; x1: number; z0: number; z1: number }[];
  runs: RunItem[];
  cabinets: CabItem[];
  /** The room's appliances on this wall's runs, when it has any. */
  appliances?: ApplianceItem[];
  /** Every edge's distance from the wall's left end, ascending, and the wall's own length last. */
  dims: number[];
  /** Heights up the side: the floor, tops of the runs' cabinets, bottoms of wall cabinets, the wall. */
  levels: { z: number; label: string }[];
}
export interface InstallPlan {
  room: boolean;
  walls: WallPlan[];
  /** Cabinets on no run (or in a room with no walls). */
  loose: Fact[];
}

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1];
const E = 1e-6;

function item(fact: Fact, r: Run, runLeft: number, room: Room, c: { t0: number; t1: number }): CabItem {
  const e = fact.entry;
  const { g, left } = runEnds(room, r);
  const s = fact.sizes;
  const span: [number, number] = [runLeft + c.t0, runLeft + c.t1];
  const oz = e.stand.origin[2];
  // The carcass: its left corner projected on the run, its width and height from its settings.
  const x0 = s ? runLeft + dot([e.stand.origin[0] - left[0], e.stand.origin[1] - left[1]], g.u) : span[0];
  const base: Block = s ? { x0, x1: x0 + s.width, z0: oz, z1: oz + s.height } : { x0: span[0], x1: span[1], z0: e.box?.min[2] ?? 0, z1: e.box?.max[2] ?? 0 };
  const pieces = (fact.plan?.parts ?? [])
    .filter((p) => /(end panel|filler)$/i.test(p.name))
    .map((p) => ({ label: p.name, x0: x0 + p.copies[0].at[0], x1: x0 + p.copies[0].at[0] + p.blank[0], z0: oz + p.copies[0].at[2], z1: oz + p.copies[0].at[2] + p.blank[2] }));
  const ends: End[] = [];
  const openings: CabItem["openings"] = [];
  for (const side of ["left", "right"] as const)
    for (const p of e.trimEnds?.[side] ?? []) {
      ends.push({ side, kind: p.kind, label: p.label, width: p.width });
      if (p.kind === "opening") openings.push({ label: p.label, x0: side === "left" ? span[0] - p.width : span[1], x1: side === "left" ? span[0] : span[1] + p.width, z0: base.z0, z1: base.z1 });
    }
  const B = s && blindOn(s) ? (s as unknown as { blindWidth: number }).blindWidth : 0;
  const blind = s && blindOn(s) ? { side: s.blind as "left" | "right", x0: s.blind === "right" ? base.x1 - B : base.x0, x1: s.blind === "right" ? base.x1 : base.x0 + B, z0: base.z0, z1: base.z1 } : null;
  return { ...base, fact, run: r.id, kind: r.kind, depth: s ? s.depth : 0, known: !!s, span, pieces, ends, openings, blind };
}

/** The plan for every wall that has a run with cabinets, and the cabinets on none. */
export function installPlan(input: ReviewInput, f: Facts): InstallPlan {
  const room = f.room;
  const byId = new Map(f.facts.map((x) => [x.id, x]));
  if (!room) return { room: false, walls: [], loose: f.facts };
  // The generator's kept frames: a cabinet it built beside a turned neighbour stands under an
  // unturned transform, and only its kept frame says which way it faces (review/cabinets.ts).
  const { made } = cabinetsOf(input.nodes, input.definitions, input.cabinetStore, isMetric(input.units));
  const rcabs = roomCabsOf(input.nodes, input.definitions, f.group, made);
  const { byRun } = membership(room, rcabs);
  const ours = (id: string) => (byRun.get(id) ?? []).flatMap((m) => (byId.has(m.cab.id) ? [{ m, fact: byId.get(m.cab.id)! }] : []));
  // A wall is in the plan when one of its runs has a cabinet of ours.
  // A wall is in the plan too when one of its runs has an appliance (a fridge with no cabinet yet).
  const used = new Set(room.runs.filter((r) => ours(r.id).length || (room.appliances ?? []).some((a) => a.run === r.id)).map((r) => r.wall));
  const placed = new Set<number>();
  const byWall = new Map<WallKey, WallPlan>();
  for (const r of room.runs) {
    if (!used.has(r.wall)) continue;
    const list = byRun.get(r.id) ?? [];
    const mine = ours(r.id);
    const g = face(room, r.wall);
    const { forward } = runEnds(room, r);
    const runLeft = forward ? r.from : g.len - r.to;
    let wp = byWall.get(r.wall);
    if (!wp) {
      const half = halfOf(room, r.wall);
      const fwd = dot(g.u, g.dir) > 0;
      wp = {
        key: r.wall,
        title: half ? `Half wall ${wallName(r.wall)}` : `Wall ${wallName(r.wall)}`,
        length: g.len,
        height: half ? half.half.height : room.walls.height,
        openings: room.openings.filter((o) => o.wall === r.wall).map((o) => ({ kind: o.kind, x0: fwd ? o.from : g.len - o.to, x1: fwd ? o.to : g.len - o.from, z0: o.sill, z1: o.head })),
        runs: [],
        cabinets: [],
        dims: [],
        levels: [],
      };
      byWall.set(r.wall, wp);
    }
    const items = mine.map(({ m, fact }) => item(fact, r, runLeft, room, m));
    // The run's appliances, from the wall's left end (as the cabinets are).
    const apps = (room.appliances ?? []).filter((a) => a.run === r.id);
    for (const a of apps) {
      const x0 = runLeft + a.at;
      (wp.appliances ??= []).push({ name: a.name, kind: a.kind, x0, x1: x0 + a.width, z0: a.bottom, z1: a.bottom + a.height, space: { x0: x0 - a.clear.left, x1: x0 + a.width + a.clear.right, z1: a.bottom + a.height + a.clear.above }, opens: a.opens });
    }
    items.forEach((i) => placed.add(i.fact.id));
    wp.cabinets.push(...items);
    // In the run's way: other runs' cabinets in its band, and things the room counts on this run that are
    // not the generator's (a fridge drawn as a box): space taken either way.
    const obst = [
      ...obstacleCabs(room, r, rcabs, list.map((m) => m.cab)).map((o) => ({ name: o.cab.name, x0: runLeft + o.span[0], x1: runLeft + o.span[1] })),
      ...list.filter((m) => !byId.has(m.cab.id)).map((m) => ({ name: m.cab.name, x0: runLeft + m.t0, x1: runLeft + m.t1 })),
    ];
    const cuts: [number, number][] = [...items.map((i) => i.span), ...items.flatMap((i) => i.openings.map((o) => [o.x0, o.x1] as [number, number])), ...obst.map((b) => [b.x0, b.x1] as [number, number]), ...apps.map((a) => [runLeft + a.at - a.clear.left, runLeft + a.at + a.width + a.clear.right] as [number, number])];
    // Drawn: the part of an obstacle that is not under one of this run's own cabinets.
    const own = items.map((i) => [i.span[0] - runLeft, i.span[1] - runLeft] as [number, number]);
    const block = obst.flatMap((b) => spansLeft(r.to - r.from, own).flatMap(([a, c]) => (Math.min(c, b.x1 - runLeft) - Math.max(a, b.x0 - runLeft) > E ? [{ name: b.name, x0: runLeft + Math.max(a, b.x0 - runLeft), x1: runLeft + Math.min(c, b.x1 - runLeft) }] : [])));
    // Spans are along the wall from its left end; leftover is worked out inside the run.
    wp.runs.push({ id: r.id, kind: r.kind, x0: runLeft, x1: runLeft + (r.to - r.from), z0: r.bottom, z1: r.bottom + r.height, leftover: spansLeft(r.to - r.from, cuts.map(([a, b]) => [a - runLeft, b - runLeft] as [number, number])).map(([a, b]) => [runLeft + a, runLeft + b] as [number, number]), blocked: block });
  }
  const walls = [...byWall.values()].sort((a, b) => (typeof a.key === "number" ? a.key : 1e6) - (typeof b.key === "number" ? b.key : 1e6) || String(a.key).localeCompare(String(b.key)));
  for (const w of walls) Object.assign(w, wallMarks(w));
  return { room: true, walls, loose: f.facts.filter((x) => !placed.has(x.id)) };
}
