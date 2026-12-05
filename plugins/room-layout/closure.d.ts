import type { Room } from "./room.js";
export function closure(room: Room): { closed: boolean; gap: number | null; by: number | null };
export function disagree(room: Room): { a: number; b: number; la: number; lb: number }[];
export function setWallLength(room: Room, i: number, len: number): Room | null;
export function closeGap(room: Room): { room: Room } | { error: string };
export function lengthChange(room: Room, p: { wall: number } | { half: number }, metres: number, fmt: (m: number) => string): { room: Room; title: string } | { error: string };
export function sketchFindings(room: Room, fmt: (m: number) => string): import("./room.js").Finding[];
