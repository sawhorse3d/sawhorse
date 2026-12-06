// The cabinets the assembly checks are run over: the defaults, every preset in both units, and the
// options that move a joint (stock thickness, fixed shelves, stretchers, nailers, a rabbeted or missing
// back, no toe kick, through dados, dowels, doors of another sheet, a blind corner). One list, so the
// older verifier (cabinet-assembly-verify.test.ts) and the fit report (src/fit/matrix.test.ts) measure
// the same cabinets. Used by tests only.
import { applyPreset, defaults, PRESETS } from "../../plugins/cabinet-generator/cabinet.js";

const IN = 0.0254;
const MM = 0.001;

export type Sizes = ReturnType<typeof defaults>;
export type Case = { id: string; metric: boolean; s: Sizes };

export const cases: Case[] = [
  { id: "inch defaults", metric: false, s: defaults(false) },
  { id: "metric defaults", metric: true, s: defaults(true) },
  ...PRESETS.flatMap((p) => [
    { id: `preset ${p.id} (inch)`, metric: false, s: applyPreset(defaults(false), p.id, false) },
    { id: `preset ${p.id} (metric)`, metric: true, s: applyPreset(defaults(true), p.id, true) },
  ]),
  { id: "inch thickness 0.70 in", metric: false, s: { ...defaults(false), thickness: 0.7 * IN, frontThickness: 0.7 * IN } },
  { id: "inch thickness 0.75 in", metric: false, s: { ...defaults(false), thickness: 0.75 * IN, frontThickness: 0.75 * IN } },
  { id: "metric thickness 19 mm", metric: true, s: { ...defaults(true), thickness: 19 * MM, frontThickness: 19 * MM } },
  { id: "inch fixed shelves x2", metric: false, s: { ...defaults(false), shelfType: "fixed", shelves: 2 } },
  { id: "inch top stretchers", metric: false, s: { ...defaults(false), top: "stretchers" } },
  { id: "inch nailers both", metric: false, s: { ...defaults(false), nailers: "both" } },
  { id: "inch backInset 0 (rabbet)", metric: false, s: { ...defaults(false), backInset: 0 } },
  { id: "inch base none", metric: false, s: { ...defaults(false), base: "none" } },
  { id: "inch through dados", metric: false, s: { ...defaults(false), dadoEnd: "through" } },
  { id: "metric through dados, fixed shelves 2", metric: true, s: { ...defaults(true), dadoEnd: "through", shelfType: "fixed", shelves: 2 } },
  { id: "inch nailers top, no back", metric: false, s: { ...defaults(false), back: false, nailers: "top" } },
  { id: "inch nailers top, 1/2 in bit", metric: false, s: { ...defaults(false), nailers: "top", bit: 0.5 * IN } },
  { id: "metric nailers top, 2.5 mm back", metric: true, s: { ...defaults(true), nailers: "top", backThickness: 2.5 * MM } },
  { id: "inch dowels, 1/2 in back", metric: false, s: { ...defaults(false), dados: false, fastener: "dowels", backThickness: 0.5 * IN } },
  { id: "inch dowels, 0.6 in back, no toe kick", metric: false, s: { ...defaults(false), dados: false, fastener: "dowels", backThickness: 0.6 * IN, base: "none" } },
  { id: "metric thin stock, 11 mm back, no toe kick (corners clipped)", metric: true, s: { ...defaults(true), layout: "shelves", shelves: 1, hardware: false, dados: false, base: "none", shelfType: "fixed", thickness: 12 * MM, frontThickness: 16 * MM, backThickness: 11 * MM, backGrooveDepth: 6 * MM, backInset: 12 * MM } },
  // Doors of another sheet than the box (cabinet-doorstock.test.ts has the numbers): thicker and thinner, overlay and inset, a blind corner too.
  ...(
    [
      ["thicker", 0.709, 0.78],
      ["thinner", 0.78, 0.709],
    ] as const
  ).flatMap(([what, box, door]) => [
    ...(["overlay", "inset"] as const).map((front): Case => ({ id: `doors ${what} than the box, ${front}`, metric: false, s: { ...applyPreset(defaults(false), "base", false), front, thickness: box * IN, frontThickness: box * IN, doorThickness: door * IN, backThickness: 0.25 * IN } })),
    { id: `doors ${what} than the box, drawer over door`, metric: false, s: { ...applyPreset(defaults(false), "mixed", false), doors: "one" as const, thickness: box * IN, frontThickness: door * IN, doorThickness: door * IN, backThickness: 0.25 * IN } },
    { id: `doors ${what} than the box, blind corner`, metric: false, s: { ...applyPreset(defaults(false), "blind", false), shelves: 2, thickness: box * IN, frontThickness: box * IN, doorThickness: door * IN, backThickness: 0.25 * IN } },
  ]),
  // A blind corner base, both ends, both units, a full top and stretchers, loose and fixed shelves
  // (banded ones are in cabinet-blind.test.ts: this verifier measures unbanded parts).
  ...(["left", "right"] as const).flatMap((blind) =>
    [false, true].flatMap((metric) =>
      (["full", "stretchers"] as const).flatMap((top) =>
        (["adjustable", "fixed"] as const).map((shelfType): Case => ({
          id: `blind ${blind} (${metric ? "metric" : "inch"}), ${top}, ${shelfType} shelves`,
          metric,
          s: { ...applyPreset(defaults(metric), "blind", metric), blind, top, shelfType, shelves: 2 },
        })),
      ),
    ),
  ),
];
