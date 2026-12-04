import type { Sizes } from "./cabinet.js";
import type { Cab, Frame } from "./row.js";

export function deadSide(place: string): "right" | "left" | null;
export function deadCorner(
  end: Cab & { sizes: Sizes; name: string },
  made: Sizes,
  side: "right" | "left",
  F: number,
  metric: boolean,
  say?: (metres: number) => string,
): { error: string | null; endSizes: Sizes; sizes: Sizes; frame: Frame | null };
