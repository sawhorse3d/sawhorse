// What one automatic fix is: a short text, and a pure change to the toolpath's JSON. A fix is
// decided from one toolpath's cuts (`FixContext`); it says nothing (null) unless the right value
// is the same for every layer the toolpath cuts.
import type { Cut, Link } from "./link";
import type { C2dModel, C2dToolpath } from "./model";
import type { CheckOptions } from "./options";
import { readToolpath } from "./read-toolpath";

export type Json = Record<string, unknown>;

export interface FixEdit {
  /** Plain words: "Stock to Leave 0.5 mm → 0". */
  text: string;
  /** The toolpath JSON with this fix made. Never changes its argument. */
  run: (json: Json) => Json;
}

/** Everything a fix may look at: the file as it is now, the toolpath's cuts, its JSON as it is now. */
export interface FixContext {
  m: C2dModel;
  k: Link;
  /** Every cut of this toolpath (one per layer it cuts); never empty. */
  cuts: Cut[];
  tp: C2dToolpath;
  json: Json;
  options: CheckOptions;
}
export type Decide = (x: FixContext) => FixEdit | null;

export const mm = (n: number): string => String(Number(n.toFixed(3)));

/** A depth in the form the file already uses: text with 3 decimals, or a number. */
export const depthLike = (old: unknown, v: number): string | number => (typeof old === "string" ? v.toFixed(3) : Number(v.toFixed(3)));

/** The toolpath as the rules will read it once `json` is written back (null: it would not read). */
export function reread(x: Pick<FixContext, "m" | "tp">, json: Json): C2dToolpath | null {
  const t = readToolpath(x.tp.id, json, x.m.thickness);
  return typeof t === "string" ? null : t;
}
