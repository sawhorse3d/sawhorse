export type Seen = { all: number[]; onRun: number[] };
export function deletedFromRun(before: Seen | null, cabs: number[], nodes: { has(id: number): boolean }, doc: { canRedo: boolean; inside: boolean }): boolean;
export const REFIT_TITLE: string;
export function refitLine(tops: boolean, labels: number): string;
