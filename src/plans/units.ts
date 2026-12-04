// How the plans write a length: the app's own formatter in the document's units. The data stays
// in metres and exact; only the text is rounded (a leading "~ " marks a rounded size).
import { formatLength, formatLengthExact, unitInfo, type UnitSystem } from "../lib/units";
import type { ReviewInput } from "../review/packet";

export interface Lengths {
  /** A length as the document shows it ("23 7/8", "~ 23 15/16", "607.5"). */
  len: (m: number) => string;
  /** The same, never rounded further than 1/64 in or 0.0001 mm. */
  exact: (m: number) => string;
  /** The unit in words ("fractional inches"), for a page's footer. */
  unit: string;
  /** Short unit ("in", "mm") for a column's head. */
  short: string;
}

const known = (id: string): UnitSystem => {
  try {
    unitInfo(id as UnitSystem);
    return id as UnitSystem;
  } catch {
    return "frac-in";
  }
};

/** The writer for a document's input: its `format` when the app passes one, else `formatLength`. */
export function lengths(input: Pick<ReviewInput, "units" | "format">): Lengths {
  const id = known(input.units);
  const info = unitInfo(id);
  return { len: input.format ?? ((m) => formatLength(m, id)), exact: (m) => formatLengthExact(m, id), unit: info.name, short: info.short };
}

/** "2026-12-03". */
export const dateText = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
