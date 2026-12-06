export const PLACES: string[];
export function readPlace(v: unknown): string;
export function readLength(v: unknown, fallback: number, zero?: boolean): number;
export function generateLabel(place: string, anchor: string | null, editing: boolean): string;
