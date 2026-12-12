// @ts-check
// Doors and drawers that cannot open in the room (Rows and base frames). Pure: a cabinet's own
// fronts (cabinet.js frontZones), the other cabinets, the room's walls and appliance boxes in;
// the clashes out. Everything is in the cabinet's own axes, as runfill.js boxOf maps the model
// into them: x across from its left side, y 0 at its carcass front with the fronts at negative
// y, z up. Touching by half a millimetre is not a clash (TOL, row.js).
//
// Numbers: the swing is 90 degrees (a door blocked before that is plainly blocked). The drawer
// travels the length of the runner the plan chose (TANDEM 563H, full extension: cabinet.js
// RUNNERS). The clearance is 2 1/2 in (CLEARANCE, sources below). Pulls are not counted: the
// project's pull settings give no projection and no source quotes one, so a pull is flat.
//
// Sources for CLEARANCE (docs/research/blind-corner-sources.md and row-features-sources.md):
// JLC, where cabinets meet at a corner: "use filler strips to provide at least 2 1/2 inches of
// clearance in each direction" (for 3/4 in overlay doors with 1 in deep handles). Sutherland:
// a filler of at least 1 in is required. Decor: a filler holds the door and handle off the
// neighbouring cabinet or appliance. IKEA's 50 mm (Canada: 1 in) is not used here: the sources
// disagree and JLC's figure is the one the shop checks against.
import { invert, applyVector, TOUCH } from "./row.js";
import { boxOf, solidBlocker } from "./runfill.js";
import { frontProud } from "./trim.js";

const IN = 0.0254;
/** The gap a door or drawer front keeps from a neighbour that is deeper, a wall, or a corner (the Journal of Light Construction). */
export const CLEARANCE = 2.5 * IN;

/** One thing in a cabinet's way, in its own axes. `turned`: its fronts face across this cabinet's front
 * (a cabinet round a corner); `cab`: a cabinet (not a wall or an appliance box); `proud`: how far its
 * fronts stand out from its carcass (0 or absent for a wall or an appliance).
 * @typedef {{ name: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cab: boolean, turned: boolean, proud?: number }} Obstacle */
/** @typedef {import("./cabinet.js").Sizes} Sizes */
/** @typedef {import("./row.js").Cab} Cab */
/** @typedef {{ hinge: "left" | "right", x0: number, x1: number, z0: number, z1: number, y: number, pair: boolean, blind: boolean, no: number }} Leaf */
/** A front's rectangle in the cabinet's axes: x across, z up, on the plane y. @typedef {{ x0: number, x1: number, z0: number, z1: number, y: number }} Front */
/** @typedef {Front} Drawer */
/** @typedef {{ leaves: Leaf[], drawers: Drawer[], doorBands: number }} Zones */
/** The cabinet being checked: its name, its fronts, its runner (`travel` in metres, 0 without drawers) and the blind end's x range (null when not blind). @typedef {{ name: string, zones: Zones, travel: number, runner: string, blind: { x0: number, x1: number } | null }} Self */
/** One line for the panel: the clash, its reason, and the fix when there is one (the hinge side). @typedef {{ text: string, why: string, fix?: "hinge" }} Line */

const lap = (/** @type {number} */ a0, /** @type {number} */ a1, /** @type {number} */ b0, /** @type {number} */ b1) => Math.min(a1, b1) - Math.max(a0, b0);

/**
 * Everything in one cabinet's way, in its own axes: the other cabinets (their boxes with what
 * stands beside them and their fronts), and the room's solids (walls, appliance boxes: `min`,
 * `max` in the model). The cabinet itself is left out.
 * @param {Cab} own @param {(Cab & { sizes?: Sizes })[]} others @param {{ name: string, min: number[], max: number[] }[]} solids
 * @returns {Obstacle[]}
 */
export function obstaclesOf(own, others, solids) {
  const inv = invert(own.world);
  /** @type {Obstacle[]} */
  const out = [];
  for (const o of others) {
    if (o.id === own.id) continue;
    const proud = o.sizes ? frontProud(o.sizes) : 0;
    const b = boxOf(inv, o, true, proud, true);
    // Which way its front faces, in this cabinet's axes: across it when it is turned a quarter.
    const fwd = applyVector(inv, applyVector(o.world, [0, -1, 0]));
    out.push({ name: o.name, ...b, cab: true, turned: Math.abs(fwd[1]) < 0.5, proud });
  }
  for (const x of solids) out.push({ ...solidBlocker(own.world, x, x.name, true), cab: false, turned: false });
  return out;
}

