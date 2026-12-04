// Independent assembly verifier for the cabinet generator. Works from first principles: each
// part's mesh (positions and faces, in the part's own axes) placed by its copy's `at`, world
// axes x across the front, y from the front to the back, z up. The only generator call is
// plan(); sizes come from defaults()/applyPreset(). Geometry helpers live in ./solid.ts.
//
// Checks, per case of the matrix below:
//  1 no two parts share volume
//  2 the carcass's bounding box is the cabinet's width, height and depth
//  3 the sides are at x = 0 and x = width - thickness, and are the full size
//  4 each rail in its dados: the side's gap and the rail's tongue, along z and along x
//  5 stopped dados: the stop, the notch and the rail's front edge
//  6 back grooves: the groove floor, the back's edge, its thickness, the groove width, the wood behind
//  7 toe kick: the notch in each side, and the kick's front, height and width
//  8 every part mesh is closed, and spans its blank
//  9 back grooves: the back's corners clear the groove's round blind ends (or the sheet clips them), 3 mm of wood to the edges, and inside the dados
// 10 rear nailers: no dado cut in front of the back's groove, and the nailer corner cleared by half the bit or squared by hand
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, plan, PRESETS } from "../../plugins/cabinet-generator/cabinet.js";
import { boundsOf, boxesOverlap, materialIntervals, openEdgeProblems, overlapVolume, type Line, type Mesh, type OverlapInfo, type Placed, type Run, type V3 } from "./solid";

const IN = 0.0254;
const MM = 0.001;
/** Geometry tolerance: 0.01 mm. */
const TOL = 0.01 * MM;
/** Sampling step along a line; boundaries are bisected, so this only has to miss no feature. */
const STEP = 0.05 * MM;
/** The 1/32 in the panel-in-groove clearance, per edge. */
const PANEL_GAP = IN / 32;
const WEB = 3 * MM;
/** Rail end relief, per end (the tongue is this much short of the dado's bottom). */
const RELIEF = 0.5 * MM;
const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];
const Z: V3 = [0, 0, 1];

type Sizes = ReturnType<typeof defaults>;
type Case = { id: string; metric: boolean; s: Sizes };
type Copy = Placed & { part: string; material: string; blank: V3 };
type Row = { check: string; item: string; measured: string; expected: string; ok: boolean };
type Model = { c: Case; s: Sizes; error: string | null; copies: Copy[]; rows: Row[]; planRows: string[][]; ms: number };

const mm = (v: number) => `${(v / MM).toFixed(4)} mm`;
const runsText = (rs: Run[]) => (rs.length ? rs.map(([a, b]) => `[${mm(a)}, ${mm(b)}]`).join(" ") : "(none)");
const near = (a: number, b: number, tol = TOL) => Math.abs(a - b) <= tol;

