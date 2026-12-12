import type { Sizes } from "./cabinet.js";
import type { Cab, Frame } from "./row.js";

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}
export type RunBox = { name: string } & Box;
export function boxOf(inv: Frame, c: Cab, pieces?: boolean, proud?: number, localZ?: boolean): Box;
export function stripBox(solid: { min: number[]; max: number[] }, faces: { normal: number[]; centroid: number[] }[], world: Frame): Box | null;
export function runUnder(row: Cab[], runs: RunBox[]): RunBox | null;
export function runGaps(row: Cab[], run: RunBox, others: (Cab & { sizes?: Sizes })[], blockers?: (Box & { name: string })[]): { left: { gap: number; stop: string }; right: { gap: number; stop: string }; x0: number; x1: number };
export function solidBlocker(world: Frame, s: { min: number[]; max: number[] }, name: string, localZ?: boolean): Box & { name: string };
