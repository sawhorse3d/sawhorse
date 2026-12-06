import type { Room, V2, V3 } from "./room.js";
export type LowItem = { name: string; tag: "low"; mat: "wall" | "wall_run"; positions: V3[]; faces: number[][][] };
export const LOW_TAG: string;
export function lowWall(metric: boolean): number;
export function lowItems(room: Room, height: number): LowItem[];
