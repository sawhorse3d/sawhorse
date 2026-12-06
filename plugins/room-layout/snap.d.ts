import type { Caught } from "./room.js";
export function readSnap(saved: unknown, d: { snapOn: boolean; snapNear: number }): { snapOn: boolean; snapNear: number };
export function nearOf(s: { snapOn: boolean; snapNear: number }): number;
export function gridOf(s: { snapOn: boolean; grid: number }): number;
export function caughtLine(c: Caught | undefined): string;
export function penTail(how: string | undefined, step: number): string;
export function sayAfter(line: string): string;
export function snapDefaults(metric: boolean): { snapOn: boolean; snapNear: number };
