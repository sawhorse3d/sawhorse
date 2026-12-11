import type { Sizes } from "./cabinet.js";
import type { Cab, Frame, Place } from "./row.js";
import type { Checked } from "./trim.js";

export const CORNER_REACH: number;
export function stripDefault(end: { blind: string }, place: Place | "apart"): boolean;
export function cornerPlace(
  end: Cab & { sizes: Sizes; name: string },
  made: Sizes,
  place: Place | "apart",
  filler: number,
  on: boolean,
  metric: boolean,
  say?: (metres: number) => string,
): { error: string | null; sizes: Sizes; frame: Frame | null };
export function blindChecks(row: Checked[], all: Checked[], metric: boolean, say?: (metres: number) => string): string[];
export function blindFixes(row: Checked[], all: Checked[]): { id: number; name: string; side: "left" | "right"; width: number }[];
export function checksAround(row: Checked[], all: Checked[], metric: boolean, say?: (metres: number) => string): string[];
