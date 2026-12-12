// What each measured joint and gap should be, worked out again from the cabinet's settings (the
// tables of docs/ASSEMBLY-GUIDE-PLAN.md, step 5), so the planner's own numbers are never copied.
// Only types come from cabinet.js; every constant is written again here with where the planner has
// it. A number the settings do not give is null: measured only. A `source` is plain words.
import type { Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import type { Facing } from "./facing";
import type { Joint } from "./joints";
import { pieceBounds, type Piece } from "./pieces";

export type JointKind = "rail-dado" | "back-groove" | "bottom-groove" | "nailer-dado" | "other" | "unrecognised";
export type GapKind = "reveal" | "shelf-side" | "runner-space" | "gap";
export interface Num {
  value: number;
  source: string;
  /** A range from `value` to `upTo` (Shop sizes' reveals): anything in it is as the settings give. */
  upTo?: number;
}
export interface JointExpected {
  kind: JointKind;
  /** The axis `cheeks` are for; null when none are given. A measured cheek axis that differs is a finding. */
  cheekAxis: 0 | 1 | 2 | null;
  /** The socket below the tongue, and above it. Null: none is expected (the dado is open there, or it is measured only). */
  cheeks: [Num | null, Num | null];
  floorGap: Num | null;
  depth: Num | null;
  /** One for each of the joint's `ends`, in its order. */
  ends: (Num | null)[];
}
export interface GapExpected {
  kind: GapKind;
  /** By axis x, y, z. */
  gap: [Num | null, Num | null, Num | null];
}

const MM = 0.001;
const IN = 0.0254;
// cabinet.js RELIEF. A starting value: no maker's or standard's figure was found (audit 2026-12-05).
const RELIEF = 0.5 * MM;
// cabinet.js PANEL_GAP. A starting value, likewise.
const PANEL_GAP = IN / 32;
// cabinet.js WIDE_OVER_BIT, the wide back groove's width over the bit. A starting value, likewise.
const WIDE_OVER_BIT = IN / 64;
// cabinet.js BLUM.insideDeduct: Blum's TANDEM and BLUMOTION 563H specifications, page 15.
const BLUM_INSIDE_DEDUCT = 42 * MM;
const NEAR = 1e-6;

const FIT_HALF = "the cabinet's Fit, half on each side";
const RELIEF_WORDS = "0.5 mm: the planner's own starting value (a rail's tongue stops short of the bottom of its dado so the shoulders close); no maker's or standard's figure was found";
const PANEL_GAP_WORDS = "1/32 in: the planner's own starting value for a panel in a groove; no maker's or standard's figure was found";

const SHOP_WORDS = ", and with Shop sizes half of what puts the part on a whole step";

/** The cabinet's Shop sizes step (cabinet.js shopStepOf), 0 when off. */
const stepOf = (s: Sizes): number => (typeof s.shopStep === "number" && s.shopStep > 0 ? s.shopStep : 0);
/** What a length loses each side to the step (cabinet.js: rounded down, half off each side), 0 with no step. */
function spare(m: number, step: number): number {
  return step > 0 ? (m - Math.floor(m / step + 1e-6) * step) / 2 : 0;
}
/** The box's inside width: the typed width less the laminate glued on each side (trim.js laminateOf) and the two sides. */
function innerWidth(s: Sizes): number {
  const lam = (s.endLeft === "laminate" ? s.endLaminate : 0) + (s.endRight === "laminate" ? s.endLaminate : 0);
  return s.width - lam - 2 * s.thickness;
}
/** A gap the planner leaves, with what Shop sizes adds to it: the length the gap is at the ends of, before the step. */
function withShop(base: number, words: string, s: Sizes, raw: number): Num {
  const step = stepOf(s);
  return step > 0 ? { value: base + spare(raw, step), source: words + SHOP_WORDS } : { value: base, source: words };
}

const none = (kind: JointKind): JointExpected => ({ kind, cheekAxis: null, cheeks: [null, null], floorGap: null, depth: null, ends: [] });
const isSide = (n: string) => n === "Left side" || n === "Right side";
/** A stacked cabinet's parts carry their box (cabinet.js inBox): "Box 2 left side" is box 2's Left side. */
const BOX = /^Box (\d+) (.)(.*)$/;
/** A part's name without its box: what it is in any cabinet. */
const bare = (n: string) => n.replace(BOX, (_m, _k: string, c: string, rest: string) => c.toUpperCase() + rest);
/** The box a part is in, 1 the lowest; 0 when the cabinet is one box. */
const boxOf = (n: string) => Number(BOX.exec(n)?.[1] ?? 0);
/**
 * A stacked box's height, from the settings alone (sections.js): a section's height inside with its own top and bottom, and the
 * top box takes what the others leave of the cabinet's height over the toe kick.
 */
function boxHeight(s: Sizes, k: number): number {
  const kick = s.base === "toekick" ? s.toeKick : 0;
  const high = [s.sec1High, s.sec2High, s.sec3High, s.sec4High];
  if (k < s.sections) return high[k - 1] + 2 * s.thickness;
  return s.height - kick - high.slice(0, s.sections - 1).reduce((z, h) => z + h + 2 * s.thickness, 0);
}

/** The back's groove clearance in all: cabinet.js backClearance (its name here has no `backGrooveFit`). */
function backClearance(s: Sizes): number {
  return s.wideGroove && s.back && s.backMount === "groove" ? Math.max(s.fit, s.bit + WIDE_OVER_BIT - s.backThickness) : s.fit;
}

/**
 * The gap between a nailer's face and the wood of the side in front of it, from cabinet.js (the
 * dado's front end: the face less half the fit, and half the bit more when nailerExtends, which needs
 * a back in a groove) and, with a back groove that the dado reaches, the groove's front wall
 * (cabinet.js backY[0]; check 10 of cabinet-assembly-verify.test.ts calls it "the front-most cut here").
 * Null when the groove covers only part of the tongue: measured only.
 */
function nailerFront(s: Sizes): Num | null {
  const t = s.thickness;
  const grooved = !!s.back && s.backMount === "groove";
  const inset = s.nailers !== "none" ? Math.max(s.backInset, t + s.fit) : s.backInset;
  const groove0 = s.depth - inset - s.backThickness - s.fit / 2;
  const extended = grooved && s.depth - t - s.fit / 2 - s.bit / 2 >= groove0 - 1e-9;
  const dado = s.depth - t - s.fit / 2 - (extended ? s.bit / 2 : 0);
  const face = s.depth - t;
  if (!grooved) return { value: face - dado, source: "the cabinet's Fit, half of it: the nailer's dado starts that far in front of its face (no back groove)" };
  const c = backClearance(s);
  const reachesGroove = dado <= s.depth - inset + c / 2 + NEAR;
  if (!reachesGroove) return { value: face - dado, source: `the cabinet's Fit${extended ? " and half the bit" : ""}: the nailer's dado starts that far in front of its face` };
  if (s.backGrooveDepth < s.dadoDepth - RELIEF - NEAR) return null;
  return { value: face - (s.depth - inset - s.backThickness - c / 2), source: "the back's groove, which the nailer's dado runs into: its front wall is that far in front of the nailer's face" };
}

/** What a joint's measured numbers should be, by the tables of the plan's step 5. `pieces` are the cabinet's. */
export function expectedFor(j: Joint, pieces: Piece[], s: Sizes): JointExpected {
  const [socket, tongue] = [j.socket, j.tongue];
  // What each is, whatever box of a stack it is in: the pieces themselves are found by their own names.
  const [sk, tg] = [bare(socket), bare(tongue)];
  const piece = (n: string) => pieces.find((p) => p.name === n);
  const fit: Num = { value: s.fit / 2, source: FIT_HALF };
  if (/^(Drawer|Tray) \d+ bottom$/.test(tongue)) {
    // cabinet.js gd: half the side's thickness or 1/4 in, the less; a starting value.
    const gd = Math.min(s.drawerThickness / 2, 0.25 * IN);
    // Across, between the box's sides (measured: Blum's inside width), the bottom is rounded down with Shop sizes, half off each
    // side's groove; front to back it is cut short at its rear end, under the back, so the sub-front's groove keeps its gap.
    const across = /(left|right)$/.test(socket);
    const n = tongue.replace(/ bottom$/, "");
    const l = piece(`${n} left`), r = piece(`${n} right`);
    const inside = l && r ? pieceBounds(r).lo[0] - pieceBounds(l).hi[0] : 0;
    const floorGap = across && l && r ? withShop(PANEL_GAP, PANEL_GAP_WORDS, s, inside + 2 * (gd - PANEL_GAP)) : { value: PANEL_GAP, source: PANEL_GAP_WORDS };
    return { kind: "bottom-groove", cheekAxis: 2, cheeks: [fit, fit], floorGap, depth: { value: gd, source: "the planner's own starting value: half the drawer side's thickness or 1/4 in, whichever is less; no maker's or standard's figure was found" }, ends: [] };
  }
  if (tg === "Back" && s.back && s.backMount === "groove") {
    const c = backClearance(s) / 2;
    const wide = c > s.fit / 2 + NEAR;
    const cheek: Num = { value: c, source: wide ? "the wide back groove: the bit's width plus 1/64 in (the planner's own starting value) less the back's stock, half on each side" : FIT_HALF };
    // With the back's inset at 0 the groove runs out of the rear edge: a rabbet (cabinet.js, "At inset 0
    // the groove runs out of the rear edge: a rabbet"). The back's face is then level with the part's
    // rear edge and there is no wood behind it: no cheek there. The same test serves a front edge.
    const t = piece(tongue);
    const k = piece(socket);
    const front = !!t && !!k && pieceBounds(t).lo[1] <= pieceBounds(k).lo[1] + NEAR ? null : cheek;
    const behind = !!t && !!k && pieceBounds(t).hi[1] >= pieceBounds(k).hi[1] - NEAR ? null : cheek;
    // Across (in a side) the back is the inside width and two grooves less the gaps; up (in the top, the bottom or a stretcher) the
    // box's height between the top's and the bottom's grooves (cabinet.js zb0, zb1) less the gaps. Shop sizes rounds each down.
    const kick = s.base === "toekick" ? s.toeKick : 0;
    // A stacked box's back is its own box's height between its own top's and bottom's grooves.
    const outer = boxOf(tongue) ? boxHeight(s, boxOf(tongue)) : s.height - kick;
    const raw = isSide(sk) ? innerWidth(s) + 2 * (s.backGrooveDepth - PANEL_GAP) : outer - 2 * s.thickness + 2 * s.backGrooveDepth - 2 * PANEL_GAP;
    return { kind: "back-groove", cheekAxis: 1, cheeks: [front, behind], floorGap: withShop(PANEL_GAP, PANEL_GAP_WORDS, s, raw), depth: { value: s.backGrooveDepth, source: "the cabinet's Back groove depth" }, ends: [] };
  }
  if (!s.dados || !isSide(sk)) return none(j.entry === null ? "unrecognised" : "other");
  // Every rail, nailer, divider and slotted shelf is the inside width and two tongues long: Shop sizes rounds it down, half off each tongue.
  const floorGap: Num = withShop(RELIEF, RELIEF_WORDS, s, innerWidth(s) + 2 * (s.dadoDepth - RELIEF));
  const depth: Num = { value: s.dadoDepth, source: "the cabinet's Dado depth" };
  if (/^(Top|Bottom) nailer$/.test(tg)) {
    // cabinet.js: the nailer's dado is cut a half fit taller each way (z), so each end is a half fit.
    // But the Bottom nailer stands on the Bottom (cabinet.js: its z0 is `kick + t`, the Bottom's top face),
    // so below it its dado runs into the Bottom's dado: the wood there is the Bottom's dado's lower side,
    // the stock's thickness and half the fit away. The Top nailer hangs under the Top the same way; any
    // wood found above it is measured only (the starting cabinets' tops are level with the sides: none is found).
    const merged: Num = { value: s.thickness + s.fit / 2, source: "the Bottom's dado, which the nailer's dado runs into: its lower side is the stock's thickness and half the Fit below the nailer" };
    const end = (e: Facing): Num | null => {
      if (e.axis !== 2) return null;
      const below = e.low === socket;
      if (tg === "Bottom nailer") return below ? merged : fit;
      return below ? fit : null;
    };
    const ends = j.ends.map(end);
    return { kind: "nailer-dado", cheekAxis: 1, cheeks: [nailerFront(s), null], floorGap, depth, ends };
  }
  const slotted = s.shelfType === "fixed" || s.shelfType === "slots";
  // A divider's dado is cut by the same line as a rail's (cabinet.js, `dividers.forEach(... rails.push`).
  if (!/^(Bottom|Top|Front stretcher|Rear stretcher|Divider \d+)$/.test(tg) && !(slotted && /^Shelf \d+$/.test(tongue))) return none(j.entry === null ? "unrecognised" : "other");
  // With a stopped dado, a rail that reaches the carcass front is notched: the bit plus 1/32 in past the
  // dado's stop (cabinet.js notchLen, and check 5 of cabinet-assembly-verify.test.ts).
  const t = piece(tongue);
  const k = piece(socket);
  const front = !!t && !!k && pieceBounds(t).lo[1] <= pieceBounds(k).lo[1] + NEAR;
  const notch = (e: Facing): Num | null => (s.dadoEnd === "stopped" && front && e.axis === 1 && e.low === socket ? { value: s.bit + PANEL_GAP, source: "the bit's width plus 1/32 in: the planner's own rule, so a slightly larger bit still clears the dado's round end" } : null);
  // A rail whose face is level with the side's end (the stretchers, a top flush with the sides) sits in a
  // dado open on that side: no cheek there. Any other rail has the side's wood below it and above it.
  const below = !!t && !!k && pieceBounds(t).lo[2] <= pieceBounds(k).lo[2] + NEAR ? null : fit;
  const above = !!t && !!k && pieceBounds(t).hi[2] >= pieceBounds(k).hi[2] - NEAR ? null : fit;
  return { kind: "rail-dado", cheekAxis: 2, cheeks: [below, above], floorGap, depth, ends: j.ends.map(notch) };
}

const isFront = (n: string) => /^(Left |Right )?door$/i.test(n) || /^Door \d+$/.test(n) || /^Drawer \d+ front$/.test(n);

/** What the gap between two pieces that are not a joint should be, on each axis (x, y, z). */
export function expectedGapFor(a: Piece, b: Piece, s: Sizes): GapExpected {
  const [p, q] = [bare(a.name), bare(b.name)];
  const x = (n: Num | null): GapExpected["gap"] => [n, null, null];
  if (s.front === "overlay" && isFront(p) && isFront(q)) {
    // With Shop sizes each front loses up to half a step at each edge, so two neighbours' gap is the Gap to the Gap and a step.
    const step = stepOf(s);
    const reveal: Num = step > 0 ? { value: s.gap, upTo: s.gap + step, source: "the cabinet's Gap, and with Shop sizes up to a step more (each front rounded down to the step)" } : { value: s.gap, source: "the cabinet's Gap" };
    return { kind: "reveal", gap: [reveal, null, reveal] };
  }
  // In a stack a shelf or a drawer stands beside the side of its own box alone: the other boxes' sides are over it or under it.
  if (boxOf(a.name) || boxOf(b.name)) {
    const [A, B] = [pieceBounds(a), pieceBounds(b)];
    if (!(Math.min(A.hi[2], B.hi[2]) - Math.max(A.lo[2], B.lo[2]) > NEAR)) return { kind: "gap", gap: [null, null, null] };
  }
  const pair = (re: RegExp, side: string) => (re.test(p) && q === side) || (re.test(q) && p === side);
  if (s.shelfType === "adjustable" && (pair(/^Shelf \d+$/, "Left side") || pair(/^Shelf \d+$/, "Right side"))) {
    return { kind: "shelf-side", gap: x(withShop(PANEL_GAP, PANEL_GAP_WORDS, s, innerWidth(s) - 2 * PANEL_GAP)) };
  }
  if (pair(/^Drawer \d+ left$/, "Left side") || pair(/^Drawer \d+ right$/, "Right side")) {
    // Blum's page says "for TANDEM" and cabinet.js quotes no MOVENTO page: MOVENTO is measured only.
    if (s.slides !== "tandem") return { kind: "runner-space", gap: [null, null, null] };
    const value = BLUM_INSIDE_DEDUCT / 2 - s.drawerThickness;
    return { kind: "runner-space", gap: x({ value, source: "Blum's installation instructions for TANDEM runners: the drawer's inside width is the opening less 42 mm, so each side has 21 mm less the drawer side's thickness" }) };
  }
  return { kind: "gap", gap: [null, null, null] };
}
