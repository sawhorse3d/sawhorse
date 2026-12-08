/** A project sheet: its name ("" for the unnamed main one) and caliper thickness (metres). */
export interface ProjectStock {
  name: string;
  thickness: number;
}
/** The laminate facing: measured thickness (metres) and name. */
export interface ProjectFacing {
  thickness: number;
  name: string;
}
export interface Heights {
  ceiling: number;
  ceilingGap: number;
  counter: number;
  counterThickness: number;
  ladder: number;
  ladderStock: "plywood" | "lumber";
  upperBottom: number;
}
export interface DoorPull {
  type: "vertical" | "horizontal" | "none";
  spacing: number;
  end: number;
  edge: number;
}
export interface DrawerPull {
  type: "center" | "top" | "none";
  spacing: number;
  fromTop: number;
  twoAt: number;
}
export interface ProjectPulls {
  hole: number;
  base: DoorPull;
  wall: DoorPull;
  tall: DoorPull;
  drawer: DrawerPull;
  saved: { name: string; spacing: number }[];
}
export interface Project {
  v: 1;
  stocks: ProjectStock[];
  base: "toekick" | "frame";
  facing: ProjectFacing | null;
  box: number | null;
  back: number | null;
  /** Absent: the stored project has none; null: it had some that make no sense (ignored). */
  heights?: Heights | null;
  /** Absent: the stored project sets no pulls (or they make no sense: ignored whole). */
  pulls?: ProjectPulls;
  /** The step heights are rounded down to (heightGrid), when read with the document's units. */
  grid?: number;
  /** New cabinets' Shop sizes step (1/32 in, 1 mm), when the project sets it and was read with the document's units. */
  shopStep?: number;
}
export const NAME_MAX: number;
export const MAX_STOCKS: number;
export function cleanName(v: unknown): string | null;
export function readProject(raw: unknown, metric?: boolean): Project | null;
export function readPulls(raw: unknown): ProjectPulls | null;
export function inFinish<M extends { name: string; color: [number, number, number, number] }>(list: M[], finishes: unknown): M[];
export function withoutKick<S extends { base: string; height: number; toeKick: number }>(s: S): S;
export function facingPatch(facing: ProjectFacing): { band: true; bandCount: 1; band1Size: "custom"; band1Thick: number; band1Name: string; bandFronts: "1"; bandCarcass: "1"; bandShelves: "1" };
export function heightGrid(metric: boolean): number;
export function shopPatch(project: { shopStep?: number } | null): { shopStep?: number };
export function heightsOf(h: Heights, base: "toekick" | "frame", grid?: number): { cabinetTop: number; baseBox: number; upperTop: number; upperHeight: number; tallBox: number };
export function heightKind(s: { top: string; nailers: string; height: number }): "base" | "wall" | "tall";
export function projectHeight(project: { heights?: Heights | null; base: "toekick" | "frame"; grid?: number } | null, kind: "base" | "wall" | "tall"): number | null;
export function ladderFor<T extends { height: number }>(draft: T, project: { heights?: Heights | null; base: "toekick" | "frame" } | null): T;
export function ladderStart(project: { heights?: Heights | null; base: "toekick" | "frame" } | null, kept: unknown, lumber: Record<string, unknown>): Record<string, unknown>;
