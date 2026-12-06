// "Re-nest for my bit": the Kerf and Trim that space the parts for the profile bit chosen in CNC
// setup, and the one line the Nesting section shows when they are not. The check itself is
// `spacingShort` in cnc.ts; this is what to set and how to say it.
import type { Nesting } from "../kernel/types";
import { routerHasNeighbours, spacingNeeded, spacingShort, type SpacingBit } from "./cnc";
import { fineU, sizeUnit, type Units } from "./format";

const IN = 0.0254;
/** Kerf is set in whole 1/64 in (inch documents) or 0.5 mm (metric ones). */
export const kerfStep = (metric: boolean) => (metric ? 0.0005 : IN / 64);
/** The least Trim a CNC sheet gets, 1/2 in or 13 mm: the room for a sheet set down by hand, which
 * is not square to the machine, or full size, to better than that. Every part is that far inside
 * the sheet's edge, so one up to that far out still gives whole parts. */
// 13 mm: the owner's rule, never under 1/2 in (12.7 mm): a sheet set down by hand can sit 1/2 in out of square on the bed. 12 mm is 0.472 in.
export const trimMin = (metric: boolean) => (metric ? 0.013 : IN / 2);

/** The router sheet with the least margin, when that is under `trimMin` (null: every router sheet
 * with a part has it). A part nearer the edge runs off a sheet that is a little out of square. */
export function marginShort(n: Nesting, metric: boolean): { trim: number; need: number } | null {
  const need = trimMin(metric);
  const trims = n.pieces.filter((p) => !p.saw && p.placements.length > 0).map((p) => p.trim);
  const trim = Math.min(...trims);
  return trims.length && trim < need - 1e-9 ? { trim, need } : null;
}

/** The margin's one line, for the Nesting section and the export's block. */
export function marginText(short: { trim: number; need: number }, units: Units): string {
  return `${short.trim > 0 ? `${fineU(short.trim, units)} at the sheet's edge` : "No margin at the sheet's edge"}; a sheet out of square needs ${fineU(short.need, units)}.`;
}

/** The gap for a bit: `spacingNeeded`, rounded up to the next step. 1/4 in gives 5/16 in, 6 mm gives 8 mm. */
export function renestKerf(bit: number, metric: boolean): number {
  const step = kerfStep(metric);
  return Math.ceil(spacingNeeded(bit) / step - 1e-9) * step;
}

/** The nesting settings that space parts for `bit`; Trim only grows. */
export function renestPatch(bit: number, metric: boolean, trim: number): { kerf: number; trim: number } {
  return { kerf: renestKerf(bit, metric), trim: Math.max(trim, trimMin(metric)) };
}

export interface SpacingLine {
  text: string;
  /** What the button beside it does: re-nest for the bit, or open CNC setup to choose one. */
  action: "renest" | "cnc";
}

/** The one line above the diagrams, or null when the parts are far enough apart (or no router
 * sheet has two parts) and far enough inside the sheet's edge. */
export function spacingLine(n: Nesting, bit: SpacingBit | null, units: Units): SpacingLine | null {
  if (!routerHasNeighbours(n)) return null;
  if (!bit) return { text: "Choose the bit that cuts the outlines.", action: "cnc" };
  const short = spacingShort(n, bit.diameter);
  if (short) return { text: `Parts are ${fineU(short.gap, units)} apart; your ${fineU(bit.diameter, units)} bit needs ${fineU(short.need, units)}.`, action: "renest" };
  const margin = marginShort(n, sizeUnit(units) === "mm");
  return margin ? { text: marginText(margin, units), action: "renest" } : null;
}
