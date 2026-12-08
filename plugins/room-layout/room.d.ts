import type { Appliance } from "./appliancekinds.js";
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
  /** Walls drawn apart from the first piece; left out when there are none. */
  more?: { pts: V2[]; closed: boolean; flip: boolean }[];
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
  /** The appliance (its id) this wall run is made over: absent on any other run. */
  over?: number;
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
  /** True while the walls are not raised: flat marks on the floor only. */
  sketch?: true;
  walls: Walls;
  halves: Half[];
  top: Top;
  runs: Run[];
  openings: Opening[];
  appliances?: Appliance[];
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
  /** A farmhouse sink drawn in it, in the model. */
  sink?: { min: V3; max: V3 };
  /** The kind of run it goes on, said and not read from its box (an appliance carried by Place). */
  kind?: RunKind;
}
/** A base frame (ladder) standing in the model: its box in its own axes and where it stands. */
export interface FrameBox {
  id: number;
  name: string;
  min: V3;
  max: V3;
  world: Frame;
}
export interface Finding {
  tone: "error" | "warning" | "info";
  text: string;
  fix?: { kind: "pack" | "shorten" | "relabel" | "lower" | "place" | "change" | "heights" | "close" | "tops" | "floor" | "run" | "runs" | "tall" | "depth"; run?: string; half?: number; to?: number; cab?: number; what?: string; wall?: WallKey; cabs?: number[] };
  /** Free space on a run a cabinet could stand in: from `a` to `b` from the run's left end, and where that is in words ("at its right end"). */
  fill?: { run: string; a: number; b: number; where: string };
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
export function chainsOf(w: Walls): Walls[];
export function ownCount(w: Walls): number;
export function chainAt(w: Walls, i: number): { chain: Walls; k: number; c: number };
export function outsideEnds(w: Walls): [V2, V2][];
export function roomSide(w: Walls): 1 | -1;
export function seg(w: Walls, i: number): Seg;
export function segs(w: Walls): Seg[];
export function halfFace(h: Half, side: "a" | "b"): Seg;
export function halfOf(room: Room, key: WallKey): { half: Half; side: "a" | "b" } | null;
export function face(room: Room, key: WallKey): Seg;
export function faces(room: Room): Seg[];
export function wallName(key: WallKey): string;
export function wallLabel(key: WallKey): string;
export function backOf(key: WallKey): string | null;
export function at(g: Seg, s: number, d?: number): V2;
export function project(g: Seg, p: V2): { s: number; d: number };
export function nearestWall(room: Room, p: V2, reach: number, roomOnly?: boolean): { wall: WallKey; s: number; d: number } | null;
export function outsidePts(w: Walls): V2[];
export function spansLeft(len: number, cut: [number, number][]): [number, number][];
export function prism(poly: V2[], z0: number, z1: number): { positions: V3[]; faces: number[][][] };
export function wallPieces(room: Room, height?: number): { wall: number; poly: V2[]; z0: number; z1: number }[];
export function isLine(h: Half): boolean;
export function lineOf(room: Room, key: WallKey): Half | null;
export function halfLines(room: Room): { half: number; poly: V2[]; z0: number; z1: number }[];
export function freeAt(length: number, taken: [number, number][], block: [number, number][], w: number): number | null;
export function runTakes(r: Run, c: Cab): boolean;
export const KIND_WORD: Record<Run["kind"], string>;
export function wrongKind(r: Run, c: Cab): string;
export function isPlain(w: Frame): boolean;
export function whyNot(room: Room, r: Run, moved: Cab, others: Cab[]): string;
export function addSpot(room: Room, r: Run, c: Cab, cabs: Cab[], frames?: FrameBox[]): { t: number; frame: Frame } | null;
export const ON_FRAME: number;
/** The base frame a cabinet stands on now, or null. */
export function frameUnder(c: Cab, frames: FrameBox[]): FrameBox | null;
export function floorFor(c: Cab, frames: FrameBox[], target?: Frame | null): number;
export function floorMoves(c: Cab, frames: FrameBox[]): { id: number; dz: number }[];
export function frontLine(room: Room, r: Run, cabs: Cab[]): number;
export function halvesAcross(room: Room, r: Run): { half: number; from: number; to: number }[];
export function halfPieces(room: Room, height?: number): { half: number; poly: V2[]; z0: number; z1: number }[];
export function runRect(room: Room, r: Run): V2[];
export function runMark(room: Room, r: Run): { poly: V2[]; z0: number; z1: number };
export function sSpan(room: Room, r: Run, t0: number, t1: number): [number, number];
export function runEnds(room: Room, r: Run): { g: Seg; left: V2; length: number; forward: boolean };
export function apply(m: Frame, p: V3): V3;
export function compose(a: Frame, b: Frame): Frame;
export function invert(m: Frame): Frame;
export function frameOnRun(room: Room, r: Run, box: { min: V3; max: V3 }, t: number, z0: number, back?: number): Frame;
export function moveTo(parent: Frame, now: Frame, target: Frame): Frame;
/** A box in the model's axes once its cabinet has gone from `now` to `target`: the hull of its corners, moved with it. */
export function movedBox(box: { min: V3; max: V3 }, now: Frame, target: Frame): { min: V3; max: V3 };
export function frameFromParts(left: { min: V3; max: V3 }, right: { min: V3; max: V3 }, all: { min: V3; max: V3 }[]): { world: Frame; min: V3; max: V3 } | null;
export function cabinetFrame(world: Frame, box: { min: V3; max: V3 }, parts?: { left?: { min: V3; max: V3 }; right?: { min: V3; max: V3 }; all: { min: V3; max: V3 }[]; shown?: boolean } | null): { world: Frame; min: V3; max: V3 };
export function footprint(c: Cab): { corners: V2[]; z0: number; z1: number };
export function overlaps(p: V2[], q: V2[], tol?: number): boolean;
export function kindOf(c: Cab): RunKind;
export function alongRun(room: Room, r: Run, c: Cab): { t0: number; t1: number; back: number; front: number; z0: number; z1: number };
export function runOf(room: Room, c: Cab, fronts?: Map<string, number>): { run: Run; t0: number; t1: number } | null;
export function membership<C extends Cab>(room: Room, cabs: C[]): { byRun: Map<string, { cab: C; t0: number; t1: number; label: string }[]>; loose: C[] };
export function bareName(name: string): string;
export function labelled(label: string, name: string): string;
export function pack(length: number, widths: number[]): { t: number[]; left: number };
export function obstacleCabs(room: Room, r: Run, cabs: Cab[], mine: Cab[]): { cab: Cab; span: [number, number] }[];
export function obstacles(room: Room, r: Run, cabs: Cab[], mine: Cab[]): [number, number][];
export function applianceRunSpans(room: Room, r: Run): [number, number][];
export function wallsAt(room: Room, r: Run, a: number, b: number): { left: boolean; right: boolean };
export function spaceAt(a: number, b: number, length: number, list: { t0: number; t1: number; label: string }[], block: [number, number][], named?: { t0: number; t1: number; label: string }[]): string;
export function appliancesNamed(room: Room, r: Run): { t0: number; t1: number; label: string }[];
export function runLeft(room: Room, r: Run, list: { t0: number; t1: number }[]): number;
export function applianceBox(room: Room, a: Appliance): { box: { poly: V2[]; z0: number; z1: number }; space: { poly: V2[]; z0: number; z1: number }; opens: Appliance["opens"] } | null;
export function applianceRect(room: Room, a: Appliance, t0: number, t1: number, d0: number, d1: number, z0: number, z1: number): { poly: V2[]; z0: number; z1: number } | null;
export function cutTop(s0: number, s1: number, stop: [number, number][], over: [number, number][]): [number, number][];
export function overLinked(room: Room, a: Run, b: Run): boolean;
export function heldIds(room: Room, cabs: Cab[], byRun: Map<string, { cab: Cab }[]>): Set<number>;
export function packHeld(length: number, items: { w: number; t0: number; held: boolean }[], blocked: [number, number][]): { t: number[]; fits: boolean; short: number; moves: boolean; anyHeld: boolean; left: number };
export function packPlan(room: Room, r: Run, cabs: Cab[], byRun: Map<string, { cab: Cab; t0: number; t1: number; label: string }[]>, held?: Set<number>): { list: { cab: Cab; t0: number; t1: number; label: string }[]; block: [number, number][]; held: Set<number>; t: number[]; fits: boolean; short: number; moves: boolean; anyHeld: boolean; left: number };
export function packAround(length: number, widths: number[], blocked: [number, number][]): { t: number[]; end: number; left: number; fits: boolean };
export function onStep(p: V2, from: V2 | null, step: number): V2;
export type Caught = { kind: "wall" | "cabinet" | "inLine" | "runEnd" | "grid" | "free"; name?: string };
export function snapAlong(want: number, w: number, length: number, taken: [number, number, string?][], grid: number, near: number, runId?: string, more?: { t: number; caught: Caught }[]): { t: number; kind: "end" | "neighbour" | "grid"; caught: Caught };
export function snapOnWall(room: Room, wall: WallKey, s: number, grid: number, near: number, kind?: string, halfEnds?: boolean, more?: { s: number; caught: Caught }[]): { s: number; snapped: boolean; caught: Caught };
export function startOn(room: Room, c: Cab, p: V2, reach: number, grid: number, near: number, opt?: { cabs?: Cab[]; hangAt?: number }): { wall: WallKey; run: Run; t: number; joins: boolean; why: string; caught: Caught } | null;
export type Stood = { s0: number; s1: number; z0: number; z1: number; name: string; cab?: number };
export function standingOn(room: Room, wall: WallKey, cabs: Cab[]): Stood[];
export function sideCatches(stood: Stood[], z0: number, z1: number): { low: { s: number; caught: Caught }[]; high: { s: number; caught: Caught }[] };
export function withRun(room: Room, run: Run): Room;
export function looseRuns(room: Room, loose: Cab[], fmt: (m: number) => string): { room: Room; made: Run[]; on: number[]; left: { cab: number; text: string }[] };
export function nextRunId(runs: Run[]): string;
export function clearOfDoors(room: Room, r: Run, keep: number): Run | null;
export function uppersOver(room: Room, under: Run[], sz: Sizes): Run[];
export function tops(room: Room, cabs?: Cab[]): { name: string; poly: V2[]; z0: number; z1: number; shape?: V2[]; solid?: string }[];
export function noRun(room: Room, loose: Cab[]): { wall: WallKey; up: boolean; cabs: Cab[] }[];
export function runFor(room: Room, wall: WallKey, cabs: Cab[]): { run: Run } | { error: string };
export function check(room: Room, cabs: Cab[], fmt: (m: number) => string, project?: unknown, frames?: FrameBox[]): Finding[];
export interface Heights {
  ceiling: number;
  ceilingGap: number;
  counter: number;
  counterThickness: number;
  ladder: number;
  ladderStock: "plywood" | "lumber";
  upperBottom: number;
  cabinetTop: number;
  upperTop: number;
  upperHeight: number;
  tallTop: number;
  grid: number;
}
export function heightGrid(metric: boolean): number;
export function withGrid(raw: unknown, metric: boolean): unknown;
export function downTo(h: { grid: number }, m: number): number;
export function readHeights(raw: unknown): Heights | null;
export function withProject<D extends ReturnType<typeof defaults>>(d: D, project: unknown): D;
export function runWants(r: Run, h: Heights): { height?: number; bottom?: number };
export function runsOff(room: Room, h: Heights | null): Run[];
export function topOff(room: Room, h: Heights | null): boolean;
export function snapRuns(room: Room, h: Heights): Room;
