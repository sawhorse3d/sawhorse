import type { Cab, Frame } from "./row.js";

/** The narrowest cabinet worth making: 9 in. */
export const MIN_UPPER: number;

/** A cabinet of the row with its kind (project.js heightKind). */
export type RowCab = Cab & { kind: "base" | "wall" | "tall" };

/** A span along the row (its first cabinet's x) that gets one new cabinet, with the cabinets it covers. */
export interface Span {
  x0: number;
  x1: number;
  over: string[];
}

export function spansOverRow(row: RowCab[], take: "base" | "wall", min?: number): { spans: Span[]; skipped: { name: string; why: string }[]; open: { label: string; width: number }[] };

export function framesOverRow(row: RowCab[], spans: Span[], depth: number, bottom: number): Frame[];