// --- the matrix ----------------------------------------------------------------------------
const cases: Case[] = [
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

// --- building the model ----------------------------------------------------------------------
const models = new Map<string, Model>();

function build(c: Case): Model {
  const r = plan(c.s, c.metric);
  const copies: Copy[] = [];
  for (const p of r.parts) {
    for (const cp of p.copies) {
      copies.push({
        name: cp.name ?? p.name,
        part: p.name,
        material: p.material,
        blank: p.blank as V3,
        mesh: p.mesh as unknown as Mesh,
        at: cp.at as V3,
      });
    }
  }
  // The planner's own shop-sheet rows (its Hand rows are read here: the clip and the nailers' squaring).
  return { c, s: c.s, error: r.error, copies, rows: [], planRows: r.rows, ms: 0 };
}

function model(c: Case): Model {
  const hit = models.get(c.id);
  if (hit) return hit;
  const t0 = performance.now();
  const m = build(c);
  m.ms = performance.now() - t0;
  models.set(c.id, m);
  return m;
}

/** A row for the report, and the failure text when it is out of tolerance. */
function cmp(m: Model, check: string, item: string, measured: number, expected: number, tol = TOL): string | null {
  const ok = near(measured, expected, tol);
  m.rows.push({ check, item, measured: mm(measured), expected: mm(expected), ok });
  return ok ? null : `[${check}] ${item}: measured ${mm(measured)}, expected ${mm(expected)}`;
}

/**
 * Material runs of each solid along a world axis (0 = x, 1 = y, 2 = z). `p` gives the two
 * off-axis coordinates (its entry on the axis is ignored); `from` and `to` are absolute
 * coordinates along the axis, so a run that touches them ends there.
 */
function runs(axis: 0 | 1 | 2, p: V3, solids: Placed[], from: number, to: number): Run[][] {
  const dir: V3 = axis === 0 ? X : axis === 1 ? Y : Z;
  const origin: V3 = [p[0], p[1], p[2]];
  origin[axis] = 0;
  const line: Line = { origin, dir };
  return materialIntervals(line, solids, from, to, STEP).map((x) => x.intervals);
}

function runsCmp(m: Model, check: string, item: string, got: Run[], want: Run[]): string | null {
  const ok = got.length === want.length && got.every(([a, b], i) => near(a, want[i][0]) && near(b, want[i][1]));
  m.rows.push({ check, item, measured: runsText(got), expected: runsText(want), ok });
  return ok ? null : `[${check}] ${item}: material ${runsText(got)}, expected ${runsText(want)}`;
}

const one = (m: Model, name: string): Copy | undefined => m.copies.find((c) => c.name === name);
const need = (m: Model, name: string): Copy => {
  const c = one(m, name);
  if (!c) throw new Error(`no copy named "${name}"`);
  return c;
};

/** The material along z in [from, to] of a side that is [0, height] less the dado gaps. */
function complement(from: number, to: number, gaps: [number, number][]): Run[] {
  const out: Run[] = [];
  let cur = from;
  for (const [a, b] of [...gaps].sort((x, y) => x[0] - y[0])) {
    if (b <= cur) continue;
    if (cur >= to) break;
    if (a > cur) out.push([cur, Math.min(a, to)]);
    cur = Math.max(cur, b);
  }
  if (cur < to) out.push([cur, to]);
  return out.filter(([a, b]) => b - a > 1e-9);
}

/** The largest free height between the wide carcass pieces: a line there misses every rail. */
function freeZ(m: Model): number {
  const H = m.s.height;
  const W = m.s.width;
  const spans = m.copies
    .filter((c) => !["Left side", "Right side", "Back"].includes(c.name) && c.at[1] >= -1e-9 && c.blank[0] > 0.5 * W)
    .map((c): [number, number] => [c.at[2], c.at[2] + c.blank[2]])
    .sort((a, b) => a[0] - b[0]);
  let cursor = 0;
  let best: [number, number] = [0, 0];
  for (const [a, b] of spans) {
    if (a - cursor > best[1] - best[0]) best = [cursor, a];
    cursor = Math.max(cursor, b);
  }
  if (H - cursor > best[1] - best[0]) best = [cursor, H];
  return (best[0] + best[1]) / 2;
}

// --- the checks: each returns the failures found -------------------------------------------

function check1(m: Model): string[] {
  const fails: string[] = [];
  const cs = m.copies;
  let pairs = 0;
  let worst = { v: 0, a: "", b: "" };
  let grid = { cells: 0, reduced: false };
  const label = (c: Copy) => `${c.name} @ [${c.at.map((v) => mm(v)).join(", ")}]`;
  for (let i = 0; i < cs.length; i++) {
    for (let j = i + 1; j < cs.length; j++) {
      if (!boxesOverlap(cs[i], cs[j])) continue;
      pairs++;
      const info: OverlapInfo = { lines: [0, 0, 0], cells: 0, reduced: false };
      const v = overlapVolume(cs[i], cs[j], info);
      grid = { cells: Math.max(grid.cells, info.cells), reduced: grid.reduced || info.reduced };
      if (v > worst.v) worst = { v, a: label(cs[i]), b: label(cs[j]) };
      if (v >= 1e-9) fails.push(`[1] ${label(cs[i])} overlaps ${label(cs[j])}: ${v.toExponential(3)} m^3`);
    }
  }
  m.rows.push({ check: "1", item: "bounding-box pairs tested", measured: String(pairs), expected: "-", ok: true });
  m.rows.push({ check: "1", item: "largest overlap grid (cells); thinned?", measured: `${grid.cells} cells; ${grid.reduced ? "yes" : "no"}`, expected: "-", ok: true });
  m.rows.push({ check: "1", item: "largest shared volume", measured: `${worst.v.toExponential(3)} m^3 (${worst.a} / ${worst.b})`, expected: "< 1e-9 m^3", ok: worst.v < 1e-9 });
  return fails;
}

function check2(m: Model): string[] {
  const { width: W, height: H, depth: D } = m.s;
  const excluded = new Set(["Door plywood", "Drawer front plywood"]);
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const c of m.copies) {
    if (excluded.has(c.material) || c.at[1] < -1e-9) continue;
    const b = boundsOf(c);
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], b.lo[k]);
      hi[k] = Math.max(hi[k], b.hi[k]);
    }
  }
  return [
    cmp(m, "2", "carcass width (x)", hi[0] - lo[0], W),
    cmp(m, "2", "carcass height (z)", hi[2] - lo[2], H),
    cmp(m, "2", "carcass depth (y)", hi[1] - lo[1], D),
    cmp(m, "2", "carcass x min", lo[0], 0),
    cmp(m, "2", "carcass y min", lo[1], 0),
    cmp(m, "2", "carcass z min", lo[2], 0),
  ].filter((x): x is string => x !== null);
}

function check3(m: Model): string[] {
  const { s } = m;
  const t = s.thickness;
  const fails: string[] = [];
  const L = one(m, "Left side");
  const R = one(m, "Right side");
  if (!L || !R) return ["[3] Left side or Right side missing"];
  for (const [name, c, x0] of [
    ["Left side", L, 0],
    ["Right side", R, s.width - t],
  ] as const) {
    const b = boundsOf(c);
    const got = [b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]];
    const want = [t, s.depth, s.height];
    const f = [
      cmp(m, "3", `${name} x at`, c.at[0], x0),
      cmp(m, "3", `${name} y at`, c.at[1], 0),
      cmp(m, "3", `${name} z at`, c.at[2], 0),
      cmp(m, "3", `${name} thickness (x)`, got[0], want[0]),
      cmp(m, "3", `${name} depth (y)`, got[1], want[1]),
      cmp(m, "3", `${name} height (z)`, got[2], want[2]),
    ];
    fails.push(...f.filter((x): x is string => x !== null));
  }
  return fails;
}

