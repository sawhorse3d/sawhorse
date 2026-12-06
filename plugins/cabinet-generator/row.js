// @ts-check
// Rows of cabinets, and the base frame a row stands on. Pure (no app calls), so it is tested
// on its own; main.js reads the model and makes the changes.
//
// A cabinet's own axes: x across (0 at its left side, seen from the front), y front to back
// (0 at the carcass front, the doors in front of it), z up (0 at its bottom). Its `world`
// frame maps those into the model. A row is cabinets standing side by side: turned the same
// way, each against the last one's right side, backs in line (on the wall), on one floor.
import { MATERIALS } from "./cabinet.js";
import { partMesh } from "./mesh.js";
import { heightKind } from "./project.js";

const IN = 0.0254;
const MM = 0.001;
/** Closer than this, two cabinets touch and their backs are in line. */
export const TOUCH = 0.5 * MM;
/** A sleeper's tongue is this much shorter than its dado, so the shoulders close (as the cabinet's rails).
 * A starting value: no maker's or standard's figure was found (audit 2026-12-05). */
const TONGUE_SHORT = 0.5 * MM;

/** @typedef {[number, number, number]} V3 */
/** @typedef {{ linear: number[][], translation: V3 }} Frame */
/** What stands beside a cabinet's side in its row, from its side outward: a finished end panel,
 * a filler, or an appliance opening (space where no cabinet goes), each its width along the row
 * (trim.js trimEnds). `open` names an opening's appliance preset.
 * @typedef {{ kind: "panel" | "filler" | "opening", width: number, label: string, open?: string }} Piece */
/** A cabinet as a row sees it: its box and where it stands, and what stands beside its sides
 * (none when nothing does: the row is then its boxes side by side, as before row features).
 * @typedef {{ id: number, name: string, width: number, depth: number, height: number, world: Frame, ends?: { left: Piece[], right: Piece[] } }} Cab */
/** Where a new cabinet goes against another.
 * @typedef {"right" | "left" | "cornerRight" | "cornerLeft"} Place */

/** @type {Frame} */
export const IDENTITY = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };

/** a after b. @param {Frame} a @param {Frame} b @returns {Frame} */
export function compose(a, b) {
  return {
    linear: a.linear.map((row) => [0, 1, 2].map((c) => row[0] * b.linear[0][c] + row[1] * b.linear[1][c] + row[2] * b.linear[2][c])),
    translation: /** @type {V3} */ ([0, 1, 2].map((r) => a.linear[r][0] * b.translation[0] + a.linear[r][1] * b.translation[1] + a.linear[r][2] * b.translation[2] + a.translation[r])),
  };
}

/** @param {Frame} m @param {V3} p @returns {V3} */
export const apply = (m, p) => /** @type {V3} */ ([0, 1, 2].map((r) => m.linear[r][0] * p[0] + m.linear[r][1] * p[1] + m.linear[r][2] * p[2] + m.translation[r]));

/** @param {Frame} m @param {V3} v @returns {V3} */
export const applyVector = (m, v) => /** @type {V3} */ ([0, 1, 2].map((r) => m.linear[r][0] * v[0] + m.linear[r][1] * v[1] + m.linear[r][2] * v[2]));

/** @param {V3} t @returns {Frame} */
export const translation = (t) => ({ linear: IDENTITY.linear, translation: t });

/** @param {Frame} m @returns {Frame} */
export function invert(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m.linear;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!(Math.abs(det) > 1e-12)) throw new Error("A cabinet's transform cannot be inverted.");
  const L = [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
  const t = m.translation;
  return { linear: L, translation: /** @type {V3} */ ([0, 1, 2].map((r) => -(L[r][0] * t[0] + L[r][1] * t[1] + L[r][2] * t[2]))) };
}

/** Turned a quarter right, seen from above (x to -y): a cabinet around a corner at a row's right end. */
export const TURN_RIGHT = [[0, 1, 0], [-1, 0, 0], [0, 0, 1]];
/** Turned a quarter left (x to +y): around a corner at a row's left end. */
export const TURN_LEFT = [[0, -1, 0], [1, 0, 0], [0, 0, 1]];

/** b in a's own axes. @param {Cab} a @param {Cab} b */
const relative = (a, b) => compose(invert(a.world), b.world);

/** Turned the same way (within a hair: a rotation typed or snapped). @param {Frame} r */
export const unturned = (r) => [0, 1, 2].every((i) => [0, 1, 2].every((j) => Math.abs(r.linear[i][j] - (i === j ? 1 : 0)) < 1e-6));

/** Whether a frame only turns and moves (no scale, no mirror): a cabinet scaled or mirrored by
 * hand cannot be rebuilt from its settings. @param {Frame} m */
