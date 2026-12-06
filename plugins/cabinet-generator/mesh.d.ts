export type V3 = [number, number, number];
export interface Prism {
  min: V3;
  max: V3;
  /** What makes this cut, and the setting that removes it (the shop sheet's outline list). */
  why?: string;
  fix?: string;
  /** A cut that runs out of an edge under a band: the band goes on over it and is routed out after. */
  trimOut?: boolean;
}
export interface Hole {
  axis: 0 | 1 | 2;
  at: number;
  inward: 1 | -1;
  center: [number, number];
  radius: number;
  depth: number;
  sides?: number;
  /** Comes out of the opposite face (`depth` is the thickness). */
  through?: boolean;
}
export interface Mesh {
  name: string;
  positions: V3[];
  faces: number[][][];
  merge_coplanar: boolean;
}
export function partMesh(name: string, size: V3, prisms?: Prism[], holes?: Hole[]): Mesh;
export function audit(mesh: Mesh): { problems: string[]; volume: number; lo: V3; hi: V3 };