/** The rails the sides are grooved for: the dados, by copy name. */
function dadoRails(m: Model): Copy[] {
  const fixed = m.s.shelfType === "fixed";
  return m.copies.filter((c) => /^(Top|Bottom|Front stretcher|Rear stretcher|Top nailer|Bottom nailer)$/.test(c.name) || (fixed && /^Shelf \d+$/.test(c.name)));
}

function check4(m: Model): string[] {
  const { s } = m;
  if (!s.dados) {
    m.rows.push({ check: "4", item: "dados", measured: "off", expected: "-", ok: true });
    return [];
  }
  const t = s.thickness;
  const fit = s.fit;
  const dd = s.dadoDepth;
  const W = s.width;
  const H = s.height;
  const L = need(m, "Left side");
  const R = need(m, "Right side");
  const fails: string[] = [];
  for (const r of dadoRails(m)) {
    const zr = r.at[2];
    const bz = r.blank[2];
    const ym = r.at[1] + r.blank[1] / 2;
    const tag = `${r.name} (z ${mm(zr)})`;
    // (a) along z, through each side's dado at x = inner face less half the dado depth:
    // the side is cut for the rail's full width plus fit; the rail fills its thickness.
    // The side's material at this y is [0, H] less every dado that reaches this y: a stopped
    // dado runs from the stop to the back, a nailer's only from the nailer's face to the back.
    const reaches = (j: Copy) => (/nailer$/.test(j.name) ? ym >= s.depth - t - fit / 2 : ym >= s.dadoStop);
    const gaps = dadoRails(m)
      .filter(reaches)
      .map((j): [number, number] => [j.at[2] - fit / 2, j.at[2] + j.blank[2] + fit / 2]);
    const from = Math.max(zr - 0.003, 0);
    const to = Math.min(zr + bz + 0.003, H);
    for (const [side, x, label] of [
      [L, t - dd / 2, "left"],
      [R, W - t + dd / 2, "right"],
    ] as const) {
      const [sideRuns, railRuns] = runs(2, [x, ym, 0], [side, r], from, to);
      fails.push(
        ...[
          runsCmp(m, "4", `${tag} ${label} side along z`, sideRuns, complement(from, to, gaps)),
          runsCmp(m, "4", `${tag} rail along z at ${label}`, railRuns, [[Math.max(zr, from), Math.min(zr + bz, to)]]),
        ].filter((x): x is string => x !== null),
      );
      // The gap the rail sits in, where the side closes over it (a top or bottom dado runs out of the side).
      const mid = zr + bz / 2;
      const before = sideRuns.filter(([, b]) => b <= mid).pop();
      const after = sideRuns.find(([a]) => a >= mid);
      if (before && after) {
        const gw = after[0] - before[1];
        m.rows.push({ check: "4", item: `${tag} ${label} dado gap along z`, measured: mm(gw), expected: mm(bz + fit), ok: near(gw, bz + fit) });
        if (!near(gw, bz + fit)) fails.push(`[4] ${tag} ${label}: dado gap ${mm(gw)}, expected ${mm(bz + fit)}`);
      } else {
        m.rows.push({ check: "4", item: `${tag} ${label} dado gap along z`, measured: "open at the side's edge", expected: "-", ok: true });
      }
    }
    // (b) along x, left: the side stops at the dado's bottom, the tongue starts 0.5 mm short of it.
    const [lSide, lRail] = runs(0, [0, ym, zr + bz / 2], [L, r], -0.001, t + 0.002);
    fails.push(
      ...[
        runsCmp(m, "4", `${tag} left side along x`, lSide, [[0, t - dd]]),
        runsCmp(m, "4", `${tag} left rail tongue along x`, lRail, [[t - dd + RELIEF, t + 0.002]]),
      ].filter((x): x is string => x !== null),
    );
    const wood = lSide[0] ? lSide[0][1] - lSide[0][0] : 0;
    m.rows.push({ check: "4", item: `${tag} wood left behind left dado`, measured: mm(wood), expected: `>= ${mm(0.5 * t)}`, ok: wood >= 0.5 * t });
    if (wood < 0.5 * t) fails.push(`[4] ${tag}: wood behind left dado ${mm(wood)} < ${mm(0.5 * t)}`);
    // (c) along x, right: mirror.
    const [rRail, rSide] = runs(0, [W - t - 0.001, ym, zr + bz / 2], [r, R], W - t - 0.001, W - t + dd + 0.002);
    const railEnd = W - t + dd - RELIEF;
    fails.push(
      ...[
        runsCmp(m, "4", `${tag} right rail tongue along x`, rRail, [[W - t - 0.001, railEnd]]),
        runsCmp(m, "4", `${tag} right side along x`, rSide, [[W - t + dd, W - t + dd + 0.002]]),
      ].filter((x): x is string => x !== null),
    );
    const rWood = W - (rSide[0] ? rSide[0][0] : NaN);
    m.rows.push({ check: "4", item: `${tag} wood right behind right dado`, measured: mm(rWood), expected: `>= ${mm(0.5 * t)}`, ok: rWood >= 0.5 * t });
    if (!(rWood >= 0.5 * t)) fails.push(`[4] ${tag}: wood behind right dado ${mm(rWood)} < ${mm(0.5 * t)}`);
  }
  return fails;
}

