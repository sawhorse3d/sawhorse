// The dado bit cuts each dado it can and the small bit only the rest, shape by shape, and the
// checks that keep a bigger bit from spoiling a part: it must be narrower than the dado (or it
// cuts the dado wider), square the dado's end where it runs out of the part (or the end is left
// round), be deeper than a compression bit's up-cut part (or the top face chips), and never reach
// the next part on the sheet.
import { describe, expect, it } from "vitest";
import { decodeC2d } from "../c2d/model";
import { defaultShop, type Shop } from "../cam/store";
import type { Tool } from "../cam/tools";
import type { Nesting, Placement, StockPiece } from "../kernel/types";
import { sheetC2d } from "./c2dJob";
import { nestingDxf, pocketOvercut } from "./dxf";
import { parseDxfEntities } from "./dxfVerify";
import { dadoBitCuts, jobSheets, orderSummary, smallPockets, squaresEnds, tooShallowFor, type JobSheet, type LayerShape } from "./jobsheet";
import type { BlankFeatures, MachineLoop } from "./machine";
import type { MeasuredNest } from "./measure";
import { cncDxfOptions } from "./tool-layers";

const IN = 0.0254;
const MM = 0.001;
type P2 = [number, number];
const rect = (u0: number, v0: number, u1: number, v1: number): P2[] => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
const part = (tag: string, name: string, x: number, y: number, w: number, l: number): Placement => ({ row: 0, copy: 1, tag, name, item: { node: 1 }, x, y, dx: l, dy: w, turned: false, grain: "length", size: [18 * MM, w, l] });
const pocket = (loop: P2[], depth: number): MachineLoop => ({ loop, depth });
const feat = (f: Partial<BlankFeatures>): BlankFeatures => ({ profile: null, cutouts: [], pockets: [], drills: [], flip: { pockets: [], drills: [] }, skipped: false, ...f });

function nesting(placements: Placement[], kerf = 0.01): Nesting {
  const piece: StockPiece = { index: 1, group: 0, seq: 1, count: 1, stock: "1220 x 1220 sheet, 18 mm", kind: "sheet", material: "Cabinet plywood", length: 1.22, width: 1.22, thickness: 18 * MM, grain: "length", trim: 0.012, kerf, usable: [0.012, 0.012, 1.208, 1.208], placements, cuts: [], guillotine: false, parts_area: 0, stock_area: 0, waste_area: 0, efficiency: 0.5 };
  return {
    algorithm: "maxrects",
    settings: { algorithm: "maxrects", kerf, trim: 0.012 } as Nesting["settings"],
    visible_only: false,
    library: { stocks: [], settings: {} } as unknown as Nesting["library"],
    pieces: [piece],
    unplaced: [],
    totals: { sheets: 1, boards: 0, parts_in: 0, placed: 0, unplaced: 0, parts_area: 0, stock_area: 0, efficiency: 0, groups: [], by_nominal: [] },
    hash: "h",
  };
}

/** A side 700 x 400 mm and a rail beside it, the side's cuts as given. */
function make(side: BlankFeatures, patch: (s: Shop) => void = () => {}, kerf = 0.01) {
  const n = nesting([part("1", "Left side", 0.02, 0.02, 0.4, 0.7), part("2", "Rail", 0.02, 0.45, 0.1, 0.6)], kerf);
  const measured: MeasuredNest = { features: new Map([["1", side]]), skipped: [], flipped: [] };
  const shop: Shop = { ...defaultShop(), profileTool: "seed-compression" };
  patch(shop);
  const [js] = jobSheets(n, measured, shop, "half_mm", "Kitchen", () => "Base 1");
  const dxf = nestingDxf(n, "lwpolyline", measured.features, { piece: 0, overcut: true, ...cncDxfOptions(js) });
  return { n, js, dxf, shop };
}
const layer = (js: JobSheet, name: string) => js.layers.find((l) => l.name === name);
const shapesOn = (dxf: string) => {
  const m = new Map<string, number>();
  for (const e of parseDxfEntities(dxf)) m.set(e.layer.split("__")[0], (m.get(e.layer.split("__")[0]) ?? 0) + 1);
  return m;
};

/** An 18.4 mm dado and a 6.2 mm groove, both 6 mm deep, inside the side (not reaching its edges). */
const DADO_AND_GROOVE = feat({ pockets: [pocket(rect(0.1, 0.05, 0.1184, 0.3), 6 * MM), pocket(rect(0.3, 0.05, 0.3062, 0.3), 6 * MM)] });

