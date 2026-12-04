import type { Room, Run, WallKey } from "./room.js";
type Sz = { depth: number; height: number; bottom: number };
export function freeAlong(room: Room, key: WallKey, kind: Run["kind"], sz: Sz): [number, number][];
export function runsAlong(room: Room, key: WallKey, kind: Run["kind"], sz: Sz): { runs: Run[]; why: string };
