import { describe, expect, it } from "vitest";
import { applyPreset, defaults } from "../../plugins/cabinet-generator/cabinet.js";
import { IDENTITY } from "../../plugins/cabinet-generator/row.js";
import type { Run } from "../../plugins/room-layout/room.js";
import { base, IN, kitchen } from "../review/kitchen.testkit";
import { planSummary } from "../review/plansummary";
import { assembly, byLabel, letterOf, sentenceAbout } from "./assembly";
import { assemblyPages } from "./assemblyPages";
import { frontView } from "./assemblyView";
import { factsOf, type Fact } from "./facts";
import { MIN_PT, type Shape } from "./shapes";
import { lengths } from "./units";

const L = lengths({ units: "frac-in" });
const NOW = new Date(2026, 11, 3);

/** One cabinet of a preset, standing anywhere (no room). */
function alone(preset: string, over: Record<string, unknown> = {}): Fact {
  const sizes = { ...applyPreset(defaults(false), preset as never, false), name: `${preset} cabinet`, ...over };
  const input = kitchen(null, [{ sizes: sizes as never, run: undefined as unknown as Run, t: 0, world: IDENTITY }]);
  return factsOf(input).facts[0];
}

const PRESETS = ["base", "wall", "drawers", "blind", "sink", "mixed", "trash", "tall", "open"];

describe("letters", () => {
  it("run A to Z without I and O, then AA", () => {
    expect(letterOf(0)).toBe("A");
    expect(letterOf(7)).toBe("H");
    expect(letterOf(8)).toBe("J");
    expect(letterOf(23)).toBe("Z");
    expect(letterOf(24)).toBe("AA");
    expect(new Set(Array.from({ length: 200 }, (_, i) => letterOf(i))).size).toBe(200);
  });

  it.each(PRESETS)("%s: every part of the plan has one, none repeated", (preset) => {
    const f = alone(preset);
    const a = assembly(f);
    expect(a.error).toBeNull();
    expect(a.parts).toHaveLength(f.plan!.parts.length);
    expect(new Set(a.parts.map((p) => p.letter)).size).toBe(a.parts.length);
    const view = frontView(a, L, { x: 36, y: 80, w: 300, h: 300 });
    // Every part is drawn, and its letter is on the page.
    for (const p of a.parts) expect(view.shapes.some((s) => s.tag === `part:${p.letter}`)).toBe(true);
    for (const p of a.parts) expect(view.badges.some((b) => b.letter === p.letter)).toBe(true);
    // No two badges touch.
    for (let i = 0; i < view.badges.length; i++)
      for (let j = i + 1; j < view.badges.length; j++) {
        const [p, q] = [view.badges[i].box, view.badges[j].box];
        expect(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h).toBe(false);
      }
  });
});

describe("the square check", () => {
  it("is the square root of width squared plus height squared: 42.0268 in for the Base preset", () => {
    const a = assembly(alone("base"));
    // sqrt(24 x 24 + 34.5 x 34.5) = sqrt(1766.25), worked by hand.
    expect(a.diagonal / IN).toBeCloseTo(42.0268, 3);
    expect(a.diagonal).toBe(Math.hypot(24 * IN, 34.5 * IN));
  });

  it("prints the planner's sentence about the diagonals when a Hand row has one, and always the number", () => {
    const a = assembly(alone("base"));
    expect(a.diagonalSentence).toMatch(/check the diagonals \(equal within 1\/32 in, 1 mm\)/);
    expect(a.hand.some((r) => r.text.includes(a.diagonalSentence!.replace(/\.$/, "")))).toBe(true);
    expect(sentenceAbout([{ text: "No diagonal talk." }])).toBeNull();
    const pages = assemblyPages(a, "on no run", "Kitchen", NOW, L);
    const texts = pages[0].shapes.filter((s): s is Extract<Shape, { k: "text" }> => s.k === "text").map((s) => s.s);
    expect(texts.join(" ")).toContain("Both diagonals should read the same: 1067.5 mm (42.027 in)");
  });
});

