import type { Room, Run, Cab, V2 } from "./room.js";
export declare function axis(room: Room, wall: Run["wall"]): {
  g: import("./room.js").Seg;
  len: number;
  x: (p: V2) => number;
  span: (r: Run) => [number, number];
  ends: (x0: number, x1: number) => { from: number; to: number };
  poly: (x0: number, x1: number, depth: number) => V2[];
};
export declare const shares: (a: Run, b: Run) => boolean;
export declare function inOpening(room: Room, ax: ReturnType<typeof axis>, wall: Run["wall"], x0: number, x1: number, z0: number, z1: number): Room["openings"][number] | null;
export declare function blocker(room: Room, cabs: Cab[], skip: number, ax: ReturnType<typeof axis>, x0: number, x1: number, depth: number, z0: number, z1: number, from: number, right: boolean): { name: string; gap: number; cab: boolean } | null;
