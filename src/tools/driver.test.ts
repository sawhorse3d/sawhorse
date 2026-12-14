// #129: the resolver folds a dimension's number and extension lines into the kernel's pick,
// for the tools that ask (Select, Erase), and for no other tool. #130: where a click ends
// and a drag begins.
import { describe, expect, it } from "vitest";
import type { KernelClient } from "../kernel/client";
import type { Inference, V3 } from "../kernel/types";
import type { ViewportEngine } from "../viewport/engine";
import type { ViewportPointer } from "../components/Viewport";
import { ToolDriver, kernelResolver, type Resolver } from "./driver";
import { fakeHost } from "./fakeHost";
import { ArcTool } from "./arc";
import { RectTool } from "./rect";
import type { Tool } from "./tool";

const MM = 0.001;
// A Top view, orthographic: 1 mm a pixel, the origin at canvas (500, 400).
const engine = {
  ray: (x: number, y: number) => ({ origin: [(x - 500) * MM, (400 - y) * MM, 10] as V3, dir: [0, 0, -1] as V3 }),
  pixelScale: () => ({ ortho: true, scale: MM, eye: [0, 0, 10] as V3, forward: [0, 0, -1] as V3 }),
  worldToScreen: (p: V3): [number, number] => [500 + p[0] / MM, 400 - p[1] / MM],
} as unknown as ViewportEngine;
// The kernel sees a face under every point (the dimension lies over a solid's top).
const face = { entity: { kind: "face", object: 1, face: 2 }, point: [0, 0, 0], surface: null };
const kernel = { infer: async () => ({ kind: "on-face", point: [0, 0, 0], tip: "On Face", entity: null, lines: [], surface: null, picked: face }) as unknown as Inference } as unknown as KernelClient;
const dims = [{ id: 7, a: [0, 0, 0] as V3, b: [0.3, 0, 0] as V3, offset: [0, -0.1, 0] as V3, length: 0.3 }];

describe("kernelResolver and dimensions", () => {
  const resolve = kernelResolver(
    () => kernel,
    () => engine,
    () => [0.0254, 0.3048],
    undefined,
    undefined,
    () => ({ dims, text: () => "300", size: () => [30, 18] }),
  );
  const mods = { shift: false, ctrl: false, alt: false };

  it("with pickDimensions, the number and an extension line over a face pick the dimension", async () => {
    expect((await resolve(650, 508, { pickDimensions: true }, mods))?.picked?.entity).toEqual({ kind: "dimension", dimension: 7 });
    expect((await resolve(502, 450, { pickDimensions: true }, mods))?.picked?.entity).toEqual({ kind: "dimension", dimension: 7 });
    // Away from it: the face, as the kernel said.
    expect((await resolve(400, 300, { pickDimensions: true }, mods))?.picked?.entity).toEqual(face.entity);
  });

  it("without it (the draw tools, Move, Push/Pull), the kernel's pick is untouched", async () => {
    expect((await resolve(650, 508, {}, mods))?.picked?.entity).toEqual(face.entity);
    expect((await resolve(502, 450, {}, mods))?.picked?.entity).toEqual(face.entity);
  });
});

// #130: the line between a click and a drag, through the real pointer path (ToolDriver):
// a press and release 4 px apart is a click, 5 px apart a drag.

