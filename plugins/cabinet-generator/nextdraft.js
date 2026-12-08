// @ts-check
// What the next new cabinet starts as, once one is made (docs/ONE-FLOW.md, F7). It used to be
// everything the last cabinet had, so its end pieces, appliance opening, blind corner and sink
// came along without a word. Now it starts from the project, with the few things a run of
// cabinets shares carried over. Pure: settings in, settings out.
import { trimDefaults } from "./trimsizes.js";
import { pullPatch } from "./pulls.js";
import { facingPatch, heightKind, projectHeight, shopPatch, withoutKick } from "./project.js";

/** @typedef {import("./cabinet.js").Sizes} Sizes */
/** @typedef {import("./project.js").Project} Project */

/** What a new cabinet takes from the one before it, as the panel names it: size, layout, shelves,
 * drawers, doors and the hinge side. Listed for the test and the docs: they are not touched, so
 * they stay as typed (and so does every setting the project has no word on: joinery, back,
 * dados, grain, hardware). */
export const CARRIED = ["width", "height", "depth", "layout", "shelves", "shelfType", "drawers", "drawerFronts", "doors", "hingeSide"];

/** What a new cabinet starts without, whatever the last one had: a feature of its own place in
 * a row (end pieces, fillers, appliance openings, the blind corner, the sink, the microwave). */
export const RESET = ["endLeft", "endRight", "fillerLeft", "fillerRight", "openLeft", "openRight", "openLeftWidth", "openRightWidth", "blind", "blindWidth", "blindPanel", "sinkWidth", "sinkApron", "endScribe", "endLaminate", "otr"];

/**
 * The settings of the next new cabinet. `typed` is what the cabinet just made was built from;
 * `project` is Project setup's (null: none, and nothing is taken from it); `metric` picks the
 * units of the starting values.
 * @param {Sizes} typed @param {Project | null} project @param {boolean} metric @returns {Sizes}
 */
export function nextDraft(typed, project, metric) {
  const start = /** @type {Record<string, unknown>} */ (trimDefaults(metric));
  /** @type {Record<string, unknown>} */
  const reset = {};
  for (const k of RESET) reset[k] = start[k];
  /** @type {Sizes} */
  let s = { ...typed, ...reset };
  if (!project) return s;
  // The project's main sheet: its thickness for the carcass and the faces, and its name on the materials.
  const sheet = project.stocks[0];
  if (sheet) s = { ...s, thickness: sheet.thickness, frontThickness: sheet.thickness, stock: sheet.name };
  if (project.box !== null) s = { ...s, drawerThickness: project.box };
  if (project.back !== null) s = { ...s, backThickness: project.back };
  // A ladder base takes the kick off the box; the project's heights then give the box's height for its kind.
  if (project.base === "frame") s = withoutKick(s);
  const h = projectHeight(project, heightKind(s));
  if (h !== null) s = { ...s, height: h };
  s = { ...s, ...pullPatch(s, project.pulls ?? null) };
  s = { ...s, ...shopPatch(project) };
  if (project.facing) s = { ...s, ...facingPatch(project.facing) };
  return s;
}
