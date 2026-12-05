import type { Sizes } from "./cabinet.js";
import type { RunBox } from "./runfill.js";
import type { Checked } from "./trim.js";

export interface Offer {
  id: "filler" | "scribe" | "wider" | "panel" | "new";
  label: string;
  help?: string;
  sizes?: Sizes;
  used: number;
  shift: number;
  width?: number;
}
export interface End {
  side: "left" | "right";
  gap: number;
  stop: string;
  line: string;
  why?: string;
  offers: Offer[];
}
export function withUnit(shown: string, system: string, short: string): string;
export function lineOf(run: string, side: "left" | "right", gap: number, stop: string, fmt: (m: number) => string): string;
export function fillOffers(a: { row: Checked[]; run: RunBox; others: Checked[]; metric: boolean; fmt: (m: number) => string; draft?: Sizes; blockers?: (Box & { name: string })[] }): End[];
