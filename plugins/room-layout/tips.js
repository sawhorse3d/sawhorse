// @ts-check
// Design tips for a room, each one line with the quote that backs it (tipswhy.js) and its source key, from
// docs/research/design-tips-sources.md. Opt in: the room's check list grows a group of notes only when the Tips switch is on,
// and nothing in the model, the findings or the files depends on any of it. Worked out once per check, never on a pointer
// move. Pure: a room, its cabinets and a length formatter in, notes out.
//
// Left out on purpose (the research file's tips 5, 6, 8 to 12 and 20): filler matching above and below, alignment at corners,
// drawer stack heights, shelf spans and aprons, a range opening's width, and doors against appliances. These are the cabinet
// plugin's business or already checked. The oven landing (Guideline 23) is left out too: the refrigerator's is the only one of 17.

import { context } from "./tipsctx.js";
import { dishwasherTips, fridgeTips } from "./tipsapp.js";
import { aisles } from "./tipsaisle.js";
import { cornerTips, wallEnds } from "./tipsends.js";
import { cooktopTips, sinkTips } from "./tipsland.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Cab} Cab */

/** The most tips the panel shows at once. */
export const MOST = 6;

/** Every tip for the room, in this order: wall ends, corners, aisles and walkways, sinks, cooktops, refrigerators, dishwashers.
 * All of them (the panel shows the first MOST). `project` is the app's project settings (unused: the tips quote standards, not
 * the project's own heights). @param {Room} room @param {Cab[]} cabs @param {(m: number) => string} fmt @param {unknown} [project]
 * @returns {{ text: string, more: string }[]} */
export function tips(room, cabs, fmt, project = null) {
  if (!room.runs.length) return [];
  const x = context(room, cabs, fmt);
  return [...wallEnds(x), ...cornerTips(x), ...aisles(x), ...sinkTips(x), ...cooktopTips(x), ...fridgeTips(x), ...dishwasherTips(x)];
}
