// The fit report over the older verifier's whole matrix (src/plugins/verify-cases.testkit.ts), each case
// with no edge band and with edge bands. A built cabinet has no error row, nothing locked in, and every
// joint its settings give numbers for compared. Two inline snapshots: the cases the planner refuses with
// bands (and why), and what the report only measures (rows that are notes, with their numbers as N).
import { describe, expect, it } from "vitest";
import type { Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { cases } from "../plugins/verify-cases.testkit";
import { fitReport, type Report } from "./report";

interface Built {
  id: string;
  band: boolean;
  s: Record<string, unknown>;
  names: string[];
  r: Report;
}

/** Each case, built once per band. The same sizes object goes to the planner and to the report. */
const builds = new Map<string, Built>();
function build(id: string, band: boolean): Built {
  const key = `${id}|${band}`;
  const hit = builds.get(key);
  if (hit) return hit;
  const c = cases.find((x) => x.id === id);
  if (!c) throw new Error(`no case ${id}`);
  const s = { ...c.s, band } as Record<string, unknown>;
  const planned = planCabinet(s as never, c.metric);
  const r = fitReport(c.id, planned, s as unknown as Sizes);
  const names = planned.parts.flatMap((p) => p.copies.map((cp) => cp.name ?? p.name));
  const b = { id, band, s, names, r };
  builds.set(key, b);
  return b;
}

const SLOW = 120000;

describe("the matrix has cases", () => {
  it("has more than one", () => {
    expect(cases.length).toBeGreaterThan(30);
  });
});

for (const band of [false, true]) {
  describe(`fit report over every case, band ${band}`, () => {
    it.each(cases.map((c) => c.id))("%s", (id) => {
      const { r, s, names } = build(id, band);
      // The older verifier expects every one of these cases to plan, without bands. With bands a refusal is allowed (listed below).
      if (!band) expect(r.error, `${id} is refused: ${r.error}`).toBeNull();
      if (r.error) return;
      const errors = r.rows.filter((x) => x.level === "error");
      expect(errors.map((x) => `${id} [band ${band}] ${x.id} ${x.a} / ${x.b}: ${x.text}`)).toEqual([]);
      expect(r.order.locked, `${id} has locked parts`).toEqual([]);
      const hasDrawer = names.some((n) => /^Drawer \d+ bottom$/.test(n));
      const grooved = !!s.back && s.backMount === "groove";
      if (s.dados || grooved || hasDrawer) {
        expect(r.rows.some((x) => x.id === "depth" && x.expected !== null), `${id}: a depth row with an expected number`).toBe(true);
      }
    }, SLOW);
  });
}

describe("what is refused, what is built", () => {
  it("lists the cases the planner refuses with bands, and why", () => {
    const refused = cases.map((c) => ({ id: c.id, r: build(c.id, true).r })).filter((x) => x.r.error).map((x) => `${x.id}: ${x.r.error}`);
    expect(refused).toMatchInlineSnapshot(`
      [
        "inch through dados: Through dados run out of the sides' front edge, where Band 1 (1 mm) would cover them: choose Dado ends > Stopped, or set Edge banding for the carcass to None.",
        "metric through dados, fixed shelves 2: Through dados run out of the sides' front edge, where Band 1 (1 mm) would cover them: choose Dado ends > Stopped, or set Edge banding for the carcass to None.",
      ]
    `);
  }, SLOW);

  it("builds at least as many cabinets as there are cases, over both bands", () => {
    let built = 0;
    for (const band of [false, true]) for (const c of cases) if (!build(c.id, band).r.error) built++;
    expect(built).toBeGreaterThanOrEqual(cases.length);
    expect(built).toBeGreaterThan(0);
  }, SLOW);

  it("lists what the report only measures: the note rows of a joint, with numbers as N", () => {
    const seen = new Set<string>();
    for (const band of [false, true]) {
      for (const c of cases) {
        const { r } = build(c.id, band);
        if (r.error) continue;
        for (const x of r.rows) {
          if (x.level !== "note" || !["cheek", "floor", "depth", "end", "unrecognised"].includes(x.id)) continue;
          seen.add(`${x.id}: ${x.a} in ${x.b}`.replace(/\d+(\.\d+)?/g, "N"));
        }
      }
    }
    expect([...seen].sort()).toMatchInlineSnapshot(`
      [
        "cheek: Drawer N bin frame in Drawer N sub-front",
        "depth: Drawer N bin frame in Drawer N sub-front",
        "end: Back in Left side",
        "end: Back in Right side",
        "end: Front stretcher in Left side",
        "end: Front stretcher in Right side",
        "end: Rear stretcher in Left side",
        "end: Rear stretcher in Right side",
        "end: Shelf N in Left side",
        "end: Shelf N in Right side",
        "floor: Drawer N bin frame in Drawer N sub-front",
        "unrecognised: Drawer N bin frame in Drawer N back",
      ]
    `);
  }, SLOW);
});