function check5(m: Model): string[] {
  const { s } = m;
  if (!s.dados) return [];
  const t = s.thickness;
  const dd = s.dadoDepth;
  const W = s.width;
  const stop = s.dadoStop;
  const bit = s.bit;
  // The notch runs 1/32 in past stop + bit, so a bit a little larger still clears the dado's round end.
  const margin = PANEL_GAP;
  const through = s.dadoEnd === "through";
  const L = need(m, "Left side");
  const R = need(m, "Right side");
  const fails: string[] = [];
  // Rails that start at the front (y = 0): a stopped dado, or a through dado that runs out of the front.
  for (const r of dadoRails(m).filter((c) => near(c.at[1], 0))) {
    const zr = r.at[2];
    const bz = r.blank[2];
    const tag = `${r.name} (z ${mm(zr)})`;
    for (const [side, x, label] of [
      [L, t - dd / 2, "left"],
      [R, W - t + dd / 2, "right"],
    ] as const) {
      if (through) {
        // A through dado: no side material at the front (it runs out of the edge), and the rail is whole at its front: no notch.
        const [sideRuns, railRuns] = runs(1, [x, -0.001, zr + bz / 2], [side, r], -0.001, 0.002);
        fails.push(
          ...[
            runsCmp(m, "5", `${tag} ${label} side along y (through: no material at the front)`, sideRuns, []),
            runsCmp(m, "5", `${tag} ${label} rail front along y (no notch)`, railRuns, [[0, 0.002]]),
          ].filter((x): x is string => x !== null),
        );
        continue;
      }
      const [sideRuns, railRuns] = runs(1, [x, -0.001, zr + bz / 2], [side, r], -0.001, stop + bit + margin + 0.002);
      fails.push(
        ...[
          runsCmp(m, "5", `${tag} ${label} side along y (stop)`, sideRuns, [[0, stop]]),
          runsCmp(m, "5", `${tag} ${label} rail notch along y`, railRuns, [[stop + bit + margin, stop + bit + margin + 0.002]]),
        ].filter((x): x is string => x !== null),
      );
      const clearance = railRuns[0] && sideRuns[0] ? railRuns[0][0] - sideRuns[0][1] : NaN;
      m.rows.push({ check: "5", item: `${tag} ${label}: notch clearance to dado stop`, measured: mm(clearance), expected: mm(bit + margin), ok: near(clearance, bit + margin) });
      if (!near(clearance, bit + margin)) fails.push(`[5] ${tag} ${label}: notch clearance ${mm(clearance)}, expected ${mm(bit + margin)}`);
    }
    // The rail's front edge is at y = 0 in its body, between the notches.
    const [front] = runs(1, [W / 2, -0.001, zr + bz / 2], [r], -0.001, 0.002);
    fails.push(...[runsCmp(m, "5", `${tag} front edge in body`, front, [[0, 0.002]])].filter((x): x is string => x !== null));
  }
  return fails;
}