export function rigid(m) {
  const L = m.linear;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const dot = L[0][i] * L[0][j] + L[1][i] * L[1][j] + L[2][i] * L[2][j];
      if (!(Math.abs(dot - (i === j ? 1 : 0)) < 1e-6)) return false;
    }
  const det = L[0][0] * (L[1][1] * L[2][2] - L[1][2] * L[2][1]) - L[0][1] * (L[1][0] * L[2][2] - L[1][2] * L[2][0]) + L[0][2] * (L[1][0] * L[2][1] - L[1][1] * L[2][0]);
  return det > 0;
}

/** The run label the room plugin writes in front of a cabinet's name ("A1 · Pantry 29": run A, first cabinet). The same pattern as LABEL in plugins/room-layout/room.js. */
export const RUN_LABEL = /^[A-Z]{1,2}\d{1,3} · /;
/** A cabinet's name without its run label. @param {string} name */
export const bareName = (name) => name.replace(RUN_LABEL, "");

/** The name after this one that is not in use: "Base 1" -> "Base 2" (or "Base 3" when there is a
 * Base 2); a name without a number at its end stays, unless it is in use ("Sink base" ->
 * "Sink base 2"). Run labels are left out: "A1 · Pantry 29" -> "Pantry 30". @param {string} name @param {Set<string>} [taken] */
export function nextName(name, taken = new Set()) {
  const up = (/** @type {string} */ t) => t.replace(/(\d+)$/, (d) => String(BigInt(d) + 1n));
  const base = bareName(name);
  const used = new Set([...taken].map(bareName));
  let n = up(base);
  if (n === base && used.has(n)) n = `${base} 2`;
  while (used.has(n)) n = up(n);
  return n;
}
/** This name without its run label, or the next one not in use (a cabinet of another run may have the same bare name).
 * @param {string} name @param {Set<string>} taken */
export function freeName(name, taken) {
  const base = bareName(name);
  return [...taken].some((t) => bareName(t) === base) ? nextName(name, taken) : base;
}

/** How far a cabinet's row reaches past its side: the end panel, filler and opening beside it.
 * @param {{ ends?: Cab["ends"] }} c @param {"left" | "right"} side */
export const reach = (c, side) => (c.ends ? c.ends[side].reduce((t, p) => t + p.width, 0) : 0);

/** b stands against a's right side (past what stands beside them: a filler, an end panel, an
 * opening): turned the same way, backs in line, on a's floor (or tops level, as wall cabinets).
 * @param {Cab} a @param {Cab} b */
export function touchesRight(a, b) {
  const r = relative(a, b);
  if (!unturned(r)) return false;
  const [x, y, z] = r.translation;
  return Math.abs(x - a.width - reach(a, "right") - reach(b, "left")) < TOUCH && Math.abs(y + b.depth - a.depth) < TOUCH && (Math.abs(z) < TOUCH || Math.abs(z + b.height - a.height) < TOUCH);
}

/** The row a cabinet is in, left to right (just itself when nothing touches it).
 * @template {Cab} C @param {C[]} cabs @param {number} id @returns {C[]} */
export function rowOf(cabs, id) {
  const start = cabs.find((c) => c.id === id);
  if (!start) return [];
  const row = [start];
  const seen = new Set([id]);
  for (let c = start; ; ) {
    const n = cabs.find((o) => !seen.has(o.id) && touchesRight(c, o));
    if (!n) break;
    row.push(n);
    seen.add(n.id);
    c = n;
  }
  for (let c = start; ; ) {
    const n = cabs.find((o) => !seen.has(o.id) && touchesRight(o, c));
    if (!n) break;
    row.unshift(n);
    seen.add(n.id);
    c = n;
  }
  return row;
}

/**
 * The cabinets of a row that a ladder base can run under: the cabinet `id` and its neighbours in the
 * row, left and right, as far as the first upper (a wall cabinet: it hangs on the wall and never gets
 * a base). Empty when `id` is itself an upper, or is not in the row. The order is the row's.
 * @template {{ id: number, sizes: { top: string, nailers: string, height: number } }} T
 * @param {T[]} row as rowOf gives it, left to right @param {number} id @returns {T[]}
 */
export function floorRow(row, id) {
  const at = row.findIndex((c) => c.id === id);
  if (at < 0 || heightKind(row[at].sizes) === "wall") return [];
  let from = at;
  while (from > 0 && heightKind(row[from - 1].sizes) !== "wall") from -= 1;
  let to = at;
  while (to < row.length - 1 && heightKind(row[to + 1].sizes) !== "wall") to += 1;
  return row.slice(from, to + 1);
}

/** The cabinets right of this one in its row, nearest first (they move when it grows).
 * @template {Cab} C @param {C[]} cabs @param {number} id @returns {C[]} */
export function rightOf(cabs, id) {
  const row = rowOf(cabs, id);
  return row.slice(row.findIndex((c) => c.id === id) + 1);
}

