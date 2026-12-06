// Types for lights.js, for the TypeScript tests (src/plugins/lights.test.ts). The plugin itself is
// checked from lights.js's own JSDoc (plugins/tsconfig.json).
import type { Cab, Room, Run } from "./room.js";
export const GAUGES: readonly { awg: number; ohmsPerKft: number }[];
export const DROP: number;
export const MARGIN: number;
export const END: number;
export const JOIN: number;
export const SLACK: number;
export const SERVICE: number;
export const DATA_M: number;
export const HEADER: number;
export const SILL: number;
export const BOTTOM_PLATE: number;
export const TOP_PLATES: number;
export const TIED_WHY: string;
export function class2Watts(volts: number): number;
export function driverWatts(volts: number): number;
export interface Strip {
  label: string;
  volts: number;
  wPerM: number;
  cutMm: number;
  widthMm: number;
  feedM: number;
  reelM: number;
  data: boolean;
  source: string;
}
export const STRIPS: Record<string, Strip>;
export function stripError(s: Strip): string | null;
export interface Member {
  cab: Cab;
  t0: number;
  t1: number;
  label: string;
}
export function wallDistance(room: Room, a: number, b: number): number;
export function wirePath(room: Room, a: number, za: number, b: number, zb: number, rise?: number): number;
export function litLengths(room: Room, byRun: Map<string, Member[]>, skip?: Set<string>): { run: Run; labels: string[]; t0: number; t1: number; z0: number; z1: number }[];
export function gaugeFor(metres: number, amps: number, volts: number): { awg: number; drop: number; pct: number } | null;
export interface Section {
  piece: number;
  end: "left" | "right";
  from: number;
  length: number;
  watts: number;
  amps: number;
  wire: number;
  gauge: { awg: number; drop: number; pct: number } | null;
  driver: number;
}
export interface Lit {
  id: string;
  run: string;
  labels: string[];
  span: number;
  strip: number;
  pieces: number;
  watts: number;
  amps: number;
  feedEnd: "left" | "right" | "both";
  parts: number;
  sections: Section[];
  data: number | null;
  overCounter: number | null;
  underCeiling: number;
  error: string | null;
  warnings: string[];
}
export interface Driver {
  watts: number;
  load: number;
  sections: string[];
}
export function planLights(room: Room, byRun: Map<string, Member[]>, opts: { strip: Strip; driverAt: string; skip?: string[] }): { error: string | null; lit: Lit[]; drivers: Driver[]; driverWatts: number; reels: number; buy: { item: string; qty: string }[] };
