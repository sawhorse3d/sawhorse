// @ts-check
// Under-cabinet LED strips, planned from the room: where each strip runs, how much power it
// draws, where its feeds go in, how big the wire from the driver is, and how many drivers.
// Pure (no app calls), so it is tested on its own. Every figure is quoted with its source in
// docs/research/led-lighting-sources.md, or labelled as Sawhorse's own.
//
// The method:
// - A lit length is upper cabinets that touch along a wall run, their bottoms level. A gap (a
//   hood, a window), a step in the bottoms, a corner or the run's end stops it: the next lit
//   length has its own feed.
// - Its strip is cut to whole segments (the strip's cut interval), END short of each end.
// - A lit length that draws more than one driver's share (MARGIN of a Class 2 driver) is cut
//   into pieces, each wired apart (+ and - cut) to a driver of its own: Class 2 outputs may not
//   be "paralleled or otherwise interconnected unless listed for such interconnection" (NEC
//   725.121(B)). An addressable strip then needs a controller for each driver, so no ground ties
//   two drivers together.
// - A piece longer than one feed runs (the strip's own copper) is split into sections, each fed
//   at its start from the same driver; the + is cut between them, the - and data run through.
// - A 5 V or 12 V strip that would need more than one feed on a lit length is refused: at 24 V
//   the same watts are half the current, and for the same part of the voltage lost a strip's own
//   copper carries it about four times as far.
// - Each feed's wire runs in the wall from the driver: the shortest way along the walls and up or
//   down, between the plates, round every door, walkway and window (over its header or under its
//   sill), round the room either way; with SLACK and a SERVICE loop at each end. Its gauge is the
//   thinnest that drops at most DROP of the voltage over both conductors.

import { chainAt, runEnds } from "./room.js";

const IN = 0.0254;
const FT = 12 * IN;

/**
 * Copper's ohms per 1000 ft, as the NEC sizes it: stranded, at 75 °C (Chapter 9 Table 8's basis;
 * Mike Holt gives its 12 AWG as 1.98, d-central its stranded 14 AWG as 3.14). Worked from solid
 * copper at 20 °C (Wikipedia: 18 6.385, 16 4.016, 14 2.525, 12 1.588) x (1 + 0.00393 x 55) for
 * 75 °C x 1.026 for stranding: 12 AWG 1.981, 14 AWG 3.151, at or over Table 8's figures.
 */
export const GAUGES = /** @type {const} */ ([
  { awg: 18, ohmsPerKft: 6.385 * (1 + 0.00393 * 55) * 1.026 },
  { awg: 16, ohmsPerKft: 4.016 * (1 + 0.00393 * 55) * 1.026 },
  { awg: 14, ohmsPerKft: 2.525 * (1 + 0.00393 * 55) * 1.026 },
  { awg: 12, ohmsPerKft: 1.588 * (1 + 0.00393 * 55) * 1.026 },
]);
/** The most a feed's wire may drop, as a part of the voltage: Wired4Signs, "never allow more than
 * 3% voltage drop from your power supply to your LED load". */
export const DROP = 0.03;
/** Sawhorse's margin: a driver carries at most this part of its rating. No driver maker's note
 * giving 80% was found; it is a common shop rule, kept as headroom. */
export const MARGIN = 0.8;
/** How far a strip stops short of each end of its lit length, for the channel's end caps and the
 * feed's solder pads. Sawhorse's own. */
export const END = 0.5 * IN;
/** Two cabinets this close, along the run and in their bottoms' height, are one lit length (the
 * channel bridges it). Sawhorse's own. */
export const JOIN = 0.25 * IN;
/** The wire in the wall is this much longer than the straight path along it (studs, plates). Sawhorse's own. */
export const SLACK = 1.1;
/** Wire left out of the wall at each end (the driver's and the strip's): This Old House, "leave at
 * least 18 inches of wire exposed". */
export const SERVICE = 18 * IN;
/** WS2814's data line: no extra circuit up to 2 m between points (its datasheet, as quoted by a
 * vendor; BTF gives no figure). Longer: a signal amplifier, or the controller closer. */
