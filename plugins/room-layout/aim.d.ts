import type { Room, V2, V3 } from "./room.js";
export { lowWall as aimHeight } from "./lowwall.js";
export function targets(room: Room): { a: V2; b: V2; dir: V2; n: V2; len: number }[];
export function wallUnderRay(room: Room, ray: { origin: V3; dir: V3 }, height: number): V2 | null;
export function faceLines(room: Room): [V2, V2][];
