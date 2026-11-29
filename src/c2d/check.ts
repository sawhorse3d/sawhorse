// Check a Carbide Create file before cutting: read it, run the rules, say "ready" or what is
// wrong. Fails closed: a file that cannot be read, or a part of it that is not understood, is a
// problem, never a pass. Reads only; nothing is written.
import { decodeC2d, NotC2dError, type C2dModel } from "./model";
import { link } from "./link";
import { DEFAULT_OPTIONS, type CheckOptions } from "./options";
import { bitRules } from "./rules-bit";
import { depthRules } from "./rules-depth";
import { fitRules } from "./rules-fit";
import { linkRules } from "./rules-links";
import { sawRules } from "./rules-saw";
import { setupRules } from "./rules-setup";
import { shapeRules } from "./rules-shape";
import { toolRules } from "./rules-tool";
import { describeLayer } from "./layers";
import { cutRows } from "./summary";
import type { C2dProblem, C2dResult } from "./problem";

export { problemLine, type C2dProblem, type C2dResult } from "./problem";

const failed = (text: string, fix: string): C2dResult => ({ ready: false, problems: [{ layer: null, text, fix }], warnings: [], cuts: [] });

/** Drop a problem said twice, keeping the order its layer has in the file. */
function tidy(list: C2dProblem[], m: C2dModel): C2dProblem[] {
  const rank = (p: C2dProblem) => (p.layer === null ? -1 : m.layers.findIndex((l) => describeLayer(l.name).short === p.layer));
  const seen = new Set<string>();
  return list.filter((p) => !seen.has(`${p.layer}|${p.text}`) && seen.add(`${p.layer}|${p.text}`)).sort((a, b) => rank(a) - rank(b));
}

/** The rules on a decoded file (the SQLite and zlib part is `decodeC2d`), under the person's settings. */
export function checkModel(m: C2dModel, options: CheckOptions = DEFAULT_OPTIONS): C2dResult {
  const k = link(m);
  const unreadable: C2dProblem[] = m.unreadable.map((u) => ({ layer: null, text: u, fix: "Save the file again in Carbide Create" }));
  const depth = depthRules(m, k, options);
  const shape = shapeRules(m, k);
  const fit = fitRules(k);
  const setup = setupRules(m, k, options);
  const links = linkRules(m, k);
  const problems = tidy([...unreadable, ...toolRules(m, k), ...links, ...depth.problems, ...shape.problems, ...fit.problems, ...setup.problems], m);
  const warnings = tidy([...depth.warnings, ...shape.warnings, ...fit.warnings, ...setup.warnings, ...sawRules(k), ...bitRules(k, options)], m);
  return { ready: problems.length === 0, problems, warnings, cuts: cutRows(m, k, problems, warnings) };
}

export function checkC2d(file: Uint8Array, options: CheckOptions = DEFAULT_OPTIONS): C2dResult {
  try {
    return checkModel(decodeC2d(file), options);
  } catch (e) {
    if (e instanceof NotC2dError) return failed("Not a Carbide Create file", "Pick the .c2d you saved in Carbide Create");
    return failed("This file could not be checked", "Save it again in Carbide Create");
  }
}
