// Types for room.js, for the TypeScript tests (src/plugins/room.test.ts). The plugin itself is
// checked from room.js's own JSDoc (plugins/tsconfig.json).
export type V2 = [number, number];
export type V3 = [number, number, number];
export interface Frame {
  linear: number[][];
  translation: V3;
}
export type RunKind = "base" | "wall" | "tall";
export type OpeningKind = "door" | "window" | "walkway";
export interface Walls {
  pts: V2[];
  closed: boolean;
  flip: boolean;
  thickness: number;
  height: number;
}
export type WallKey = number | string;
export interface Half {
  id: number;
  a: V2;
  b: V2;
  thickness: number;
  height: number;
}
export interface Top {
  on: boolean;
  thickness: number;
  overhang: number;
}
export interface Run {
  id: string;
  wall: WallKey;
  from: number;
  to: number;
  kind: RunKind;
  depth: number;
  height: number;
  bottom: number;
}
export interface Opening {
  id: number;
  wall: number;
  from: number;
  to: number;
  kind: OpeningKind;
  sill: number;
  head: number;
}
export interface Room {
  v: 1;
  walls: Walls;
  halves: Half[];
  top: Top;
  runs: Run[];
  openings: Opening[];
}
export interface Seg {
  i: WallKey;
  a: V2;
  b: V2;
  dir: V2;
  n: V2;
  u: V2;
  len: number;
  t: number;
}
export interface Cab {
  id: number;
  name: string;
  min: V3;
  max: V3;
  world: Frame;
}
export interface Finding {
  tone: "error" | "warning" | "info";
  text: string;
  fix?: { kind: "pack" | "shorten" | "relabel" | "lower"; run?: string; half?: number; to?: number };
}
type Sizes = { depth: number; height: number; bottom: number };
type Hole = { width: number; sill: number; head: number };

export const TOL: number;
export const ON_WALL: number;
export const COUNTERTOP: number;
export const MARK: number;
export const MIN_RUN: number;
export const IDENTITY: Frame;
export const LABEL: RegExp;
export function defaults(metric: boolean): { wallHeight: number; thickness: number; base: Sizes; wall: Sizes; tall: Sizes; door: Hole; window: Hole; walkway: Hole; half: { thickness: number; height: number }; top: Top; grid: number };
export function emptyRoom(metric?: boolean): Room;
export function readRoom(raw: unknown): Room | null;
export function signedArea(pts: V2[]): number;
export function wallCount(w: Walls): number;
export function roomSide(w: Walls): 1 | -1;
export function seg(w: Walls, i: number): Seg;
export function segs(w: Walls): Seg[];
export function halfFace(h: Half, side: "a" | "b"): Seg;
export function halfOf(room: Room, key: WallKey): { half: Half; side: "a" | "b" } | null;
export function face(room: Room, key: WallKey): Seg;
export function faces(room: Room): Seg[];
export function wallName(key: WallKey): string;
export function backOf(key: WallKey): string | null;
export function at(g: Seg, s: number, d?: number): V2;
export function project(g: Seg, p: V2): { s: number; d: number };
export function nearestWall(room: Room, p: V2, reach: number, roomOnly?: boolean): { wall: WallKey; s: number; d: number } | null;
export function outsidePts(w: Walls): V2[];
export function spansLeft(len: number, cut: [number, number][]): [number, number][];
export function prism(poly: V2[], z0: number, z1: number): { positions: V3[]; faces: number[][][] };
export function wallPieces(room: Room): { wall: number; poly: V2[]; z0: number; z1: number }[];
export function halfPieces(room: Room): { half: number; poly: V2[]; z0: number; z1: number }[];
export function runRect(room: Room, r: Run): V2[];
export function runMark(room: Room, r: Run): { poly: V2[]; z0: number; z1: number };
export function runEnds(room: Room, r: Run): { g: Seg; left: V2; length: number; forward: boolean };
export function apply(m: Frame, p: V3): V3;
export function compose(a: Frame, b: Frame): Frame;
export function invert(m: Frame): Frame;
export function frameOnRun(room: Room, r: Run, box: { min: V3; max: V3 }, t: number, z0: number): Frame;
export function moveTo(parent: Frame, now: Frame, target: Frame): Frame;
export function footprint(c: Cab): { corners: V2[]; z0: number; z1: number };
export function overlaps(p: V2[], q: V2[], tol?: number): boolean;
export function kindOf(c: Cab): RunKind;
export function alongRun(room: Room, r: Run, c: Cab): { t0: number; t1: number; back: number; front: number; z0: number; z1: number };
export function runOf(room: Room, c: Cab): { run: Run; t0: number; t1: number } | null;
export function membership<C extends Cab>(room: Room, cabs: C[]): { byRun: Map<string, { cab: C; t0: number; t1: number; label: string }[]>; loose: C[] };
export function bareName(name: string): string;
export function labelled(label: string, name: string): string;
export function pack(length: number, widths: number[]): { t: number[]; left: number };
export function snapAlong(want: number, w: number, length: number, taken: [number, number][], grid: number, near: number): { t: number; kind: "end" | "neighbour" | "grid" };
export function snapOnWall(room: Room, wall: WallKey, s: number, grid: number, near: number, kind?: string): { s: number; snapped: boolean };
export function nextRunId(runs: Run[]): string;
export function clearOfDoors(room: Room, r: Run, keep: number): Run | null;
export function uppersOver(room: Room, under: Run[], sz: Sizes): Run[];
export function tops(room: Room): { name: string; poly: V2[]; z0: number; z1: number }[];
export function check(room: Room, cabs: Cab[], fmt: (m: number) => string): Finding[];
