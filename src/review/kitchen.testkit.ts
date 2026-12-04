// Test helper: a small kitchen as the app holds it (nodes with transforms, definitions with boxes,
// the two plugins' document storage), built without the app or the wasm, so the review packet can
// be made from real planned cabinets. Not imported by the app.
import { applyPreset, defaults, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { pack } from "../../plugins/cabinet-generator/keep.js";
import { IDENTITY } from "../../plugins/cabinet-generator/row.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { emptyRoom, frameOnRun, type Frame, type Room, type Run, type WallKey } from "../../plugins/room-layout/room.js";
import type { StockLibrary } from "../kernel/types";
import type { PacketDefinition, PacketNode, ReviewInput } from "./packet";

export const IN = 0.0254;
export const MM = 0.001;

/** A 12 x 10 ft room drawn anticlockwise from the origin: wall 0 along +x at y = 0, wall 1 up the right side. */
export function room12x10(): Room {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  r.walls.closed = true;
  return r;
}
export const run = (id: string, wall: WallKey, from: number, to: number, kind: Run["kind"] = "base"): Run => ({ id, wall, from: from * IN, to: to * IN, kind, depth: kind === "wall" ? 12 * IN : 24 * IN, height: kind === "wall" ? 30 * IN : 34.5 * IN, bottom: kind === "wall" ? 54 * IN : 0 });

export const base = (over: Partial<Sizes> = {}): Sizes => ({ ...applyPreset(defaults(false), "base", false), ...over });
export const wallCab = (over: Partial<Sizes> = {}): Sizes => ({ ...applyPreset(defaults(false), "wall", false), ...over });
export const drawers = (over: Partial<Sizes> = {}): Sizes => ({ ...applyPreset(defaults(false), "drawers", false), ...over });

/** The library the starting cabinet's sheets come from: 4 x 4 plywood at the measured thicknesses. */
export function library(thicknesses = [(23 / 32) * IN, (15 / 32) * IN, (7 / 32) * IN]): StockLibrary {
  return {
    stocks: thicknesses.map((t, i) => ({ name: `4 x 4 sheet ${i}`, kind: "sheet" as const, length: 48 * IN, width: 48 * IN, thickness: t, grain: "length" as const })),
    settings: { kerf: 0.006, trim: 0.0127, algorithm: "maxrects" },
  };
}

interface Placed {
  sizes: Sizes;
  run: Run;
  /** Left side from the run's left end (metres). */
  t: number;
  /** Bottom height (default: the run's bottom). */
  z?: number;
  /** Instead of a place on a run: a frame in the model. */
  world?: Frame;
}

/** The kitchen's input: cabinets placed on runs (or at a given frame), with the room and the store. */
export function kitchen(room: Room | null, placed: Placed[], extra: Partial<ReviewInput> = {}): ReviewInput {
  const nodes: PacketNode[] = [];
  const definitions: PacketDefinition[] = [];
  const cabinets: Record<string, unknown> = {};
  const rooms: Record<string, unknown> = {};
  if (room) {
    nodes.push({ id: 1, kind: "group", name: "Room", label: "Room", definition: null, parent: null, tag: null, visible: true, xform: IDENTITY });
    rooms.g1 = room;
  }
  placed.forEach((p, i) => {
    const id = 100 + i;
    const plan = planCabinet(p.sizes, false);
    if (plan.error) throw new Error(`${p.sizes.name}: ${plan.error}`);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const part of plan.parts)
      for (const c of part.copies) for (let k = 0; k < 3; k++) (min[k] = Math.min(min[k], c.at[k])), (max[k] = Math.max(max[k], c.at[k] + part.blank[k]));
    const box = { min: min as [number, number, number], max: max as [number, number, number] };
    const xform = p.world ?? frameOnRun(room as Room, p.run, box, p.t, p.z ?? p.run.bottom);
    definitions.push({ id, name: p.sizes.name, ...box });
    nodes.push({ id, kind: "instance", name: p.sizes.name, label: p.sizes.name, definition: id, parent: null, tag: null, visible: true, xform });
    cabinets[`n${id}`] = { ...pack(p.sizes, false), frame: IDENTITY };
  });
  return {
    title: "Kitchen",
    units: "frac-in",
    appVersion: "0.0.0-test",
    now: new Date(2026, 11, 3),
    nodes,
    definitions,
    cabinetStore: cabinets,
    roomStore: room ? rooms : null,
    cutList: null,
    nesting: null,
    library: library(),
    setup: null,
    shop: null,
    ...extra,
  };
}
