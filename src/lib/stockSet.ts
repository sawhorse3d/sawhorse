// #58 (ADR-0014): which built-in stock set a document gets. A document takes the set of the
// units in force (what the unit chip shows) when it is made, and follows a units change only
// while it is untouched; Built-in stock puts back the set of the units in force. The kernel
// knows no display units, so the app names the set: in the new document's request and in
// `reset_stock_library`'s `set`.
import type { KernelOp, StockSet } from "../kernel/types";
import type { UnitSystem } from "./units";

/** The set a unit system's documents start from: millimetres, centimetres and metres are
 * metric; fractional inches, decimal inches and feet and inches are inch. */
export function stockSetOf(units: UnitSystem): StockSet {
  return units === "mm" || units === "cm" || units === "m" ? "metric" : "inch";
}

/** Built-in stock in these units: the metric set by name, the inch set as the plain reset
 * every older log holds (no `set`). */
export function resetStockOp(units: UnitSystem): KernelOp {
  return stockSetOf(units) === "metric" ? { op: "reset_stock_library", set: "metric" } : { op: "reset_stock_library" };
}

/** A document the app made new (start, New, Close, an empty `.skp`): its set, and the log
 * hash it had then, which covers every op logged since (Undo and Redo included). */
export interface Fresh {
  set: StockSet;
  logHash: string;
}

/** What the untouched test reads of the document now. */
export interface DocNow {
  log_hash: string;
  can_undo: boolean;
  can_redo: boolean;
}

/** Untouched: untitled, nothing in its log but the ops that made it, nothing to undo or redo. */
export function untouched(fresh: Fresh | null, state: DocNow | null | undefined, untitled: boolean): boolean {
  return !!fresh && !!state && untitled && state.log_hash === fresh.logHash && !state.can_undo && !state.can_redo;
}

/** The set to make the document again in when the units change to `next`, or null when the
 * units change leaves the document as it is (it has an edit or a file, or the set is the same). */
export function remakeIn(next: UnitSystem, fresh: Fresh | null, state: DocNow | null | undefined, untitled: boolean): StockSet | null {
  const set = stockSetOf(next);
  if (!fresh || set === fresh.set) return null;
  return untouched(fresh, state, untitled) ? set : null;
}