describe("a click or a drag, by how far the pointer went", () => {
  // Every pixel lands on the ground (a Top view, 1 cm a pixel).
  const ground: Resolver = async (x, y) => ({
    ray: { origin: [x * 0.01, -y * 0.01, 10], dir: [0, 0, -1] },
    picked: null,
    snap: { point: [x * 0.01, -y * 0.01, 0], kind: "free", tip: "", surface: null, entity: null, lines: [] },
  });
  const p = (type: ViewportPointer["type"], x: number, y: number): ViewportPointer => ({ type, x, y, button: 0, shift: false, ctrl: false, alt: false });
  async function press(dx: number, dy: number, make: (h: ReturnType<typeof fakeHost>) => Tool = (h) => new RectTool(h)) {
    const h = fakeHost();
    const t = make(h);
    const d = new ToolDriver(ground, () => t);
    d.pointer(p("move", 100, 100));
    d.pointer(p("down", 100, 100));
    d.pointer(p("move", 100 + dx, 100 + dy));
    d.pointer(p("up", 100 + dx, 100 + dy));
    await d.idle();
    await d.idle();
    return { h, t };
  }

  it("4 px apart is a click: the first corner is placed, no drag words", async () => {
    for (const [dx, dy] of [
      [4, 0],
      [0, -4],
      [2.8, 2.8],
    ]) {
      const { h, t } = await press(dx, dy);
      expect(t.busy(), `${dx},${dy}`).toBe(true);
      expect(h.statuses.at(-1)?.text).toMatch(/^First corner set/);
    }
  });

  it("5 px apart is a drag: in the Arc no point, and the drag words", async () => {
    for (const [dx, dy] of [
      [5, 0],
      [0, 5],
      [3, 4],
    ]) {
      const { h, t } = await press(dx, dy, (h) => new ArcTool(h));
      expect(t.busy(), `${dx},${dy}`).toBe(false);
      expect(h.statuses.at(-1)).toEqual({ text: "Click, move, then click again. A drag does not draw.", error: true });
    }
  });

  it("#75: 5 px apart in the Rectangle is a drag shorter than SLIP_PX: the first corner at the press, nothing drawn", async () => {
    for (const [dx, dy] of [
      [5, 0],
      [0, 5],
      [3, 4],
    ]) {
      const { h, t } = await press(dx, dy);
      expect(t.busy(), `${dx},${dy}`).toBe(true);
      expect((t as RectTool).start(), `${dx},${dy}`).toEqual([1, -1, 0]);
      expect(h.statuses.at(-1)?.text).toMatch(/^First corner set/);
      expect(h.ops).toEqual([]);
    }
  });
});

// #170: a move that is still waiting when a press, a release or a key's action is queued goes
// before it. Here the queue is held by a key's action (a tool key waiting for an edit) while
// the pointer moves onto a point and clicks there, as a person can while an edit runs.