/**
 * How far a drawer front can come out before it meets an obstacle in front of it: the front's
 * rectangle swept forward from its face. `at` is the travel that meets it; a hit is one that is
 * met inside the travel.
 * @param {Drawer} front @param {number} travel @param {Obstacle[]} obstacles @returns {{ ob: Obstacle, at: number } | null}
 */
export function drawerHit(front, travel, obstacles) {
  /** @type {{ ob: Obstacle, at: number } | null} */
  let best = null;
  for (const ob of obstacles) {
    if (!(ob.y0 < front.y - TOUCH)) continue;
    if (!(lap(front.x0, front.x1, ob.x0, ob.x1) > TOUCH && lap(front.z0, front.z1, ob.z0, ob.z1) > TOUCH)) continue;
    const at = Math.max(0, front.y - ob.y1);
    if (at < travel - TOUCH && (!best || at < best.at)) best = { ob, at };
  }
  return best;
}

/**
 * The door leaf's swing, in plan: a quarter disc about its hinge edge on the front plane, radius
 * the leaf's width, from closed to 90 degrees out in front. An obstacle is hit when its box
 * (clipped to the swing side) comes nearer the hinge than the radius.
 * @param {Leaf} leaf @param {Obstacle[]} obstacles @returns {{ ob: Obstacle, dist: number, radius: number } | null}
 */
export function doorHit(leaf, obstacles) {
  const hx = leaf.hinge === "left" ? leaf.x0 : leaf.x1;
  // Mirror a right hinge so the swing is always toward +x.
  const k = leaf.hinge === "left" ? 1 : -1;
  const radius = leaf.x1 - leaf.x0;
  /** @type {{ ob: Obstacle, dist: number } | null} */
  let best = null;
  for (const ob of obstacles) {
    if (!(lap(leaf.z0, leaf.z1, ob.z0, ob.z1) > TOUCH)) continue;
    const cy1 = Math.min(ob.y1, leaf.y);
    if (!(cy1 > ob.y0 + TOUCH)) continue;
    const a = k * (ob.x0 - hx);
    const b = k * (ob.x1 - hx);
    const u0 = Math.max(Math.min(a, b), 0);
    if (!(Math.max(a, b) > u0 + TOUCH)) continue;
    const dist = Math.hypot(u0, leaf.y - cy1);
    if (dist < radius - TOUCH && (!best || dist < best.dist)) best = { ob, dist };
  }
  return best ? { ...best, radius } : null;
}

/**
 * The nearest obstacle beside a leaf's edge on one side that is deeper than the front (a wall, an
 * appliance, a cabinet standing further out) or, with `turned`, a cabinet turned across. Null when
 * none. `gap` is the room between the edge and it (negative when they overlap).
 * @param {Front} leaf @param {"left" | "right"} side @param {Obstacle[]} obstacles @param {boolean} turned
 * @returns {{ ob: Obstacle, gap: number } | null}
 */
export function sideGap(leaf, side, obstacles, turned) {
  const edge = side === "right" ? leaf.x1 : leaf.x0;
  /** @type {{ ob: Obstacle, gap: number } | null} */
  let best = null;
  for (const ob of obstacles) {
    if (ob.turned !== turned) continue;
    if (!(ob.y0 < leaf.y - TOUCH)) continue;
    if (!(lap(leaf.z0, leaf.z1, ob.z0, ob.z1) > TOUCH && lap(ob.y0, ob.y1, leaf.y, 0) > TOUCH)) continue;
    const beyond = side === "right" ? ob.x1 > edge + TOUCH : ob.x0 < edge - TOUCH;
    if (!beyond) continue;
    const gap = side === "right" ? ob.x0 - edge : edge - ob.x1;
    if (!best || gap < best.gap) best = { ob, gap };
  }
  return best;
}

/** Whether a side is hard against something: closer than the clearance. @param {Leaf} leaf @param {"left" | "right"} side @param {Obstacle[]} obstacles */
const tight = (leaf, side, obstacles) => {
  const g = sideGap(leaf, side, obstacles, false);
  return g && g.gap < CLEARANCE - TOUCH ? g : null;
};

/**
 * The clashes of one cabinet's fronts, as lines for the panel (a line is one clash or one warning).
 * `say` writes a length. Blind corner bases: the corner neighbour, which stands in front of the
 * blind end by design, is left out of the door checks (a blind door is not flagged at its blind end).
 * @param {Self} self @param {Obstacle[]} obstacles @param {(m: number) => string} say @returns {Line[]}
 */
