import type { OpeningKind, Room, V2 } from "./room.js";
export type PaintKind = "wall" | "half" | "line" | "walkway" | "door" | "window";
export type Stroke = { a: V2; b: V2; kind: PaintKind };
export const PAINT_KINDS: readonly (readonly [PaintKind, string])[];
export function isPaintKind(k: unknown): k is PaintKind;
export function isOpeningKind(k: PaintKind): k is OpeningKind;
export function paintRoom(
  room: Room,
  strokes: Stroke[],
  o: { closed: boolean; half: { thickness: number; height: number }; sizes: Record<OpeningKind, { sill: number; head: number }> },
): { room: Room; walls: number; halves: number[]; openings: number; clamped: number | null } | { error: string };