describe("a move waiting behind a key's action goes before the click that came after it", () => {
  const IN = 0.0254;
  const p = (type: ViewportPointer["type"], x: number, y: number): ViewportPointer => ({ type, x, y, button: 0, shift: false, ctrl: false, alt: false });
  // A face under every pixel (a Top view, 1 cm a pixel). With a first corner set, the point
  // comes back a picometre short of the pixel's own point on both axes: the kernel works a
  // point out through the drawing plane then, not through the pick, and can round it so.
  const onFace: Resolver = async (x, y, ctx) => {
    const off = ctx.start ? 1e-12 : 0;
    const point: V3 = [x * 0.01 - off, -y * 0.01 - off, 0];
    return { ray: { origin: [x * 0.01, -y * 0.01, 10], dir: [0, 0, -1] }, picked: null, snap: { point, kind: "on-face", tip: "", surface: null, entity: null, lines: [] } };
  };
  /** The Rectangle behind a driver, every event it is given recorded in order. */
  function rect() {
    const h = fakeHost();
    const t = new RectTool(h);
    const seen: string[] = [];
    const take = t.onEvent.bind(t);
    t.onEvent = (e) => {
      seen.push(e.type);
      take(e);
    };
    return { h, t, seen, d: new ToolDriver(onFace, () => t) };
  }
  /** Hold the queue with a key's action until `free` is called. */
  function hold(d: ToolDriver) {
    let free = () => {};
    const held = new Promise<void>((f) => (free = f));
    const done = d.run(() => held);
    return { free, done };
  }
  /** The rectangle drawn, its corners as [x, y] from the first corner. */
  const corners = (h: ReturnType<typeof fakeHost>, from: V3) => (h.ops[0] as unknown as { points: V3[] }).points.map((q) => [q[0] - from[0], q[1] - from[1]]);

  it("a click made while the queue is held: the move, the press and the click reach the tool in that order", async () => {
    const { d, seen } = rect();
    const { free } = hold(d);
    d.pointer(p("move", 100, 100));
    d.pointer(p("down", 100, 100));
    d.pointer(p("up", 100, 100));
    free();
    await d.idle();
    await d.idle();
    expect(seen).toEqual(["move", "down", "click"]);
  });

  it("typed sizes after such a click run as they do after a slow one: toward +red and +green", async () => {
    const corner: V3 = [1, -1, 0];
    // Slowly: each event resolved before the next comes.
    const slow = rect();
    slow.d.pointer(p("move", 100, 100));
    await slow.d.idle();
    slow.d.pointer(p("down", 100, 100));
    slow.d.pointer(p("up", 100, 100));
    await slow.d.idle();
    slow.t.onValue("8,6");
    // Fast: the move and the click while the queue is held.
    const fast = rect();
    const { free } = hold(fast.d);
    fast.d.pointer(p("move", 100, 100));
    fast.d.pointer(p("down", 100, 100));
    fast.d.pointer(p("up", 100, 100));
    free();
    await fast.d.idle();
    await fast.d.idle();
    fast.t.onValue("8,6");
    const want = [
      [0, 0],
      [8 * IN, 0],
      [8 * IN, 6 * IN],
      [0, 6 * IN],
    ];
    for (const run of [slow, fast]) {
      const got = corners(run.h, corner);
      expect(got).toHaveLength(4);
      got.forEach((c, i) => {
        expect(c[0]).toBeCloseTo(want[i][0], 9);
        expect(c[1]).toBeCloseTo(want[i][1], 9);
      });
    }
    expect(fast.seen).toEqual(slow.seen);
  });

  it("a drag's last move waiting at the release goes before the drag's end, as a drag", async () => {
    const { d, seen } = rect();
    d.pointer(p("move", 100, 100));
    await d.idle();
    const { free } = hold(d);
    d.pointer(p("down", 100, 100));
    d.pointer(p("move", 120, 100));
    d.pointer(p("up", 120, 100));
    free();
    await d.idle();
    await d.idle();
    expect(seen).toEqual(["move", "down", "drag", "dragend"]);
  });

  it("with no key waiting: a move made while another is being resolved, then a click, reaches the tool before the click", async () => {
    let open = () => {};
    const gate = new Promise<void>((f) => (open = f));
    let first = true;
    const h = fakeHost();
    const t = new RectTool(h);
    const seen: string[] = [];
    const take = t.onEvent.bind(t);
    t.onEvent = (e) => {
      seen.push(`${e.type}@${e.x / 100}`);
      take(e);
    };
    // The first move's answer takes a while; every other answer comes at once.
    const slow: Resolver = async (x, y, ctx, mods) => {
      if (first) {
        first = false;
        await gate;
      }
      return onFace(x, y, ctx, mods);
    };
    const d = new ToolDriver(slow, () => t);
    d.pointer(p("move", 100, 100));
    await Promise.resolve();
    await Promise.resolve();
    d.pointer(p("move", 200, 100));
    d.pointer(p("down", 200, 100));
    d.pointer(p("up", 200, 100));
    open();
    await d.idle();
    await d.idle();
    expect(seen).toEqual(["move@1", "move@2", "down@2", "click@2"]);
  });

  it("a double-click made while a move waits: the move reaches the tool first", async () => {
    const { d, seen } = rect();
    const { free } = hold(d);
    d.pointer(p("move", 100, 100));
    d.pointer(p("dblclick", 100, 100));
    free();
    await d.idle();
    await d.idle();
    expect(seen).toEqual(["move", "dblclick"]);
  });

  it("the pointer leaving while a move waits: the move reaches the tool first, and nothing after the leave", async () => {
    const { d, seen } = rect();
    const { free } = hold(d);
    d.pointer(p("move", 100, 100));
    d.pointer(p("leave", 100, 100));
    free();
    await d.idle();
    await d.idle();
    expect(seen).toEqual(["move", "leave"]);
  });

  it("a key's action queued while a move waits runs after that move", async () => {
    const { d, seen } = rect();
    const { free } = hold(d);
    d.pointer(p("move", 100, 100));
    void d.run(() => seen.push("key"));
    free();
    await d.idle();
    await d.idle();
    expect(seen).toEqual(["move", "key"]);
  });
});
