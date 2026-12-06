// @ts-check
// Design tips 6 and 7, and what 8 and 9 reuse: how much countertop is beside a sink or an appliance. Countertop is the base
// cabinets of the runs on a wall (and a dishwasher a top runs over), joined where they touch; it stops at an appliance opening,
// at the end of the wall, or at the inside corner where a run on the next wall meets it (that run's counter front).

import { apply, project, TOL } from "./room.js";
import { stopAt } from "./tipscorner.js";
import { WHY } from "./tipswhy.js";

/** @typedef {import("./tipsctx.js").Ctx} Ctx */
/** @typedef {import("./tipsgeo.js").Entry} Entry */
/** @typedef {import("./tipscorner.js").Corner} Corner */
/** @typedef {{ text: string, more: string }} Tip */
/** An inside corner a side of countertop reaches: the run that meets it and where on this wall the inside corner is. @typedef {{ partner: Entry, inside: number }} Reach */

const IN = 0.0254;
/** `x` is at least `lim` (a tape's reading, within half a millimetre). @param {number} x @param {number} lim */
export const atLeast = (x, lim) => x >= lim - TOL;

/** The countertop each side of the span `lo` to `hi` on a run's wall: its length, and the corner it reaches (the 3 in rule needs it).
 * @param {Ctx} x @param {Entry} e @param {number} lo @param {number} hi */
export function sides(x, e, lo, hi) {
  const key = e.run.wall;
  const ivs = x.ivs.get(key) ?? [];
  const l = ivs.find(([a, b]) => a <= lo + TOL && b >= lo - TOL);
  const r = ivs.find(([a, b]) => a <= hi + TOL && b >= hi - TOL);
  const sLo = stopAt(x.cs, key, e.g.len, "lo", ["base"]);
  const sHi = stopAt(x.cs, key, e.g.len, "hi", ["base"]);
  /** @type {Reach | null} */
  const cornerLo = l && sLo.partner && l[0] <= sLo.at + TOL ? { partner: sLo.partner, inside: sLo.at } : null;
  /** @type {Reach | null} */
  const cornerHi = r && sHi.partner && r[1] >= sHi.at - TOL ? { partner: sHi.partner, inside: sHi.at } : null;
  return { left: l ? Math.max(0, lo - Math.max(l[0], sLo.at)) : 0, right: r ? Math.max(0, Math.min(r[1], sHi.at) - hi) : 0, cornerLo, cornerHi };
}

/** The countertop on the return: along the run that meets this wall's corner, from the inside corner to its next opening or end.
 * @param {Ctx} x @param {Entry} here the run the corner is reached from @param {Reach} c @param {"lo" | "hi"} end */
function onReturn(x, here, c, end) {
  const pk = c.partner.run.wall;
  const pg = c.partner.g;
  const ivs = x.ivs.get(pk) ?? [];
  if (end === "lo") {
    const inside = pg.len - here.front;
    const iv = ivs.find(([a, b]) => a < inside - TOL && b >= inside - TOL);
    return iv ? inside - Math.max(iv[0], stopAt(x.cs, pk, pg.len, "lo", ["base"]).at) : 0;
  }
  const inside = here.front;
  const iv = ivs.find(([a, b]) => a <= inside + TOL && b > inside + TOL);
  return iv ? Math.min(iv[1], stopAt(x.cs, pk, pg.len, "hi", ["base"]).at) - inside : 0;
}

/** Tip 6: a sink with 24 in (610 mm) of countertop one side and 18 in (457 mm) the other. Three inches to an inside corner counts as 24
 * when the return has 21 in (533 mm) or less. @param {Ctx} x @returns {Tip[]} */
export function sinkTips(x) {
  /** @type {Tip[]} */
  const out = [];
  for (const e of x.es.filter((r) => r.run.kind === "base"))
    for (const c of e.cabs) {
      if (!c.cab.sink) continue;
      const { min, max } = c.cab.sink;
      const ss = [[min[0], min[1]], [max[0], min[1]], [max[0], max[1]], [min[0], max[1]]].map(([a, b]) => project(e.g, /** @type {[number, number]} */ (apply(c.cab.world, [a, b, min[2]]).slice(0, 2))).s);
      const lo = Math.min(...ss);
      const hi = Math.max(...ss);
      const s = sides(x, e, lo, hi);
      const corner = (/** @type {number} */ len, /** @type {Reach | null} */ at, /** @type {"lo" | "hi"} */ end) => atLeast(len, 24 * IN) || (!!at && atLeast(len, 3 * IN) && onReturn(x, e, at, end) <= 21 * IN + TOL);
      const ok = (corner(s.left, s.cornerLo, "lo") && atLeast(s.right, 18 * IN)) || (corner(s.right, s.cornerHi, "hi") && atLeast(s.left, 18 * IN));
      if (!ok) out.push({ text: `Sink in ${c.label}: ${x.fmt(s.left)} of countertop on one side, ${x.fmt(s.right)} on the other. The kitchen planning guideline wants a landing area (a place to set things down) of 24 in (610 mm) on one side and 18 in (457 mm) on the other.`, more: WHY.sink });
    }
  return out;
}

/** Tip 7: a range (cooking surface) with 12 in (305 mm) of countertop one side and 15 in (381 mm) the other. @param {Ctx} x @returns {Tip[]} */
export function cooktopTips(x) {
  /** @type {Tip[]} */
  const out = [];
  for (const e of x.es)
    for (const p of e.apps) {
      if (p.a.kind !== "range") continue;
      const s = sides(x, e, p.space[0], p.space[1]);
      if (!((atLeast(s.left, 12 * IN) && atLeast(s.right, 15 * IN)) || (atLeast(s.left, 15 * IN) && atLeast(s.right, 12 * IN))))
        out.push({ text: `${p.a.name}: ${x.fmt(s.left)} of countertop on one side, ${x.fmt(s.right)} on the other. The kitchen planning guideline wants a landing area (a place to set a pan down) of 12 in (305 mm) on one side and 15 in (381 mm) on the other.`, more: WHY.cooktop });
    }
  return out;
}
