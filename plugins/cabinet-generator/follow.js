// @ts-check
// Which base frames a transform carries, which it refits, and where a cabinet that lands flush
// with a frame joins it. Pure: the model, the storage and the batch are in main.js. The
// transform is the one the person is committing (Move, Rotate ...): the app applies it to each
// node in its parent's axes (node.transform = transform . node.transform), so a frame and the
// cabinets on it, under the same parent, move by the same transform and keep their relation.
import { compose, invert, rigid, rowOf, TOUCH, unturned } from "./row.js";

/** @typedef {import("./row.js").Frame} Frame */
/** A cabinet of ours where it stands (main.js placed()). @typedef {import("./main.js").Placed} PlacedCab */
/** A base frame where it stands (main.js placedBases()). @typedef {import("./main.js").PlacedBase} PlacedBase */

/** The cabinet's box stands on the frame: turned its way, its bottom on the frame's top, its back on the frame's back line, and over the frame's length.
 * @param {PlacedBase} base @param {PlacedCab} c */
export function standsOn(base, c) {
  const r = compose(invert(base.world), c.world);
  if (!unturned(r)) return false;
  const [x, y, z] = r.translation;
  return Math.abs(z - base.sizes.height) < TOUCH && Math.abs(y + c.depth - base.kept.depth) < TOUCH && x < base.kept.length - TOUCH && x + c.width > TOUCH;
}

/** The cabinet lands flush with the frame's end (its right end at the frame's left end, or its left end at the frame's right end), on the frame's top and back line.
 * @param {PlacedBase} base @param {PlacedCab} c */
export function landsFlush(base, c) {
  const r = compose(invert(base.world), c.world);
  if (!unturned(r)) return false;
  const [x, y, z] = r.translation;
  return Math.abs(z - base.sizes.height) < TOUCH && Math.abs(y + c.depth - base.kept.depth) < TOUCH && (Math.abs(x - base.kept.length) < TOUCH || Math.abs(x + c.width) < TOUCH);
}

/** Whether two places of a cabinet are the same on frame `f` (along it, across it and up).
 * @param {PlacedBase} f @param {PlacedCab} a @param {PlacedCab} b */
function sameSpot(f, a, b) {
  const p = compose(invert(f.world), a.world).translation;
  const q = compose(invert(f.world), b.world).translation;
  return [0, 1, 2].every((i) => Math.abs(p[i] - q[i]) < TOUCH);
}

/** Where a node is after the transform, from its parent's world and its own frame. @param {{ parent: Frame, node: import("sawhorse").Node, frame: Frame }} x @param {Frame} xform */
export const afterWorld = (x, xform) => compose(compose(x.parent, compose(xform, /** @type {Frame} */ (x.node.transform))), x.frame);

/**
 * What the transform does to the base frames, given the cabinets and frames where they stand.
 *  - `translate`: frames under only the cabinets that moved (all of them), with nothing else
 *    changed: the same transform is applied to the frame (its parts are not cut again).
 *  - `rebuild`: frames whose cabinets changed (one left, one moved within the run, one landed on
 *    it or joined it): each row of what is left (and joined) gets a frame, planned by the
 *    existing fitter (main.js). `old` is the frame it replaces (null: a cabinet's own new frame).
 *  - `refused`: one line why nothing may be done (a toe kick the rebuild would have to cut).
 * A frame the person moved itself is left alone, as before.
 * @param {{ cabs: PlacedCab[], bases: PlacedBase[], moved: Set<number>, xform: Frame }} q
 * @returns {{ refused: string | null, translate: number[], rebuild: { cabs: PlacedCab[], old: { base: PlacedBase, world: Frame } | null }[] }}
 */
