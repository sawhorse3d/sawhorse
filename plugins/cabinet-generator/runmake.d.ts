import type { Sizes } from "./cabinet.js";
import type { Project } from "./project.js";
import type { Cab, Frame } from "./row.js";
import type { planCabinet } from "./trim.js";

export type Kind = "base" | "wall" | "tall";
export const MOST: number;
export const MOST_MADE: number;
export const STANDARD: Record<Kind, number[]>;
export const NARROWEST: number;
export function standardPacks(length: number, widths: number[]): number[][];
export function readOffers(data: unknown): { kind: Kind; length: number; counts: number[] };
export function planned(kind: Kind, draft: Sizes, project: Project | null, metric: boolean, name: string, width: number): { sizes: Sizes; planned: ReturnType<typeof planCabinet> };
export function runOffers(data: unknown, at: { draft: Sizes; project: Project | null; metric: boolean }): { offers: { count: number; width: number; depth: number; height: number }[]; packs?: { widths: number[]; depth: number; height: number }[]; why?: string };
export function readMake(data: unknown): { kind: Kind; count: number; width: number; widths: number[]; frames: Frame[]; labels: string[]; title: string };
export function planMake(
  data: unknown,
  at: { draft: Sizes; project: Project | null; metric: boolean; others: Cab[]; taken: Set<string> },
): { title: string; kind: Kind; ladder: boolean; lowerCount?: number; made: { sizes: Sizes; planned: ReturnType<typeof planCabinet>; frame: Frame; name: string }[] };
