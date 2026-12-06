import { describe, expect, it } from "vitest";
import type { V3 } from "../kernel/types";
import { MATE_REFUSAL, SAME_WAY_REFUSAL, mateFit } from "./mateFit";
import { applyX, mulVec } from "./xform";

const close = (a: V3, b: V3, d = 9) => a.forEach((x, k) => expect(x).toBeCloseTo(b[k], d));
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Independent check of a fit: the moving point lands on the target point (in plan for two
 * upright faces, which keep the part's height), the moving face's normal turns to face the
 * target's back, and every point of the moving face ends on the target plane. The face's own
 * points are taken from two directions across it. */
function check(a: V3, n1: V3, b: V3, n2: V3, x: ReturnType<typeof mateFit>) {
  if (!x.ok) throw new Error(x.why);
  const m = x.xform;
  const upright = Math.abs(norm(n1)[2]) < 1e-9 && Math.abs(norm(n2)[2]) < 1e-9;
  close(applyX(m, a), upright ? [b[0], b[1], a[2]] : b);
  const turned = mulVec(m.linear, norm(n1));
  close(turned, norm(n2).map((c) => -c) as V3);
  // Two vectors lying in the moving face's plane (both square to n1).
  const n = norm(n1);
  const t = Math.abs(n[2]) < 0.9 ? norm([n[1], -n[0], 0]) : norm([0, n[2], -n[1]]);
  const s: V3 = [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]];
  for (const p of [
    [a[0] + 0.7 * t[0], a[1] + 0.7 * t[1], a[2] + 0.7 * t[2]],
    [a[0] - 1.3 * s[0], a[1] - 1.3 * s[1], a[2] - 1.3 * s[2]],
  ] as V3[]) {
    expect(dot(norm(n2), sub(applyX(m, p), b))).toBeCloseTo(0, 9);
  }
}

describe("mateFit", () => {
  it("turns an upright face about the blue axis only, and puts it flush", () => {
    // A cabinet's side faces +x; the wall's inside face faces -y (into the room).
    const a: V3 = [0.2, 0.5, 0.3];
    const n1: V3 = [1, 0, 0];
    const b: V3 = [2, 4, 0.1];
    const n2: V3 = [0, -1, 0];
    const x = mateFit(a, n1, b, n2);
    check(a, n1, b, n2, x);
    if (!x.ok) return;
    // Turn about z only: the z row and column are the blue axis.
    expect(x.xform.linear[2]).toEqual([0, 0, 1]);
    expect(x.xform.linear[0][2]).toBeCloseTo(0, 12);
    expect(x.xform.linear[1][2]).toBeCloseTo(0, 12);
  });

  it("an upright face already facing the target's back is only moved, in plan", () => {
    const x = mateFit([0, 0, 0], [0, 1, 0], [3, 3, 3], [0, -1, 0]);
    if (!x.ok) throw new Error(x.why);
    expect(x.xform.linear).toEqual([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]);
    close(applyX(x.xform, [0, 0, 0]), [3, 3, 0]);
  });

  it("two upright faces clicked at different heights: the part keeps its height", () => {
    // A cabinet's back clicked 0.3 up, the wall clicked 0.4 up: the back meets the wall, the
    // cabinet's bottom stays where it was (on its floor or its base frame).
    const x = mateFit([0.5, 0.2, 0.3], [0, 1, 0], [2, 4, 0.4], [0, -1, 0]);
    if (!x.ok) throw new Error(x.why);
    expect(x.xform.translation[2]).toBe(0);
    close(applyX(x.xform, [0.5, 0.2, 0.3]), [2, 4, 0.3]);
    close(applyX(x.xform, [0.5, 0.2, 0]), [2, 4, 0]);
    // The same with a turn: the blue-axis rotation adds no height either.
    const y = mateFit([0.5, 0.2, 0.3], [1, 0, 0], [2, 4, 1.9], [0, -1, 0]);
    if (!y.ok) throw new Error(y.why);
    expect(y.xform.translation[2]).toBeCloseTo(0, 12);
    expect(applyX(y.xform, [0.5, 0.2, 0.3])[2]).toBeCloseTo(0.3, 12);
  });

  it("two faces both facing +x: the part turns a half turn (its back to the wall)", () => {
    const a: V3 = [1, 1, 0];
    const b: V3 = [-2, 0, 5];
    const x = mateFit(a, [1, 0, 0], b, [1, 0, 0]);
    check(a, [1, 0, 0], b, [1, 0, 0], x);
    if (x.ok) expect(x.xform.linear[0][0]).toBeCloseTo(-1, 12);
  });

  it("a level face is moved onto a level face (bottom onto top), with no turn", () => {
    // A cabinet's bottom faces -z; a frame's top faces +z.
    const a: V3 = [0.5, 0.5, 0];
    const b: V3 = [1.5, 2.5, 0.9];
    const x = mateFit(a, [0, 0, -1], b, [0, 0, 1]);
    check(a, [0, 0, -1], b, [0, 0, 1], x);
    if (!x.ok) return;
    expect(x.xform.linear).toEqual([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]);
  });

  it("refuses two level faces that face the same way, and moves nothing", () => {
    expect(mateFit([0, 0, 0], [0, 0, 1], [0, 0, 1], [0, 0, 1])).toEqual({ ok: false, why: SAME_WAY_REFUSAL });
  });

  it("refuses a sloped face, and one upright with one level", () => {
    expect(mateFit([0, 0, 0], [1, 0, 1], [0, 0, 0], [0, -1, 0])).toEqual({ ok: false, why: MATE_REFUSAL });
    expect(mateFit([0, 0, 0], [1, 0, 0], [0, 0, 0], [0, 0, 1])).toEqual({ ok: false, why: MATE_REFUSAL });
    expect(mateFit([0, 0, 0], [0, 0, -1], [0, 0, 0], [0, 1, 0])).toEqual({ ok: false, why: MATE_REFUSAL });
  });

  it("is exact for any upright pair: the moving point lands on the target point in plan, at its own height", () => {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 200; i++) {
      const ang1 = rnd() * 2 * Math.PI;
      const ang2 = rnd() * 2 * Math.PI;
      const n1: V3 = [Math.cos(ang1), Math.sin(ang1), 0];
      const n2: V3 = [Math.cos(ang2), Math.sin(ang2), 0];
      const a: V3 = [rnd() * 4 - 2, rnd() * 4 - 2, rnd() * 3];
      const b: V3 = [rnd() * 4 - 2, rnd() * 4 - 2, rnd() * 3];
      check(a, n1, b, n2, mateFit(a, n1, b, n2));
    }
  });
});