export function planFollow({ cabs, bases, moved, xform }) {
  /** Cabinets after the transform (the moved ones; the rest as they are). @type {PlacedCab[]} */
  const A = cabs.map((c) => (moved.has(c.id) ? { ...c, world: afterWorld(c, xform) } : c));
  /** The cabinets a frame stands under, in the frame's world `world`, among `list`. @param {PlacedBase} f @param {Frame} world @param {PlacedCab[]} list */
  const standing = (f, world, list) => list.filter((c) => c.node.parent === f.node.parent && standsOn({ ...f, world }, c));
  /** @param {PlacedCab[]} a @param {PlacedCab[]} b */
  const sameSet = (a, b) => a.length === b.length && a.every((x) => b.some((y) => y.id === x.id));

  // Frames the person did not move, whose cabinets all moved, and still stand under them after: they go with the transform.
  const translate = new Set();
  for (const f of bases) {
    if (moved.has(f.id)) continue;
    const before = standing(f, f.world, cabs);
    if (before.length && before.every((c) => moved.has(c.id)) && sameSet(standing(f, afterWorld(f, xform), A), before)) translate.add(f.id);
  }
  /** Each frame where it is after the transform (moved ones, and translated ones, go with it). @type {Map<number, PlacedBase & { world: Frame }>} */
  const after = new Map();
  for (const f of bases) after.set(f.id, { ...f, world: moved.has(f.id) || translate.has(f.id) ? afterWorld(f, xform) : f.world });

  // Moved cabinets that stand under no frame: each lands flush with a frame (it joins it) or gets a frame of its own.
  const orphans = A.filter((c) => moved.has(c.id) && ![...after.values()].some((f) => standing(f, f.world, [c]).length));
  /** @type {Map<number, PlacedCab[]>} */
  const joins = new Map();
  const own = [];
  for (const c of orphans) {
    const to = [...after.values()].find((f) => !moved.has(f.id) && c.node.parent === f.node.parent && landsFlush(f, c));
    if (to) joins.set(to.id, [...(joins.get(to.id) ?? []), c]);
    else own.push(c);
  }

  /** @type {{ cabs: PlacedCab[], old: { base: PlacedBase, world: Frame } | null }[]} */
  const rebuild = [];
  // Own frames: the moved cabinets in a row that no frame holds, each row one frame.
  const taken = new Set();
  for (const c of own) {
    if (taken.has(c.id)) continue;
    const row = rowOf(own, c.id);
    for (const r of row) taken.add(r.id);
    rebuild.push({ cabs: row, old: null });
  }
  // Frames the transform changes: what stands under them now (and what joins) is refit, as rows.
  for (const f of bases) {
    if (moved.has(f.id) || translate.has(f.id)) continue;
    const was = standing(f, f.world, cabs);
    const now = standing(f, f.world, A);
    const joined = joins.get(f.id) ?? [];
    // A moved cabinet still under it moves the frame's layout only if it changed its place along the frame.
    const shifted = now.some((c) => moved.has(c.id) && !sameSpot(f, cabs.find((x) => x.id === c.id) ?? c, c));
    if (!joined.length && sameSet(was, now) && !shifted) continue;
    const all = [...now, ...joined.filter((j) => !now.some((n) => n.id === j.id))];
    if (!all.length) continue;
    const old = { base: f, world: f.world };
    const seen = new Set();
    for (const c of all) {
      if (seen.has(c.id)) continue;
      const row = rowOf(all, c.id);
      for (const r of row) seen.add(r.id);
      rebuild.push({ cabs: row, old });
    }
  }

  let refused = null;
  for (const r of rebuild) {
    const kick = r.cabs.find((c) => c.sizes.base === "toekick");
    if (kick) refused = `${kick.name} has a toe kick: its base frame cannot be made again around it. Move it with its frame, or take the kick out first.`;
  }
  // A scale, a mirror or a skew is not carried by a frame: refused where a frame would follow it.
  if (!rigid(xform) && (translate.size || rebuild.length)) refused = "A cabinet with a base frame cannot be scaled or mirrored: its frame would not follow. Undo it, or take the frame off first.";
  return { refused, translate: [...translate], rebuild };
}
