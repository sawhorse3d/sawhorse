import type { Opening, Room, Run, V2 } from "./room.js";
export function addWalls(room: Room, pts: V2[], closed: boolean): Room;
export function removeWall(room: Room, i: number): Room;
export function flipWalls(room: Room, i: number): Room;
export function freeEnds(room: Room): V2[];
export function standingOn(room: Room, i: number, only?: boolean): { runs: Run[]; openings: Opening[] };
export function goesLine(room: Room, i: number, only?: boolean): string;
export function removeRoomLine(room: Room): string;