export function frontLines(self, obstacles, say) {
  /** @type {Line[]} */
  const out = [];
  const z = self.zones;
  const obs = self.blind ? obstacles.filter((ob) => !(ob.cab && lap(ob.x0, ob.x1, self.blind?.x0 ?? 0, self.blind?.x1 ?? 0) > TOUCH)) : obstacles;
  // Drawers, top first: a runner's full travel, and where the front meets what is in its way.
  const drawers = [...z.drawers].sort((a, b) => b.z1 - a.z1);
  if (self.travel > 0)
    drawers.forEach((f, i) => {
      const hit = drawerHit(f, self.travel, obs);
      if (!hit) return;
      out.push({
        text: `${self.name}: drawer ${i + 1} hits ${hit.ob.name} when pulled out`,
        why: `It runs ${say(self.travel)} (${self.runner}). It meets ${hit.ob.name} after ${say(hit.at)}, so the last ${say(self.travel - hit.at)} of its travel is blocked.`,
      });
    });
  // Doors: the swing, the pull side and the hinge side of a single leaf.
  for (const leaf of z.leaves) {
    const name = leaf.pair ? `${leaf.hinge === "left" ? "Left" : "Right"} door` : "Door";
    const label = z.doorBands > 1 ? `${name} ${leaf.no}` : name;
    const swing = doorHit(leaf, obs);
    if (swing) {
      const other = { ...leaf, hinge: /** @type {"left" | "right"} */ (leaf.hinge === "left" ? "right" : "left") };
      const clears = !leaf.pair && !leaf.blind && !doorHit(other, obs);
      out.push({
        text: `${self.name}: ${label} hits ${swing.ob.name} when opened`,
        why: `It swings ${say(swing.radius)} from its hinge edge, and ${swing.ob.name} is ${say(swing.dist)} from that edge in its path.`,
        ...(clears ? { fix: /** @type {"hinge"} */ ("hinge") } : {}),
      });
      continue;
    }
    if (leaf.pair || leaf.blind) continue;
    const pullSide = leaf.hinge === "left" ? "right" : "left";
    const pull = tight(leaf, pullSide, obs);
    if (pull) {
      // The other hinge side clears the pull, and is not hard itself: one button.
      const flipped = { ...leaf, hinge: /** @type {"left" | "right"} */ (leaf.hinge === "left" ? "right" : "left") };
      const clears = !tight(leaf, leaf.hinge, obs) && !doorHit(flipped, obs);
      out.push({
        text: `${self.name}: ${label}'s pull side is ${say(Math.max(0, pull.gap))} from ${pull.ob.name}`,
        why: `It needs ${say(CLEARANCE)} to open and pull clear of ${pull.ob.name}, which stands deeper than the front. The Journal of Light Construction, a builders' trade magazine, gives 2 1/2 in at an inside corner. Pulls are not counted.`,
        ...(clears ? { fix: /** @type {"hinge"} */ ("hinge") } : {}),
      });
    }
    const hinge = sideGap(leaf, leaf.hinge, obs, false);
    if (hinge && hinge.gap < CLEARANCE - TOUCH)
      out.push({
        text: `${self.name}: ${label}'s hinge side is ${say(Math.max(0, hinge.gap))} from ${hinge.ob.name}: add a filler`,
        why: `The hinges need ${say(CLEARANCE)} at the hinge edge to open clear of ${hinge.ob.name}, which stands deeper than the front. The Journal of Light Construction, a builders' trade magazine, gives 2 1/2 in; Sutherlands, a lumber yard, asks a filler of at least 1 in in its cabinet install guide.`,
      });
  }
  // A cabinet turned across the corner from one of the fronts, nearer than the clearance. The clearance is a filler's
  // width (JLC: "a 2 1/2-inch filler strip on each side"), so it is measured to the turned cabinet's carcass: its own
  // fronts, which stand out toward this one, are added back.
  const fronts = [...z.leaves.map((l) => ({ ...l, label: z.doorBands > 1 ? `door ${l.no}` : "door" })), ...drawers.map((d, i) => ({ ...d, label: `drawer ${i + 1}` }))];
  for (const f of fronts) {
    const corner = sideGap(f, "right", obs, true) ?? sideGap(f, "left", obs, true);
    const gap = corner ? corner.gap + (corner.ob.proud ?? 0) : Infinity;
    if (!corner || gap >= CLEARANCE - TOUCH) continue;
    out.push({
      text: `${self.name}: ${corner.ob.name} stands at the inside corner, ${say(Math.max(0, gap))} from its ${f.label}`,
      why: `Fronts that meet at a corner need ${say(CLEARANCE)} of filler between this ${f.label} and ${corner.ob.name}'s carcass. The Journal of Light Construction, a builders' trade magazine, puts a 2 1/2 in filler strip on each side; Decor Cabinets, a cabinet maker, says a filler holds the door and handle off the neighbour. Its fronts face across this one's.`,
    });
    break;
  }
  return out;
}