function check6(m: Model): string[] {
  const { s } = m;
  if (!s.back || s.backMount !== "groove") {
    m.rows.push({ check: "6", item: "back grooves", measured: "n/a", expected: "-", ok: true });
    return [];
  }
  const t = s.thickness;
  const fit = s.fit;
  const bT = s.backThickness;
  const bgd = s.backGrooveDepth;
  const W = s.width;
  const H = s.height;
  const D = s.depth;
  const kick = s.base === "toekick" ? s.toeKick : 0;
  const rabbet = s.backInset === 0;
  const inset = s.nailers !== "none" ? Math.max(s.backInset, t + fit) : s.backInset;
  const L = need(m, "Left side");
  const R = need(m, "Right side");
  const B = need(m, "Back");
  const fails: string[] = [];
  const yb0 = B.at[1];
  const yMid = yb0 + bT / 2;
  const backY0 = yb0 - fit / 2;
  const backY1 = yb0 + bT + fit / 2;
  const zm = freeZ(m);
  fails.push(...[cmp(m, "6", "back front face = depth - inset - thickness", yb0, D - inset - bT)].filter((x): x is string => x !== null));
  fails.push(...[cmp(m, "6", "back thickness", B.blank[1], bT)].filter((x): x is string => x !== null));
  // Along x through the back, at mid-height: the groove floor and the back's edge.
  const [lS, lB] = runs(0, [-0.001, yMid, zm], [L, B], -0.001, t + 0.002);
  fails.push(
    ...[
      runsCmp(m, "6", "left side groove floor along x", lS, [[0, t - bgd]]),
      runsCmp(m, "6", "back edge (left) along x", lB, [[t - bgd + PANEL_GAP, t + 0.002]]),
    ].filter((x): x is string => x !== null),
  );
  const [rB, rS] = runs(0, [W - t - 0.002, yMid, zm], [B, R], W - t - 0.002, W + 0.001);
  fails.push(
    ...[
      runsCmp(m, "6", "back edge (right) along x", rB, [[W - t - 0.002, W - t + bgd - PANEL_GAP]]),
      runsCmp(m, "6", "right side groove floor along x", rS, [[W - t + bgd, W]]),
    ].filter((x): x is string => x !== null),
  );
  // Along y, at the groove's depth: the groove's width, and the wood behind it.
  for (const [side, x, label] of [
    [L, t - bgd / 2, "left"],
    [R, W - t + bgd / 2, "right"],
  ] as const) {
    const [sr] = runs(1, [x, -0.001, zm], [side], yb0 - 0.003, D + 0.003);
    const want: Run[] = rabbet ? [[yb0 - 0.003, backY0]] : [[yb0 - 0.003, backY0], [backY1, D]];
    fails.push(...[runsCmp(m, "6", `${label} side groove along y`, sr, want)].filter((x): x is string => x !== null));
    const gw = sr.length >= 2 ? sr[1][0] - sr[0][1] : NaN;
    if (!rabbet) {
      m.rows.push({ check: "6", item: `${label} groove width (y)`, measured: mm(gw), expected: mm(bT + fit), ok: near(gw, bT + fit) });
      if (!near(gw, bT + fit)) fails.push(`[6] ${label} groove width ${mm(gw)}, expected ${mm(bT + fit)}`);
    }
    // Wood between the groove and the rear edge.
    const [wood] = runs(1, [x, -0.001, zm], [side], yb0 + bT, D + 0.002);
    if (rabbet) {
      m.rows.push({ check: "6", item: `${label} rabbet: groove open at rear`, measured: runsText(wood), expected: "(none)", ok: wood.length === 0 });
      if (wood.length) fails.push(`[6] ${label} rabbet: wood left behind the groove ${runsText(wood)}`);
    } else {
      const w = wood[0] ? D - wood[0][0] : NaN;
      const ok = near(w, inset - fit / 2) && w >= 0.003;
      m.rows.push({ check: "6", item: `${label} wood behind groove`, measured: mm(w), expected: `${mm(inset - fit / 2)} (>= 3 mm)`, ok });
      if (!ok) fails.push(`[6] ${label} wood behind groove ${mm(w)}, expected ${mm(inset - fit / 2)} and >= 3 mm`);
    }
  }
  // The bottom's groove, along z through the back's bottom edge, and across it.
  const Bot = need(m, "Bottom");
  const zb = kick + t - bgd;
  const [botR, botB] = runs(2, [W / 2, yMid, -0.001], [Bot, B], zb - 0.003, zb + PANEL_GAP + 0.003);
  fails.push(
    ...[
      runsCmp(m, "6", "bottom groove floor along z", botR, [[zb - 0.003, zb]]),
      runsCmp(m, "6", "back bottom edge along z", botB, [[zb + PANEL_GAP, zb + PANEL_GAP + 0.003]]),
    ].filter((x): x is string => x !== null),
  );
  const [bw] = runs(1, [W / 2, -0.001, zb + bgd / 2], [Bot], yb0 - 0.003, D + 0.003);
  const bwWant: Run[] = rabbet ? [[yb0 - 0.003, backY0]] : [[yb0 - 0.003, backY0], [backY1, D]];
  fails.push(...[runsCmp(m, "6", "bottom groove along y", bw, bwWant)].filter((x): x is string => x !== null));
  // The top's groove (or the rear stretcher's), along z through the back's top edge.
  const top = one(m, "Top") ?? one(m, "Rear stretcher");
  if (top) {
    const zt = H - t + bgd;
    const [tB, tT] = runs(2, [W / 2, yMid, -0.001], [B, top], zt - PANEL_GAP - 0.003, zt + 0.003);
    fails.push(
      ...[
        runsCmp(m, "6", `${top.name} groove along z`, tT, [[zt, zt + 0.003]]),
        runsCmp(m, "6", `back top edge along z`, tB, [[zt - 0.003 - PANEL_GAP, zt - PANEL_GAP]]),
      ].filter((x): x is string => x !== null),
    );
  }
  return fails;
}

function check7(m: Model): string[] {
  const { s } = m;
  const t = s.thickness;
  const W = s.width;
  const L = need(m, "Left side");
  const R = need(m, "Right side");
  if (s.base !== "toekick") {
    const toe = m.copies.filter((c) => c.name === "Toe kick");
    m.rows.push({ check: "7", item: "toe kick part", measured: String(toe.length), expected: "0", ok: toe.length === 0 });
    return toe.length ? ["[7] a toe kick part exists with base none"] : [];
  }
  const kick = s.toeKick;
  const sb = s.toeSetback;
  const D = s.depth;
  const toe = need(m, "Toe kick");
  const fails: string[] = [];
  // Each side's notch: y 0..setback, z 0..kick, empty.
  const [lN] = runs(1, [t / 2, -0.001, kick / 2], [L], -0.001, D + 0.002);
  const [rN] = runs(1, [W - t / 2, -0.001, kick / 2], [R], -0.001, D + 0.002);
  fails.push(...[runsCmp(m, "7", "left side notch along y", lN, [[sb, D]])].filter((x): x is string => x !== null));
  fails.push(...[runsCmp(m, "7", "right side notch along y", rN, [[sb, D]])].filter((x): x is string => x !== null));
  // The kick's front face at y = setback, its height, its width between the sides.
  const [front] = runs(1, [W / 2, -0.001, kick / 2], [toe], -0.001, sb + t + 0.002);
  fails.push(...[runsCmp(m, "7", "toe kick front face along y", front, [[sb, sb + t]])].filter((x): x is string => x !== null));
  const [height] = runs(2, [W / 2, sb + t / 2, -0.001], [toe], -0.001, kick + 0.002);
  fails.push(...[runsCmp(m, "7", "toe kick height along z", height, [[0, kick]])].filter((x): x is string => x !== null));
  const [width] = runs(0, [-0.001, sb + t / 2, kick / 2], [toe], -0.001, W + 0.001);
  fails.push(...[runsCmp(m, "7", "toe kick width along x", width, [[t, W - t]])].filter((x): x is string => x !== null));
  return fails;
}

