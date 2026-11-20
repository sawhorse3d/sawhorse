// The bit rules. Carbide Create's own up-cut end mills lift the top face as they cut, so:
// - a layer that Sawhorse planned for a down-cut or compression bit (its name says so) but that
//   Carbide Create cuts with an up-cut one is always a warning: the wrong bit is picked, or the
//   wrong one may be in the router;
// - on a sheet whose face chips easily (melamine, laminate, veneer: a check setting), every cut
//   with an up-cut bit is a warning.
// Only bits known to be up-cut are judged; any other bit, or one from another maker, is not.
import type { Link } from "./link";
import type { CheckOptions } from "./options";
import type { C2dProblem } from "./problem";

/** Carbide 3D's tool numbers (or models) of the catalogue's standard up-cut end mills. Anything
 * else, a down-cut or compression bit, a bit from another maker, or a number not here, is not judged. */
export const UP_CUT_BITS: ReadonlySet<string> = new Set(["102", "112", "122", "201", "274Z", "278Z", "282Z"]);
const MAKER = "Carbide 3D";

/** The bit's name in a layer's tool suffix says it cuts downward at the top face. */
const PLANNED_DOWN = /__(?:POCKET|PROFILE)_WITH_[A-Z0-9_]*(?:DOWN_?CUT|COMPRESSION)[A-Z0-9_]*$/;

/** The warnings for up-cut bits: one per layer and bit. */
export function bitRules(k: Link, options: CheckOptions): C2dProblem[] {
  const out: C2dProblem[] = [];
  const add = (layer: string, text: string, fix: string) => {
    if (!out.some((p) => p.layer === layer && p.text === text)) out.push({ layer, text, fix });
  };
  for (const { info, layerName, toolpath: t } of k.cuts) {
    if (t.toolVendor !== MAKER || !UP_CUT_BITS.has(t.toolNumber.toUpperCase())) continue;
    if (PLANNED_DOWN.test(layerName)) add(info.short, `Carbide Create has the up-cut #${t.toolNumber} picked, but this cut was planned for a down-cut or compression bit`, "Pick the bit you planned, and check which one is in the router");
    else if (options.chips) add(info.short, `the #${t.toolNumber} is an up-cut bit, which lifts and chips this sheet's top face`, "Use a down-cut or compression bit");
  }
  return out;
}
