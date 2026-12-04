import type { Part, Sizes } from "./cabinet.js";
export type ApronKind = "none" | "k6489" | "k6488" | "k6487" | "other";
export type ApronSizes = {
  /** A farmhouse (apron-front) sink: none, one of Kohler's, or another whose sizes are typed. */
  apron: ApronKind;
  apronBody: number;
  apronDeep: number;
  apronHigh: number;
  apronDoors: number;
  apronRail: number;
};
export const APRONS: Record<"k6489" | "k6488" | "k6487", { label: string; body: number; deep: number; high: number; doors: number; rail: number; base: number; apron: number[] }>;
export const APRON_KINDS: readonly ApronKind[];
export function apronDefaults(): ApronSizes;
export function normalizeApron(s: Record<string, unknown>): ApronSizes;
export function apronOn(s: { apron?: string }): boolean;
export function apronDoorTop(s: Sizes): number;
export function apronLayout(s: Sizes, railEnd: number, wide: number): { under: number; rear: [number, number]; rail: [number, number, number, number]; posts: [number, number, number, number][] };
export function apronIssue(s: Sizes, railEnd: number, wide: number, least: number, say: (m: number) => string): string | null;
/** How far from the doors' top their pull goes, in inches. */
export function apronPull(s: { apron?: string }): number;
export const SINK: { name: string; color: [number, number, number, number] };
export function sinkShown(s: Sizes): Part[];
export function apronRows(s: Sizes, say: (m: number) => string, narrowed: boolean): [string, string, string, string, string][];