/**
 * Where a new cabinet (`size`) stands against `anchor`, as a world frame:
 * - right, left: against its side (past the fillers, end panels and openings beside both), backs in line, on its floor;
 * - cornerRight, cornerLeft: around an inside corner at that end, turned a quarter, its back
 *   on the next wall (in line with the anchor's end) and its side `filler` in front of the
 *   anchor's carcass, for the doors and pulls to clear (a filler strip covers the gap). The new
 *   cabinet's own piece on that side (its end panel or filler) is counted too.
 * @param {Cab} anchor @param {{ width: number, depth: number, ends?: Cab["ends"] }} size @param {Place} where @param {number} [filler]
 * @returns {Frame}
 */
export function placeNext(anchor, size, where, filler = 0) {
  const { width: w, depth: d } = size;
  /** @type {Frame} */
  let local;
  if (where === "right") local = translation([anchor.width + reach(anchor, "right") + reach(size, "left"), anchor.depth - d, 0]);
  else if (where === "left") local = translation([-w - reach(size, "right") - reach(anchor, "left"), anchor.depth - d, 0]);
  // Around a corner, the next wall is past what stands beside the anchor's end (a filler there).
  else if (where === "cornerRight") local = { linear: TURN_RIGHT, translation: [anchor.width + reach(anchor, "right") - d, -filler - reach(size, "left"), 0] };
  else local = { linear: TURN_LEFT, translation: [d - reach(anchor, "left"), -filler - w - reach(size, "right"), 0] };
  return compose(anchor.world, local);
}

/**
 * Line cabinets up into one straight row: the longest row among them stays where it is; the
 * others join it in the order they stand along it (nearest its middle first, outward), each
 * turned its way, backs in line, on its floor. Returns each moved cabinet's new world frame.
 * Rows are found among `all` (every cabinet standing), not just the selection: a selected
 * cabinet in a longer row brings the whole row, which stays; the others join its ends.
 * @param {Cab[]} cabs the selected cabinets
 * @param {Cab[]} [all]
 * @returns {Map<number, Frame>}
 */
export function lineUp(cabs, all = cabs) {
  /** @type {Cab[]} */
  let keep = [];
  for (const c of cabs) {
    const r = rowOf(all, c.id);
    if (r.length > keep.length) keep = r;
  }
  const out = new Map();
  if (!keep.length) return out;
  const inv = invert(keep[0].world);
  const along = (/** @type {Cab} */ c) => apply(inv, apply(c.world, [c.width / 2, c.depth / 2, c.height / 2]))[0];
  const keepLength = relative(keep[0], keep[keep.length - 1]).translation[0] + keep[keep.length - 1].width;
  const rest = cabs.filter((c) => !keep.some((k) => k.id === c.id)).sort((a, b) => along(a) - along(b));
  const right = rest.filter((c) => along(c) >= keepLength / 2);
  const left = rest.filter((c) => along(c) < keepLength / 2).reverse();
  let end = keep[keep.length - 1];
  for (const c of right) {
    const world = placeNext(end, c, "right");
    out.set(c.id, world);
    end = { ...c, world };
  }
  let start = keep[0];
  for (const c of left) {
    const world = placeNext(start, c, "left");
    out.set(c.id, world);
    start = { ...c, world };
  }
  return out;
}

// --- the base frame -----------------------------------------------------------------------

/**
 * A ladder frame a row stands on (cabinets with no toe kick): a front rail set back for the
 * toes, a back rail, and sleepers between them, under every joint between cabinets and no
 * further apart than `spacing`. A row longer than a sheet (or a board) is split into
 * ladders at the joints between cabinets, each its own frame, screwed together.
 * @typedef {{
 *   height: number, setback: number, backInset: number, ends: "none" | "left" | "right" | "both",
 *   stock: "plywood" | "saw" | "lumber", thickness: number, joints: "dado" | "butt", dadoDepth: number, fit: number,
 *   spacing: number, maxLength: number, skin: "none" | "carcass" | "doors" | "back" | "facing",
 * }} BaseSizes
 * `skin`: a toe-kick skin on the front rail, in the row's first cabinet's carcass, door or back plywood, or none;
 * or "facing": the project's laminate on the front rails, no part made (planBase's `facing`).
 */

/** @param {boolean} metric @returns {BaseSizes} The figures are starting values: no maker's or standard's
 * figure was found (audit 2026-12-05). */
export function baseDefaults(metric) {
  return metric
    ? // 100 mm plinth, 75 mm toe space: the cabinet's own toe kick. A 1220 x 1220 sheet less a
      // 13 mm trim each side (the owner's rule: never under 1/2 in, 12.7 mm) is 1194: rails up to 1190 nest on a 4 x 4 bed.
      { height: 100 * MM, setback: 75 * MM, backInset: 0, ends: "none", stock: "plywood", thickness: 18 * MM, joints: "dado", dadoDepth: 6 * MM, fit: 0.2 * MM, spacing: 400 * MM, maxLength: 1190 * MM, skin: "none" }
    : // 4 x 3 in, as the toe kick; a 48 in sheet less the CNC preset's 1/2 in trim each side is 47.
      { height: 4 * IN, setback: 3 * IN, backInset: 0, ends: "none", stock: "plywood", thickness: (23 / 32) * IN, joints: "dado", dadoDepth: 0.25 * IN, fit: 0.008 * IN, spacing: 16 * IN, maxLength: 47 * IN, skin: "none" };
}

