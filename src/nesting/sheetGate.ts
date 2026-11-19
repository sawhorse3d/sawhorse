// The last check before a CNC file is saved: each router sheet's DXF text, as it is about to be
// written, is read back by the independent checker (dxfVerify.ts, which shares no code with the
// writer). Any problem and nothing is saved. One short line per kind of problem per sheet.
import type { Nesting } from "../kernel/types";
import { bitProblem, spacingProblem, type NestProblem, type SpacingBit } from "./cnc";
import { pocketOvercut } from "./dxf";
import { checkSheetDxf, type SheetProblem } from "./dxfVerify";
import { pieceNumber, type Units } from "./format";
import { scoreTooDeep } from "./sawFinish";

const MM = 1000;

/** One short line for each kind the checker reports. */
const SHORT: Record<SheetProblem["code"], string> = {
  units: "the file is not in millimetres.",
  stock: "the sheet outline in the file is wrong.",
  open: "an outline is not closed.",
  outside: "a part is off the sheet.",
  spacing: "parts are too close for the bit.",
  nested: "a part sits inside another.",
  orphan: "a cut is not on any part.",
  overcut: "a cut runs too far past its part.",
  intrudes: "a cut runs into a neighbouring part.",
  hole: "a hole is not inside its part.",
  score: "a score line is not on a part's edge.",
};

export interface SheetFile {
  /** The sheet's index in `n.pieces`. */
  index: number;
  /** Its DXF text, exactly as it would be saved. */
  text: string;
}

/**
 * Check every file against its sheet. `bit` is the profile bit; the overcut is the one the file
 * was written with (`pocketOvercut`), so a pocket drawn past its part is not a fault, and one
 * drawn too far is. The saw's sheets are not routed and are skipped.
 */
export function sheetGate(n: Nesting, files: readonly SheetFile[], bit: SpacingBit): NestProblem[] {
  const out: NestProblem[] = [];
  for (const f of files) {
    const p = n.pieces[f.index];
    if (!p || p.saw) continue;
    if (scoreTooDeep(n, p)) out.push({ kind: "sheetcheck", tag: "", name: pieceNumber(p), text: "the score is deeper than half the sheet." });
    const found = checkSheetDxf(f.text, { sheet: { length: p.length * MM, width: p.width * MM }, profileBit: bit.diameter * MM, overcut: pocketOvercut(p) * MM });
    for (const code of new Set(found.map((x) => x.code))) {
      out.push({ kind: code === "spacing" ? "spacing" : "sheetcheck", tag: "", name: pieceNumber(p), text: SHORT[code] });
    }
  }
  return out;
}

/** What blocks a CNC export before anything is measured or asked: no profile bit, or parts
 * closer than the bit needs. Empty when neither. */
export function leadProblems(n: Nesting, units: Units, bit: SpacingBit | null): NestProblem[] {
  const first = bitProblem(n, bit) ?? (bit ? spacingProblem(n, units, bit) : null);
  return first ? [first] : [];
}

/** The last check, with the bit as it is now: no bit is a problem of its own (nothing can be
 * checked without one), else every file is read back. */
export function lastCheck(n: Nesting, files: readonly SheetFile[], bit: SpacingBit | null): NestProblem[] {
  if (!bit) return leadProblems(n, "sixteenth", null);
  return sheetGate(n, files, bit);
}
