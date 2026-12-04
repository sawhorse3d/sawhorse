// Test helper: scripts/review-check.mjs loaded by path (it is plain JS outside src, and imports
// nothing), and a copy of a packet to change. Not imported by the app.
import path from "node:path";
import { pathToFileURL } from "node:url";

export const SCRIPT = path.resolve(__dirname, "../../scripts/review-check.mjs");
export interface Finding {
  id: string;
  level: "error" | "doubt" | "note";
  cabinet?: string;
  cabinets?: string[];
  text: string;
  numbers?: Record<string, unknown>;
}
export type Packet = any;

export async function loadCheck() {
  return (await import(/* @vite-ignore */ pathToFileURL(SCRIPT).href)) as { reviewCheck(p: unknown): Finding[]; report(p: unknown, f: Finding[]): string };
}

/** A deep copy through JSON, as the file would be read. */
export const clone = <T,>(p: T): T => JSON.parse(JSON.stringify(p)) as T;

/** The findings with this id (and level). */
export const only = (f: Finding[], id: string, level?: Finding["level"]) => f.filter((x) => x.id === id && (!level || x.level === level));
