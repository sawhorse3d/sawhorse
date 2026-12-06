import type { Cab, Room, Run } from "./room.js";

type Sizes = Record<"base" | "wall" | "tall", { depth: number; height: number; bottom: number }>;

export function tallOnBase(room: Room, cabs: Cab[], byRun?: Map<string, { cab: Cab; t0: number; t1: number; label: string }[]>): { cab: Cab; run: Run; label: string; t0: number; t1: number }[];
export const tallLine: (name: string, run: string) => string;
export const tallButton: (name: string) => string;
export function toTallRun(room: Room, cabs: Cab[], cabId: number, fmt: (m: number) => string, sizes?: Sizes): { room: Room; run: Run; made: boolean; title: string; said: string } | { error: string };
