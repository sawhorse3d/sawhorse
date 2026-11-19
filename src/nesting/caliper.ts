// "Measured with calipers?": the sheets a CNC file is cut from, asked about once. A sheet's
// thickness in the stock library is often a nominal one (23/32 in for 3/4 plywood), and every
// dado is cut to it. The answer is kept on this device per stock name and thickness, so it is
// asked again only when a thickness changes.
import type { Nesting } from "../kernel/types";
import type { NestProblem } from "./cnc";
import { sizeUnit, type Units } from "./format";

const KEY = "sawhorse.caliper-ok";
const IN = 0.0254;

/** What is remembered for a stock at a thickness (to 0.01 mm). */
export const caliperKey = (stock: string, thickness: number) => `${stock}|${(thickness * 1000).toFixed(2)}`;

export function confirmedSheets(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function rememberSheets(keys: readonly string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...confirmedSheets(), ...keys])]));
  } catch {
    /* storage blocked: asked again next time */
  }
}

/** A thickness as the calipers read it: 0.719 in, 18.26 mm. */
function caliper(t: number, units: Units): string {
  return sizeUnit(units) === "in" ? `${(t / IN).toFixed(3)} in` : `${(t * 1000).toFixed(2)} mm`;
}

/** The router's sheets not yet confirmed, each stock and thickness once; their keys are what
 * "Yes, cut" remembers. */
export function caliperProblems(n: Nesting, units: Units, confirmed: ReadonlySet<string> = confirmedSheets()): { problems: NestProblem[]; keys: string[] } {
  const seen = new Map<string, NestProblem>();
  for (const p of n.pieces) {
    if (p.saw || p.kind !== "sheet") continue;
    const key = caliperKey(p.stock, p.thickness);
    if (confirmed.has(key) || seen.has(key)) continue;
    seen.set(key, { kind: "measure", tag: "", name: "Cut from", text: `${p.stock} = ${caliper(p.thickness, units)}` });
  }
  return { problems: [...seen.values()], keys: [...seen.keys()] };
}