/** What lumber starts at: a 2x4 (1 1/2 in, 38 mm), 8 ft (2400 mm) long. @param {boolean} metric */
export const lumberDefaults = (metric) => (metric ? { thickness: 38 * MM, maxLength: 2400 * MM, joints: /** @type {const} */ ("butt") } : { thickness: 1.5 * IN, maxLength: 96 * IN, joints: /** @type {const} */ ("butt") });

/** Plywood strips with the long rails ripped on the track saw from a 4 x 8: rails up to 95 in
 * (2420 mm), what a 4 x 8 takes inside the saw's 1/4 in (6 mm) trim, and butted sleepers (a
 * dado in a rail too long for the router's bed would be hand work). @param {boolean} metric */
export const sawStripDefaults = (metric) => (metric ? { maxLength: 2420 * MM, joints: /** @type {const} */ ("butt") } : { maxLength: 95 * IN, joints: /** @type {const} */ ("butt") });

/** The longest rail a 4 x 4 CNC bed takes inside its trim: longer ones go to the track saw. @param {boolean} metric */
export const cncLength = (metric) => (metric ? 1190 * MM : 47 * IN);

/** @param {Partial<BaseSizes> | null | undefined} saved @param {boolean} metric @returns {BaseSizes} */
export function normalizeBase(saved, metric) {
  const d = baseDefaults(metric);
  const s = /** @type {Record<string, unknown>} */ ({ ...d, ...(saved && typeof saved === "object" ? saved : {}) });
  const num = (/** @type {keyof BaseSizes} */ k) => (typeof s[k] === "number" && Number.isFinite(s[k]) ? /** @type {number} */ (s[k]) : /** @type {number} */ (d[k]));
  return {
    height: num("height"),
    setback: num("setback"),
    backInset: num("backInset"),
    ends: s.ends === "left" || s.ends === "right" || s.ends === "both" ? s.ends : "none",
    stock: s.stock === "lumber" || s.stock === "saw" ? s.stock : "plywood",
    thickness: num("thickness"),
    joints: s.joints === "butt" ? "butt" : "dado",
    dadoDepth: num("dadoDepth"),
    fit: num("fit"),
    spacing: num("spacing"),
    maxLength: num("maxLength"),
    skin: s.skin === "carcass" || s.skin === "doors" || s.skin === "back" || s.skin === "facing" ? s.skin : "none",
  };
}

/** Lumber for a base frame: not sheet goods (its name has no "ply"), so the cut list counts boards. */
export const BASE_LUMBER = { name: "Base lumber", color: /** @type {[number, number, number, number]} */ ([214, 184, 140, 255]) };

/** One thing along a row, from x0 to x1 in the first cabinet's axes: a cabinet, or a piece
 * beside one (its end panel, filler or opening; `cab` is that cabinet's place in the row, `side`
 * the side it stands on).
 * @typedef {{ kind: "cabinet" | Piece["kind"], x0: number, x1: number, cab: number, label: string, open?: string, side?: "left" | "right" }} RowItem */

/** The row laid out along its first cabinet: where each cabinet starts, the row's length (to the
 * last cabinet's right side) and the frame's depth, and everything along it, left to right
 * (`items`: each cabinet, and the end panels, fillers and openings beside them).
 * @param {Cab[]} row */
export function rowLayout(row) {
  const starts = row.map((c) => relative(row[0], c).translation[0]);
  const length = starts[starts.length - 1] + row[row.length - 1].width;
  const depth = Math.min(...row.map((c) => c.depth));
  /** @type {RowItem[]} */
  const items = [];
  row.forEach((c, i) => {
    let x = starts[i];
    for (const p of c.ends?.left ?? []) {
      items.push({ kind: p.kind, x0: x - p.width, x1: x, cab: i, label: p.label, ...(p.open ? { open: p.open } : {}), side: "left" });
      x -= p.width;
    }
    items.push({ kind: "cabinet", x0: starts[i], x1: starts[i] + c.width, cab: i, label: c.name });
    x = starts[i] + c.width;
    for (const p of c.ends?.right ?? []) {
      items.push({ kind: p.kind, x0: x, x1: x + p.width, cab: i, label: p.label, ...(p.open ? { open: p.open } : {}), side: "right" });
      x += p.width;
    }
  });
  items.sort((a, b) => a.x0 - b.x0 || a.x1 - b.x1);
  return { starts, length, depth, depths: new Set(row.map((c) => Math.round(c.depth / TOUCH))).size, items };
}

/**
 * What a base frame stands under: the cabinets and the fillers between and beside them, in runs
 * that touch (an opening, where an appliance stands, breaks a run; an end panel is not in one),
 * and the joints inside each run, left to right. A row of cabinets alone is one run from 0 to its
 * length, with a joint at each cabinet's start but the first.
 * @param {RowItem[]} items @returns {{ runs: [number, number][], joints: number[] }}
 */