function check8(m: Model): string[] {
  const fails: string[] = [];
  const seen = new Set<Mesh>();
  for (const c of m.copies) {
    if (seen.has(c.mesh)) continue;
    seen.add(c.mesh);
    const problems = openEdgeProblems(c.mesh);
    m.rows.push({ check: "8", item: `${c.part}: closed mesh`, measured: problems.length ? problems.slice(0, 2).join("; ") : "closed", expected: "closed", ok: problems.length === 0 });
    if (problems.length) fails.push(`[8] ${c.part} is open: ${problems.slice(0, 3).join("; ")}`);
    const b = boundsOf({ name: c.part, mesh: c.mesh, at: [0, 0, 0] });
    for (let k = 0; k < 3; k++) {
      const f = cmp(m, "8", `${c.part} span ${"xyz"[k]} vs blank`, b.hi[k] - b.lo[k], c.blank[k]);
      if (f) fails.push(f);
    }
    if (!(b.lo[0] === 0 && b.lo[1] === 0 && b.lo[2] === 0)) fails.push(`[8] ${c.part} mesh does not start at the origin`);
  }
  for (const c of m.copies) if (!(c.at.length === 3 && c.at.every(Number.isFinite))) fails.push(`[8] ${c.name}: at is not a 3-vector`);
  return fails;
}

// --- the tests -----------------------------------------------------------------------------

/** Check 9: a back's square corners in the sides' grooves stay half a groove width from the groove's
 * blind ends, which the bit rounds (or the sheet names how far the corners are clipped to do so);
 * the blind ends keep 3 mm of wood to the side's top and bottom edges; and with dados, they sit inside
 * the top and bottom dados, so nothing breaks out of a side's edge. */
function check9(m: Model): string[] {
  const { s } = m;
  if (!s.back || s.backMount !== "groove") return [];
  const t = s.thickness;
  const bT = s.backThickness;
  const bgd = s.backGrooveDepth;
  const w = bT + s.fit;
  const H = s.height;
  const B = need(m, "Back");
  const bottom = need(m, "Bottom");
  const top = one(m, "Top") ?? one(m, "Rear stretcher");
  const yMid = B.at[1] + bT / 2;
  // The corner clip the sheet names (a Hand row, in mm to 0.1 mm), or none.
  const clipRow = m.planRows.find((r) => /^Back$/.test(r[0]) && /^Clip its corners by/.test(r[1]));
  const clip = clipRow ? Number(/Clip its corners by ([\d.]+) mm/.exec(clipRow[1])![1]) * MM : 0;
  const fails: string[] = [];
  // Probed in the groove's depth but outside the dados (the blind ends are visible only there).
  const dd = s.dadoDepth;
  if (s.dados && dd >= bgd) return fails;
  const probe = s.dados ? (bgd + dd) / 2 : bgd / 2;
  for (const [side, x, label] of [
    [need(m, "Left side"), t - probe, "left"],
    [need(m, "Right side"), s.width - t + probe, "right"],
  ] as const) {
    const [sr] = runs(2, [x, yMid, 0], [side], -0.001, H + 0.001);
    if (sr.length !== 2) {
      fails.push(`[9] ${label} side: the back's groove is not one cut (${runsText(sr)})`);
      m.rows.push({ check: "9", item: `${label} groove: corners clear of its blind ends`, measured: runsText(sr), expected: "two runs", ok: false });
      continue;
    }
    const [gLo, gHi] = [sr[0][1], sr[1][0]];
    // The corners: the amount each is short of half the groove, and the clip the sheet names must cover it.
    const cornerShort = (v: number) => Math.max(0, w / 2 - v);
    const below = B.at[2] - gLo;
    const above = gHi - (B.at[2] + B.blank[2]);
    for (const [v, what] of [
      [below, "bottom corner"],
      [above, "top corner"],
    ] as const) {
      const short = cornerShort(v);
      const ok = short <= 0.06 * MM || Math.abs(clip - short) <= 0.06 * MM;
      m.rows.push({ check: "9", item: `${label} groove: ${what} clearance to its blind end`, measured: `${mm(v)}${short > 0 ? `, clipped ${mm(clip)}` : ""}`, expected: `>= ${mm(w / 2)} (or clipped by ${mm(short)})`, ok });
      if (!ok) fails.push(`[9] ${label} groove: ${what} ${mm(v)} from its blind end, short ${mm(short)}, the sheet clips ${mm(clip)}`);
    }
    // 3 mm of wood between each blind end and the side's edge, with or without dados.
    const web = gLo >= WEB - TOL && gHi <= H - WEB + TOL;
    m.rows.push({ check: "9", item: `${label} groove: blind ends keep 3 mm of wood to the edges`, measured: runsText(sr), expected: `${mm(WEB)} to the bottom and top`, ok: web });
    if (!web) fails.push(`[9] ${label} groove ends ${runsText(sr)}: less than 3 mm of wood to a side's edge`);
    if (s.dados) {
      const inside = bottom.at[2] - s.fit / 2 <= gLo + 1e-9 && (top ? gHi <= top.at[2] + top.blank[2] + s.fit / 2 + 1e-9 : true) && gLo > 0 && gHi < H;
      m.rows.push({ check: "9", item: `${label} groove: blind ends inside the top and bottom dados`, measured: runsText(sr), expected: "inside the rail dados, within the side", ok: inside });
      if (!inside) fails.push(`[9] ${label} groove ends ${runsText(sr)} break out of the dados or the side`);
    }
  }
  return fails;
}