describe("the dado bit cuts each dado it can; the small bit only the rest", () => {
  const { js, dxf, n, shop } = make(DADO_AND_GROOVE);

  it("the 1/4 in bit keeps the 18.4 mm dado; the 6.2 mm groove alone goes to the 1/8 in bit, on its own layer", () => {
    const wide = layer(js, "POCKET_6MM")!;
    const small = layer(js, "POCKET_6MM_SMALL")!;
    expect([wide.tool?.id, wide.shapes, wide.fits, wide.kind]).toEqual(["seed-downcut", 1, true, "pocket"]);
    expect([small.tool?.id, small.shapes, small.fits, small.kind]).toEqual(["seed-endmill", 1, true, "narrow"]);
    expect(js.small).toEqual(["1|0|1"]);
  });

  it("the DXF draws each pocket on the layer its job sheet gives it", () => {
    expect(js.layers.map((l) => l.exportName ?? l.name)).toEqual(expect.arrayContaining([...new Set(parseDxfEntities(dxf).map((e) => e.layer))]));
    const on = shapesOn(dxf);
    expect([on.get("POCKET_6MM"), on.get("POCKET_6MM_SMALL")]).toEqual([1, 1]);
  });

  it("the Carbide Create file has a pocket toolpath for each, with its own bit", () => {
    const r = sheetC2d({ n, index: 0, sheet: js, dxf, shop, options: { hold: "other", through: 0.5, chips: true } });
    if (!r.ok) throw new Error(r.why.join(" | "));
    const pockets = decodeC2d(r.sheet.file).toolpaths.filter((t) => t.type === "pocket_toolpath").map((t) => t.toolDiameter);
    expect(pockets.sort()).toEqual([3.175, 6.35]);
    // Each step has its minutes, and the sheet a total.
    expect(r.sheet.steps.every((st) => st.minutes > 0)).toBe(true);
    expect(r.sheet.time.total).toBeCloseTo(r.sheet.steps.filter((st) => st.enabled).reduce((t, st) => t + st.minutes, 0), 9);
  });

  it("no small bit, or one no smaller: no split, and the whole layer falls back as before", () => {
    const none = make(DADO_AND_GROOVE, (s) => (s.jobs.tools.narrow = null)).js;
    expect(none.small).toEqual([]);
    expect(layer(none, "POCKET_6MM")!.fits).toBe(false);
    const same = make(DADO_AND_GROOVE, (s) => (s.jobs.tools.narrow = "seed-compression")).js;
    expect(same.small).toEqual([]);
  });
});

describe("a compression dado bit cuts only dados deeper than its up-cut part", () => {
  // The Amana 46170: up-cut 0.2756 in ± 0.010 in (7.25 mm at most).
  const two = feat({ pockets: [pocket(rect(0.1, 0.05, 0.1184, 0.3), 6.35 * MM), pocket(rect(0.3, 0.05, 0.3184, 0.3), 9 * MM)] });

  it("a 6.35 mm dado goes to the small bit (the top face would chip); a 9 mm one keeps the compression bit", () => {
    const { js } = make(two, (s) => (s.jobs.tools.pocket = "seed-compression"));
    expect(layer(js, "POCKET_6.35MM_SMALL")?.tool?.id).toBe("seed-endmill");
    expect(layer(js, "POCKET_6.35MM")).toBeUndefined();
    const deep = layer(js, "POCKET_9MM")!;
    expect(deep.tool?.id).toBe("seed-compression");
    expect(deep.warnings.map((w) => w.id)).not.toContain("compression-first-pass");
  });

  it("an up-cut length nobody measured: no dado is trusted to it", () => {
    const { js } = make(two, (s) => {
      s.jobs.tools.pocket = "seed-compression";
      s.tools = s.tools.map((t) => (t.id === "seed-compression" ? { ...t, upcut: null, upcutTol: null } : t));
    });
    expect(js.layers.filter((l) => l.name.startsWith("POCKET_")).map((l) => l.name).sort()).toEqual(["POCKET_6.35MM_SMALL", "POCKET_9MM_SMALL"]);
  });

  it("tooShallowFor, plainly", () => {
    const c = defaultShop().tools.find((t) => t.id === "seed-compression")!;
    expect(tooShallowFor(c, 7.2 * MM)).toBe(true);
    expect(tooShallowFor(c, 7.3 * MM)).toBe(false);
    expect(tooShallowFor({ ...c, type: "downcut" }, 1 * MM)).toBe(false);
  });
});

