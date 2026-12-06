// @ts-check
// Design tips 1 to 3: where a run ends at a wall (a gap to scribe or fill), and an inside corner where two runs meet.
// The room's own `spansLeft` finds the gaps. Each tip appears once for each wall end, once for each corner.

import { applianceBox, bareName, footprint, ON_WALL, spansLeft, TOL, wallName } from "./room.js";
import { built, onFace, pointGap } from "./tipsgeo.js";
import { WHY } from "./tipswhy.js";

/** @typedef {import("./tipsctx.js").Ctx} Ctx */
/** @typedef {{ text: string, more: string }} Tip */

const IN = 0.0254;
/** A gap up to a 2 in filler (BK-BF) is scribed or filled; AWS-10 p. 290 keeps the scribe itself at or under 1-1/2 in. Over this, up to MIN, is dead space. */
const SCRIBE = 2 * IN;
/** The narrowest run worth making (room.js MIN_RUN): a gap at or over it is a cabinet's width. */
const MIN = 9 * IN;
/** A cabinet named like one of these fills a corner (blind, lazy susan, carousel, diagonal): the room does not know a corner unit otherwise. */
const CORNER_UNIT = /blind|susan|carousel|diagonal|corner/i;

/** Tips 1 and 2: the free space at either end of a wall, up to the first cabinet or appliance, when no door or walkway is in it. @param {Ctx} x @returns {Tip[]} */
export function wallEnds(x) {
  /** @type {Tip[]} */
  const out = [];
  for (const key of new Set(x.es.map((e) => e.run.wall))) {
    const on = onFace(x.es, key).filter(built);
    if (typeof key !== "number" || !on.length) continue;
    const g = on[0].g;
    const free = spansLeft(g.len, on.flatMap((e) => [...e.cabs.map((c) => c.s), ...e.apps.map((p) => p.s), ...e.blocks]));
    const ends = [free.find(([a]) => a <= TOL), free.find(([, b]) => b >= g.len - TOL)].filter((s) => !!s && s[1] - s[0] < g.len - TOL);
    for (const [a, b] of /** @type {[number, number][]} */ (ends)) {
      if (x.room.openings.some((o) => o.wall === g.i && o.kind !== "window" && o.from < b - TOL && o.to > a + TOL)) continue;
      const L = b - a;
      const where = `${x.fmt(L)} left at wall ${wallName(g.i)}`;
      if (L <= SCRIBE + TOL) out.push({ text: `${where}: the end cabinet or a filler scribes to the wall; AWS-10 keeps a scribe at or under 1-1/2 in (38.1 mm), BK-BF fillers are 2 in or more.`, more: WHY.wallEnd });
      else if (L < MIN - TOL) out.push({ text: `${where}: a filler of ${x.fmt(L)}, or make the end cabinet ${x.fmt(L)} wider. BLUM-HNG: a door is good to 600 mm (23 5/8 in), wider takes an extra hinge; no drawer width limit was found.`, more: WHY.deadSpace });
    }
  }
  return out;
}

/** Tip 3: an inside corner where two runs meet and no corner unit or appliance stands in it: empty, or a plain cabinet. @param {Ctx} x @returns {Tip[]} */
export function cornerTips(x) {
  /** @type {Tip[]} */
  const out = [];
  const seen = new Set();
  const cabs = x.es.flatMap((e) => e.cabs.map((c) => c.cab));
  for (const c of x.cs) {
    if (seen.has(`${c.i}|${c.j}`) || !(built(c.a) || built(c.b))) continue;
    seen.add(`${c.i}|${c.j}`);
    const filled = cabs.some((cab) => CORNER_UNIT.test(bareName(cab.name)) && pointGap(footprint(cab).corners, c.p) <= ON_WALL + TOL);
    const appliance = x.es.some((e) => e.apps.some((p) => { const b = applianceBox(x.room, p.a); return !!b && pointGap(b.box.poly, c.p) <= ON_WALL + TOL; }));
    if (filled || appliance) continue;
    out.push({ text: `Corner between runs ${c.a.run.id} and ${c.b.run.id}: say what fills it (a blind corner, a lazy susan or a dead corner). NKBA-KPG 29 wants a storage device in one corner cabinet; JLC-SC leaves 2 1/2 in of filler each way beside a drawer or appliance.`, more: WHY.corner });
  }
  return out;
}
