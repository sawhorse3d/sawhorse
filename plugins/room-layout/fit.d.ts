import type { Room, Cab, WallKey } from "./room.js";
import type { Appliance } from "./appliancekinds.js";
export function fitRuns(room: Room, cabs: Cab[], before?: Cab[], extended?: string): Room;
export function opening(room: Room, a: Appliance): { wall: WallKey; from: number; to: number; bottom: number } | null;
export function checkSlide(room: Room, cabs: Cab[], ids: number[], delta: number): string | null;
export function followUpper(before: Room, next: Room, cabs: Cab[]): { room: Room; moves: Map<number, import("./room.js").Frame> } | { error: string };