describe("a dado that runs out of the part: its end must be cut square", () => {
  // A dado from the side's edge (u = 0) across 300 mm: drawn past the edge by the overcut.
  const out = feat({ pockets: [pocket(rect(0, 0.05, 0.3, 0.0684), 6 * MM)] });

  it("parts 6 mm apart draw it 2.75 mm past the edge: a 1/4 in bit (3.175 mm radius) leaves the end round, so the 1/8 in bit cuts it", () => {
    const { js, n } = make(out, () => {}, 0.006);
    expect(pocketOvercut(n.pieces[0])).toBeCloseTo(0.00275, 9);
    expect(layer(js, "POCKET_6MM_SMALL")?.tool?.id).toBe("seed-endmill");
    expect(layer(js, "POCKET_6MM_SMALL")?.fits).toBe(true);
  });

  it("with no small bit the layer does not fit, and says why and what to do", () => {
    const { js } = make(out, (s) => (s.jobs.tools.narrow = null), 0.006);
    const l = layer(js, "POCKET_6MM")!;
    expect(l.fits).toBe(false);
    expect(l.fitNotes.join(" ")).toMatch(/cannot square the end of a dado at the part's edge.*Re-nest for your bit/);
  });

  it("parts 10 mm apart (4.75 mm past the edge): the 1/4 in bit squares it", () => {
    const { js } = make(out);
    expect(layer(js, "POCKET_6MM")?.tool?.id).toBe("seed-downcut");
    expect(js.small).toEqual([]);
  });

  it("squaresEnds and dadoBitCuts, plainly", () => {
    const quarter = { diameter: 6.35 * MM, type: "downcut" } as Tool;
    const s = (width: number, endRoom: number | null): LayerShape => ({ tag: "1", name: "x", width, approx: false, what: "", key: "1|0|0", endRoom });
    expect(squaresEnds(quarter, [s(0.02, 3.175 * MM)])).toBe(true);
    expect(squaresEnds(quarter, [s(0.02, 3.1 * MM)])).toBe(false);
    expect(squaresEnds(quarter, [s(0.02, null)])).toBe(true);
    expect(dadoBitCuts(quarter, s(6.35 * MM, null), 0.006)).toBe(false); // exactly as wide: a slot, not a pocket
    expect(dadoBitCuts(quarter, s(6.5 * MM, null), 0.006)).toBe(true);
  });
});

describe("no bit reaches the next part", () => {
  it("a pocket's overcut stays short of the middle of the gap, whatever the gap", () => {
    for (const kerf of [0.003, 0.006, 0.0079375, 0.01, 0.02]) {
      const piece = nesting([], kerf).pieces[0];
      expect(pocketOvercut(piece)).toBeLessThan(kerf / 2);
    }
  });

  it("an outline bit as wide as the gap or wider does not fit: an 8 mm bit in a 5/16 in gap would cut the rail", () => {
    const eight = (s: Shop) => {
      s.tools.push({ ...s.tools[0], id: "c3d-214", name: "#214 8 mm compression", diameter: 8 * MM, from: {} });
      s.profileTool = "c3d-214";
    };
    const tight = make(DADO_AND_GROOVE, eight, (5 / 16) * IN).js;
    expect(layer(tight, "PROFILE_THRU")!.fits).toBe(false);
    const roomy = make(DADO_AND_GROOVE, eight, 0.01).js;
    expect(layer(roomy, "PROFILE_THRU")!.fits).toBe(true);
  });

  it("smallPockets ignores what is not a pocket layer", () => {
    const m = new Map<string, LayerShape[]>([["DRILL_D5MM_13MM", [{ tag: "1", name: "x", width: 0.005, approx: false, what: "", key: "1|0|0" }]]]);
    const [, downcut, endmill] = defaultShop().tools;
    expect([...smallPockets(m, downcut, endmill)]).toEqual([]);
  });
});

describe("what the review found: a compression bit's passes, and an unmeasured up-cut part", () => {
  const c2d = (patch: (s: Shop) => void = () => {}, side = DADO_AND_GROOVE) => {
    const { js, dxf, n, shop } = make(side, patch);
    return sheetC2d({ n, index: 0, sheet: js, dxf, shop, options: { hold: "other", through: 0.5, chips: true } });
  };

  it("the outline's passes are deeper than the compression bit's up-cut part (7.25 mm), at that depth's feed", () => {
    const r = c2d();
    if (!r.ok) throw new Error(r.why.join(" | "));
    const outline = r.sheet.steps.find((s) => s.layer.startsWith("PROFILE_THRU"))!;
    expect(outline.passDepth).toBeGreaterThan(7.25);
    expect(outline.passDepth).toBeLessThan(7.4);
    // Past 1 × the diameter: 3/4 of the 1 × D feed the job sheet gives.
    const quarter = make(DADO_AND_GROOVE).js.layers.find((l) => l.name === "PROFILE_THRU")!;
    const jsFeed = Number(quarter.feeds.find((f) => f.label === "Feed")!.value.match(/(\d[\d,]*) mm\/min/)![1].replace(",", ""));
    expect(outline.feed).toBeCloseTo(jsFeed * 0.75, -1);
  });

  it("a compression bit whose up-cut length is not measured is refused, with what to measure", () => {
    const r = c2d((s) => (s.tools = s.tools.map((t) => (t.id === "seed-compression" ? { ...t, upcut: null, upcutTol: null } : t))));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.why.join(" ")).toMatch(/measure Amana 46170.*up-cut length/);
  });

  it("a compression dado bit with no small bit set: a dado as shallow as its up-cut part does not fit, and says why", () => {
    const { js } = make(feat({ pockets: [pocket(rect(0.1, 0.05, 0.1184, 0.3), 6 * MM)] }), (s) => {
      s.jobs.tools.pocket = "seed-compression";
      s.jobs.tools.narrow = null;
    });
    const l = layer(js, "POCKET_6MM")!;
    expect(l.fits).toBe(false);
    expect(l.fitNotes.join(" ")).toMatch(/no deeper than its up-cut part: it would cut as an up-cut bit/);
  });

  it("a squaring failure is refused with that reason, not as a bit too wide", () => {
    const out = feat({ pockets: [pocket(rect(0, 0.05, 0.3, 0.0684), 6 * MM)] });
    const { js, dxf, n, shop } = make(out, (s) => (s.jobs.tools.narrow = null), 0.006);
    const r = sheetC2d({ n, index: 0, sheet: js, dxf, shop, options: { hold: "other", through: 0.5, chips: true } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.why.join(" ")).toMatch(/POCKET_6MM: 1\/4 in down-cut cannot square the end of a dado/);
  });

  it("a push raises the feed, not the plunge", () => {
    const plain = c2d();
    const fast = c2d((s) => (s.push = { "seed-downcut": { "laminate-bb": 1.5 } }));
    if (!plain.ok || !fast.ok) throw new Error("refused");
    const dado = (r: typeof plain) => (r.ok ? r.sheet.steps.find((s) => s.layer.startsWith("POCKET_6MM__") || s.layer === "POCKET_6MM")! : null)!;
    expect(dado(fast).push).toBeGreaterThan(1);
    expect(dado(fast).feed).toBeGreaterThan(dado(plain).feed);
    expect(dado(fast).plunge).toBeCloseTo(dado(plain).plunge, 1);
  });
});

describe("the job sheet says why the small bit cuts each layer it takes", () => {
  it("a groove narrower than the pocket bit names its width and the bit's", () => {
    const { js } = make(DADO_AND_GROOVE);
    expect(layer(js, "POCKET_6MM_SMALL")?.toolWhy).toBe("the small pocket bit: 6.20 mm (0.244 in) wide, narrower than the pocket bit's 6.35 mm (0.250 in) (CNC setup > Bits)");
  });

  it("a hole narrower than the pocket bit names its width and the bit's", () => {
    const hole = { loop: rect(0.2, 0.2, 0.205, 0.205), depth: 0.01, center: [0.2025, 0.2025] as P2, diameter: 0.005, through: false };
    const { js } = make(feat({ drills: [hole] }));
    expect(js.layers.find((l) => l.name === "DRILL_D5MM_10MM")?.toolWhy).toBe("the bit for holes: 5.00 mm (0.197 in) across, narrower than the pocket bit's 6.35 mm (0.250 in) (CNC setup > Bits > Which bit cuts what)");
  });

  it("a sheet with no small-bit layer keeps the words it had: the dado bit's layer is unchanged", () => {
    const { js } = make(feat({ pockets: [pocket(rect(0.1, 0.05, 0.1184, 0.3), 6 * MM)] }));
    expect(layer(js, "POCKET_6MM")?.toolWhy).toBe("the bit for pockets (CNC setup > Bits > Which bit cuts what)");
    expect(js.layers.some((l) => l.name.endsWith("_SMALL"))).toBe(false);
  });
});

describe("the job sheet's cut order says how many bit changes the sheet needs", () => {
  it("counts the changes in the order it cuts them", () => {
    const { js } = make(DADO_AND_GROOVE);
    expect(orderSummary(js)).toBe("3 bits, 2 tool changes");
  });
});
