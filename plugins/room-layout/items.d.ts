import type { Cab, Room, V3 } from "./room.js";
export interface Item {
  name: string;
  tag: "walls" | "runs" | "tops";
  mat: "wall" | "wall_run" | "top" | "base" | "tall";
  positions: V3[];
  faces: number[][][];
}
export function roomItems(room: Room, cabs?: Cab[]): Item[];
