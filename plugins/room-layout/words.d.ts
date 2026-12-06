export function spanStatus(o: { walls: boolean; first: boolean; kindName: string; plural?: boolean; missed?: boolean; reach?: string }): string;
export function nothingNear(reach: string): string;
export function topSetLine(height: string): string;
export const NO_WALL: string;
export function roomStatus(o: { planned: boolean; errors: number; placed: number; runs: number }): string;
export function overlapLine(kind: string, wall: string): string;
export function onlyLeftLine(left: string, wall: string, what: string): string;
export function placeNo(name: string, why: string): string;
export function noRoomLine(width: string, name: string): string;
