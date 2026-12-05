import { describe, expect, it } from "vitest";
import { lockDir, penPoint } from "../../plugins/room-layout/pen.js";
import type { V2 } from "../../plugins/room-layout/room.js";

const IN = 0.0254;
const o = { ends: [] as V2[], step: 0.5 * IN, catchEnd: 4 * IN, catchLine: 2 * IN };
const close = (a: V2, b: V2) => {
  expect(a[0]).toBeCloseTo(b[0], 9);
  expect(a[1]).toBeCloseTo(b[1], 9);
};

describe("the pen keeps walls straight", () => {
  it("a cursor a little off the floor's axis draws a wall exactly along it", () => {
    // The kitchen-demo sketch's wall 1: 26 in east, the cursor 3/4 in high (1.6 degrees off).
    const from: V2 = [0.0127, -0.0254];
    const pen = penPoint([0.6792, -0.0064], { ...o, from });
    expect(pen.how).toBe("square");
    expect(pen.p[1]).toBe(from[1]);
    // On the 1/2 in step from the corner: 26.24 in is 26.
    expect((pen.p[0] - from[0]) / IN).toBeCloseTo(26, 6);
  });

  it("keeps to the nearest eighth of a turn: a diagonal stays at 45 degrees", () => {
    const pen = penPoint([1, 1.08], { ...o, from: [0, 0] });
    expect(pen.p[0]).toBeCloseTo(pen.p[1], 12);
    expect(lockDir([0.02, -1])).toEqual([0, -1]);
  });

  it("keeps square to a wall drawn at another angle", () => {
    // The wall before runs at 30 degrees; the cursor is near its perpendicular (120), far from 90 and 135.
    const prev: V2 = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const u = lockDir([Math.cos((118 * Math.PI) / 180), Math.sin((118 * Math.PI) / 180)], prev);
    expect(u[0] * prev[0] + u[1] * prev[1]).toBeCloseTo(0, 12);
  });

  it("Alt draws at any angle, on the step", () => {
    const pen = penPoint([0.5, 0.05], { ...o, from: [0, 0], free: true });
    expect(pen.how).toBe("free");
    expect(pen.p[1]).toBeGreaterThan(0);
  });
});

describe("the pen meets what is drawn", () => {
  it("an end near the cursor catches it, even off the straight line", () => {
    const end: V2 = [1, 0.03];
    const pen = penPoint([0.98, 0.0], { ...o, from: [0, 0], ends: [end] });
    expect(pen.how).toBe("end");
    expect(pen.p).toEqual(end);
  });

  it("an end beyond the catch does not: the wall stays straight", () => {
    const pen = penPoint([0.8, 0.0], { ...o, from: [0, 0], ends: [[1, 0.3]] });
    expect(pen.how).toBe("square");
    expect(pen.p[1]).toBe(0);
  });

  it("the corner lines up with an end across the room", () => {
    // A wall across the top ends at x = 0.679; the bottom wall stops right under it, not 6 mm short.
    const pen = penPoint([0.6731, 3.5052], { ...o, from: [0.0127, 3.5052], ends: [[0.679, -0.0064]] });
    expect(pen.how).toBe("lined");
    close(pen.p, [0.679, 3.5052]);
    expect(pen.guide).toEqual([0.679, -0.0064]);
  });

  it("a wall stops on another wall's face, square to it", () => {
    const pen = penPoint([2.01, 1.98], { ...o, from: [2, 0], faces: [[[0, 2], [4, 2]]] });
    expect(pen.how).toBe("face");
    close(pen.p, [2, 2]);
  });

  it("a first corner goes on a wall's face, or on the step", () => {
    const onFace = penPoint([1.003, 2.02], { ...o, from: null, faces: [[[0, 2], [4, 2]]] });
    expect(onFace.how).toBe("face");
    expect(onFace.p[1]).toBe(2);
    const free = penPoint([1.003, 1.0], { ...o, from: null });
    expect(free.how).toBe("step");
    const k = free.p[0] / (0.5 * IN);
    expect(k).toBeCloseTo(Math.round(k), 9);
  });

  it("the last corner itself is not an end to catch", () => {
    const pen = penPoint([0.02, 0], { ...o, from: [0, 0], ends: [[0, 0]] });
    expect(pen.how).toBe("square");
  });
});

describe("the pen, re-derived by hand", () => {
  it("a 10 ft wall drawn 3 degrees off, then one at 92 degrees, close square", () => {
    const from: V2 = [0, 0];
    const a = penPoint([3.048 * Math.cos(0.052), 3.048 * Math.sin(0.052)], { ...o, from });
    // 120 in on a 1/2 in step is 3.048 m exactly; y is 0.
    expect(a.p).toEqual([3.048, 0]);
    const b = penPoint([a.p[0] - 0.08, 2.4], { ...o, from: a.p, prev: [1, 0] });
    expect(b.p[0]).toBe(3.048);
    expect(b.p[1] / IN).toBeCloseTo(94.5, 6);
  });
});
