// @ts-check
// What a room is built from, as plain data: each solid's name, which tag and material it takes (by
// key; main.js has the names) and its polygon soup. A raised room (no `sketch` flag: every room
// saved before the sketch existed) builds what it always did; a sketch builds flat marks for its
// walls instead. Pure: no app calls.
import { applianceBox, halfLines, halfPieces, prism, runMark, tops, wallPieces } from "./room.js";
import { sketchMarks } from "./sketch.js";
import { fridgeParts } from "./fridge.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {{ name: string, tag: "walls" | "runs" | "tops" | "appliances", mat: "wall" | "wall_run" | "top" | "base" | "tall" | "appliance" | "appliance_door" | "appliance_trim", positions: import("./room.js").V3[], faces: number[][][] }} Item */

/** An appliance's solids: a refrigerator's parts (fridge.js), or its one box.
 * @param {Room} room @param {import("./appliancekinds.js").Appliance} a @returns {{ name: string, mat: Item["mat"], poly: import("./room.js").V2[], z0: number, z1: number }[]} */
function appliancePieces(room, a) {
  if (a.kind === "refrigerator") return fridgeParts(room, a) ?? [];
  const b = applianceBox(room, a);
  return b ? [{ name: a.name, mat: "appliance", poly: b.box.poly, z0: b.box.z0, z1: b.box.z1 }] : [];
}

/** @param {Room} room @param {import("./room.js").Cab[]} [cabs] the cabinets the tops follow @returns {Item[]} */
export function roomItems(room, cabs = []) {
  /** @type {Item[]} */
  const walls = room.sketch
    ? sketchMarks(room).map((m) => ({ name: m.name, tag: "walls", mat: m.style === "invisible" ? "wall_run" : "wall", ...prism(m.poly, m.z0, m.z1) }))
    : [
        ...wallPieces(room).map((p) => ({ name: `Wall ${p.wall + 1}`, tag: /** @type {const} */ ("walls"), mat: /** @type {const} */ ("wall"), ...prism(p.poly, p.z0, p.z1) })),
        ...halfPieces(room).map((p) => ({ name: `Half wall H${p.half}`, tag: /** @type {const} */ ("walls"), mat: /** @type {const} */ ("wall"), ...prism(p.poly, p.z0, p.z1) })),
        ...halfLines(room).map((l) => ({ name: `Invisible wall H${l.half}`, tag: /** @type {const} */ ("walls"), mat: /** @type {const} */ ("wall_run"), ...prism(l.poly, l.z0, l.z1) })),
      ];
  return [
    ...walls,
    ...tops(room, cabs).map((t) => ({ name: t.solid ?? t.name, tag: /** @type {const} */ ("tops"), mat: /** @type {const} */ ("top"), ...prism(t.shape ?? t.poly, t.z0, t.z1) })),
    ...room.runs.map((r) => {
      const m = runMark(room, r);
      return { name: `Run ${r.id}`, tag: /** @type {const} */ ("runs"), mat: r.kind === "wall" ? /** @type {const} */ ("wall_run") : r.kind, ...prism(m.poly, m.z0, m.z1) };
    }),
    // An appliance is a placeholder box, never cut: its own tag, the room's group is left out of the cut list.
    ...(room.appliances ?? []).flatMap((a) => appliancePieces(room, a).map((p) => ({ name: p.name, tag: /** @type {const} */ ("appliances"), mat: p.mat, ...prism(p.poly, p.z0, p.z1) }))),
  ];
}
