import type { Cab, Room } from "./room.js";
// Types for tips.js, for the TypeScript tests (src/plugins/room-tips.test.ts).
export const MOST: number;
export function tips(room: Room, cabs: Cab[], fmt: (m: number) => string, project?: unknown): { text: string; more: string }[];
