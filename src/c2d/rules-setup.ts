// The toolpath setup rules that are not about size or depth: where the cut starts, which side of
// the line it cuts, and whether anything holds the parts when the last pass frees them. The
// rules for passes and speeds are in rules-passes.ts and run from here.
import type { Cut, Link } from "./link";
import type { C2dProblem } from "./problem";
import { passRules } from "./rules-passes";
import { DEFAULT_OPTIONS, type CheckOptions } from "./options";
import { isOpeningLayer, isOutlineCut, isProfileLayer, isScore, leavesSkin } from "./profile";
import type { C2dModel, C2dShape } from "./model";

/** Offset Direction value for "Outside / Right" in Carbide Create's `ofset_dir`. It is 1 in every
 * contour of the shop's nine files, which their owner says were all set to Outside / Right
 * (2026-11-19, from memory, not read off the screen). Not from Carbide's documentation. */
export const OUTSIDE_RIGHT = 1;
/** A start depth, or a gap in depth, this small is none (mm). */
export const ZERO = 0.001;
/** A roughing pass this far short of where a second pass starts still counts as meeting it (mm). */
const MEET = 0.02;
const mm = (n: number) => String(Number(n.toFixed(3)));

type Add = (c: Cut, text: string, fix: string) => void;

/** Does another enabled toolpath cut all this cut's shapes from the top, down to where it starts? */
export function hasRoughingPass(k: Link, c: Cut, start: number): boolean {
  return k.cuts.some((o) => {
    const t = o.toolpath;
    if (t.id === c.toolpath.id || o.layerName !== c.layerName || !c.shapes.every((s) => o.shapes.includes(s))) return false;
    return t.startDepth !== null && t.startDepth <= ZERO && t.depth !== null && t.depth >= start - MEET;
  });
}

function startRules(k: Link, add: Add): void {
  for (const c of k.cuts) {
    const { startDepth: s, depth: d } = c.toolpath;
    if (s === null || s <= ZERO) continue;
    if (d !== null && s >= d - ZERO) add(c, `starts ${mm(s)} mm down, at or below its ${mm(d)} mm depth, so nothing is cut`, "Set Start Depth to 0");
    else if (!hasRoughingPass(k, c, s)) add(c, `starts ${mm(s)} mm down, so the top ${mm(s)} mm is never cut and the bit plunges into solid stock`, "Set Start Depth to 0");
  }
}

/** Does the same toolpath also cut a profile layer? */
const cutsProfile = (k: Link, c: Cut) => k.cuts.some((o) => o.toolpath.id === c.toolpath.id && isProfileLayer(o.info.short));

function sideRules(k: Link, add: Add): void {
  for (const c of k.cuts) {
    const tp = c.toolpath;
    const profile = isProfileLayer(c.info.short);
    const opening = isOpeningLayer(c.info.short);
    // A score line (SCORE_<depth>MM) is an outside cut too: it goes on the waste side of the part's line.
    const score = isScore(c.info);
    const wrongSide = score ? "the score lands on the part, not beside it" : "every part comes out the wrong size";
    if ((profile || score) && tp.type === "contour" && tp.offsetDir !== OUTSIDE_RIGHT) add(c, `Offset Direction is not Outside / Right, so ${wrongSide}`, "Set Offset Direction to Outside / Right");
    if (opening && tp.type === "contour" && tp.offsetDir === OUTSIDE_RIGHT) add(c, "cuts outside the opening's line, so the opening comes out a bit's width too big all round", "Set Offset Direction to Inside / Left");
    if (profile && tp.type === "cutout" && tp.flipped) add(c, "Inside/Outside is flipped, so parts are cut inside their line and come out small", "Turn off the flip in the Cutout toolpath");
  }
}

/** Does the file hold this shape for the cut: it has tabs and the toolpath keeps them? */
const tabbed = (c: Cut, s: C2dShape) => s.tabs > 0 && !c.toolpath.ignoreTabs && (c.toolpath.tabHeight === null || c.toolpath.tabHeight > 0);

/** The tabs check: a warning when the hold is not said, a problem when it is tabs, nothing when it is a skin, tape, screws or vacuum. */
function holdRules(m: C2dModel, k: Link, hold: CheckOptions["hold"], add: Add, warn: Add): void {
  if (hold === "skin" || hold === "other") return;
  const layers = new Map<string, Cut[]>();
  for (const c of k.cuts) {
    if (isOutlineCut(c)) layers.set(c.info.short, [...(layers.get(c.info.short) ?? []), c]);
  }
  for (const cuts of layers.values()) {
    const parts = new Set(cuts.flatMap((c) => c.shapes));
    const loose = [...parts].filter((s) => !cuts.some((c) => c.shapes.includes(s) && (tabbed(c, s) || leavesSkin(c, m.thickness))));
    if (!loose.length) continue;
    const who = loose.length === parts.size ? "no part has tabs" : `${loose.length} of ${parts.size} parts have no tabs`;
    const text = `${who}, so nothing in the file holds them when the last pass frees them`;
    if (hold === "tabs") add(cuts[0], text, "Add tabs to every part");
    else warn(cuts[0], text, "Add tabs, or hold the parts with tape, screws or vacuum");
  }
}

export function setupRules(m: C2dModel, k: Link, options: CheckOptions = DEFAULT_OPTIONS): { problems: C2dProblem[]; warnings: C2dProblem[] } {
  const problems: C2dProblem[] = [];
  const warnings: C2dProblem[] = [];
  const add: Add = (c, text, fix) => problems.push({ layer: c.info.short, text, fix });
  const warn: Add = (c, text, fix) => warnings.push({ layer: c.info.short, text, fix });
  startRules(k, add);
  sideRules(k, add);
  for (const c of k.cuts) if (isOpeningLayer(c.info.short) && c.toolpath.type === "cutout" && !cutsProfile(k, c)) warn(c, "a Cutout toolpath picks the side by itself", "Check the simulation cuts inside each opening");
  holdRules(m, k, options.hold, add, warn);
  const passes = passRules(k);
  return { problems: [...problems, ...passes.problems], warnings: [...warnings, ...passes.warnings] };
}
