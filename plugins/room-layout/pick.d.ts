import type { Room, V2, WallKey, Seg } from "./room.js";
export type Pick = { wall: number } | { half: number };
export function wallUnder(room: Room, p: V2, reach: number): WallKey | null;
export function pickOf(room: Room, key: WallKey): Pick | null;
export function pickFrom(room: Room, editWall: string, editHalf: string): Pick | null;
export function facesOf(room: Room, p: Pick): Seg[];
export function lengthOf(room: Room, p: Pick): number | null;
export function nameOf(room: Room, p: Pick): string;
export function pickStatus(room: Room, picked: Pick | null, hover: WallKey | null): string;
