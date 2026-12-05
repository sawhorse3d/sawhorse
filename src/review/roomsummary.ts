// The room, for the review file: found among the nodes as the Room layout plugin finds it (the
// top-level group the plugin kept a room for), read with its own `readRoom`, and written out with
// each run's two ends in plan (left and right as you face its wall) and which way it faces.
import { applianceBox, at, readRoom, runEnds, type Room } from "../../plugins/room-layout/room.js";
import type { PacketNode } from "./cabinets";

/** The room that stands in the model: the kept room whose group is there (the newest group). */
export function findRoom(nodes: PacketNode[], store: unknown): { room: Room | null; group: number | null; notes: string[] } {
  if (store == null) return { room: null, group: null, notes: [] };
  if (typeof store !== "object" || Array.isArray(store)) return { room: null, group: null, notes: ["The room plugin's kept rooms are not a record: no room is read."] };
  const all = store as Record<string, unknown>;
  const g = nodes.find((n) => n.kind === "group" && n.parent == null && Object.prototype.hasOwnProperty.call(all, `g${n.id}`));
  if (!g) return { room: null, group: null, notes: [] };
  const room = readRoom(all[`g${g.id}`]);
  return { room, group: g.id, notes: room ? [] : [`The room kept for group ${g.id} is not one the Room layout plugin can read: no room is in this file.`] };
}

/** The room as the packet writes it: every length in metres, walls' wall numbers counted from 0. */
export function roomSection(room: Room) {
  return {
    walls: { points: room.walls.pts, closed: room.walls.closed, flip: room.walls.flip, height: room.walls.height, thickness: room.walls.thickness, ...(room.walls.more ? { more: room.walls.more.map((c) => ({ points: c.pts, closed: c.closed, flip: c.flip })) } : {}) },
    halfWalls: room.halves.map((h) => ({ id: h.id, a: h.a, b: h.b, thickness: h.thickness, height: h.height })),
    runs: room.runs.map((r) => {
      const { g, left, forward } = runEnds(room, r);
      const right = at(g, forward ? r.to : r.from);
      return { id: r.id, kind: r.kind, wall: r.wall, from: r.from, to: r.to, depth: r.depth, height: r.height, bottom: r.bottom, length: r.to - r.from, leftEnd: left, rightEnd: right, facing: g.n };
    }),
    openings: room.openings.map((o) => ({ id: o.id, kind: o.kind, wall: o.wall, from: o.from, to: o.to, sill: o.sill, top: o.head })),
    countertop: { on: room.top.on, thickness: room.top.thickness, overhang: room.top.overhang },
    // Only when the room has appliances: a placeholder box (metres, z up) and the space it needs round it, never cut.
    ...(room.appliances?.length
      ? {
          appliances: room.appliances.map((a) => {
            const b = applianceBox(room, a);
            return { id: a.id, kind: a.kind, name: a.name, run: a.run, at: a.at, width: a.width, height: a.height, depth: a.depth, bottom: a.bottom, clearance: a.clear, counter: a.counter, opens: a.opens, box: b ? { corners: b.box.poly, z0: b.box.z0, z1: b.box.z1 } : null };
          }),
        }
      : {}),
  };
}