export function solidRuns(items) {
  /** @type {[number, number][]} */
  const runs = [];
  /** @type {number[]} */
  const joints = [];
  for (const it of items) {
    if (it.kind !== "cabinet" && it.kind !== "filler") continue;
    const last = runs[runs.length - 1];
    if (last && Math.abs(it.x0 - last[1]) < TOUCH) {
      joints.push(it.x0);
      last[1] = it.x1;
    } else runs.push([it.x0, it.x1]);
  }
  return { runs, joints };
}

/**
 * Why a base frame cannot be made for these sizes, or null.
 * @param {BaseSizes} b @param {number} depth the row's carcass depth (the shallowest)
 */
export function baseIssue(b, depth) {
  const T = b.thickness;
  if (!(b.height > 0)) return "The base frame needs a height.";
  if (!(T > 0)) return "The base frame needs a stock thickness.";
  if (!(b.setback >= 0) || !(b.backInset >= 0)) return "The setback and back inset cannot be less than 0.";
  if (!(depth - b.setback - b.backInset - 2 * T >= 2 * IN)) return "The setback and back inset leave no room for sleepers between the rails.";
  if (b.joints === "dado" && !(b.dadoDepth > 0 && b.dadoDepth <= T / 2)) return "The dado depth must be more than 0 and no more than half the stock.";
  if (!(b.spacing > 2 * T)) return "The sleeper spacing must be more than two thicknesses.";
  if (!(b.maxLength >= 6 * T)) return "The longest piece is too short.";
  return null;
}

/** The most ladders, and sleepers, a frame is planned with: far more than any kitchen. */
const MAX_LADDERS = 500;
const MAX_SLEEPERS = 5000;

/** @param {number} n @returns {string} "A", "B" ... "Z", "AA" */
const letter = (n) => (n < 26 ? String.fromCharCode(65 + n) : letter(Math.floor(n / 26) - 1) + letter(n % 26));

/**
 * Where the ladders break: at joints between cabinets, each ladder no longer than the
 * longest piece; a cabinet longer than that is split evenly.
 * @param {number} x0 @param {number} x1 @param {number[]} joints interior joints, left to right @param {number} max
 * @returns {[number, number][]}
 */
export function sections(x0, x1, joints, max) {
  /** @type {[number, number][]} */
  const out = [];
  let a = x0;
  const inside = joints.filter((j) => j > x0 + TOUCH && j < x1 - TOUCH);
  while (x1 - a > max + 1e-9) {
    const fits = inside.filter((j) => j > a + TOUCH && j - a <= max + 1e-9);
    if (fits.length) {
      const b = fits[fits.length - 1];
      out.push([a, b]);
      a = b;
    } else {
      // No joint near enough: split the stretch to the next joint evenly.
      const next = inside.find((j) => j > a + TOUCH) ?? x1;
      const k = Math.ceil((next - a) / max - 1e-9);
      const step = (next - a) / k;
      for (let i = 0; i < k - 1; i++) {
        out.push([a, a + step]);
        a += step;
      }
      if (next < x1) {
        out.push([a, next]);
        a = next;
      }
    }
  }
  out.push([a, x1]);
  return out;
}

/**
 * The sleepers of one ladder (their left edges): one at each end, one centred under each
 * joint between cabinets inside it, and more between so none are further apart than the
 * spacing, centre to centre.
 * @param {number} a @param {number} b @param {number[]} joints @param {number} T @param {number} spacing
 */
export function sleepers(a, b, joints, T, spacing) {
  const xs = [a, b - T];
  for (const j of joints) if (j - T / 2 >= a + T + TOUCH && j + T / 2 <= b - T - TOUCH) xs.push(j - T / 2);
  xs.sort((p, q) => p - q);
  const out = [xs[0]];
  for (let i = 1; i < xs.length; i++) {
    const gap = xs[i] - xs[i - 1];
    const k = Math.ceil(gap / spacing - 1e-9);
    for (let m = 1; m < k; m++) out.push(xs[i - 1] + (gap * m) / k);
    out.push(xs[i]);
  }
  return out;
}

/**
 * Plan the base frame of a row: its parts in the frame's own axes (x along the row from the
 * first cabinet's left side, y = 0 at the front of the shallowest carcass, z = 0 the floor),
 * where that frame sits in the first cabinet's axes (`at`, before it is dropped to the
 * floor), and its cut list. The frame runs under the cabinets and the fillers between them, and
 * stops at an opening (an appliance stands there) and at an end panel. A skin (`b.skin`) is a strip
 * in front of each ladder's front rail, as long and as tall, in `skinStock` (the carcass stock when
 * none is given).
 * With `b.skin` "facing" no skin part is made: the front rails take the project's laminate (`facing`: its
 * thickness and name, and `say` to write a length, `thick` a thickness; millimetres when not given), a note
 * says so and each front rail's shopping list has the laminate by the metre.
 * @param {Cab[]} row @param {BaseSizes} b @param {string} [carcassMaterial] @param {{ thickness: number, material: string }} [skinStock]
 * @param {{ thickness: number, name: string, say?: (m: number) => string, thick?: (m: number) => string } | null} [facing]
 */
