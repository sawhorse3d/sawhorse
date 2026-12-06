// Checks a CNC sheet DXF after it is written. It reads only the DXF text and imports nothing from
// the writer (dxf.ts), so a fault in the writer cannot hide itself from this check. Every length
// is millimetres, as the file declares ($INSUNITS 4).
//
// A layer is classified by the part before "__", so a tool label such as
// PROFILE_THRU__MY_BIT_D6P35MM still counts as PROFILE_THRU. The kinds are: STOCK (the sheet and
// its trim line), LABELS (text, ignored), "0" (reference), PROFILE_THRU (part outlines),
// CUTOUT_THRU (openings inside a part), POCKET_ / FLIP_POCKET_ (pockets), NOTCH_THRU (a part's
// notches, pockets drawn against the part's outer rectangle, not its notched outline), SCORE_<depth>MM
// (finish on the saw: each part's outer rectangle, which must be a PROFILE_THRU part's), DRILL_ /
// FLIP_DRILL_ (circles). Any other layer (for example SHEET-01 in a whole-nesting file) is a cutting layer for
// the "open" check but is not a part outline.

import { checkNotches } from "./dxfVerifyNotch";

export interface DxfEntity {
  layer: string;
  kind: "poly" | "circle";
  closed: boolean;
  points: [number, number][];
  center?: [number, number];
  radius?: number;
}

export interface SheetCheckOptions {
  /** Sheet size in mm, as nested (length along x, width along y). */
  sheet: { length: number; width: number };
  /** The bit that cuts the outside profiles, mm. */
  profileBit: number;
  /** Wood to keep between two neighbouring parts' profile cuts, mm (default 1.5875 = 1/16 in). */
  minWeb?: number;
  /** How far a pocket may run past its own part's outline (the writer's pocketOvercut), mm. */
  overcut: number;
  /** Geometric tolerance, mm (default 0.01). */
  tol?: number;
}

export interface SheetProblem {
  code: "units" | "stock" | "open" | "outside" | "spacing" | "nested" | "orphan" | "overcut" | "intrudes" | "hole" | "score" | "notch";
  text: string;
}

type Pt = [number, number];
type Pair = [number, string];
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface RawEntity {
  type: string;
  pairs: Pair[];
}
type Role = "stock" | "labels" | "ref" | "profile" | "cutout" | "pocket" | "notch" | "score" | "drill" | "other";
type Shape = { poly: Pt[] } | { c: Pt; r: number };
interface Feature {
  kind: "pocket" | "cutout" | "drill";
  layer: string;
  shape: Shape;
  ref: Pt;
  box: Box;
}
interface Profile {
  layer: string;
  pts: Pt[];
  box: Box;
}

const DEFAULT_WEB = 1.5875;
const INTRUDE = 0.25;

// ---- reading the text ------------------------------------------------------------------------

/** The file as (group code, value) pairs. A line that is not a group code re-syncs by one line. */
function readPairs(text: string): Pair[] {
  const lines = text.split(/\r?\n/);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    if (!/^-?\d+$/.test(code)) {
      i -= 1;
      continue;
    }
    out.push([Number(code), lines[i + 1].trim()]);
  }
  return out;
}

/** The HEADER pairs, and each ENTITIES entity with its pairs, in file order. */
function scan(text: string): { header: Pair[]; raws: RawEntity[] } {
  const pairs = readPairs(text);
  const header: Pair[] = [];
  const raws: RawEntity[] = [];
  let section = "";
  for (let i = 0; i < pairs.length; i++) {
    const [code, value] = pairs[i];
    if (code === 0 && value === "SECTION" && pairs[i + 1]?.[0] === 2) {
      section = pairs[i + 1][1];
      i++;
      continue;
    }
    if (code === 0 && value === "ENDSEC") {
      section = "";
      continue;
    }
    if (section === "HEADER") header.push(pairs[i]);
    else if (section === "ENTITIES") {
      if (code === 0) raws.push({ type: value, pairs: [] });
      else raws[raws.length - 1]?.pairs.push(pairs[i]);
    }
  }
  return { header, raws };
}

