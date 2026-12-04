// An inside corner end to end: a base on run A whose end stands in the corner, and a base on run B
// standing round the corner in front of it, a 3 in corner filler off its carcass front. The app's
// own row check (in the packet's fitCheck) and the independent checker must agree on each case.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults } from "../../plugins/cabinet-generator/cabinet.js";
import { base, IN, kitchen, room12x10, run } from "./kitchen.testkit";
import { reviewPacket } from "./packet";
// @ts-expect-error a plain .mjs script with no types
import { reviewCheck } from "../../scripts/review-check.mjs";

type Finding = { id: string; level: "error" | "doubt" | "note"; text: string };
const preset = applyPreset(defaults(false), "blind", false);

/** Run A on wall 0 ends in the corner at its left end (as you face the wall); run B is on wall 1. */
function corner(blind: "left" | "right" | "none", blindWidth = preset.blindWidth, strip = true) {
  const A = run("A", 0, 24, 144);
  const B = run("B", 1, 0, 120);
  const rm = room12x10();
  rm.runs = [A, B];
  const anchor = blind === "none" ? base({ name: "Base 1", width: 42 * IN, doors: "two" }) : { ...preset, name: "Blind base 1", blind, blindWidth };
  const next = strip ? base({ name: "Base 2", endRight: "filler", fillerRight: 3 * IN - preset.thickness }) : base({ name: "Base 2" });
  // Base 2's side is 23 1/4 + 3 in from the corner: 26 1/4 in up wall 1, from run B's right end.
  const packet = reviewPacket(kitchen(rm, [{ sizes: anchor, run: A, t: 0 }, { sizes: next, run: B, t: (120 - 24 - 26.25) * IN }]));
  const findings = reviewCheck(packet) as Finding[];
  return { packet, findings, ids: (level: Finding["level"]) => findings.filter((f) => f.level === level).map((f) => f.id) };
}

describe("a blind corner base, blind at the corner end", () => {
  for (const strip of [true, false])
    it(`passes both checks ${strip ? "with" : "without"} the filler strip`, () => {
      const { packet, ids } = corner("left", preset.blindWidth, strip);
      expect(ids("error")).toEqual([]);
      expect(ids("doubt")).toEqual([]);
      expect(packet.fitCheck.rows).toEqual([]);
    });

  it("reports the door's real hinge side: the end away from the corner, whatever Hinge side says", () => {
    const { packet } = corner("left");
    expect(preset.hingeSide).toBe("left");
    expect(packet.cabinets[0].plan!.doors.map((d: { hinge: string }) => d.hinge)).toEqual(["right"]);
  });
});

describe("a corner cabinet that is not blind enough", () => {
  it.each([
    ["not blind", "none" as const, preset.blindWidth],
    ["blind at the wrong end", "right" as const, preset.blindWidth],
    ["blind width short of the next cabinet's depth and fronts", "left" as const, 20 * IN],
  ])("%s: an error from the checker and a warning from the app's row check", (_what, blind, width) => {
    const { packet, ids } = corner(blind, width);
    expect(ids("error")).toContain("corner-blocked");
    expect(packet.fitCheck.rows.map((r: { text: string }) => r.text).join(" ")).toMatch(/stands round the corner in front of/);
  });

  it("a short blind width is not also blamed on the hinge: the door still opens away from the corner", () => {
    const { findings } = corner("left", 20 * IN);
    expect(findings.filter((f) => f.id === "hinge-side")).toEqual([]);
  });
});