export function planBase(row, b, carcassMaterial = MATERIALS.carcass.name, skinStock, facing = null) {
  const { length, depth, depths, items } = rowLayout(row);
  const error = baseIssue(b, depth);
  /** @type {import("./cabinet.js").Part[]} */
  const parts = [];
  if (error) return { error, parts, length, depth, depths, at: /** @type {V3} */ ([0, 0, 0]), ladders: 0, sleepers: 0, notes: /** @type {string[][]} */ ([]), layout: /** @type {Layout} */ ({ ladders: [], front: 0, back: 0, thickness: 0, depth }) };
  const T = b.thickness;
  const H = b.height;
  const material = b.stock === "lumber" ? BASE_LUMBER.name : carcassMaterial;
  const dd = b.joints === "dado" ? b.dadoDepth : 0;
  const { runs, joints } = solidRuns(items);
  // An end that shows is set back like the front: the row's first run's left end, its last's right.
  if (b.ends === "left" || b.ends === "both") runs[0][0] += b.setback;
  if (b.ends === "right" || b.ends === "both") runs[runs.length - 1][1] -= b.setback;
  const x0 = runs[0][0];
  const x1 = runs[runs.length - 1][1];
  const faced = b.skin === "facing";
  const skin = b.skin === "none" || faced ? null : skinStock ?? { thickness: T, material: carcassMaterial };
  const yf = b.setback;
  const yb = depth - b.backInset;
  const sleeperLen = yb - yf - 2 * T + 2 * Math.max(0, dd - TONGUE_SHORT);
  /** Why there is no frame to make after all, with the plan's shape (as for a setting refused). @param {string} why */
  const refuse = (why) => ({ error: why, parts, length, depth, depths, at: /** @type {V3} */ ([0, 0, 0]), ladders: 0, sleepers: 0, notes: /** @type {string[][]} */ ([]), layout: /** @type {Layout} */ ({ ladders: [], front: 0, back: 0, thickness: 0, depth }) });
  // A row of thousands of ladders or sleepers is a damaged or hostile document, not a kitchen:
  // planned, it would take the plugin's memory.
  if (faced && !facing) return refuse("The project has no laminate facing: set one in Project setup, or turn the skin off.");
  const skinT = skin ? skin.thickness : faced && facing ? facing.thickness : 0;
  if ((skin || faced) && !(b.setback - skinT > 0)) return refuse("The toe setback must be more than the skin's thickness, or the skin stands in front of the cabinets: set the frame back further, or turn the skin off.");
  if (!((x1 - x0) / b.maxLength <= MAX_LADDERS && (x1 - x0) / b.spacing <= MAX_SLEEPERS)) return refuse("This row is too long to plan a base frame for: check the cabinets' widths, the longest piece and the sleeper spacing.");
  /** The shortest ladder: a sleeper at each end, each in its dado, apart. */
  const shortest = 2 * T + b.fit + TOUCH;
  const shown = b.ends !== "none" ? "The ends' setback leaves too short a ladder under this row: set the ends back less, or let fewer ends show." : "A cabinet in this row is too narrow for a ladder of its own: make the longest piece longer.";
  if (runs.some(([a, c]) => !(c - a >= shortest))) return refuse(shown);
  const ladders = runs.flatMap(([a, c]) => sections(a, c, joints, b.maxLength));
  if (ladders.some(([a, c]) => !(c - a >= shortest))) return refuse(shown);
  /** Rails by shape, so identical ladders share one part. @type {Map<string, import("./cabinet.js").Part>} */
  const rails = new Map();
  /** @type {{ at: V3, name: string }[]} */
  const sleeperCopies = [];
  /** @type {Layout} */
  const layout = { ladders: [], front: yf, back: yb, thickness: T, depth, ...(x0 < 0 ? { start: x0 } : {}) };
  /** Skins by length, so identical ladders share one part. @type {Map<string, import("./cabinet.js").Part>} */
  const skins = new Map();
  ladders.forEach(([a, c], i) => {
    const xs = sleepers(a, c, joints, T, b.spacing);
    layout.ladders.push({ tag: letter(i), x0: a, x1: c, sleepers: xs });
    const len = c - a;
    /** Each sleeper's dado in a rail, across its inner face. */
    const cuts = dd ? xs.map((x) => [Math.max(0, x - a - b.fit / 2), Math.min(len, x - a + T + b.fit / 2)]) : [];
    const tag = letter(i);
    for (const [which, y, inner] of /** @type {const} */ ([["Front", yf, T - dd], ["Back", yb - T, 0]])) {
      const name = `Base ${which.toLowerCase()} rail`;
      const key = `${name}|${len.toFixed(6)}|${cuts.map((q) => q.map((v) => v.toFixed(6)).join(",")).join(";")}`;
      let part = rails.get(key);
      if (!part) {
        const prisms = cuts.map(([p, q]) => ({ min: /** @type {V3} */ ([p, inner, 0]), max: /** @type {V3} */ ([q, inner + dd, H]) }));
        part = { name, material, blank: [len, T, H], copies: [], mesh: partMesh(name, [len, T, H], prisms), grain: "none" };
        // A faced front rail's shopping list: its laminate by the metre (counted once per copy).
        if (faced && facing && which === "Front") part.bom = [{ item: `Edge banding, ${Math.round((facing.thickness / MM) * 100) / 100} mm, ${facing.name}`, qty: Math.ceil(len * 1000 - 1e-6) / 1000, unit: "m" }];
        rails.set(key, part);
      }
      part.copies.push({ at: [a, y, 0], name: `${which} rail ${tag}` });
    }
    xs.forEach((x, k) => sleeperCopies.push({ at: [x, yf + T - Math.max(0, dd - TONGUE_SHORT), 0], name: `Sleeper ${tag}${k + 1}` }));
    if (skin) {
      const key = len.toFixed(6);
      let part = skins.get(key);
      if (!part) {
        const blank = /** @type {V3} */ ([len, skin.thickness, H]);
        part = { name: "Toe kick skin", material: skin.material, blank, copies: [], mesh: partMesh("Toe kick skin", blank), grain: len >= H ? "length" : "width" };
        skins.set(key, part);
      }
      part.copies.push({ at: [a, yf - skin.thickness, 0], name: `Toe kick skin ${tag}` });
    }
  });
  parts.push(...rails.values());
  parts.push({ name: "Base sleeper", material, blank: [T, sleeperLen, H], copies: sleeperCopies, mesh: partMesh("Base sleeper", [T, sleeperLen, H]), grain: "none" });
  parts.push(...skins.values());
  /** @type {string[][]} */
  const notes = [];
  if (ladders.length > 1) notes.push(["Ladders", `${ladders.length} ladders, each under whole cabinets where it can: set them side by side and screw them together through the end sleepers`]);
  if (dd) notes.push(["Rails", "A dado across each rail's inside face for each sleeper, the stock plus the fit wide, open top and bottom: the ladder comes out square. Glue and screw (or brad) the sleepers in"]);
  else notes.push(["Rails", "Sleepers butt between the rails: glue and screw through the rails into their ends, and check the diagonals"]);
  notes.push(["Setting", "Level the frame on the floor with shims under the sleepers, screw it down, then set the cabinets on it and screw down through their bottoms"]);
  if (depths > 1) notes.push(["Depth", "The cabinets differ in depth: the frame follows the shallowest, backs in line"]);
  if (runs.length > 1) notes.push(["Openings", "The frame stops at each appliance opening: each side of one is its own ladder, its end flush with the opening"]);
  if (faced && facing) {
    const total = ladders.reduce((n, [a, c]) => n + (c - a), 0);
    notes.push(["Facing", `Face each front rail with ${/laminate/i.test(facing.name) ? facing.name : `${facing.name} laminate`}, ${facing.thick ? facing.thick(facing.thickness) : `${Math.round((facing.thickness / MM) * 100) / 100} mm`}: ${(facing.say ?? ((m) => `${Math.round(m / MM)} mm`))(total)} x ${(facing.say ?? ((m) => `${Math.round(m / MM)} mm`))(H)}. Glue it to the rail's front face; no plywood part is cut`]);
  }
  if (skin) notes.push(["Skin", "A strip of the skin stock in front of each front rail, as long and as tall: glue and pin or screw it to the rail from behind. Scribe it to the floor as needed"]);
  return { error: null, parts, length, depth, depths, at: /** @type {V3} */ ([0, row[0].depth - depth, 0]), ladders: ladders.length, sleepers: sleeperCopies.length, notes, layout };
}

