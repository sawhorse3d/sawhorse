export type EndKind = "none" | "panel" | "filler" | "scribe" | "laminate";
export type OpenKind = "none" | "dw-ge" | "dw-bosch" | "dw-bosch-int" | "range-free" | "range-slide" | "cooler-tcl" | "fridge" | "other";
export type BlindEnd = "none" | "left" | "right";
export type SkinStock = "none" | "carcass" | "doors" | "back";
/** A cabinet's row features: what covers its sides, an opening beside it, a toe-kick skin, its sink, a microwave under it. */
export type TrimSizes = {
  endLeft: EndKind;
  endRight: EndKind;
  endStock: "carcass" | "doors";
  endDown: "floor" | "box";
  endFront: "doors" | "carcass";
  endBand: "front" | "frontBottom" | "frontTopBottom" | "none";
  endScribe: number;
  endLaminate: number;
  fillerLeft: number;
  fillerRight: number;
  openLeft: OpenKind;
  openRight: OpenKind;
  openLeftWidth: number;
  openRightWidth: number;
  kickSkin: SkinStock;
  blind: BlindEnd;
  blindWidth: number;
  blindPanel: number;
  sinkWidth: number;
  sinkApron: boolean;
  otr: boolean;
};
export const LAMINATE_MIN: number;
export const LAMINATE_MAX: number;
export const END_KINDS: readonly EndKind[];
export const OPEN_KINDS: readonly OpenKind[];
export const BLIND_ENDS: readonly BlindEnd[];
export const SKIN_STOCKS: readonly SkinStock[];
/** The width a filler starts at: 3 in, 50 mm. */
export function fillerStart(metric: boolean): number;
export function trimDefaults(metric: boolean): TrimSizes;
export function normalizeTrim(s: Record<string, unknown>, d: TrimSizes): TrimSizes;
