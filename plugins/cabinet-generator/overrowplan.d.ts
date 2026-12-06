import type { Sizes } from "./cabinet.js";
import type { Cab, Frame } from "./row.js";
import type { Project } from "./project.js";
import type { planCabinet } from "./trim.js";

export type Standing = Cab & { sizes: Sizes };
export interface Made {
  sizes: Sizes;
  planned: ReturnType<typeof planCabinet>;
  frame: Frame;
  over: string[];
}
export type Offer = { mode: "uppers" | "base"; error: string } | { mode: "uppers" | "base"; error?: undefined; line: string; depth: number; made: Made[]; label: string; done: string };

export function startedOver(draft: Sizes, preset: "wall" | "base" | "tall", project: Project | null, metric: boolean, name: string, width: number, depth: number | null): Sizes;

export function overRowOffer(p: { row: Standing[]; others: Standing[]; project: Project | null; draft: Sizes; metric: boolean; taken: Set<string>; say: (m: number) => string; depths?: { uppers?: number | null; base?: number | null } }): Offer | null;

export function standingIn(made: { sizes: Sizes; frame: Frame }[], others: Cab[]): string;
export const FIRST: { wall: string; base: string; tall: string };