const first = (pairs: Pair[], code: number): string | undefined => pairs.find(([c]) => c === code)?.[1];
const int = (pairs: Pair[], code: number): number => Number.parseInt(first(pairs, code) ?? "0", 10) || 0;
const num = (pairs: Pair[], code: number): number => (first(pairs, code) === undefined ? NaN : Number(first(pairs, code)));

/** Every x (group 10) with the y (group 20) that follows it. */
function vertices(pairs: Pair[]): Pt[] {
  const pts: Pt[] = [];
  for (const [c, v] of pairs) {
    if (c === 10) pts.push([Number(v), 0]);
    else if (c === 20 && pts.length) pts[pts.length - 1][1] = Number(v);
  }
  return pts;
}

/** The entities of the ENTITIES section that this check reads: LWPOLYLINE, POLYLINE with its
 * VERTEX entities (R12), and CIRCLE. Everything else (TEXT and the rest) is skipped. */
function entitiesOf(raws: RawEntity[]): DxfEntity[] {
  const out: DxfEntity[] = [];
  for (let i = 0; i < raws.length; i++) {
    const r = raws[i];
    const layer = first(r.pairs, 8) ?? "0";
    if (r.type === "LWPOLYLINE") {
      out.push({ layer, kind: "poly", closed: (int(r.pairs, 70) & 1) === 1, points: vertices(r.pairs) });
    } else if (r.type === "POLYLINE") {
      const points: Pt[] = [];
      while (raws[i + 1]?.type === "VERTEX") {
        i++;
        const p = vertices(raws[i].pairs)[0];
        if (p) points.push(p);
      }
      if (raws[i + 1]?.type === "SEQEND") i++;
      out.push({ layer, kind: "poly", closed: (int(r.pairs, 70) & 1) === 1, points });
    } else if (r.type === "CIRCLE") {
      const center = vertices(r.pairs)[0] ?? ([NaN, NaN] as Pt);
      out.push({ layer, kind: "circle", closed: true, points: [], center, radius: num(r.pairs, 40) });
    }
  }
  return out;
}

/** The entities of a DXF file that this check reads, in file order. */
export function parseDxfEntities(text: string): DxfEntity[] {
  return entitiesOf(scan(text).raws);
}

// ---- layers ----------------------------------------------------------------------------------

function roleOf(layer: string): Role {
  const base = layer.split("__")[0];
  if (base === "STOCK") return "stock";
  if (base === "LABELS") return "labels";
  if (base === "0") return "ref";
  if (base === "PROFILE_THRU") return "profile";
  if (base === "CUTOUT_THRU") return "cutout";
  if (base === "NOTCH_THRU") return "notch";
  if (base.startsWith("SCORE_")) return "score";
  if (base.startsWith("POCKET_") || base.startsWith("FLIP_POCKET_")) return "pocket";
  if (base.startsWith("DRILL_") || base.startsWith("FLIP_DRILL_")) return "drill";
  return "other";
}

// ---- geometry --------------------------------------------------------------------------------

function bbox(p: Pt[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of p) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}

/** Distance between two boxes (0 when they overlap): a lower bound on any distance between their contents. */
function boxGap(a: Box, b: Box): number {
  return Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
}

function inBox(p: Pt, b: Box): boolean {
  return p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1;
}

function area(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i];
    const [x1, y1] = p[(i + 1) % p.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

/** The area centre of a polygon (its vertex mean when it has no area). */
function centroid(p: Pt[]): Pt {
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i];
    const [x1, y1] = p[(i + 1) % p.length];
    const cr = x0 * y1 - x1 * y0;
    a2 += cr;
    cx += (x0 + x1) * cr;
    cy += (y0 + y1) * cr;
  }
  if (Math.abs(a2) < 1e-12) {
    const b = bbox(p);
    return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  }
  return [cx / (3 * a2), cy / (3 * a2)];
}

