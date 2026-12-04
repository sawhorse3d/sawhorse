// @ts-check
// Pull-out trays: drawer boxes with no faces, on the drawers' own runners. Behind a door they run on strips of carcass
// plywood, so the box passes the open hinge, and start a little back, clear of the hinge's cup. With no door they run on
// the sides. Sources: docs/research/pullout-pantry-sources.md. Pure: cabinet.js makes the parts.
const MM = 0.001;

/** An open CLIP top 110 hinge stands 21.5 mm into the opening (Blum's CLIP top brochure p. 21); 1 mm more. */
export const HINGE_IN = 22.5 * MM;
/** A tray behind a door starts this far back: the hinge's cup stands 3.2 mm off the door, 6.4 with INSERTA (same page). */
const BEHIND_DOOR = 7 * MM;

/** @typedef {{ n: number, x: number, y: number, z: number, inside: number, opening: number, strip: number, runner: import("./cabinet.js").RunnerLength }} Tray */

/**
 * Every tray, and the strips its runners are on. Throws what cannot be built, saying what to change.
 * @param {{
 *   zones: { z0: number, z1: number, inside: string, count: number, door: boolean }[], high: number, t: number, innerW: number, side: number,
 *   insideDeduct: number, minInside: number, screwHeight: number, bottomClearance: number, heightDeduct: number,
 *   runner: (back: number) => import("./cabinet.js").RunnerLength, say: (m: number) => string,
 * }} o `side`: the box's side thickness; `runner`: the longest that fits with the tray that far back
 * @returns {{ trays: Tray[], strips: { z0: number, z1: number, long: number, trays: number[] }[] }}
 */
export function trayPlan(o) {
  /** @type {Tray[]} */
  const trays = [];
  /** @type {{ z0: number, z1: number, long: number, trays: number[] }[]} */
  const strips = [];
  for (const zone of o.zones) {
    if (zone.inside !== "trays") continue;
    const strip = zone.door ? o.t : 0;
    const y = zone.door ? BEHIND_DOOR : 0;
    const inside = o.innerW - 2 * strip - o.insideDeduct * MM;
    if (!(inside >= o.minInside * MM)) throw new Error(`The pull-out trays are too narrow: the runners' locking devices need ${o.say(o.minInside * MM)} inside. Make the cabinet wider.`);
    const x = o.t + (o.innerW - inside) / 2 - o.side;
    if (zone.door && x - o.t < HINGE_IN) throw new Error(`The pull-out trays would hit the open hinges: use thicker carcass stock or thinner drawer box stock, or no door on that section.`);
    const runner = o.runner(y);
    const pitch = (zone.z1 - zone.z0) / zone.count;
    if (!(o.high >= 60 * MM)) throw new Error("The trays' sides must be at least 60 mm (2 3/8 in) tall for the runners' hooks.");
    if (o.high + o.heightDeduct * MM > pitch + 1e-9) throw new Error(`${zone.count} trays ${o.say(o.high)} tall do not fit in ${o.say(zone.z1 - zone.z0)}: use fewer, or make that section taller.`);
    for (let k = 0; k < zone.count; k++) {
      const opening = zone.z0 + k * pitch;
      const n = trays.length + 1;
      trays.push({ n, x, y, z: opening + o.bottomClearance * MM, inside, opening, strip, runner });
      // Twice as tall as the runner's screws are high: they are in its middle. And past the last of them.
      if (strip) strips.push({ z0: opening, z1: opening + 2 * o.screwHeight * MM, long: y + Math.max(runner.nl, runner.screws[runner.screws.length - 1] + 10) * MM, trays: [n] });
    }
  }
  return { trays, strips };
}
