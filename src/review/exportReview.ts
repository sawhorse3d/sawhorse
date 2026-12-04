// What Export > Review file saves: one .zip holding the review file (packet.ts), the checker
// that recomputes its basics on its own (scripts/review-check.mjs) and the guide (docs/REVIEW.md),
// so a chat agent handed the .zip has all three. The checker and the guide are the repository's
// own files, read as text when the app is built.
import checker from "../../scripts/review-check.mjs?raw";
import guide from "../../docs/REVIEW.md?raw";
import { packetFileName, packetJson, reviewPacket, type ReviewInput } from "./packet";

export const CHECKER_NAME = "review-check.mjs";
export const GUIDE_NAME = "REVIEW.md";

/** The .zip's name and its three files. Pure: the caller saves them. */
export function reviewFiles(input: ReviewInput): { zip: string; cabinets: number; files: { name: string; bytes: Uint8Array }[] } {
  const packet = reviewPacket(input);
  const json = packetFileName(input.title, input.now);
  const enc = (t: string) => new TextEncoder().encode(t);
  return {
    zip: json.replace(/\.json$/, ".zip"),
    cabinets: packet.cabinets.length,
    files: [
      { name: json, bytes: enc(packetJson(packet)) },
      { name: CHECKER_NAME, bytes: enc(checker) },
      { name: GUIDE_NAME, bytes: enc(guide) },
    ],
  };
}