export const DATA_M = 2;
/** The wire passes over a door's or window's head by this: above its header (a 2 x 12 is
 * 11 1/4 in deep) and 3/4 in more. Sawhorse's own, from lumber sizes. */
export const HEADER = 12 * IN;
/** The wire passes under a window's sill by this (its rough sill, a flat 2 x 4, is 1 1/2 in). Sawhorse's own. */
export const SILL = 2 * IN;
/** The wire runs between the wall's plates: a 2 x 4 bottom plate (1 1/2 in) and a double top plate (3 in). */
export const BOTTOM_PLATE = 1.5 * IN;
export const TOP_PLATES = 3 * IN;

/**
 * The most a Class 2 power source may give at a voltage: 5 A and 5 x V up to 20 V, 100 VA over
 * 20 V up to 30 V (NEC Chapter 9 Table 11(B), as the Sola/Hevi-Duty Class 2 note and Globtek's
 * UL 1310 summary give it). Sawhorse plans strips up to 30 V only (0 above).
 * @param {number} volts */
export function class2Watts(volts) {
  if (!(volts > 0)) return 0;
  if (volts <= 20) return 5 * volts;
  if (volts <= 30) return 100;
  return 0;
}

/** The driver a voltage takes: the size Class 2 drivers are sold in (12 V 60 W, 24 V 96 W:
 * Mean Well PLC/PLN-100, Hatch LV96), never over class2Watts. @param {number} volts */
export function driverWatts(volts) {
  const cap = class2Watts(volts);
  return volts > 20 && volts <= 30 ? Math.min(cap, 4 * volts) : cap;
}

/** The reason Class 2 outputs are not tied together, with its code citation: shown folded under "Why?", never in the line itself. */
export const TIED_WHY = "Class 2 outputs may not be tied together (NEC 725.121(B)).";

/**
 * A strip: its voltage, watts per metre at full output, cut interval and width (mm), the longest
 * run one feed takes (m), its reel (m), and whether it is addressable (a data wire from a controller).
 * @typedef {{ label: string, volts: number, wPerM: number, cutMm: number, widthMm: number, feedM: number, reelM: number, data: boolean, source: string }} Strip
 */
/** @type {Record<string, Strip>} */
export const STRIPS = {
  "btf-ws2814": {
    label: "BTF FCOB WS2814 RGBW 6000K, 24 V (B0D1V3V9P8)",
    volts: 24,
    wPerM: 22,
    cutMm: 62.5,
    widthMm: 12,
    feedM: 4,
    reelM: 5,
    data: true,
    source:
      "BTF-LIGHTING FCOB-24V-896L-W-IP30-SPI: 24 V, 896 LEDs and 16 ICs a metre, 12 mm wide, cut every 62.5 mm, 5 m reel, no power supply or controller. Watts: BTF's page says 22 W/m, one listing 80 W a reel (16 W/m): 22 is used. One feed: BTF gives none; 24 V COB strips are about 5 m (Signlite, QuinLED) at up to 14 W/m, and drop grows with the watts, so Sawhorse takes 4 m at 22 W/m.",
  },
};

/** Nothing wrong with a strip's numbers, or what is. @param {Strip} s */
export function stripError(s) {
  for (const k of /** @type {const} */ (["volts", "wPerM", "cutMm", "feedM", "reelM"])) if (!Number.isFinite(s[k])) return `The strip's ${k} is not a number.`;
  if (!(s.volts > 0)) return "Type the strip's voltage.";
  if (!class2Watts(s.volts)) return `Sawhorse plans 5, 12 and 24 V strips on Class 2 drivers; this one is ${s.volts} V.`;
  if (!(s.wPerM > 0)) return "Type the strip's watts per metre (its maker's, at full output).";
  if (!(s.cutMm > 0)) return "Type the strip's cut interval.";
  if (!(s.feedM > 0)) return "Type how far one feed runs on this strip (its maker's figure).";
  if (!(s.reelM > 0)) return "Type the strip's reel length.";
  if (s.wPerM < 0.1 || s.wPerM > 100) return "Watts a metre: 0.1 to 100.";
  if (s.cutMm < 1 || s.cutMm > 1000) return "Cut interval: 1 to 1000 mm.";
  if (!Number.isFinite(s.widthMm) || s.widthMm <= 0 || s.widthMm > 100) return "Width: more than 0, at most 100 mm.";
  if (s.feedM > 100 || s.reelM > 100) return "A feed's run and a reel: at most 100 m.";
  const cut = s.cutMm / 1000;
  if (cut > s.feedM + 1e-9) return `One ${s.cutMm} mm segment is longer than the ${s.feedM} m one feed runs: check the numbers.`;
  if (cut > s.reelM + 1e-9) return `One ${s.cutMm} mm segment is longer than the reel: check the numbers.`;
  const budget = driverWatts(s.volts) * MARGIN;
  if (cut * s.wPerM > budget + 1e-9) return `One segment draws ${(cut * s.wPerM).toFixed(1)} W, more than a ${driverWatts(s.volts)} W Class 2 driver at ${MARGIN * 100}%: check the numbers.`;
  return null;
}

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {{ cab: Cab, t0: number, t1: number, label: string }} Member */