/** Check 10: a rear nailer's dado never removes wood in front of the back's groove wall (or of the
 * nailer's face with no back): that wood is what a visible strip would be. Where the dado ends half
 * a bit forward of the nailer's face, that end clears the nailer's square corner by half the bit;
 * where it does not, the sheet says to square the corners by hand. */
function check10(m: Model): string[] {
  const { s } = m;
  if (!s.dados || s.nailers === "none") return [];
  const t = s.thickness;
  const dd = s.dadoDepth;
  const grooved = !!s.back && s.backMount === "groove";
  // The groove's front wall with a back; the dado's own old end (the nailer's face less the fit) without.
  const yRef = grooved ? need(m, "Back").at[1] - s.fit / 2 : s.depth - t - s.fit / 2;
  const squareRow = m.planRows.some((r) => /^Nailers$/.test(r[0]) && /square their front corners/.test(r[1]));
  const fails: string[] = [];
  for (const nl of m.copies.filter((c) => /nailer$/.test(c.name))) {
    const zN = nl.at[2] + nl.blank[2] / 2;
    for (const [side, x, label] of [
      [need(m, "Left side"), t - dd / 2, "left"],
      [need(m, "Right side"), s.width - t + dd / 2, "right"],
    ] as const) {
      const [sr] = runs(1, [x, 0, zN], [side], s.depth - 2 * t, s.depth + 0.002);
      const end = sr.length ? sr[sr.length - 1][1] : s.depth;
      const face = nl.at[1];
      const extended = end < face - 0.5 * MM;
      const clearance = face - end;
      // The wood just in front of the groove's front wall (or the dado's old end) is solid: a dado that
      // runs forward of it would show as a strip in front of the back.
      const probeAt = yRef - 0.02 * MM;
      const [all] = runs(1, [x, 0, zN], [side], 0, s.depth + 0.002);
      const wood = all.some(([a, b]) => probeAt >= a - TOL && probeAt <= b + TOL);
      // With a back, the groove's front wall is the front-most cut here, so the fillet is not measurable:
      // the probe alone decides. With no back, the dado's end is the cut: it clears the corner by half
      // the bit when extended, else the sheet squares the corner by hand.
      const ok = wood && (grooved || (extended ? clearance >= s.bit / 2 - TOL : squareRow));
      m.rows.push({ check: "10", item: `${nl.name} dado (${label}): wood in front of the back's groove; clearance to the nailer's corner`, measured: `${wood ? "solid" : "cut"}; ${mm(clearance)}${extended ? "" : " (not extended: squared by hand)"}`, expected: `solid; >= ${mm(s.bit / 2)} or squared by hand`, ok });
      if (!ok) fails.push(`[10] ${nl.name} dado (${label}): wood ${wood ? "solid" : "cut"} at the groove's front, clearance ${mm(clearance)}, squared by hand: ${squareRow}`);
    }
  }
  return fails;
}

/**
 * 11: a blind corner base, from the parts as placed: the stile stands on the bottom, under the top
 * (or the front stretcher), its face flush with the carcass front and clear of the sides; the panel's
 * back face is against the stile's front, over it, in the door's height and a gap off the door.
 */