/** Even-odd ray casting: whether p is inside the polygon. */
function inside(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Distance from p to the segment ab. */
function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
  t = Math.min(1, Math.max(0, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function orient(o: Pt, a: Pt, b: Pt): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

/** p, known to be collinear with ab, lies within it. */
function onSeg(p: Pt, a: Pt, b: Pt): boolean {
  return p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);
}

/** Segments ab and cd meet, at a crossing or by touching. */
function segsMeet(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = orient(c, d, a);
  const d2 = orient(c, d, b);
  const d3 = orient(a, b, c);
  const d4 = orient(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  return (d1 === 0 && onSeg(a, c, d)) || (d2 === 0 && onSeg(b, c, d)) || (d3 === 0 && onSeg(c, a, b)) || (d4 === 0 && onSeg(d, a, b));
}

/** Segments ab and cd cross at a point inside both (no touching). */
function segsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  return orient(c, d, a) * orient(c, d, b) < 0 && orient(a, b, c) * orient(a, b, d) < 0;
}

function edgesCross(A: Pt[], B: Pt[], meet: boolean): boolean {
  for (let i = 0; i < A.length; i++) {
    for (let j = 0; j < B.length; j++) {
      const a0 = A[i];
      const a1 = A[(i + 1) % A.length];
      const b0 = B[j];
      const b1 = B[(j + 1) % B.length];
      if (meet ? segsMeet(a0, a1, b0, b1) : segsCross(a0, a1, b0, b1)) return true;
    }
  }
  return false;
}

/** Shortest distance from p to the boundary of the polygon. */
function boundaryDist(p: Pt, poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) best = Math.min(best, segDist(p, poly[i], poly[(i + 1) % poly.length]));
  return best;
}

/**
 * Shortest distance from p to the boundary of the polygon, measured square-wise (the larger of the
 * x and y gaps), not as the crow flies. An overcut moves a pocket's corner out by the overcut in x
 * and in y, so a pocket that ends at a part's corner reaches the overcut times the square root of
 * two from it as the crow flies: still inside the square the overcut allows, and clear of the next
 * part's own overcut, since the gap is wider than twice the overcut along each axis.
 */
function boundaryDistSquare(p: Pt, poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const f = (t: number) => Math.max(Math.abs(p[0] - a[0] - t * (b[0] - a[0])), Math.abs(p[1] - a[1] - t * (b[1] - a[1])));
    // Convex in t: narrow the interval from both ends.
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 60; k++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      if (f(m1) < f(m2)) hi = m2;
      else lo = m1;
    }
    best = Math.min(best, f((lo + hi) / 2));
  }
  return best;
}

/** Exact distance between two closed polygons (their regions): 0 if they meet or one holds the other. */
function polyDist(A: Pt[], B: Pt[]): number {
  if (edgesCross(A, B, true)) return 0;
  if (inside(A[0], B) || inside(B[0], A)) return 0;
  let best = Infinity;
  for (let i = 0; i < A.length; i++) {
    const a0 = A[i];
    const a1 = A[(i + 1) % A.length];
    for (let j = 0; j < B.length; j++) {
      const b0 = B[j];
      const b1 = B[(j + 1) % B.length];
      best = Math.min(best, segDist(a0, b0, b1), segDist(a1, b0, b1), segDist(b0, a0, a1), segDist(b1, a0, a1));
    }
  }
  return best;
}

/** Distance from a disc (filled circle) to a closed polygon's region: 0 if they meet. */
function discDist(c: Pt, r: number, poly: Pt[]): number {
  if (inside(c, poly)) return 0;
  return Math.max(0, boundaryDist(c, poly) - r);
}

// ---- the check -------------------------------------------------------------------------------

/** A value in mm to two places, as text. */
const f2 = (x: number): string => {
  const r = Math.round(x * 100) / 100;
  return r.toFixed(2);
};
const mm = (x: number): string => `${f2(x)} mm`;

/** Every edge runs along x or along y (within tol). */
function rectilinear(p: Pt[], tol: number): boolean {
  return p.every((a, i) => {
    const b = p[(i + 1) % p.length];
    return Math.abs(a[0] - b[0]) <= tol || Math.abs(a[1] - b[1]) <= tol;
  });
}

