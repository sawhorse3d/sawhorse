// Mate's fit: the one move that lays a face flush on another. The face to move has a point `a`
// (the point clicked on it) and an outward normal `n1`; the target face has the point `b`
// clicked on it and its outward normal `n2`. The moved part ends with its face's normal
// pointing the opposite way to `n2` (the two faces touch, facing each other) and `a` on `b`
// in plan: two upright faces meet without the part going up or down, so a cabinet mated to a
// wall keeps the floor (or the base frame) it stands on, whatever heights the two clicks were at.
//
// Upright faces (both normals level, i.e. vertical planes) turn about the blue axis only and
// move in plan only; level faces (both normals vertical) only move, `a` onto `b`; anything else
// is refused and nothing moves.
// Pure: no DOM, no kernel, unit-tested in mateFit.test.ts.
import type { V3, Xform } from "../kernel/types";
import { add, sub, unit } from "./draw";
import { rotation, translation } from "./xform";

/** How far a normal may lean off the level or the upright and still count as one. */
export const FACE_TOL = 1e-6;

export const MATE_REFUSAL = "Mate needs both faces upright, or both level.";
export const SAME_WAY_REFUSAL = "Those faces face the same way: Mate would have to turn the part over.";

export type Fit = { ok: true; xform: Xform } | { ok: false; why: string };

/** The transform that puts the moving face flush on the target face: `a` lands on `b` (in plan, for upright faces). */
export function mateFit(a: V3, n1: V3, b: V3, n2: V3): Fit {
  const m1 = unit(n1);
  const m2 = unit(n2);
  const upright1 = Math.abs(m1[2]) <= FACE_TOL;
  const upright2 = Math.abs(m2[2]) <= FACE_TOL;
  const level1 = Math.abs(m1[2]) >= 1 - FACE_TOL;
  const level2 = Math.abs(m2[2]) >= 1 - FACE_TOL;
  if (upright1 && upright2) {
    // Turn about the blue axis through `a` until the moving normal points at -n2, then carry
    // `a` to `b` in plan: the heights of the two clicks are not the part's business, so it keeps
    // its own. The turn is the one angle that does it: the normals' bearings differ by it.
    const turn = Math.atan2(-m2[1], -m2[0]) - Math.atan2(m1[1], m1[0]);
    const r = rotation(a, [0, 0, 1], turn);
    const d = sub(b, a);
    return { ok: true, xform: { linear: r.linear, translation: add(r.translation, [d[0], d[1], 0]) } };
  }
  if (level1 && level2) {
    // Level faces: only a move. The normals must already be opposite, or the part would need
    // turning over.
    if (m1[2] * m2[2] > 0) return { ok: false, why: SAME_WAY_REFUSAL };
    return { ok: true, xform: translation(sub(b, a)) };
  }
  return { ok: false, why: MATE_REFUSAL };
}