/** The planned ladders, in the frame's axes: each one's extent along the row and its sleepers'
 * left edges; the rails' front and back faces (y), the stock and the cabinets' depth.
 * `start` is where the row starts when a filler stands left of its first cabinet (below 0).
 * @typedef {{ ladders: { tag: string, x0: number, x1: number, sleepers: number[] }[], front: number, back: number, thickness: number, depth: number, start?: number }} Layout */

/** Every part's box in the frame's axes (each copy of each part), for a preview.
 * @param {import("./cabinet.js").Part[]} parts @returns {{ min: V3, max: V3 }[]} */
export function boxesOf(parts) {
  return parts.flatMap((p) => p.copies.map((c) => ({ min: c.at, max: /** @type {V3} */ ([0, 1, 2].map((k) => c.at[k] + p.blank[k])) })));
}

/** The 12 edges of a box, as pairs of corners. @param {{ min: V3, max: V3 }} b @returns {[V3, V3][]} */
export function edgesOf(b) {
  const c = (/** @type {number} */ i, /** @type {number} */ j, /** @type {number} */ k) => /** @type {V3} */ ([i ? b.max[0] : b.min[0], j ? b.max[1] : b.min[1], k ? b.max[2] : b.min[2]]);
  /** @type {[V3, V3][]} */
  const out = [];
  for (const j of [0, 1]) for (const k of [0, 1]) out.push([c(0, j, k), c(1, j, k)]);
  for (const i of [0, 1]) for (const k of [0, 1]) out.push([c(i, 0, k), c(i, 1, k)]);
  for (const i of [0, 1]) for (const j of [0, 1]) out.push([c(i, j, 0), c(i, j, 1)]);
  return out;
}

