// "Save a fixed copy": the file with every automatic fix made (fix.ts), written as a new Carbide
// Create file (sqlite-write.ts). The original is never changed. The stored G-code is dropped from
// the copy, because it was made from the old settings: Carbide Create makes it again when the copy
// is opened and saved. Fails closed: the copy is checked again here, and if it has a problem the
// original did not have, or a fix did not take, nothing is returned.
import { zlibSync } from "fflate";
import { checkC2d } from "./check";
import { planFixes, type C2dFix } from "./fix";
import { buildModel, readSource } from "./model";
import { DEFAULT_OPTIONS, type CheckOptions } from "./options";
import { problemLine, type C2dResult } from "./problem";
import { rewriteSqlite, type RowChange } from "./sqlite-write";

export interface FixedCopy {
  /** What was changed, in plain words. */
  fixes: C2dFix[];
  /** The new file's bytes. */
  file: Uint8Array;
  /** The check of the new file: what is left for the person, if anything. */
  result: C2dResult;
  /** The sheet thickness in the file's Job Setup, which every depth fix relies on (mm). */
  thickness: number | null;
}

/** Thrown when a fixed copy cannot be made safely; nothing is written. */
export class CannotFixError extends Error {}

/** The G-code Carbide Create keeps in the file (in its `sqlar` table), made from the old settings. */
const STORED_GCODE = "gcode.egc";

/** Keys in order, at every depth, as Carbide Create writes them. */
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (typeof v !== "object" || v === null) return v;
  const o = v as Record<string, unknown>;
  return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sorted(o[k])]));
}

/** An item's JSON as the file keeps it: 4-space indent, a last newline, UTF-8. */
const jsonBytes = (json: Record<string, unknown>): Uint8Array => new TextEncoder().encode(`${JSON.stringify(sorted(json), null, 4)}\n`);

/** The file with every automatic fix made, or null when there is nothing it can fix. The fixes
 * and both checks use the person's check settings. */
export function fixedCopy(file: Uint8Array, options: CheckOptions = DEFAULT_OPTIONS): FixedCopy | null {
  const src = readSource(file);
  const plan = planFixes(src, options);
  if (!plan.fixes.length) return null;

  const changes: RowChange[] = [...plan.apply()].map(([rowid, json]) => {
    const raw = jsonBytes(json);
    return { table: "items", rowid, set: { data: zlibSync(raw), sz: raw.length, name: String(json.type) } };
  });
  let out: Uint8Array;
  try {
    out = rewriteSqlite(file, changes, [{ table: "sqlar", where: { column: "name", equals: STORED_GCODE } }]);
  } catch (e) {
    throw new CannotFixError(`the copy could not be written (${e instanceof Error ? e.message : "unknown"})`);
  }

  // Each problem line may appear in the copy no more often than it did in the original.
  const before = new Map<string, number>();
  for (const p of checkC2d(file, options).problems) before.set(problemLine(p), (before.get(problemLine(p)) ?? 0) + 1);
  const result = checkC2d(out, options);
  for (const p of result.problems) {
    const left = (before.get(problemLine(p)) ?? 0) - 1;
    if (left < 0) throw new CannotFixError("the copy has a problem the original did not");
    before.set(problemLine(p), left);
  }
  if (planFixes(readSource(out), options).fixes.length) throw new CannotFixError("a fix did not take");
  return { fixes: plan.fixes, file: out, result, thickness: buildModel(src).thickness };
}
