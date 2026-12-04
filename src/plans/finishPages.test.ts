import { describe, expect, it } from "vitest";
import { assembly } from "./assembly";
import { assemblyPages } from "./assemblyPages";
import { factsOf } from "./facts";
import { notesOf, wallRows } from "./installPages";
import { lKitchen } from "./sample.testkit";
import { lengths } from "./units";
import { installPlan } from "./walls";

const L = lengths({ units: "frac-in" });
const input = lKitchen();
const facts = factsOf(input);
const NOW = new Date(2026, 11, 3);

describe("the finished depth on the plans", () => {
  it("the base's assembly sub-line carries it", () => {
    const f = facts.facts.find((x) => x.name === "Base 2")!;
    const sub = assemblyPages(assembly(f), "run A, Wall 1", "Kitchen", NOW, L)[0].shapes.find((s) => s.tag === "sub") as { s: string };
    expect(sub.s).toBe("24 × 34 1/2 × 23 1/4 (width × height × depth), 23 31/32 deep with the doors · run A, Wall 1");
  });
  it("the drawer base says drawer fronts", () => {
    const f = facts.facts.find((x) => x.name === "Drawer base 3")!;
    const sub = assemblyPages(assembly(f), "run A, Wall 1", "Kitchen", NOW, L)[0].shapes.find((s) => s.tag === "sub") as { s: string };
    expect(sub.s).toMatch(/deep with the drawer fronts · run A, Wall 1$/);
  });
  it("the install table's Notes cell starts with it, and the Depth cell stays the box's", () => {
    const wall = installPlan(input, facts).walls[0];
    const row = wallRows(wall, L).find((r) => r[1] === "Base 2")!;
    expect(row[6]).toBe("23 1/4");
    expect(row[7]).toMatch(/^23 31\/32 deep with the doors; run A/);
    const c = wall.cabinets.find((x) => x.fact.name === "Base 2")!;
    expect(notesOf(c, L).startsWith("23 31/32 deep with the doors; run A")).toBe(true);
  });
});
