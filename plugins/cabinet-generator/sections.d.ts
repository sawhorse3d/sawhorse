import type { Sizes } from "./cabinet.js";
export type Inside = "trays" | "shelves" | "drawers";
export type SectionFront = "door" | "shared" | "open";
export type SectionSizes = {
  /** A cabinet in sections, bottom to top: how many, and each one's inside, count, height (the top one takes the rest) and front. */
  sections: number;
  sec1In: Inside;
  sec1Count: number;
  sec1High: number;
  sec1Front: SectionFront;
  sec2In: Inside;
  sec2Count: number;
  sec2High: number;
  sec2Front: SectionFront;
  sec3In: Inside;
  sec3Count: number;
  sec3High: number;
  sec3Front: SectionFront;
  sec4In: Inside;
  sec4Count: number;
  sec4High: number;
  sec4Front: SectionFront;
  /** How tall a pull-out tray's sides are. */
  trayHigh: number;
  /** One box, a fixed shelf between two sections; or each section a box of its own, stacked ("boxes"). */
  stack: "one" | "boxes";
};
export interface Section {
  inside: Inside;
  count: number;
  high: number;
  front: SectionFront;
}
/** A front and the opening behind it. `f0` and `f1`: where the front's edge lines are, when they are not the opening's. */
export interface Band {
  z0: number;
  z1: number;
  f0?: number;
  f1?: number;
  kind: "drawer" | "door" | "apron" | "open";
}
export const MOST_SECTIONS: number;
export function sectionDefaults(metric: boolean): SectionSizes;
export function normalizeSections(s: Record<string, unknown>, metric: boolean): SectionSizes;
export function sectionsOf(s: Sizes): Section[];
export function stacked(s: Sizes): boolean;
export function hasDoors(s: Sizes): boolean;
export function hasFaces(s: Sizes): boolean;
export function hasBoxes(s: Sizes): boolean;
export function takesShelves(s: Sizes): boolean;
export function hasShelves(s: Sizes): boolean;
export function sectionsIssue(s: Sizes): string | null;
export function sectionLayout(s: Sizes, kick: number, floor: number, ceiling: number): string | { zones: { z0: number; z1: number; inside: string; count: number; door: boolean }[]; dividers: number[]; seams: number[]; bands: Band[] };
export function fitSections(s: Sizes): Sizes;
export function sectionsText(s: Sizes): string;
