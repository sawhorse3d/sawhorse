import { describe, expect, it } from "vitest";
import type { KernelOp, SurfaceHit, V3, Xform } from "../kernel/types";
import { MateTool, faceHit } from "./mate";
import { ev, fakeHost } from "./fakeHost";
import { applyX } from "./xform";
import type { Snap } from "./tool";

const tick = () => new Promise((r) => setTimeout(r, 0));
const face = (object: number, face: number, origin: V3, normal: V3): SurfaceHit => ({
  at: { kind: "face", object, face },
  frame: { origin, normal, u: [0, 1, 0], v: [0, 0, 1] },
  point: origin,
  t: 1,
});
/** A snap on a face hit (the surface the pointer is over). */
function on(point: V3, surface: SurfaceHit | null, kind: Snap["kind"] = "on-face") {
  return ev("click", point, { snapKind: kind, snap: { point, kind, tip: kind, surface, entity: null, lines: [] } });
}
const moveOn = (point: V3, surface: SurfaceHit | null) => ({ ...on(point, surface), type: "move" as const });

describe("Mate tool", () => {
  it("a cabinet's side onto a wall's inside face: the side lands flush, one op, turned about z", async () => {
    // Cabinet (object 1): its side faces +x. Wall (object 9, in a locked group): inside face faces -y.
    const h = fakeHost();
    const t = new MateTool(h);
    t.onEvent(on([0.2, 0.5, 0.3], face(1, 3, [0, 0, 0], [1, 0, 0])));
    await tick();
    expect(h.statuses.at(-1)?.text).toBe("Click where it goes. Esc: back.");
    t.onEvent(moveOn([2, 4, 0.1], face(9, 1, [2, 4, 0], [0, -1, 0])));
    expect(t.view().overlay.length).toBeGreaterThan(1); // highlight and preview
    t.onEvent(on([2, 4, 0.1], face(9, 1, [2, 4, 0], [0, -1, 0])));
    await tick();
    expect(h.ops).toHaveLength(1);
    const op = h.ops[0] as Extract<KernelOp, { op: "transform" }>;
    expect(op.op).toBe("transform");
    expect(op.objects).toEqual([1]);
    const x: Xform = op.xform;
    // The clicked point lands on the wall's clicked point in plan; the cabinet keeps its height
    // (the clicks were 0.3 and 0.1 up: the cabinet does not come down 0.2).
    const p = applyX(x, [0.2, 0.5, 0.3]);
    [2, 4, 0.3].forEach((c, k) => expect(p[k]).toBeCloseTo(c, 9));
    // The side's outward normal now points +y, back into the wall (the room face points -y).
    expect(x.linear[2]).toEqual([0, 0, 1]);
    expect(x.linear[1][0]).toBeCloseTo(1, 9);
  });

  it("refuses a sloped face and one upright with one level: nothing moves, the first pick is kept", async () => {
    const h = fakeHost();
    const t = new MateTool(h);
    t.onEvent(on([0, 0, 0], face(1, 0, [0, 0, 0], [1, 0, 1])));
    await tick();
    t.onEvent(on([0, 0, 0], face(9, 0, [0, 0, 0], [0, -1, 0])));
    await tick();
    expect(h.ops).toHaveLength(0);
    expect(h.statuses.at(-1)).toMatchObject({ error: true });
    expect(t.busy()).toBe(true);
  });

  it("refuses a face of the part that moves, and a click that is not on a face", async () => {
    const h = fakeHost();
    const t = new MateTool(h);
    t.onEvent(on([0, 0, 0], face(1, 0, [0, 0, 0], [1, 0, 0])));
    await tick();
    t.onEvent(on([0, 0, 0], face(1, 2, [0, 0, 0], [-1, 0, 0])));
    await tick();
    expect(h.ops).toHaveLength(0);
    expect(h.statuses.at(-1)?.text).toMatch(/moves/);
    t.onEvent(on([0, 0, 0], null));
    await tick();
    expect(h.statuses.at(-1)?.text).toBe("Click a face to mate it to.");
    expect(h.ops).toHaveLength(0);
  });

  it("Esc backs out one click at a time; the second face is not kept", async () => {
    const h = fakeHost();
    const t = new MateTool(h);
    t.onEvent(on([0, 0, 0], face(1, 0, [0, 0, 0], [1, 0, 0])));
    await tick();
    expect(t.cancel()).toBe(true);
    expect(t.busy()).toBe(false);
    expect(h.statuses.at(-1)?.text).toBe("Mate: click the face to move.");
    expect(t.cancel()).toBe(false);
    expect(h.ops).toHaveLength(0);
  });

  it("faceHit reads the face under a snap, or the face beside an edge", () => {
    const s = face(4, 2, [0, 0, 0], [0, 1, 0]);
    expect(faceHit({ point: [0, 0, 0], kind: "on-face", tip: "", surface: null, adjacent: s, entity: null, lines: [] })).toEqual({ object: 4, face: 2, normal: [0, 1, 0] });
    expect(faceHit({ point: [0, 0, 0], kind: "free", tip: "", surface: null, entity: null, lines: [] })).toBeNull();
  });
});
