import type { Room, V2 } from "./room.js";
export function addWalls(room: Room, pts: V2[], closed: boolean): Room;
export function removeWall(room: Room, i: number): Room;
export function flipWalls(room: Room, i: number): Room;
export function freeEnds(room: Room): V2[];