function check11(m: Model): string[] {
  if (m.s.blind === "none") return [];
  const fails: string[] = [];
  const W = m.s.width;
  const t = m.s.thickness;
  const td = m.s.doorThickness > 0 ? m.s.doorThickness : t;
  const box = (c: Copy) => ({ lo: c.at, hi: [0, 1, 2].map((k) => c.at[k] + c.blank[k]) as V3 });
  const stile = box(need(m, "Blind stile"));
  const panel = box(need(m, "Blind panel"));
  const bottom = box(need(m, "Bottom"));
  const upper = box(need(m, m.s.top === "stretchers" ? "Front stretcher" : "Top"));
  const door = box(need(m, "Door"));
  const left = box(need(m, "Left side"));
  const check = (item: string, got: number, want: number) => {
    const ok = near(got, want);
    m.rows.push({ check: "11", item, measured: mm(got), expected: mm(want), ok });
    if (!ok) fails.push(`[11] ${item}: measured ${mm(got)}, expected ${mm(want)}`);
  };
  check("stile stands on the bottom's top face", stile.lo[2], bottom.hi[2]);
  check("stile's top meets the underside of the top or front stretcher", stile.hi[2], upper.lo[2]);
  check("stile's face flush with the carcass front", stile.lo[1], left.lo[1]);
  check("stile is a thickness deep", stile.hi[1] - stile.lo[1], t);
  check("panel's back face is against the stile's face", panel.hi[1], stile.lo[1]);
  check("panel is a door thickness thick, in front", panel.hi[1] - panel.lo[1], td);
  check("panel is flush with the door's front face", panel.lo[1], door.lo[1]);
  const inside = stile.lo[0] >= t - TOL && stile.hi[0] <= W - t + TOL;
  m.rows.push({ check: "11", item: "stile is between the sides", measured: `${mm(stile.lo[0])} to ${mm(stile.hi[0])}`, expected: `${mm(t)} to ${mm(W - t)}`, ok: inside });
  if (!inside) fails.push("[11] the stile is not between the sides");
  const along = Math.min(stile.hi[0], panel.hi[0]) - Math.max(stile.lo[0], panel.lo[0]);
  if (!(along > 0.5 * stile.hi[0] - 0.5 * stile.lo[0])) fails.push(`[11] the panel is over only ${mm(along)} of the stile`);
  // The panel stands on the side of the door that the corner is on.
  const gap = m.s.blind === "right" ? panel.lo[0] - door.hi[0] : door.lo[0] - panel.hi[0];
  if (gap < m.s.gap - 2 * TOL - 3 * MM) fails.push(`[11] the panel is ${mm(gap)} from the door, less than the gap`);
  if (gap < -TOL) fails.push("[11] the panel and the door overlap across");
  // Nothing floats: everything of the blind corner touches the carcass or a part that does.
  const ok = door.lo[2] <= panel.lo[2] + TOL && door.hi[2] >= panel.hi[2] - TOL;
  if (!ok) fails.push("[11] the panel is not in the door's height");
  return fails;
}

/**
 * 12: doors of their own thickness: an overlay door's back face is on the carcass's front plane (y = 0)
 * and its front face a door thickness in front; an inset door's front face is on that plane and it
 * stands inside the opening (its back face a door thickness behind), clear of the sides.
 */
function check12(m: Model): string[] {
  if (!(m.s.doorThickness > 0)) return [];
  const fails: string[] = [];
  const td = m.s.doorThickness;
  const doors = m.copies.filter((c) => c.part === "Door" || c.part === "Left door" || c.part === "Right door");
  if (!doors.length) return fails;
  const left = need(m, "Left side");
  const right = need(m, "Right side");
  const check = (item: string, got: number, want: number) => {
    const ok = near(got, want);
    m.rows.push({ check: "12", item, measured: mm(got), expected: mm(want), ok });
    if (!ok) fails.push(`[12] ${item}: measured ${mm(got)}, expected ${mm(want)}`);
  };
  for (const d of doors) {
    check(`${d.name} is a door thickness thick`, d.blank[1], td);
    if (m.s.front === "overlay") {
      check(`${d.name}'s back face is on the carcass front plane`, d.at[1] + d.blank[1], left.at[1]);
      check(`${d.name}'s front face is a door thickness in front`, d.at[1], left.at[1] - td);
    } else {
      check(`${d.name}'s front face is on the carcass front plane`, d.at[1], left.at[1]);
      if (!(d.at[0] >= left.at[0] + left.blank[0] - TOL && d.at[0] + d.blank[0] <= right.at[0] + TOL)) fails.push(`[12] ${d.name} is not between the sides`);
    }
  }
  return fails;
}

describe.each(cases)("cabinet assembly: $id", (c) => {
  const get = () => model(c);

  it("plans without error", () => {
    const m = get();
    expect(m.error).toBeNull();
  });

  it("1: no two parts share volume", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check1(m)).toEqual([]);
  });

  it("2: the carcass is the cabinet's width, height and depth", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check2(m)).toEqual([]);
  });

  it("3: the sides are full size at the outer faces", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check3(m)).toEqual([]);
  });

  it("4: rails sit in their dados with the stated clearances", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check4(m)).toEqual([]);
  });

  it("5: stopped dados stop where they should and the notch clears them", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check5(m)).toEqual([]);
  });

  it("6: back grooves and the wood behind them", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check6(m)).toEqual([]);
  });

  it("7: toe kick notch and kick", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check7(m)).toEqual([]);
  });

  it("8: every part mesh is closed and spans its blank", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check8(m)).toEqual([]);
  });

  it("9: a back's corners clear the blind ends of its grooves by half the groove, inside the dados", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check9(m)).toEqual([]);
  });

  it("10: a nailer's dado clears the nailer's square corner by half the bit", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check10(m)).toEqual([]);
  });

  it("11: a blind corner base's stile and panel stand where they are fastened", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check11(m)).toEqual([]);
  });

  it("12: a door of its own thickness stands on the carcass front, in front or inside the opening", () => {
    const m = get();
    expect(m.error).toBeNull();
    expect(check12(m)).toEqual([]);
  });

  it.skipIf(!process.env.VERIFY_REPORT || c.id !== "inch defaults")("VERIFY_REPORT: prints every measured joint dimension", () => {
    const m = get();
    // The checks fill m.rows with every measured dimension; run them once on a fresh list.
    m.rows = [];
    check1(m);
    check2(m);
    check3(m);
    check4(m);
    check5(m);
    check6(m);
    check7(m);
    check8(m);
    check9(m);
    check10(m);
    // eslint-disable-next-line no-console
    console.table(m.rows);
  });
});
