// What the next new cabinet starts as (docs/ONE-FLOW.md, F7): from the project, with only size,
// layout, shelves, drawers, doors and the hinge side carried from the last cabinet; its row
// features (end pieces, fillers, openings, blind corner, sink) start over. And nothing else
// changes: for every starting point, with no project, a cabinet with no row features plans
// byte for byte as it did (the rule is on the path of a cabinet that follows a Generate only).
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, plan, PRESETS, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { CARRIED, RESET, nextDraft } from "../../plugins/cabinet-generator/nextdraft.js";
import { trimDefaults } from "../../plugins/cabinet-generator/trimsizes.js";
import type { Project } from "../../plugins/cabinet-generator/project.js";

const IN = 0.0254;
const rec = (s: Sizes) => s as unknown as Record<string, unknown>;
const door = { type: "vertical" as const, spacing: 0.1, end: 0.07, edge: 0.04 };
const project = (over: Partial<Project> = {}): Project => ({ v: 1, stocks: [{ name: "Laminated birch", thickness: 0.0191 }], base: "toekick", facing: null, box: null, back: null, ...over });
const heights = { ceiling: 96 * IN, ceilingGap: 3 * IN, counter: 36 * IN, counterThickness: 1.5 * IN, ladder: 3.5 * IN, ladderStock: "plywood" as const, upperBottom: 54 * IN };
const pulls = { hole: 0.005, base: door, wall: { ...door, end: 0.06 }, tall: { ...door, end: 0.05 }, drawer: { type: "center" as const, spacing: 0.096, fromTop: 0.035, twoAt: 0 }, saved: [] };

/** A cabinet as left by a long session: row features, a sink, and its own sizes. */
const worn = (metric: boolean): Sizes => ({
  ...defaults(metric),
  name: "Sink base 1",
  width: 0.9, height: 0.8, depth: 0.5, layout: "mixed", shelves: 3, shelfType: "fixed", drawers: 2, drawerFronts: "stacked", doors: "double", hingeSide: "right",
  endLeft: "panel", endRight: "scribe", endScribe: 0.01, endLaminate: 0.002, fillerLeft: 0.08, fillerRight: 0.07, openLeft: "dishwasher", openRight: "range", openLeftWidth: 0.6, openRightWidth: 0.76,
  blind: "left", blindWidth: 0.7, blindPanel: 0.3, sinkWidth: 0.8, sinkApron: true, otr: true,
} as unknown as Sizes);

describe("the next new cabinet's settings", () => {
  it("carries size, layout, shelves, drawers, doors and the hinge side; starts every row feature over", () => {
    for (const metric of [false, true]) {
      const typed = worn(metric);
      const next = rec(nextDraft(typed, null, metric));
      const d = rec(defaults(metric));
      for (const k of CARRIED) expect(next[k], k).toEqual(rec(typed)[k]);
      for (const k of RESET) expect(next[k], k).toEqual((trimDefaults(metric) as Record<string, unknown>)[k]);
      expect(next.endLeft).toBe("none");
      expect(next.blind).toBe("none");
      expect(next.sinkWidth).toBe(0);
      expect(next.fillerLeft).toBe(rec(d as unknown as Sizes).fillerLeft);
      // Nothing else is touched with no project: the name, the joinery, the back stay as typed.
      for (const k of Object.keys(next)) if (!RESET.includes(k)) expect(next[k], k).toEqual(rec(typed)[k]);
    }
  });

  it("takes the sheet, thicknesses, base, height for its kind, pulls and facing band from the project", () => {
    const typed = { ...worn(false), height: 0.9, thickness: 0.018, frontThickness: 0.018, stock: "Other", base: "toekick" as const };
    const p = project({ box: 0.0127, back: 0.006, base: "frame", heights, pulls, facing: { thickness: 0.0009, name: "HPL" } });
    const next = nextDraft(typed, p, false);
    expect(next).toMatchObject({ thickness: 0.0191, frontThickness: 0.0191, stock: "Laminated birch", drawerThickness: 0.0127, backThickness: 0.006 });
    // A ladder base: no toe kick, and the box the base box of the project's heights (36 - 1.5 - 3.5 in).
    expect(next.base).toBe("none");
    expect(next.height).toBeCloseTo(31 * IN, 9);
    expect(next.pullHole).toBe(0.005);
    expect(next).toMatchObject({ band: true, band1Thick: 0.0009, band1Name: "HPL" });
    // Still a base cabinet's own pulls, not the wall's.
    expect(next.doorPullEnd).toBe(0.07);
    // A wall cabinet takes the uppers' height and its own pull rule.
    const wall = nextDraft({ ...typed, nailers: "both", top: "full", base: "none" }, p, false);
    expect(wall.height).toBeCloseTo(39 * IN, 9);
    expect(wall.doorPullEnd).toBe(0.06);
    // A toe-kick project leaves the kick as typed; a project with no sheets leaves the sheet.
    const kick = nextDraft(typed, project({ stocks: [] }), false);
    expect(kick.base).toBe("toekick");
    expect(kick.thickness).toBe(0.018);
    expect(kick.stock).toBe("Other");
    // An unnamed sheet names none.
    expect(nextDraft(typed, project({ stocks: [{ name: "", thickness: 0.0191 }] }), false).stock).toBe("");
  });

  it("with no project, a cabinet with no row features plans byte for byte as before", () => {
    for (const metric of [false, true]) {
      for (const p of PRESETS) {
        const typed = applyPreset(defaults(metric), p.id, metric);
        const before = { ...typed, name: "Next 2" };
        const after = { ...nextDraft(typed, null, metric), name: "Next 2" };
        const plain = RESET.every((k) => JSON.stringify(rec(typed)[k]) === JSON.stringify((trimDefaults(metric) as Record<string, unknown>)[k]));
        if (plain) expect(JSON.stringify(plan(after, metric)), p.id).toBe(JSON.stringify(plan(before, metric)));
        // A starting point with a row feature (a blind corner, a sink, a microwave) is the same cabinet without it.
        else {
          const changed = Object.keys(after).filter((k) => JSON.stringify(rec(after)[k]) !== JSON.stringify(rec(before)[k]));
          expect(changed.every((k) => RESET.includes(k)), `${p.id}: ${changed.join(",")}`).toBe(true);
        }
        // Refused or not, it is the same.
        expect(plan(after, metric).error, p.id).toEqual(plan(before, metric).error);
      }
    }
  });
});
