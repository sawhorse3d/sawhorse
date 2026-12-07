import type { Cab, FrameBox, Room, V3 } from "./room.js";
import type { Spot } from "./placespot.js";
export interface Face {
  part: "wall" | "cabinet" | "other";
  cab?: number;
  normal: V3;
  point: V3;
}
export interface Settings {
  reach: number;
  grid: number;
  near: number;
  hangAt?: number;
}
export const SELECT_FIRST: string;
export const NOT_BACK_FACE: string;
export const WALL_OR_SIDE: string;
export function placeFirst(target: string, mover: string): string;
export function against<C extends Cab>(room: Room, cabs: C[], frames: FrameBox[], selectedId: number | null, surface: Face | null, settings: Settings): { spot: Spot; cab: C } | { error: string };
