import type { V2 } from "./room.js";
export interface Top {
  name: string;
  poly: V2[];
  z0: number;
  z1: number;
}
export const SQ_FT: number;
export function unionArea(polys: V2[][]): number;
export function topAreas(list: Top[]): { lines: { name: string; area: number }[]; sum: number; total: number };
export function sayArea(m2: number, metric: boolean): string;
export function topsStale(want: Top[], solids: { name: string | null; min: number[]; max: number[] }[]): boolean;