/** The room with only the piece of wall that wall `i` is in (its walls numbered from 0), `i`'s number there and which piece: a
 * wire in the wall stays in its piece. @param {Room} room @param {number} i */
function pieceOf(room, i) {
  const { chain, k, c } = chainAt(room.walls, i);
  const { more: _, ...walls } = chain;
  return { room: { ...room, walls, openings: room.openings.filter((o) => chainAt(room.walls, o.wall).c === c).map((o) => ({ ...o, wall: chainAt(room.walls, o.wall).k })) }, k, c };
}

/** Along the room's walls from the first point to where `s` along wall `i` is. @param {Room} room @param {number} i @param {number} s */
function along(room, i, s) {
  const p = room.walls.pts;
  let d = 0;
  for (let k = 0; k < i; k++) {
    const a = p[k];
    const b = p[(k + 1) % p.length];
    d += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return d + s;
}

/** The room's walls all round (closed) or end to end. @param {Room} room */
function perimeter(room) {
  const n = room.walls.closed ? room.walls.pts.length : room.walls.pts.length - 1;
  return along(room, Math.max(0, n), 0);
}

/** How far apart two places on the room's walls are, along the walls (either way round a closed
 * room, the shorter). @param {Room} room @param {number} a @param {number} b */
export function wallDistance(room, a, b) {
  const d = Math.abs(a - b);
  return room.walls.closed ? Math.min(d, perimeter(room) - d) : d;
}

/**
 * The wire's path in the wall between two places on the room's walls (`a` and `b` along the walls)
 * at heights `za` and `zb`: the shortest, going along and up or down (never through the
 * plates), round every opening: a door or walkway from the floor to HEADER over its head, a
 * window from SILL under its sill to HEADER over its head. A closed room is gone round either
 * way. `rise`: at `b` the wire may go up that far inside a cabinet (not the wall), and come out
 * of the wall there: a feed under an upper over a window comes out above the window's header,
 * inside the cabinet, and down through its bottom. Infinity when there is no way. Exact for this
 * measure (along plus up and down): a shortest such path among rectangles runs on the grid of
 * their edges and the two ends, so Dijkstra on that grid finds it.
 * @param {Room} room @param {number} a @param {number} za @param {number} b @param {number} zb @param {number} [rise] */
export function wirePath(room, a, za, b, zb, rise = 0) {
  const E = 1e-9;
  const closed = room.walls.closed;
  const P = perimeter(room);
  // A cabinet a little past an open chain's end is fed from the end.
  a = Math.min(P, Math.max(0, a));
  b = Math.min(P, Math.max(0, b));
  const zLow = BOTTOM_PLATE;
  const zHigh = room.walls.height - TOP_PLATES;
  const zMin = Math.min(zLow, za, zb);
  const zMax = Math.max(zHigh, za, zb + rise);
  const obs = room.openings.map((o) => ({ s0: along(room, o.wall, o.from), s1: along(room, o.wall, o.to), lo: o.kind === "window" ? o.sill - SILL : -Infinity, hi: o.head + HEADER }));
  const uniq = (/** @type {number[]} */ v) => [...new Set(v.map((x) => Math.round(x * 1e9) / 1e9))].sort((x, y) => x - y);
  const xs = uniq([a, b, ...obs.flatMap((o) => [o.s0, o.s1])].filter((x) => x >= -E && x <= P + E));
  const zs = uniq([za, zb, zb + rise, zLow, zHigh, zMin, zMax, ...obs.flatMap((o) => [o.lo, o.hi])].filter((z) => Number.isFinite(z) && z >= zMin - E && z <= zMax + E));
  const nx = xs.length;
  const nz = zs.length;
  /** Whether the open interval (p, q) overlaps (r, t) by more than E. */
  const meets = (/** @type {number} */ p, /** @type {number} */ q, /** @type {number} */ r, /** @type {number} */ t) => Math.min(q, t) - Math.max(p, r) > E;
  /** Along at height z from xs[i] to the next (wrapping past the last wall when `wrap`). */
  const flat = (/** @type {number} */ i, /** @type {number} */ z, /** @type {boolean} */ wrap) => {
    // Along the wall only between its plates.
    if (z < zLow - E || z > zHigh + E) return false;
    const spans = wrap ? [[xs[nx - 1], P], [0, xs[0]]] : [[xs[i], xs[i + 1]]];
    return !obs.some((o) => z > o.lo + E && z < o.hi - E && spans.some(([p, q]) => meets(p, q, o.s0, o.s1)));
  };
  /** Up or down at xs[i] between zs[j] and zs[j + 1]. */
  const ib = xs.findIndex((x) => Math.abs(x - b) <= 1e-9 + 1e-9 * Math.abs(b));
  const upright = (/** @type {number} */ i, /** @type {number} */ j) =>
    (i === ib && zs[j] >= zb - E && zs[j + 1] <= zb + rise + E) || !obs.some((o) => xs[i] > o.s0 + E && xs[i] < o.s1 - E && meets(zs[j], zs[j + 1], o.lo, o.hi));
  const key = (/** @type {number} */ i, /** @type {number} */ j) => i * nz + j;
  const find = (/** @type {number[]} */ v, /** @type {number} */ x) => v.findIndex((y) => Math.abs(y - x) <= 1e-9 + 1e-9 * Math.abs(x));
  const src = key(find(xs, a), find(zs, za));
  const dst = key(find(xs, b), find(zs, zb));
  const dist = new Array(nx * nz).fill(Infinity);
  const done = new Array(nx * nz).fill(false);
  dist[src] = 0;
  for (;;) {
    let u = -1;
    for (let k = 0; k < dist.length; k++) if (!done[k] && dist[k] < Infinity && (u < 0 || dist[k] < dist[u])) u = k;
    if (u < 0) return Infinity;
    if (u === dst) return dist[u];
    done[u] = true;
    const i = Math.floor(u / nz);
    const j = u % nz;
    /** @type {[number, number][]} */
    const next = [];
    if (i + 1 < nx && flat(i, zs[j], false)) next.push([key(i + 1, j), xs[i + 1] - xs[i]]);
    if (i > 0 && flat(i - 1, zs[j], false)) next.push([key(i - 1, j), xs[i] - xs[i - 1]]);
    if (closed && nx > 1 && (i === nx - 1 || i === 0) && flat(nx - 1, zs[j], true)) next.push([key(i === 0 ? nx - 1 : 0, j), P - xs[nx - 1] + xs[0]]);
    if (j + 1 < nz && upright(i, j)) next.push([key(i, j + 1), zs[j + 1] - zs[j]]);
    if (j > 0 && upright(i, j - 1)) next.push([key(i, j - 1), zs[j] - zs[j - 1]]);
    for (const [v, w] of next) if (dist[u] + w < dist[v]) dist[v] = dist[u] + w;
  }
}

/** Where `t` along a run (from its left end, as you face its wall) is along its wall. @param {Room} room @param {Run} r @param {number} t */
function sOf(room, r, t) {
  return runEnds(room, r).forward ? r.from + t : r.to - t;
}

/**
 * The lit lengths: each wall run's cabinets that touch (within JOIN) with their bottoms level
 * (within JOIN), left to right, less those left out. Runs on half walls take none (uppers hang
 * on room walls).
 * @param {Room} room @param {Map<string, Member[]>} byRun @param {Set<string>} [skip] labels left out
 * @returns {{ run: Run, labels: string[], t0: number, t1: number, z0: number, z1: number }[]}
 */
export function litLengths(room, byRun, skip = new Set()) {
  /** @type {{ run: Run, labels: string[], t0: number, t1: number, z0: number, z1: number }[]} */
  const out = [];
  for (const r of room.runs) {
    if (r.kind !== "wall" || typeof r.wall !== "number") continue;
    const zOf = (/** @type {Member} */ m) => [m.cab.world.translation[2] + m.cab.min[2], m.cab.world.translation[2] + m.cab.max[2]];
    const all = byRun.get(r.id) ?? [];
    // A cabinet over another (a stacked upper, on it or hung above it) lights nothing below.
    const list = all
      .filter((m) => !skip.has(m.label))
      .filter((m) => !all.some((o) => o !== m && Math.min(o.t1, m.t1) - Math.max(o.t0, m.t0) > JOIN && zOf(o)[1] <= zOf(m)[0] + JOIN))
      .sort((a, b) => a.t0 - b.t0);
    /** @type {{ run: Run, labels: string[], t0: number, t1: number, z0: number, z1: number } | null} */
    let cur = null;
    let lastZ = 0;
    for (const m of list) {
      const [z0, z1] = zOf(m);
      const touches = cur && m.t0 - cur.t1 <= JOIN && Math.abs(z0 - lastZ) <= JOIN;
      lastZ = z0;
      if (cur && touches) {
        cur.labels.push(m.label);
        cur.t1 = Math.max(cur.t1, m.t1);
        cur.z0 = Math.min(cur.z0, z0);
        cur.z1 = Math.max(cur.z1, z1);
      } else {
        cur = { run: r, labels: [m.label], t0: m.t0, t1: m.t1, z0, z1 };
        out.push(cur);
      }
    }
  }
  return out;
}

/** The thinnest wire that drops at most DROP over `metres` of cable (both conductors) at `amps`.
 * @param {number} metres @param {number} amps @param {number} volts */
export function gaugeFor(metres, amps, volts) {
  if (!Number.isFinite(metres)) return null;
  for (const g of GAUGES) {
    const ohms = (2 * metres * g.ohmsPerKft) / (1000 * FT);
    const drop = ohms * amps;
    if (drop <= DROP * volts + 1e-12) return { awg: g.awg, drop, pct: drop / volts };
  }
  return null;
}

/** Cut `pieces` segments into `n` runs, as even as whole segments go, longest first.
 * @param {number} pieces @param {number} n */
function split(pieces, n) {
  const base = Math.floor(pieces / n);
  const extra = pieces - base * n;
  return Array.from({ length: n }, (_, k) => base + (k < extra ? 1 : 0));
}

/** The fewest runs `pieces` segments go into with none over `most` segments. @param {number} pieces @param {number} most */
const fewest = (pieces, most) => Math.max(1, Math.ceil(pieces / Math.max(1, most) - 1e-9));

/**
 * A section: one feed. `piece` is the electrically separate piece of the lit length it is in
 * (its own driver), `from` where it starts along the strip (m).
 * @typedef {{ piece: number, end: "left" | "right", from: number, length: number, watts: number, amps: number, wire: number, gauge: { awg: number, drop: number, pct: number } | null, driver: number }} Section
 * @typedef {{ id: string, run: string, labels: string[], span: number, strip: number, pieces: number, watts: number, amps: number,
 *   feedEnd: "left" | "right" | "both", parts: number, sections: Section[], data: number | null, overCounter: number | null, underCeiling: number,
 *   error: string | null, warnings: string[] }} Lit
 * @typedef {{ watts: number, load: number, sections: string[] }} Driver
 */

/**
 * The plan. `driverAt` is the label of the cabinet the drivers (and an addressable strip's
 * controllers) go in, on a room wall; "" when none is picked yet (no wire is sized then).
 * @param {Room} room @param {Map<string, Member[]>} byRun @param {{ strip: Strip, driverAt: string, skip?: string[] }} opts
 * @returns {{ error: string | null, lit: Lit[], drivers: Driver[], driverWatts: number, reels: number, buy: { item: string, qty: string }[] }}
 */
export function planLights(room, byRun, opts) {
  const strip = opts.strip;
  const bad = stripError(strip);
  if (bad) return { error: bad, lit: [], drivers: [], driverWatts: 0, reels: 0, buy: [] };
  const V = strip.volts;
  const rating = driverWatts(V);
  const budget = rating * MARGIN;
  const cut = strip.cutMm / 1000;
  /** Segments one feed takes, and one driver. */
  const perFeed = Math.floor(strip.feedM / cut + 1e-9);
  const perDriver = Math.floor(budget / (cut * strip.wPerM) + 1e-9);
  const lengths = litLengths(room, byRun, new Set(opts.skip ?? []));

  // Where the drivers are: a cabinet on a room wall's run.
  /** @type {{ s: number, z: number, c: number } | null} */
  let driver = null;
  /** @type {string | null} */
  let driverError = null;
  if (opts.driverAt) {
    driverError = `No cabinet labelled ${opts.driverAt}: label the cabinets, then pick one.`;
    for (const r of room.runs)
      for (const m of byRun.get(r.id) ?? []) {
        if (m.label !== opts.driverAt) continue;
        if (typeof r.wall !== "number") {
          driverError = `${m.label} is on a half wall: put the driver in a cabinet on a room wall (the wire's path through a half wall is not worked out).`;
          continue;
        }
        const z0 = m.cab.world.translation[2] + m.cab.min[2];
        const z1 = m.cab.world.translation[2] + m.cab.max[2];
        const at = pieceOf(room, r.wall);
        driver = { s: along(at.room, at.k, sOf(room, r, (m.t0 + m.t1) / 2)), z: (z0 + z1) / 2, c: at.c };
        driverError = null;
      }
  }

  // The countertop's top on a wall: its base runs' height and the top.
  /** @param {Run} r @param {number} t0 @param {number} t1 */
  const counterUnder = (r, t0, t1) => {
    const a = Math.min(sOf(room, r, t0), sOf(room, r, t1));
    const b = Math.max(sOf(room, r, t0), sOf(room, r, t1));
    const under = room.runs.filter((x) => x.kind === "base" && x.wall === r.wall && Math.min(x.to, b) - Math.max(x.from, a) > 0);
    if (!under.length) return null;
    return Math.max(...under.map((x) => x.height)) + (room.top.on ? room.top.thickness : 0);
  };

  /** @type {Lit[]} */
  const lit = [];
  /** Each electrically separate piece's load, for the drivers. @type {{ key: string, watts: number }[]} */
  const loads = [];
  /** Each piece's length, for the reels. @type {number[]} */
  const cuts = [];
  const count = new Map();
  for (const L of lengths) {
    const k = (count.get(L.run.id) ?? 0) + 1;
    count.set(L.run.id, k);
    const id = `${L.run.id}·${k}`;
    const span = L.t1 - L.t0;
    const pieces = Math.max(0, Math.floor((span - 2 * END) / cut + 1e-9));
    const stripLen = pieces * cut;
    const watts = stripLen * strip.wPerM;
    const counter = counterUnder(L.run, L.t0, L.t1);
    /** @type {Lit} */
    const one = { id, run: L.run.id, labels: L.labels, span, strip: stripLen, pieces, watts, amps: watts / V, feedEnd: "left", parts: 0, sections: [], data: null, overCounter: counter == null ? null : L.z0 - counter, underCeiling: room.walls.height - L.z1, error: null, warnings: [] };
    lit.push(one);
    if (!pieces) {
      one.error = `${L.labels.join(", ")}: too short for one ${strip.cutMm} mm segment.`;
      continue;
    }
    // Pieces, each on a driver of its own; sections in each, each within one feed.
    const parts = split(pieces, fewest(pieces, perDriver));
    const runs = parts.map((p) => split(p, fewest(p, perFeed)));
    const feeds = runs.reduce((n, r) => n + r.length, 0);
    if (feeds > 1 && V < 24) {
      one.error = `${id} is ${stripLen.toFixed(2)} m of ${V} V strip, ${watts.toFixed(0)} W: it needs ${feeds} feeds at ${V} V. Use a 24 V strip: Sawhorse plans 5 and 12 V strips on one feed only.`;
      continue;
    }
    one.parts = parts.length;
    if (parts.length > 1) one.warnings.push(`${id} draws ${watts.toFixed(0)} W, more than one ${rating} W Class 2 driver at ${MARGIN * 100}%: it is ${parts.length} pieces, each on its own driver${strip.data ? " and controller" : ""}. Cut the + and − between them${strip.data ? "; the data too, each piece wired to its own controller" : ""}.`);
    // Each piece fed from whichever of its own ends has the shorter wire (a piece's feeds may not
    // come out of the wall over a window: its other end may). Its sections then run from there.
    const wall = /** @type {number} */ (L.run.wall);
    const own = pieceOf(room, wall);
    /** @param {{ s: number, z: number, c: number }} d @param {number} b @param {number} zb @param {number} [rise] */
    const path = (d, b, zb, rise) => (d.c === own.c ? wirePath(own.room, d.s, d.z, b, zb, rise) : Infinity);
    /** The wire to a feed `x` along the strip from its left end (m), or 0 with no driver. @param {number} x */
    const wireTo = (x) => (driver ? path(driver, along(own.room, own.k, sOf(room, L.run, L.t0 + END + x)), L.z0, L.z1 - L.z0) * SLACK + 2 * SERVICE : 0);
    /** Whether that wire comes out of the wall inside the cabinet (over a window's header): shorter than in the wall alone. @param {number} x */
    const inside = (x) => !!driver && wireTo(x) < path(driver, along(own.room, own.k, sOf(room, L.run, L.t0 + END + x)), L.z0) * SLACK + 2 * SERVICE - 1e-9;
    let p0 = 0;
    /** @type {Set<"left" | "right">} */
    const ends = new Set();
    runs.forEach((secs, piece) => {
      const plen = secs.reduce((a, q) => a + q, 0) * cut;
      cuts.push(plen);
      /** The sections laid from one end: each one's left offset and its feed. @param {"left" | "right"} end */
      const lay = (end) => {
        let c = 0;
        return secs.map((q) => {
          const length = q * cut;
          const from = end === "left" ? p0 + c : p0 + plen - c - length;
          c += length;
          return { from, length, wire: wireTo(end === "left" ? from : from + length) };
        });
      };
      const left = lay("left");
      const right = lay("right");
      const sum = (/** @type {{ wire: number }[]} */ v) => v.reduce((a, x) => a + x.wire, 0);
      const end = sum(right) < sum(left) ? "right" : "left";
      ends.add(end);
      for (const x of end === "left" ? left : right) {
        if (inside(end === "left" ? x.from : x.from + x.length) && Number.isFinite(x.wire)) one.warnings.push(`${id}: a feed is over a window. Bring its wire out of the wall inside the cabinet, above the window's header, and down through a hole in the cabinet's bottom.`);
        const w = x.length * strip.wPerM;
        /** @type {Section["gauge"]} */
        let gauge = null;
        if (driver) {
          gauge = gaugeFor(x.wire, w / V, V);
          if (!gauge) one.error = Number.isFinite(x.wire) ? `${id}: ${x.wire.toFixed(1)} m of wire at ${(w / V).toFixed(2)} A drops more than ${DROP * 100}% even in 12 AWG. Put the driver nearer.` : `${id}: no way in the wall from the driver to it, past the doors and windows. Run the wire through the ceiling or floor, or put the driver on its side.`;
        }
        one.sections.push({ piece, end, from: x.from, length: x.length, watts: w, amps: w / V, wire: x.wire, gauge, driver: -1 });
      }
      p0 += plen;
    });
    one.feedEnd = ends.size > 1 ? "both" : ends.has("right") ? "right" : "left";
    if (one.error) {
      cuts.splice(cuts.length - runs.length, runs.length);
      continue;
    }
    runs.forEach((_, piece) => loads.push({ key: `${id}#${piece}`, watts: one.sections.filter((x) => x.piece === piece).reduce((a, x) => a + x.watts, 0) }));
    if (strip.data && driver) {
      // Each piece's data comes from its own controller, beside the drivers: its first feed's wire.
      one.data = Math.max(...runs.map((_, piece) => /** @type {Section} */ (one.sections.find((x) => x.piece === piece)).wire));
      if (one.data > DATA_M + 1e-9) one.warnings.push(`${id}: the data wire is ${one.data.toFixed(1)} m, over the ${DATA_M} m WS2814 runs without help. Add a signal amplifier at the controller, or put the controller nearer.`);
    }
  }

  // Pieces onto drivers: biggest first, each into the first with room. One lit length's pieces
  // never share a driver they were cut apart for (each needs its own).
  /** @type {Driver[]} */
  const drivers = [];
  for (const x of [...loads].sort((a, b) => b.watts - a.watts)) {
    const lid = x.key.split("#")[0];
    let d = drivers.find((y) => y.load + x.watts <= budget + 1e-9 && !y.sections.some((s) => s.split("#")[0] === lid));
    if (!d) {
      d = { watts: rating, load: 0, sections: [] };
      drivers.push(d);
    }
    d.load += x.watts;
    d.sections.push(x.key);
    const [, piece] = x.key.split("#");
    const l = lit.find((y) => y.id === lid);
    if (l) for (const s of l.sections) if (s.piece === Number(piece)) s.driver = drivers.indexOf(d);
  }

  // Reels: each piece cut whole from a reel (biggest first, into the first reel with room); a
  // piece longer than a reel is spliced.
  /** @type {number[]} */
  const left = [];
  let spliced = 0;
  for (const c of [...cuts].sort((a, b) => b - a)) {
    let rest = c;
    while (rest > strip.reelM + 1e-9) {
      left.push(0);
      rest -= strip.reelM;
      spliced++;
    }
    const i = left.findIndex((r) => r + 1e-9 >= rest);
    if (i >= 0) left[i] -= rest;
    else left.push(strip.reelM - rest);
  }
  const reels = left.length;

  // What to buy: strip, channel (each lit length less its ends), end caps, drivers, controllers, wire by gauge.
  const ok = lit.filter((l) => !l.error);
  const stripTotal = ok.reduce((s, l) => s + l.strip, 0);
  const channel = ok.reduce((s, l) => s + Math.max(0, l.span - 2 * END), 0);
  /** @type {Map<number, number>} */
  const wireBy = new Map();
  for (const l of ok) for (const s of l.sections) if (s.gauge) wireBy.set(s.gauge.awg, (wireBy.get(s.gauge.awg) ?? 0) + s.wire);
  const feet = (/** @type {number} */ m) => `${(m / FT).toFixed(1)} ft (${m.toFixed(2)} m)`;
  const buy = ok.length
    ? [
        { item: `${strip.label}: ${feet(stripTotal)} in ${cuts.length} piece${cuts.length === 1 ? "" : "s"}${spliced ? `, ${spliced} splice${spliced === 1 ? "" : "s"}` : ""}`, qty: `${reels} × ${strip.reelM} m reel` },
        { item: `Aluminium channel, at least ${strip.widthMm} mm inside, with diffuser`, qty: feet(channel) },
        { item: "Channel end caps", qty: `${2 * ok.length}` },
        { item: `Class 2 LED driver, ${V} V ${rating} W, listed`, qty: `${drivers.length}` },
        ...(strip.data ? [{ item: "SPI pixel controller for WS2814 RGBW, one on each driver (the strip comes without one)", qty: `${drivers.length}` }] : []),
        ...[...wireBy].sort((a, b) => b[0] - a[0]).map(([awg, m]) => ({ item: `CL2-rated cable, ${awg} AWG, ${strip.data ? "3 conductors (+, −, data) to each piece's first feed, 2 to the others" : "2 conductors"}`, qty: feet(m) })),
      ]
    : [];
  return { error: driverError, lit, drivers, driverWatts: rating, reels, buy };
}
