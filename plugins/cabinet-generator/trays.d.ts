import type { RunnerLength } from "./cabinet.js";
export interface Tray {
  n: number;
  x: number;
  y: number;
  z: number;
  /** Between its sides. */
  inside: number;
  /** The bottom of its space: the runners' heights are from here. */
  opening: number;
  /** The strip's thickness beside the runner; 0 when it runs on the cabinet's side. */
  strip: number;
  runner: RunnerLength;
}
export const HINGE_IN: number;
export function trayPlan(o: {
  zones: { z0: number; z1: number; inside: string; count: number; door: boolean }[];
  high: number;
  t: number;
  innerW: number;
  side: number;
  insideDeduct: number;
  minInside: number;
  screwHeight: number;
  bottomClearance: number;
  heightDeduct: number;
  runner: (back: number) => RunnerLength;
  say: (m: number) => string;
}): { trays: Tray[]; strips: { z0: number; z1: number; long: number; trays: number[] }[] };
