// @ts-check
import { hasDoors, hasFaces } from "./sections.js";
import { heightKind, projectHeight } from "./project.js";
import { pullsDiffer } from "./pulls.js";
// What a cabinet's settings do that the project does not (docs/PROJECT-DEFAULTS.md): a thickness
// that is not one of its sheets, a toe kick under a ladder base, edges that are not its laminate
// facing. Pure: settings and project in, one line each out, with the fix when it is unambiguous.
// A thickness has no fix (the line says where to choose its sheet).

/** @typedef {import("./cabinet.js").Sizes} Sizes */
/** @typedef {import("./project.js").Project} Project */
/** One difference: its text (no cabinet name) and the fix that settles it: "kick" (remove its toe
 * kick), "facing" (use the laminate facing), "height" (make it the project's height, the button's words in `label`), or null (none: the owner chooses). @typedef {{ text: string, fix: "kick" | "facing" | "height" | "pulls" | "shop" | null, label?: string }} Difference */

/** Whether two lengths are the same stock: within a tenth of a millimetre. @param {number} a @param {number} b */
const same = (a, b) => Math.abs(a - b) < 1e-4;

/**
 * The lines for one cabinet, in the order: toe kick, sheets, edges. Nothing when there is no project.
 * @param {Sizes} s @param {Project | null} project @param {(m: number) => string} say a thickness as text
 * @param {(m: number) => string} [len] a height as text (the panel's length writer); `say` when none
 * @returns {Difference[]}
 */
export function differences(s, project, say, len = say) {
  /** @type {Difference[]} */
  const out = [];
  if (!project) return out;
  if (project.base === "frame" && s.base === "toekick") out.push({ text: "has a toe kick", fix: "kick" });
  if (project.stocks.length) {
    const isSheet = (/** @type {number} */ t) => project.stocks.some((x) => same(x.thickness, t));
    const choose = "choose its sheet in 4 · Materials";
    if (!isSheet(s.thickness)) out.push({ text: `${say(s.thickness)} is not a project sheet: ${choose}`, fix: null });
    else if (s.stock && !project.stocks.some((x) => x.name === s.stock && same(x.thickness, s.thickness))) out.push({ text: `sheet "${s.stock}" is not a project sheet: ${choose}`, fix: null });
    const drawers = hasFaces(s);
    const doors = hasDoors(s);
    if (doors && s.doorThickness > 0 && !isSheet(s.doorThickness)) out.push({ text: `doors ${say(s.doorThickness)} are not a project sheet: ${choose}`, fix: null });
    if (drawers && !same(s.frontThickness, s.thickness) && !isSheet(s.frontThickness)) out.push({ text: `drawer faces ${say(s.frontThickness)} are not a project sheet: ${choose}`, fix: null });
  }
  // Heights: a cabinet that is not the project's height for its kind (one with a toe kick under a ladder base is left to its toe-kick line).
  const kind = heightKind(s);
  const want = project.base === "frame" && s.base === "toekick" ? null : projectHeight(project, kind);
  // With the project's grid (read with the document's units) a height off it by any amount is listed, so a 31.8189 in box made
  // before is offered the 31 13/16 in one; without it, half a millimetre is the same.
  if (want !== null && Math.abs(s.height - want) > (project.grid ? 1e-6 : 0.0005)) {
    const name = kind === "wall" ? "wall cabinets are" : kind === "tall" ? "tall boxes are" : "base boxes are";
    out.push({ text: `${len(s.height)} tall, the project's ${name} ${len(want)}`, fix: "height", label: `Make it ${len(want)} tall` });
  }
  const f = project.facing;
  if (f) {
    const faced = s.band && s.band1Size === "custom" && same(s.band1Thick, f.thickness) && s.band1Name === f.name && s.bandFronts === "1" && s.bandCarcass === "1" && s.bandShelves === "1";
    if (!faced) out.push({ text: "edges are not the laminate facing", fix: "facing" });
  }
  const pulled = pullsDiffer(s, project.pulls ?? null);
  if (pulled) out.push({ text: pulled, fix: "pulls", label: "Use the project's pulls" });
  // Shop sizes: the project's cabinets have their parts on a whole step; one made before is offered it.
  if (project.shopStep && !(typeof s.shopStep === "number" && s.shopStep > 0)) {
    const mm = Math.abs(project.shopStep - 0.001) < 1e-12;
    out.push({ text: `sizes are exact, not to ${mm ? "the whole mm" : "1/32 in"}`, fix: "shop", label: mm ? "Sizes to the whole mm" : "Sizes to 1/32 in" });
  }
  return out;
}
