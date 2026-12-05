import type { V2 } from "./room.js";
export type How = "end" | "lined" | "face" | "square" | "free" | "step";
export type Pen = { p: V2; how: How; end?: V2; guide?: V2; dir?: V2 };
export const CATCH_END_IN: number;
export const CATCH_LINE_IN: number;
export function lockDir(d: V2, prev?: V2 | null): V2;
export function penPoint(p: V2, o: { from: V2 | null; ends: V2[]; faces?: [V2, V2][]; prev?: V2 | null; step: number; free?: boolean; catchEnd: number; catchLine: number }): Pen;
export function ring(c: V2, r: number): V2[];