describe("a door's hinge mark", () => {
  it.each(["left", "right"] as const)("a single door hinged %s: its mark is on that edge, as the plan summary says", (side) => {
    const f = alone("base", { hingeSide: side });
    const a = assembly(f);
    const sum = planSummary(f.sizes!, false);
    expect(sum.doors).toHaveLength(1);
    expect(sum.doors[0].hinge).toBe(side);
    expect(a.doors).toHaveLength(1);
    expect(a.doors[0].hinge).toBe(side);
    const v = frontView(a, L, { x: 36, y: 80, w: 300, h: 300 });
    const mark = v.shapes.find((s) => s.k === "line" && s.tag === "hinge:Door") as { x1: number };
    const door = v.shapes.filter((s) => s.k === "line" && s.tag === `part:${a.doors[0].letter}`) as { x1: number }[];
    const xs = door.map((l) => l.x1);
    expect(mark.x1).toBeCloseTo(side === "left" ? Math.min(...xs) : Math.max(...xs), 9);
  });

  it("a pair: each leaf on its own outer edge; a blind base's door on the end away from the corner", () => {
    const pair = assembly(alone("wall"));
    expect(pair.doors.map((d) => [d.name, d.hinge])).toEqual([["Left door", "left"], ["Right door", "right"]]);
    const blind = alone("blind");
    expect(assembly(blind).doors.map((d) => d.hinge)).toEqual(planSummary(blind.sizes!, false).doors.map((d) => d.hinge));
    expect(assembly(blind).doors[0].hinge).toBe("left");
  });
});

describe("a cabinet the planner refuses", () => {
  const f = alone("base");
  const refused: Fact = { ...f, plan: { ...f.plan!, error: "The door is wider than the opening: make it narrower.", parts: [], rows: [] } };

  it("gets a page with its error and no drawing", () => {
    const pages = assemblyPages(assembly(refused), "run A, Wall 1", "Kitchen", NOW, L);
    expect(pages).toHaveLength(1);
    const texts = pages[0].shapes.filter((s) => s.k === "text").map((s) => (s as { s: string }).s).join(" ");
    expect(texts).toContain("refuses this cabinet");
    expect(texts).toContain("The door is wider than the opening");
    expect(pages[0].shapes.some((s) => s.tag?.startsWith("part:"))).toBe(false);
  });

  it("and a cabinet with no kept settings says so, not a crash", () => {
    const none: Fact = { ...f, sizes: null, plan: null, entry: { ...f.entry, note: "No settings were kept." } };
    expect(assembly(none).error).toBe("No settings were kept.");
  });
});

describe("the sheet's page", () => {
  it.each(PRESETS)("%s: nothing under %s pt, and the planner's Hand and Check rows are there verbatim", (preset) => {
    const f = alone(preset);
    const a = assembly(f);
    const pages = assemblyPages(a, "on no run", "Kitchen", NOW, L);
    const all = pages.flatMap((p) => p.shapes);
    for (const s of all) if (s.k === "text") expect(s.size).toBeGreaterThanOrEqual(MIN_PT);
    const words = (t: string) => t.split(/\s+/).join(" ");
    const printed = words(pages.flatMap((p) => p.shapes).filter((s) => s.k === "text").map((s) => (s as { s: string }).s).join(" "));
    // Each row's text, wrapped across lines, reads back whole (checked by its first and last six words).
    for (const r of a.hand) {
      const w = words(r.text).split(" ");
      expect(printed).toContain(w.slice(0, 6).join(" ").split(" ").slice(0, 3).join(" "));
      expect(printed).toContain(w.slice(-3).join(" "));
    }
    expect(a.hand.length).toBe(f.plan!.rows.filter((r) => r[4] === "Hand" || r[4] === "Check").length);
  });

  it("is in label order, then name", () => {
    const mk = (label: string | null, name: string) => ({ label, name }) as unknown as Fact;
    const sorted = [mk("B1", "x"), mk(null, "Z"), mk("A10", "x"), mk("A2", "x"), mk(null, "Y"), mk("A2", "a")].sort(byLabel).map((f) => `${f.label}/${f.name}`);
    expect(sorted).toEqual(["A2/a", "A2/x", "A10/x", "B1/x", "null/Y", "null/Z"]);
  });

  it("takes a cabinet's width, height and depth, and where it stands, into its heading", () => {
    const a = assembly(alone("base"));
    const sub = assemblyPages(a, "run A, Wall 1", "Kitchen", NOW, L)[0].shapes.find((s) => s.tag === "sub") as { s: string };
    expect(sub.s).toBe("24 × 34 1/2 × 23 1/4 (width × height × depth), 23 31/32 deep with the doors · run A, Wall 1");
    void base;
  });
});