/**
 * A top view of the ladders, dimensioned, as shapes to draw (pixels, y down, the cabinets'
 * front at the bottom): the cabinets' outline dashed, each ladder's rails and sleepers, its
 * letter and length above it, its depth beside the last, and each sleeper's centre from the
 * ladder's left end under it (where they fit; every one is in the table beside the picture).
 * @param {Layout} layout @param {number} length the row's length @param {(m: number) => string} format
 * @param {number} [width] the picture's width in pixels
 */
export function ladderPicture(layout, length, format, width = 640) {
  const pad = 14;
  const top = 34;
  const bottom = 30;
  // A filler beyond the row's first or last cabinet: the drawing reaches it.
  const s0 = layout.start ?? 0;
  const end = Math.max(length, ...layout.ladders.map((l) => l.x1));
  const span = end - s0;
  const scale = (width - 2 * pad - 48) / Math.max(span, 1e-6);
  const H = Math.round(layout.depth * scale + top + bottom);
  const X = (/** @type {number} */ x) => pad + (x - s0) * scale;
  // y = 0 is the cabinets' front: at the bottom of the picture.
  const Y = (/** @type {number} */ y) => top + (layout.depth - y) * scale;
  /** @type {{ x: number, y: number, w: number, h: number, kind: "rail" | "sleeper" | "outline" }[]} */
  const rects = [{ x: X(s0), y: Y(layout.depth), w: span * scale, h: layout.depth * scale, kind: "outline" }];
  /** @type {{ x1: number, y1: number, x2: number, y2: number }[]} */
  const lines = [];
  /** @type {{ x: number, y: number, text: string, align: "left" | "center" | "right", size: number }[]} */
  const texts = [];
  const T = layout.thickness;
  for (const l of layout.ladders) {
    for (const y of [layout.front, layout.back - T]) rects.push({ x: X(l.x0), y: Y(y + T), w: (l.x1 - l.x0) * scale, h: T * scale, kind: "rail" });
    for (const x of l.sleepers) rects.push({ x: X(x), y: Y(layout.back - T), w: T * scale, h: (layout.back - layout.front - 2 * T) * scale, kind: "sleeper" });
    // Its length, above it, with a dimension line.
    const yd = top - 12;
    lines.push({ x1: X(l.x0), y1: yd, x2: X(l.x1), y2: yd }, { x1: X(l.x0), y1: yd - 4, x2: X(l.x0), y2: yd + 4 }, { x1: X(l.x1), y1: yd - 4, x2: X(l.x1), y2: yd + 4 });
    texts.push({ x: (X(l.x0) + X(l.x1)) / 2, y: yd - 4, text: `${l.tag}: ${format(l.x1 - l.x0)}`, align: "center", size: 11 });
    // Each sleeper's centre from the ladder's left end, under it, while they do not crowd.
    let last = -Infinity;
    for (const x of l.sleepers) {
      const cx = X(x + T / 2);
      if (cx - last < 34) continue;
      last = cx;
      texts.push({ x: cx, y: H - bottom + 14, text: format(x + T / 2 - l.x0), align: "center", size: 9 });
      lines.push({ x1: cx, y1: Y(layout.front), x2: cx, y2: H - bottom + 4 });
    }
  }
  // The depth, rail to rail, beside the row.
  const xr = X(end) + 8;
  lines.push({ x1: xr, y1: Y(layout.back), x2: xr, y2: Y(layout.front) });
  texts.push({ x: xr + 4, y: (Y(layout.back) + Y(layout.front)) / 2 + 4, text: format(layout.back - layout.front), align: "left", size: 10 });
  texts.push({ x: pad, y: H - 4, text: "Front", align: "left", size: 9 });
  return { width, height: H, rects, lines, texts };
}

/**
 * The cut list of a base frame: one row per part, longest first.
 * @param {import("./cabinet.js").Part[]} parts
 * @returns {{ name: string, qty: number, length: number, width: number, thickness: number, material: string }[]}
 */
export function cutRows(parts) {
  return parts
    .map((p) => {
      const [t, w, l] = [...p.blank].sort((x, y) => x - y);
      return { name: p.name, qty: p.copies.length, length: l, width: w, thickness: t, material: p.material };
    })
    .sort((p, q) => q.length - p.length || p.name.localeCompare(q.name));
}
