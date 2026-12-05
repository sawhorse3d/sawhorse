import type { Sizes } from "./cabinet.js";
import type { Cab } from "./row.js";

/** The gap a front keeps from a deeper neighbour, a wall or a corner: 2 1/2 in (JLC). */
export const CLEARANCE: number;

export interface Obstacle {
  name: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  cab: boolean;
  turned: boolean;
  /** How far its fronts stand out from its carcass: 0 or absent for a wall or an appliance. */
  proud?: number;
}
export interface Front {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y: number;
}
export interface Leaf extends Front {
  hinge: "left" | "right";
  pair: boolean;
  blind: boolean;
  no: number;
}
export interface Zones {
  leaves: Leaf[];
  drawers: Front[];
  doorBands: number;
}
export interface Self {
  name: string;
  zones: Zones;
  travel: number;
  runner: string;
  blind: { x0: number; x1: number } | null;
}
export interface Line {
  text: string;
  why: string;
  fix?: "hinge";
}

export function obstaclesOf(own: Cab, others: (Cab & { sizes?: Sizes })[], solids: { name: string; min: number[]; max: number[] }[]): Obstacle[];
export function drawerHit(front: Front, travel: number, obstacles: Obstacle[]): { ob: Obstacle; at: number } | null;
export function doorHit(leaf: Leaf, obstacles: Obstacle[]): { ob: Obstacle; dist: number; radius: number } | null;
export function sideGap(leaf: Front, side: "left" | "right", obstacles: Obstacle[], turned: boolean): { ob: Obstacle; gap: number } | null;
export function frontLines(self: Self, obstacles: Obstacle[], say: (m: number) => string): Line[];
