// @ts-check
// Design tips 8 and 9: a refrigerator's landing and a dishwasher's place (its distance from a sink, its standing room to a
// cabinet at a right angle). Pure; tips.js reads it.

import { applianceBox, apply, at, project, TOL } from "./room.js";
import { stopAt } from "./tipscorner.js";
import { polyGap } from "./tipsgeo.js";
import { facing } from "./tipsaisle.js";
import { atLeast, sides } from "./tipsland.js";
import { WHY } from "./tipswhy.js";

/** @typedef {import("./tipsctx.js").Ctx} Ctx */
/** @typedef {{ text: string, more: string }} Tip */

const IN = 0.0254;

/** Tip 8: a refrigerator with less than 15 in (381 mm) of countertop beside it on both sides (the model does not know the handle
 * side), and none across within 48 in (1219 mm) of its front. @param {Ctx} x @returns {Tip[]} */
export function fridgeTips(x) {
  /** @type {Tip[]} */
  const out = [];
  for (const e of x.es)
    for (const p of e.apps) {
      if (p.a.kind !== "refrigerator") continue;
      const s = sides(x, e, p.space[0], p.space[1]);
      if (atLeast(s.left, 15 * IN) || atLeast(s.right, 15 * IN)) continue;
      const across = facing(x, e).some((f) => {
        if (f.d - p.a.depth > 48 * IN + TOL) return false;
        return (x.ivs.get(f.g.i) ?? []).some(([a, b]) => {
          const [c, d] = [a, b].map((v) => project(e.g, at(f.g, v)).s).sort((m, n) => m - n);
          return atLeast(b - a, 15 * IN) && Math.min(d, p.s[1]) - Math.max(c, p.s[0]) > TOL;
        });
      });
      if (!across) out.push({ text: `${p.a.name}: ${x.fmt(s.left)} and ${x.fmt(s.right)} of countertop beside it. The kitchen planning guideline wants a 15 in (381 mm) landing area on the handle side; the room does not know the handle side, so either side counts.`, more: WHY.fridge });
    }
  return out;
}

/** Tip 9: a dishwasher more than 36 in (914 mm) from the nearest sink edge, or with less than 21 in (533 mm) of standing room to a run
 * at a right angle. @param {Ctx} x @returns {Tip[]} */
export function dishwasherTips(x) {
  /** @type {Tip[]} */
  const out = [];
  const sinks = x.es.flatMap((e) => e.cabs.flatMap((c) => (c.cab.sink ? [c.cab] : []))).map((cab) => {
    const { min, max } = /** @type {NonNullable<typeof cab.sink>} */ (cab.sink);
    return [[min[0], min[1]], [max[0], min[1]], [max[0], max[1]], [min[0], max[1]]].map(([a, b]) => /** @type {[number, number]} */ (apply(cab.world, [a, b, min[2]]).slice(0, 2)));
  });
  for (const e of x.es)
    for (const p of e.apps) {
      if (p.a.kind !== "dishwasher") continue;
      /** @type {string[]} */
      const says = [];
      const box = applianceBox(x.room, p.a)?.box.poly;
      const far = box && sinks.length ? Math.min(...sinks.map((s) => polyGap(box, s))) : 0;
      if (far > 36 * IN + TOL) says.push(`${x.fmt(far)} from the nearest sink`);
      const lo = stopAt(x.cs, e.run.wall, e.g.len, "lo", ["base", "tall"]);
      const hi = stopAt(x.cs, e.run.wall, e.g.len, "hi", ["base", "tall"]);
      /** @type {number[]} */
      const room = [lo.partner ? p.s[0] - lo.at : Infinity, hi.partner ? hi.at - p.s[1] : Infinity];
      const least = Math.min(...room);
      if (least < 21 * IN - TOL) says.push(`${x.fmt(Math.max(0, least))} of standing room to the cabinet at a right angle`);
      if (says.length) out.push({ text: `${p.a.name}: ${says.join(", ")}. The kitchen planning guideline puts a dishwasher within 36 in (914 mm) of the sink, with 21 in (533 mm) of standing space clear of the cabinets at a right angle to it.`, more: WHY.dishwasher });
    }
  return out;
}
