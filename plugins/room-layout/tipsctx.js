// @ts-check
// What every design tip reads, worked out once per call: the floor runs with what stands on them, the inside corners where
// two meet, and the countertop along each face. Pure.

import { corners } from "./tipscorner.js";
import { counters, layout, onFace } from "./tipsgeo.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./tipsgeo.js").Entry} Entry */
/** @typedef {import("./tipscorner.js").Corner} Corner */
/** @typedef {{ room: Room, es: Entry[], cs: Corner[], ivs: Map<import("./room.js").WallKey, [number, number][]>, fmt: (m: number) => string }} Ctx */

/** @param {Room} room @param {Cab[]} cabs @param {(m: number) => string} fmt @returns {Ctx} */
export function context(room, cabs, fmt) {
  const es = layout(room, cabs);
  const keys = new Set(es.map((e) => e.run.wall));
  return { room, es, cs: corners(room, es), ivs: new Map([...keys].map((k) => [k, counters(onFace(es, k))])), fmt };
}
