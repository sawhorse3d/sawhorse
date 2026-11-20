// Which layers are the parts' outline and which are openings cut out of a part, and when a
// cutout leaves a skin of sheet on purpose. Shared by the depth and setup rules.
import type { LayerInfo } from "./layers";
import type { Cut } from "./link";
import type { C2dToolpath } from "./model";

/** The outline of the parts: PROFILE_THRU, or its FLIP_ twin (short name, no tool suffix). */
export const isProfileLayer = (short: string): boolean => short.replace(/^FLIP_/, "") === "PROFILE_THRU";
/** An opening cut through a part. */
export const isOpeningLayer = (short: string): boolean => short.replace(/^FLIP_/, "") === "CUTOUT_THRU";

/** A score line (SCORE_<depth>MM): an outside cut that stops part way down. */
export const isScore = (info: LayerInfo): boolean => info.kind === "profile" && !info.through;

/** A cut that frees the parts along their outline: a contour or cutout on a profile layer, cut through. */
export const isOutlineCut = (c: Cut): boolean => isProfileLayer(c.info.short) && c.info.through && (c.toolpath.type === "contour" || c.toolpath.type === "cutout");

/** A cutout that stops this far short of the bottom is a deliberate onion skin (mm). */
const SKIN = 0.001;

/** More sheet than this left under the parts is not a skin: it is a cut that stops short (mm). */
const MAX_SKIN = 3;

/** A cutout with a negative break-through that stops a little short of the bottom of the sheet. */
export function leavesSkin(c: Cut, thickness: number | null): boolean {
  const tp: C2dToolpath = c.toolpath;
  if (!isProfileLayer(c.info.short) || tp.type !== "cutout" || tp.breakThrough === null || tp.depth === null) return false;
  return thickness !== null && tp.breakThrough < -SKIN && tp.depth < thickness - SKIN && tp.depth >= thickness - MAX_SKIN - SKIN;
}
