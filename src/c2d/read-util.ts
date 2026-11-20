// Small readers for loose JSON: each gives the value in the type wanted, or null when it is not.
import { evalDepth } from "./expr";

/** A finite number, from a number or a number written as text. */
export const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const strs = (v: unknown): string[] | null => (Array.isArray(v) && v.every((s) => typeof s === "string") ? (v as string[]) : null);

/** A depth: a number, a number as text, or a text in the thickness `t` ("t+0.5"). */
export const depthNum = (v: unknown, thickness: number | null): number | null => num(v) ?? (typeof v === "string" ? evalDepth(v, thickness) : null);