/** Whether the closed outline is a rectangle with sides along the axes (within tol). */
function isAxisRect(p: Pt[], tol: number): boolean {
  const q: Pt[] = [];
  for (const pt of p) {
    const last = q[q.length - 1];
    if (!last || Math.abs(last[0] - pt[0]) > tol || Math.abs(last[1] - pt[1]) > tol) q.push(pt);
  }
  while (q.length > 1 && Math.abs(q[0][0] - q[q.length - 1][0]) <= tol && Math.abs(q[0][1] - q[q.length - 1][1]) <= tol) q.pop();
  if (q.length !== 4) return false;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    if (Math.abs(a[0] - b[0]) > tol && Math.abs(a[1] - b[1]) > tol) return false;
  }
  const b = bbox(q);
  return q.every(
    ([x, y]) =>
      (Math.abs(x - b.x0) <= tol || Math.abs(x - b.x1) <= tol) && (Math.abs(y - b.y0) <= tol || Math.abs(y - b.y1) <= tol),
  );
}

/** Checks the DXF text of one CNC sheet (`piece` in the writer: one sheet, PROFILE_THRU outlines)
 * against the sheet it was nested for. Returns every problem found; [] means the file is fine. */
export function checkSheetDxf(text: string, o: SheetCheckOptions): SheetProblem[] {
  const tol = o.tol ?? 0.01;
  const web = o.minWeb ?? DEFAULT_WEB;
  const bit = o.profileBit;
  const out: SheetProblem[] = [];
  const add = (code: SheetProblem["code"], msg: string) => out.push({ code, text: msg });
  const { header, raws } = scan(text);
  const ents = entitiesOf(raws);
  const L = o.sheet.length;
  const W = o.sheet.width;

  // 1. Units.
  const iu = header.findIndex(([c, v]) => c === 9 && v === "$INSUNITS");
  const unitsVal = iu >= 0 && header[iu + 1]?.[0] === 70 ? header[iu + 1][1] : undefined;
  if (unitsVal !== "4") {
    add(
      "units",
      unitsVal === undefined
        ? "The DXF does not declare its units ($INSUNITS is missing); it must declare millimetres (4)."
        : `The DXF is not in millimetres: $INSUNITS is ${unitsVal}, and it must be 4 (mm).`,
    );
  }

  // 2. Stock: the sheet outline, and the trim line when STOCK holds a second rectangle.
  let trim: Box = { x0: 0, y0: 0, x1: L, y1: W };
  const stockLoops = ents
    .filter((e) => e.kind === "poly" && roleOf(e.layer) === "stock" && e.closed && e.points.length >= 3)
    .sort((a, b) => area(b.points) - area(a.points));
  if (stockLoops.length === 0) {
    add("stock", "The STOCK layer has no closed outline, so the sheet's size cannot be checked.");
  } else {
    const outer = stockLoops[0].points;
    const ob = bbox(outer);
    const exact =
      isAxisRect(outer, tol) &&
      Math.abs(ob.x0) <= tol &&
      Math.abs(ob.y0) <= tol &&
      Math.abs(ob.x1 - L) <= tol &&
      Math.abs(ob.y1 - W) <= tol;
    if (!exact) {
      add(
        "stock",
        `The sheet outline on layer STOCK runs from (${f2(ob.x0)}, ${f2(ob.y0)}) to (${f2(ob.x1)}, ${f2(ob.y1)}) mm; it should be a rectangle from (0, 0) to (${f2(L)}, ${f2(W)}) mm.`,
      );
    }
    if (stockLoops.length > 1) {
      const ib = bbox(stockLoops[1].points);
      const inner =
        isAxisRect(stockLoops[1].points, tol) && ib.x0 >= -tol && ib.y0 >= -tol && ib.x1 <= L + tol && ib.y1 <= W + tol;
      if (!inner) {
        add(
          "stock",
          `The trim line on layer STOCK, from (${f2(ib.x0)}, ${f2(ib.y0)}) to (${f2(ib.x1)}, ${f2(ib.y1)}) mm, is not a rectangle inside the ${f2(L)} x ${f2(W)} mm sheet.`,
        );
      } else {
        trim = ib;
      }
    }
  }

  // 3. Open: every polyline on a cutting layer is closed and has at least three vertices.
  for (const e of ents) {
    if (e.kind !== "poly") continue;
    const r = roleOf(e.layer);
    if (r === "stock" || r === "labels" || r === "ref") continue;
    if (!e.closed) {
      add("open", `An outline on layer ${e.layer} is not closed, so the CAM program cannot tell its inside from its outside.`);
    } else if (e.points.length < 3) {
      add("open", `An outline on layer ${e.layer} has only ${e.points.length} vertices; a closed outline needs at least 3.`);
    }
  }

  // The part outlines: closed PROFILE_THRU polylines, in file order.
  const profs: Profile[] = ents
    .filter((e) => e.kind === "poly" && roleOf(e.layer) === "profile" && e.closed && e.points.length >= 3)
    .map((e) => ({ layer: e.layer, pts: e.points, box: bbox(e.points) }));

  // 4. Outside: every part outline lies inside the trim rectangle.
  profs.forEach((p, i) => {
    const over = Math.max(trim.x0 - p.box.x0, trim.y0 - p.box.y0, p.box.x1 - trim.x1, p.box.y1 - trim.y1);
    if (over > tol) {
      add(
        "outside",
        `Part outline ${i + 1} (layer ${p.layer}) reaches ${mm(over)} past the trim line of the sheet, which runs from (${f2(trim.x0)}, ${f2(trim.y0)}) to (${f2(trim.x1)}, ${f2(trim.y1)}) mm, so its profile cut would run off the stock.`,
      );
    }
  });

  // The score lines (finish on the saw): closed outlines on SCORE_ layers.
  const scores: Profile[] = ents
    .filter((e) => e.kind === "poly" && roleOf(e.layer) === "score" && e.closed && e.points.length >= 3)
    .map((e) => ({ layer: e.layer, pts: e.points, box: bbox(e.points) }));

  // 5. Spacing: two neighbouring outlines must leave bit + web between them, scores too.
  const need = bit + web;
  for (const set of [profs, scores]) {
    for (let i = 0; i < set.length; i++) {
      for (let j = i + 1; j < set.length; j++) {
        const A = set[i];
        const B = set[j];
        if (boxGap(A.box, B.box) >= need - tol) continue;
        const d = polyDist(A.pts, B.pts);
        if (d < need - tol) {
          add(
            "spacing",
            `Part outlines ${i + 1} (layer ${A.layer}) and ${j + 1} (layer ${B.layer}) are ${mm(d)} apart at their nearest point, but they need ${mm(need)} (the ${mm(bit)} outline bit plus ${mm(web)} of wood between cuts). An outside profile cut on one runs into the other whenever the gap is under the ${mm(bit)} bit.`,
          );
        }
      }
    }
  }

  // 5b. Score: each is a part's outer rectangle (a PROFILE_THRU outline's bounding box), and with
  // scores in the file, a part whose outline is a rectangle has one.
  const onBox = (a: Box, b: Box) => Math.abs(a.x0 - b.x0) <= tol && Math.abs(a.y0 - b.y0) <= tol && Math.abs(a.x1 - b.x1) <= tol && Math.abs(a.y1 - b.y1) <= tol;
  scores.forEach((sc, i) => {
    if (!isAxisRect(sc.pts, tol) || !profs.some((p) => onBox(p.box, sc.box))) {
      add("score", `Score line ${i + 1} (layer ${sc.layer}) is not the outer rectangle of any part outline, so the saw would be set to the wrong line.`);
    }
  });
  if (scores.length) {
    profs.forEach((p, i) => {
      if (rectilinear(p.pts, tol) && !scores.some((sc) => onBox(p.box, sc.box))) add("score", `Part outline ${i + 1} (layer ${p.layer}) has no score line, so nothing marks its edge for the saw.`);
    });
  }

  // 6. Nested: no part outline lies inside another.
  for (let i = 0; i < profs.length; i++) {
    for (let j = 0; j < profs.length; j++) {
      if (i === j) continue;
      if (profs[i].pts.every((p) => inside(p, profs[j].pts))) {
        add("nested", `Part outline ${i + 1} (layer ${profs[i].layer}) lies inside part outline ${j + 1} (layer ${profs[j].layer}); one part cannot sit inside another.`);
      }
    }
  }

  // The features: pockets, openings and drill holes, each with its center for the host test.
  const feats: Feature[] = [];
  for (const e of ents) {
    const r = roleOf(e.layer);
    if (e.kind === "poly") {
      if (r !== "pocket" && r !== "cutout") continue;
      if (!e.closed || e.points.length < 3) continue; // reported under "open"
      feats.push({ kind: r, layer: e.layer, shape: { poly: e.points }, ref: centroid(e.points), box: bbox(e.points) });
    } else {
      if (r !== "drill" && r !== "cutout") continue;
      const c = e.center;
      const rad = e.radius ?? NaN;
      if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || !Number.isFinite(rad)) continue;
      feats.push({
        kind: r === "drill" ? "drill" : "cutout",
        layer: e.layer,
        shape: { c, r: rad },
        ref: c,
        box: { x0: c[0] - rad, y0: c[1] - rad, x1: c[0] + rad, y1: c[1] + rad },
      });
    }
  }

  // The notches (finish on the saw): hosted by the part's rectangle, held to the overcut, never in
  // a part's wood, and every notch of a part is there with its overcut.
  const notches = ents.filter((e) => e.kind === "poly" && roleOf(e.layer) === "notch" && e.closed && e.points.length >= 3).map((e) => e.points);
  for (const p of checkNotches(notches, profs, o.overcut, tol, scores.length > 0 || notches.length > 0)) add(p.code, p.text);

  const what = (f: Feature) => (f.kind === "pocket" ? "Pocket" : f.kind === "cutout" ? "Opening" : "Drill hole");
  for (const f of feats) {
    const label = `${what(f)} on layer ${f.layer} (at ${f2(f.ref[0])}, ${f2(f.ref[1])} mm)`;

    // 7. Orphan: the host is the part outline containing the feature's centroid or centre.
    let host = -1;
    let hostArea = Infinity;
    profs.forEach((p, k) => {
      if (!inBox(f.ref, p.box) || !inside(f.ref, p.pts)) return;
      const a = area(p.pts);
      if (a < hostArea) {
        host = k;
        hostArea = a;
      }
    });
    if (host < 0) {
      add("orphan", `${label} is not inside any part outline, so there is no part for it to be cut in.`);
    } else {
      const H = profs[host];
      const hostName = `part outline ${host + 1} (layer ${H.layer})`;
      if ("poly" in f.shape) {
        const pts = f.shape.poly;
        // 8. Overcut: a pocket may run past its part's edge by the overcut, no further.
        // Openings must lie wholly inside their part.
        let worst = 0;
        for (const v of pts) if (!inside(v, H.pts)) worst = Math.max(worst, f.kind === "pocket" ? boundaryDistSquare(v, H.pts) : boundaryDist(v, H.pts));
        if (f.kind === "pocket") {
          if (worst > o.overcut + tol) {
            add(
              "overcut",
              `${label} runs ${mm(worst)} past the edge of ${hostName}; the overcut allows ${mm(o.overcut)}, and further than that the bit would cut into the next part's space.`,
            );
          }
        } else if (f.kind === "cutout") {
          if (worst > tol || edgesCross(pts, H.pts, false)) {
            add(
              "hole",
              `${label} ${worst > tol ? `reaches ${mm(worst)} outside` : "crosses the edge of"} ${hostName}; an opening must lie wholly inside its part.`,
            );
          }
        }
      } else {
        const { c, r } = f.shape;
        // Drill holes and round openings alike must lie wholly inside their part.
        {
          const inC = inside(c, H.pts);
          const dC = boundaryDist(c, H.pts);
          if (!inC || dC < r - tol) {
            add(
              "hole",
              `${label}, of radius ${mm(r)}, is not wholly inside ${hostName}: ${inC ? `its edge reaches ${mm(r - dC)} past the part's edge` : "its centre is outside the part"}.`,
            );
          }
        }
      }
    }

    // 9. Intrudes: no feature comes within 0.25 mm of another part's outline.
    profs.forEach((p, k) => {
      if (k === host || boxGap(f.box, p.box) >= INTRUDE) return;
      const d = "poly" in f.shape ? polyDist(f.shape.poly, p.pts) : discDist(f.shape.c, f.shape.r, p.pts);
      if (d < INTRUDE) {
        add(
          "intrudes",
          `${label} comes within ${mm(d)} of part outline ${k + 1} (layer ${p.layer}), which is not its own part; the cut would run into that part. Keep such cuts at least ${mm(INTRUDE)} from every other outline.`,
        );
      }
    });
  }

  return out;
}
