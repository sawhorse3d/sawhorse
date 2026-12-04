// Space left on a run at a blind corner, with the real sizes: the cabinet round the corner carries
// a filler strip that butts the blind corner base's blind panel, 23/32 in in front of the base's
// carcass. That is no gap: the base's fronts count as in the way. (Measured to its carcass alone,
// the strip would seem 23/32 in short, and an end panel of exactly that would be offered.)
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { cornerPlace } from "../../plugins/cabinet-generator/blindrow.js";
import { fillOffers } from "../../plugins/cabinet-generator/filloffers.js";
import { boxOf, runGaps, type RunBox } from "../../plugins/cabinet-generator/runfill.js";
import { IDENTITY, invert, type Frame } from "../../plugins/cabinet-generator/row.js";
import { frontProud, trimEnds, type Checked } from "../../plugins/cabinet-generator/trim.js";

const IN = 0.0254;
const MM = 0.001;
const cab = (s: Sizes, id: number, world: Frame, metric: boolean): Checked => ({ id, name: s.name, width: s.width, depth: s.depth, height: s.height, world, ends: trimEnds(s), sizes: s, metric });

describe.each([
  ["inch", false, "cornerRight" as const],
  ["inch", false, "cornerLeft" as const],
  ["metric", true, "cornerRight" as const],
])("a cabinet round a blind corner, with its filler strip (%s, %s)", (_u, metric, place) => {
  const filler = metric ? 75 * MM : 3 * IN;
  const blind: Sizes = { ...applyPreset(defaults(metric), "blind", metric), name: "Blind base 1", blind: place === "cornerRight" ? "right" : "left" };
  const anchor = cab(blind, 1, IDENTITY, metric);
  const made: Sizes = { ...applyPreset(defaults(metric), "base", metric), name: "Base 2" };
  const placed = cornerPlace(anchor, made, place, filler, true, metric);
  const next = cab(placed.sizes, 2, placed.frame as Frame, metric);
  // The new cabinet's row is itself; its run is along its wall, from far past it to the corner's wall.
  const near = place === "cornerRight" ? "left" : "right";
  const far = 3;
  const run: RunBox = { name: "Run B", x0: near === "left" ? -(blind.depth + filler) : -far, x1: near === "left" ? next.width + far : next.width + blind.depth + filler, y0: next.depth - (metric ? 600 * MM : 24 * IN), y1: next.depth, z0: 0, z1: 2 * MM };

  it("is placed without error, the strip on its near side", () => {
    expect(placed.error).toBeNull();
    expect(placed.sizes[near === "left" ? "endLeft" : "endRight"]).toBe("filler");
  });

  it("has no space left at the corner: the strip ends at the blind base's fronts", () => {
    const g = runGaps([next], run, [anchor]);
    expect(g[near].gap).toBe(0);
    expect(g[near].stop).toBe("Blind base 1");
    const ends = fillOffers({ row: [next], run, others: [anchor], metric, fmt: (m) => `${m}`, draft: made });
    expect(ends.filter((e) => e.side === near)).toEqual([]);
  });

  it("measured to the carcass alone it would seem short by the fronts' thickness (what this guards)", () => {
    const inv = invert(next.world);
    const bare = boxOf(inv, anchor, true);
    const whole = boxOf(inv, anchor, true, frontProud(blind));
    const edge = near === "left" ? (b: typeof bare) => b.x1 : (b: typeof bare) => -b.x0;
    expect(edge(whole) - edge(bare)).toBeCloseTo(frontProud(blind), 9);
    expect(frontProud(blind)).toBeGreaterThan(0.5 * MM);
  });

  it("the blind base's own run sees the cabinet round the corner as no obstacle", () => {
    const runA: RunBox = { name: "Run A", x0: -far, x1: blind.width + far, y0: blind.depth - (metric ? 600 * MM : 24 * IN), y1: blind.depth, z0: 0, z1: 2 * MM };
    const g = runGaps([anchor], runA, [next]);
    expect(g.left.stop).toBe("Run A");
    expect(g.right.stop).toBe("Run A");
  });
});
