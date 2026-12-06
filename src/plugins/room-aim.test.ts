import { describe, expect, it } from "vitest";
import { aimHeight, faceLines, targets, wallUnderRay } from "../../plugins/room-layout/aim.js";
import { emptyRoom, type Room, type V3 } from "../../plugins/room-layout/room.js";

// Aiming at a wall that is not drawn: the foot of a wall the eye ray meets first, within the low height.

const IN = 0.0254;
const room = (): Room => {
  const r = emptyRoom(false);
  r.walls.pts = [[0, 0], [42 * IN, 0], [42 * IN, 30 * IN], [0, 30 * IN]];
  r.walls.closed = true;
  return r;
};
/** The ray from an eye (inches) to a point (inches). */
const ray = (eye: V3, to: V3) => {
  const d = [0, 1, 2].map((k) => to[k] - eye[k]);
  const l = Math.hypot(d[0], d[1], d[2]);
  return { origin: eye.map((v) => v * IN) as V3, dir: d.map((v) => v / l) as V3 };
};
const inches = (p: [number, number] | null) => p && p.map((v) => Math.round((v / IN) * 1000) / 1000 + 0);
const LOW = aimHeight(false);
/** The room with a half wall across it (rooms are never changed once drawn: a new one is made). */
const withHalf = (): Room => ({ ...room(), halves: [{ id: 1, a: [10 * IN, 15 * IN], b: [30 * IN, 15 * IN], thickness: 4 * IN, height: 36 * IN }] });

describe("the height a wall that is not drawn is aimed at", () => {
  it("is 6 in, 150 mm in a metric document", () => {
    expect(aimHeight(false)).toBeCloseTo(6 * IN, 12);
    expect(aimHeight(true)).toBe(0.15);
  });
});

describe("where the eye ray meets a wall's face", () => {
  it("catches the foot of the wall when the ray meets the face 3 in up, before the floor behind it", () => {
    // Eye in front of wall 1 (y = 0) and above; the ray goes through (12, 0, 3) and would reach the floor at y = 3.
    const r = ray([30, -60, 60], [12, 0, 3]);
    expect(inches(wallUnderRay(room(), r, LOW))).toEqual([12, 0]);
  });
  it("does not catch a wall the ray crosses higher than the low height: the room behind it can still be aimed at", () => {
    // Aimed at the floor 15 in inside the room from a 35 degree eye: the ray crosses y = 0 about 10 in up.
    const el = (35 * Math.PI) / 180;
    const from: V3 = [21, 15 - 100 * Math.cos(el), 100 * Math.sin(el)];
    const r = ray(from, [21, 15, 0]);
    // The ray crosses y = 0 at z = 15 * tan(35) = 10.5 in.
    expect(wallUnderRay(room(), r, LOW)).toBeNull();
    // A full-height wall would have caught it: that is why the low height is used.
    expect(inches(wallUnderRay(room(), r, 96 * IN))).toEqual([21, 0]);
  });
  it("catches from the other side of the wall too (the eye outside the room, behind the wall)", () => {
    const r = ray([30, 60, 60], [12, 30, 3]);
    expect(inches(wallUnderRay(room(), r, LOW))).toEqual([12, 30]);
  });
  it("catches nothing beyond a wall's end", () => {
    const r = ray([30, -60, 60], [50, 0, 3]);
    expect(wallUnderRay(room(), r, LOW)).toBeNull();
  });
  it("catches nothing when the ray reaches the floor first", () => {
    // Pointing straight down onto the floor, inside the room.
    expect(wallUnderRay(room(), { origin: [0.5, 0.3, 2], dir: [0, 0, -1] }, LOW)).toBeNull();
  });
  it("a level view (the ray never reaches the floor) still finds the wall", () => {
    const r = ray([20, -100, 3], [20, 0, 3]);
    expect(inches(wallUnderRay(room(), r, LOW))).toEqual([20, 0]);
  });
  it("the nearer of two faces wins: a half wall's near face, not its far one", () => {
    const rm = withHalf();
    const r = ray([20, -100, 3], [20, 15, 3]);
    // Level with the eye at 3 in: wall 1 (y = 0) is crossed before the half wall's faces at y = 13 and 17: wall 1 wins.
    expect(inches(wallUnderRay(rm, r, LOW))).toEqual([20, 0]);
    const q = ray([20, 5, 20], [20, 13, 3]);
    expect(inches(wallUnderRay(rm, q, LOW))).toEqual([20, 13]);
  });
});

describe("one line on the floor for each wall face", () => {
  it("a room's four walls, and both faces of a half wall", () => {
    expect(faceLines(room())).toHaveLength(4);
    expect(faceLines(withHalf())).toHaveLength(6);
  });
  it("each runs from the face's start to its end, and is worked out once per room", () => {
    const rm = room();
    const [a, b] = faceLines(rm)[0];
    expect(inches(a)).toEqual([0, 0]);
    expect(inches(b)).toEqual([42, 0]);
    expect(targets(rm)).toBe(targets(rm));
  });
});
