// "Save a fixed copy": which problems in a Carbide Create file can be fixed automatically, and what
// the fixed toolpath settings are. A pure plan: it reads the items and returns corrected toolpath
// JSON; writing the file is somebody else's job. A fix is made only when the right value is the
// same for every layer the toolpath cuts and nothing is left to guess; the rest stays a problem
// for the person. Each toolpath is decided on the file as the fixes before it left it, deepest
// first, so a first pass is not "fixed" into a second full-depth cut.
import { drillToPocket } from "./fix-drill";
import { namedDepth, throughDepth } from "./fix-depth";
import { reread, type Decide, type FixEdit, type Json } from "./fix-edit";
import { flipSide, offsetSide, startDepth, stepover, profileStock, stockToLeave } from "./fix-setup";
import { link } from "./link";
import { buildModel, type C2dModel, type C2dSource } from "./model";
import { DEFAULT_OPTIONS, type CheckOptions } from "./options";

export interface C2dFix {
  rowid: number;
  /** The short layer name (several, joined with ", ", when the toolpath cuts several). */
  layer: string;
  /** Plain words: "Stock to Leave 0.5 mm → 0". */
  text: string;
}
export interface FixPlan {
  fixes: C2dFix[];
  /** The corrected JSON of each changed toolpath row, keyed by rowid, with every fix in `chosen` applied (default: all). */
  apply(chosen?: C2dFix[]): Map<number, Record<string, unknown>>;
}

/** F1, F2, F3, F4, F5, F6, F7: the order they are applied to one toolpath. */
const DECIDERS: Decide[] = [stockToLeave, profileStock, throughDepth, namedDepth, drillToPocket, startDepth, offsetSide, flipSide, stepover];

interface Planned { fix: C2dFix; edit: FixEdit }

/** The fixes for each toolpath row, deepest toolpath first, each seeing the fixes made before it. */
function decide(model: C2dModel, rows: Map<number, Json>, options: CheckOptions): Planned[] {
  let m = model;
  const out: Planned[] = [];
  const order = [...model.toolpaths].sort((a, b) => (b.depth ?? -1) - (a.depth ?? -1) || a.id - b.id);
  for (const { id } of order) {
    const k = link(m);
    const cuts = k.cuts.filter((c) => c.toolpath.id === id);
    const first = rows.get(id);
    const tp = m.toolpaths.find((t) => t.id === id);
    if (!first || !tp || !cuts.length) continue;
    const layer = [...new Set(cuts.map((c) => c.info.short))].join(", ");
    let json = first;
    const made: Planned[] = [];
    for (const d of DECIDERS) {
      const edit = d({ m, k, cuts, tp, json, options });
      if (!edit) continue;
      json = edit.run(json);
      made.push({ fix: { rowid: id, layer, text: edit.text }, edit });
    }
    const next = made.length ? reread({ m, tp }, json) : null;
    if (!next) continue;
    out.push(...made);
    m = { ...m, toolpaths: m.toolpaths.map((t) => (t.id === id ? next : t)) };
  }
  return out.sort((a, b) => a.fix.rowid - b.fix.rowid);
}

const same = (a: C2dFix, b: C2dFix) => a.rowid === b.rowid && a.layer === b.layer && a.text === b.text;

/** Plan the fixes for a file read with `readSource`, under the person's settings. Never changes `src`. */
export function planFixes(src: C2dSource, options: CheckOptions = DEFAULT_OPTIONS): FixPlan {
  const rows = new Map<number, Json>();
  for (const i of src.items) if (i.type === "toolpath" && i.json) rows.set(i.rowid, i.json);
  const model = buildModel(src);
  // A file with a part that cannot be read is not fixed: a fix decided without that part may be wrong.
  const planned = model.unreadable.length ? [] : decide(model, rows, options);
  return {
    fixes: planned.map((p) => ({ ...p.fix })),
    apply(chosen) {
      const out = new Map<number, Json>();
      for (const p of planned) {
        if (chosen && !chosen.some((c) => same(c, p.fix))) continue;
        out.set(p.fix.rowid, p.edit.run(out.get(p.fix.rowid) ?? structuredClone(rows.get(p.fix.rowid)!)));
      }
      return out;
    },
  };
}
