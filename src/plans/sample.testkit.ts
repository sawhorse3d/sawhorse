// Test helper: the six-cabinet L-shaped kitchen the plans' tests and sample PDFs use. Wall 0 holds
// base run A (a blind corner base at the corner end, a base, a drawer base, then a dishwasher
// opening) and wall run C above it (two wall cabinets); wall 1 holds base run B with one base that
// stands round the corner in front of the blind base, its right side a filler strip. Not imported by the app.
import { applyPreset, defaults } from "../../plugins/cabinet-generator/cabinet.js";
import { base, drawers, IN, kitchen, room12x10, run, wallCab } from "../review/kitchen.testkit";
import type { ReviewInput } from "../review/packet";

export const blindPreset = () => applyPreset(defaults(false), "blind", false);

export function lKitchen(extra: Partial<ReviewInput> = {}): ReviewInput {
  const A = run("A", 0, 24, 144);
  const B = run("B", 1, 0, 120);
  const C = run("C", 0, 24, 144, "wall");
  const rm = room12x10();
  rm.runs = [A, B, C];
  const blind = { ...blindPreset(), name: "Blind base 1", blind: "left" as const };
  const preset = blindPreset();
  return kitchen(
    rm,
    [
      { sizes: blind, run: A, t: 0 },
      { sizes: base({ name: "Base 2" }), run: A, t: 42 * IN },
      { sizes: drawers({ name: "Drawer base 3", openRight: "dw-ge", openRightWidth: 24 * IN }), run: A, t: 66 * IN },
      { sizes: base({ name: "Corner base 4", endRight: "filler", fillerRight: 3 * IN - preset.thickness }), run: B, t: (120 - 24 - 26.25) * IN },
      { sizes: wallCab({ name: "Wall 5" }), run: C, t: 0 },
      { sizes: wallCab({ name: "Wall 6" }), run: C, t: 30 * IN },
    ],
    extra,
  );
}
