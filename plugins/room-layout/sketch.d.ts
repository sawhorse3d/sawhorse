import type { Room, V2 } from "./room.js";
export type Style = "wall" | "half" | "invisible";
export const LINE: number;
export function dashes(len: number, dash: number, gap: number): [number, number][];
export function sketchMarks(room: Room): { name: string; style: Style; poly: V2[]; z0: number; z1: number }[];
