// #75: Rectangle, Circle (and Polygon) and Line take a press, a drag and a release as the two
// clicks that draw: the press is the first point, the release the next one. A release
// closer than SLIP_PX to its press is one click at the press. Halfway through (a point
// already placed by a click) a drag finishes at its release. The Rotated Rectangle and the
// Arc keep to clicks (src/tools/dropped.test.ts). In these tests a world unit is 100 pixels
// (src/tools/fakeHost.ts `ev`), so SLIP_PX is 0.12 of a unit.
import { describe, expect, it } from "vitest";
import type { V3 } from "../kernel/types";
import { DRAG_PX, SLIP_PX } from "../lib/gesture";
import { ArcTool } from "./arc";
import { CircleTool } from "./circle";
import { ev, fakeHost, type FakeHost } from "./fakeHost";
import { LineTool } from "./line";
import { RectTool } from "./rect";
import type { StrokeTool } from "./stroke";
import type { ToolEvent } from "./tool";

const tick = () => new Promise((r) => setTimeout(r, 0));
const PX = 0.01;
const free = { snapKind: "free" as const };
const drawn = () => fakeHost({ outcome: { kind: "drawn", regions: [[1, 1]], faces: [] } as never });
const last = (h: FakeHost) => h.statuses.at(-1);
const nothing = (type: ToolEvent["type"], p: V3): ToolEvent => ({ ...ev(type, p), snap: null, picked: null, ray: { origin: [0, -10, 0.5], dir: [0, 1, 0] } });
/** Where `p` is on the screen, as the driver sends it in `start`. */
const screen = (p: V3): [number, number] => [p[0] * 100, -p[1] * 100];

/** Press at `a`, drag through `via` to `b`, release at `b`. */
function drag(t: StrokeTool, a: V3, b: V3, via: V3[] = []) {
  t.onEvent(ev("down", a, free));
  for (const q of [...via, b]) t.onEvent(ev("drag", q, { ...free, start: screen(a) }));
  t.onEvent(ev("dragend", b, { ...free, start: screen(a) }));
}

/** Click at `a`, move, click at `b`, as the driver sends them (each click after its press). */
function clicks(t: StrokeTool, a: V3, b: V3) {
  t.onEvent(ev("move", a, free));
  t.onEvent(ev("down", a, free));
  t.onEvent(ev("click", a, free));
  t.onEvent(ev("move", b, free));
  t.onEvent(ev("down", b, free));
  t.onEvent(ev("click", b, free));
}

const TOOLS: { name: string; make: (h: FakeHost) => StrokeTool }[] = [
  { name: "Rectangle", make: (h) => new RectTool(h) },
  { name: "Circle", make: (h) => new CircleTool(h) },
  {
    name: "Polygon",
    make: (h) => {
      const t = new CircleTool(h);
      t.cycleVariant();
      return t;
    },
  },
  { name: "Line", make: (h) => new LineTool(h) },
];

describe("the threshold", () => {
  it("SLIP_PX is 12 pixels, past the 4 pixels that make a press a drag", () => {
    expect(SLIP_PX).toBe(12);
    expect(SLIP_PX).toBeGreaterThan(DRAG_PX);
  });
});

describe.each(TOOLS)("$name", ({ make }) => {
  const A: V3 = [0.5, 0.5, 0];
  const B: V3 = [0.9, 0.8, 0];

  it("a drag draws what a click at the press and a click at the release draw: the same op, the same words, one step", async () => {
    for (const refuse of [false, true]) {
      const hd = drawn();
      const hc = drawn();
      if (refuse) hd.outcome = hc.outcome = null;
      const d = make(hd);
      const c = make(hc);
      drag(d, A, B, [[0.6, 0.55, 0]]);
      clicks(c, A, B);
      await tick();
      expect(hd.ops, `refused ${refuse}`).toHaveLength(1);
      expect(hd.ops).toEqual(hc.ops);
      expect(hd.statuses).toEqual(hc.statuses);
      expect(d.busy()).toBe(c.busy());
    }
  });

  it("a drag shorter than SLIP_PX is a click at the press: the first point there, nothing drawn", async () => {
    const h = drawn();
    const t = make(h);
    const hc = drawn();
    const c = make(hc);
    c.onEvent(ev("down", A, free));
    c.onEvent(ev("click", A, free));
    drag(t, A, [A[0] + 0.08, A[1] + 0.05, 0]);
    await tick();
    expect(h.ops).toEqual([]);
    expect(t.busy()).toBe(true);
    expect(t.start()).toEqual(A);
    expect(h.statuses).toEqual(hc.statuses);
    // A click then finishes the shape from the press.
    t.onEvent(ev("move", B, free));
    t.onEvent(ev("down", B, free));
    t.onEvent(ev("click", B, free));
    c.onEvent(ev("move", B, free));
    c.onEvent(ev("down", B, free));
    c.onEvent(ev("click", B, free));
    await tick();
    expect(h.ops).toHaveLength(1);
    expect(h.ops).toEqual(hc.ops);
  });

  it("the threshold's two sides: a tenth of a pixel under SLIP_PX is a click, a tenth over draws", async () => {
    // Along a 3-4-5 slope, so the rectangle has width and depth.
    const off = (px: number): V3 => [A[0] + 0.6 * px * PX, A[1] - 0.8 * px * PX, 0];
    const under = drawn();
    drag(make(under), A, off(SLIP_PX - 0.1));
    const over = drawn();
    drag(make(over), A, off(SLIP_PX + 0.1));
    await tick();
    expect(under.ops).toEqual([]);
    expect(over.ops).toHaveLength(1);
  });

  it("halfway through, a drag finishes at its release; a short one at its press", async () => {
    const P: V3 = [0.1, 0.1, 0];
    const far = drawn();
    const t = make(far);
    t.onEvent(ev("down", P, free));
    t.onEvent(ev("click", P, free));
    drag(t, A, B, [[0.7, 0.7, 0]]);
    const c = drawn();
    clicks(make(c), P, B);
    await tick();
    expect(far.ops).toHaveLength(1);
    expect(far.ops).toEqual(c.ops);

    const short = drawn();
    const s = make(short);
    s.onEvent(ev("down", P, free));
    s.onEvent(ev("click", P, free));
    drag(s, A, [A[0] + 0.1, A[1], 0]);
    const c2 = drawn();
    clicks(make(c2), P, A);
    await tick();
    expect(short.ops).toHaveLength(1);
    expect(short.ops).toEqual(c2.ops);
  });

  it("while the button is down the preview runs from the press; within SLIP_PX of it, it shows the press's point", () => {
    const h = drawn();
    const t = make(h);
    t.onEvent(ev("down", A, free));
    expect(t.busy()).toBe(false);
    t.onEvent(ev("drag", [A[0] + 0.05, A[1], 0], { ...free, start: screen(A) }));
    expect(t.start()).toEqual(A);
    // The live measurement reads zero: the cursor is on the press's point.
    expect(h.values.at(-1)).toMatch(/^0"?(, 0"?)?$/);
    t.onEvent(ev("drag", B, { ...free, start: screen(A) }));
    expect(h.values.at(-1)).not.toMatch(/^0"?(, 0"?)?$/);
    expect(t.view().overlay.length).toBeGreaterThan(0);
    expect(h.ops).toEqual([]);
  });

  it("Esc while the button is down draws nothing, before the drag begins and after", async () => {
    for (const late of [false, true]) {
      const h = drawn();
      const t = make(h);
      t.onEvent(ev("down", A, free));
      if (late) t.onEvent(ev("drag", [0.7, 0.6, 0], { ...free, start: screen(A) }));
      expect(t.cancel()).toBe(late);
      const n = h.statuses.length;
      t.onEvent(ev("drag", B, { ...free, start: screen(A) }));
      t.onEvent(ev("dragend", B, { ...free, start: screen(A) }));
      await tick();
      expect(h.ops, `late ${late}`).toEqual([]);
      expect(t.busy()).toBe(false);
      expect(h.statuses.length).toBe(n);
      // A click carries on from there as from a fresh start.
      t.onEvent(ev("down", A, free));
      t.onEvent(ev("click", A, free));
      expect(t.start()).toEqual(A);
    }
  });

  it("a tool switch or an Undo while the button is down: nothing drawn, nothing said by the drag", async () => {
    for (const how of ["switch", "undo"] as const) {
      const h = drawn();
      const t = make(h);
      t.onEvent(ev("down", A, free));
      t.onEvent(ev("drag", [0.7, 0.6, 0], { ...free, start: screen(A) }));
      if (how === "switch") t.deactivate();
      else {
        t.reset();
        t.modelChanged();
      }
      const n = h.statuses.length;
      t.onEvent(ev("drag", B, { ...free, start: screen(A) }));
      t.onEvent(ev("dragend", B, { ...free, start: screen(A) }));
      await tick();
      expect(h.ops, how).toEqual([]);
      expect(t.busy()).toBe(false);
      expect(h.statuses.length).toBe(n);
    }
    // The tool switched to gets a release it saw no press for: it draws nothing, says nothing.
    const h = drawn();
    const t = make(h);
    t.onEvent(ev("drag", B, { ...free, start: screen(A) }));
    t.onEvent(ev("dragend", B, { ...free, start: screen(A) }));
    await tick();
    expect(h.ops).toEqual([]);
    expect(h.statuses).toEqual([]);
  });

  it("the pointer leaving while the button is down changes nothing: the release still draws", async () => {
    const h = drawn();
    const t = make(h);
    t.onEvent(ev("down", A, free));
    t.onEvent(ev("drag", [0.7, 0.6, 0], { ...free, start: screen(A) }));
    t.onEvent(ev("leave", [0.7, 0.6, 0], free));
    t.onEvent(ev("drag", B, { ...free, start: screen(A) }));
    t.onEvent(ev("dragend", B, { ...free, start: screen(A) }));
    await tick();
    expect(h.ops).toHaveLength(1);
  });

  it("no point under the press: nothing drawn, and the words a click there gets", async () => {
    const h = drawn();
    const t = make(h);
    const press = nothing("down", A);
    t.onEvent(press);
    t.onEvent({ ...nothing("drag", B), start: screen(A) });
    t.onEvent({ ...nothing("dragend", B), start: screen(A) });
    await tick();
    expect(h.ops).toEqual([]);
    expect(t.busy()).toBe(false);
    expect(last(h)).toEqual({ text: "Nothing to draw on there: click the ground or a face, or use Top or Iso.", error: true });
  });

  it("no point under the release: the first point stays at the press, and the words a click there gets", async () => {
    const h = drawn();
    const t = make(h);
    t.onEvent(ev("down", A, free));
    t.onEvent(ev("drag", B, { ...free, start: screen(A) }));
    t.onEvent({ ...nothing("dragend", B), start: screen(A) });
    await tick();
    expect(h.ops).toEqual([]);
    expect(t.start()).toEqual(A);
    expect(last(h)?.text).toMatch(/^Nothing to click on there\. /);
    expect(last(h)?.error).toBe(true);
  });

  it("a release exactly SLIP_PX (12.0 px) from its press draws, as whole-pixel pointers give it", async () => {
    const h = drawn();
    const t = make(h);
    const [px, py] = screen(A);
    t.onEvent(ev("down", A, free));
    // The screen point is 12 px across exactly; the world point is the shape's far point.
    t.onEvent({ ...ev("drag", B, { ...free, start: [px, py] }), x: px + SLIP_PX, y: py });
    t.onEvent({ ...ev("dragend", B, { ...free, start: [px, py] }), x: px + SLIP_PX, y: py });
    const c = drawn();
    clicks(make(c), A, B);
    await tick();
    expect(h.ops).toHaveLength(1);
    expect(h.ops).toEqual(c.ops);
  });

  it("a press that has placed nothing is forgotten by Undo and by a switch away and back: the drag then places and draws nothing", async () => {
    for (const how of ["undo", "switch"] as const) {
      const h = drawn();
      const t = make(h);
      t.onEvent(ev("down", A, free));
      if (how === "undo") {
        t.reset();
        t.modelChanged();
      } else {
        t.deactivate();
        t.activate();
      }
      t.onEvent(ev("drag", [0.7, 0.6, 0], { ...free, start: screen(A) }));
      t.onEvent(ev("drag", B, { ...free, start: screen(A) }));
      t.onEvent(ev("dragend", B, { ...free, start: screen(A) }));
      await tick();
      expect(h.ops, how).toEqual([]);
      expect(t.busy(), how).toBe(false);
      expect(t.start(), how).toBeNull();
    }
  });

  it("a click clears its press: a drag and a release with no press after it place nothing more and draw nothing", async () => {
    const h = drawn();
    const t = make(h);
    t.onEvent(ev("down", A, free));
    t.onEvent(ev("click", A, free));
    const n = h.statuses.length;
    t.onEvent(ev("drag", B, { ...free, start: screen(A) }));
    t.onEvent(ev("dragend", B, { ...free, start: screen(A) }));
    await tick();
    expect(h.ops).toEqual([]);
    expect(t.start()).toEqual(A);
    expect(h.statuses.length).toBe(n);
  });

  it("after Esc while the button is down, the drag's moves still move the preview", () => {
    const h = drawn();
    const t = make(h);
    t.onEvent(ev("down", A, free));
    t.onEvent(ev("drag", [0.7, 0.6, 0], { ...free, start: screen(A) }));
    expect(t.cancel()).toBe(true);
    t.onEvent(ev("drag", B, { snapKind: "endpoint", start: screen(A) }));
    expect(t.view().marker?.at).toEqual(B);
    t.onEvent(ev("drag", [0.2, 0.9, 0], { snapKind: "endpoint", start: screen(A) }));
    expect(t.view().marker?.at).toEqual([0.2, 0.9, 0]);
  });
});

/** Values each tool refuses (its words a click-drawn shape shows too), and a far point to
 * drag to first. */
const REFUSED: { name: string; make: (h: FakeHost) => StrokeTool; values: { text: string; words: RegExp; back?: boolean }[] }[] = [
  {
    name: "Rectangle",
    make: (h) => new RectTool(h),
    values: [
      { text: "5", words: /two sizes separated by a comma/ },
      { text: "zzz", words: /./ },
    ],
  },
  {
    name: "Circle",
    make: (h) => new CircleTool(h),
    values: [
      { text: "24,12", words: /a radius, or a count like 48s/ },
      { text: "zzz", words: /./ },
    ],
  },
  {
    name: "Line",
    make: (h) => new LineTool(h),
    values: [
      { text: "24,12", words: /a length/ },
      { text: "zzz", words: /./ },
      // The cursor back within 12 px of the press: the preview is on the press, no direction.
      { text: "10", words: /^Move the cursor to show the direction first\.$/, back: true },
    ],
  },
];

describe.each(REFUSED)("$name: a value refused while the button is down leaves the drag going", ({ make, values }) => {
  const A: V3 = [0.5, 0.5, 0];
  const B: V3 = [0.9, 0.8, 0];
  for (const { text, words, back } of values) {
    for (const when of back ? ["after the drag began"] : ["before the drag began", "after the drag began"]) {
      it(`"${text}" ${when}: its words, then the release draws what the click pair draws`, async () => {
        const h = drawn();
        const t = make(h);
        t.onEvent(ev("down", A, free));
        if (when === "after the drag began") t.onEvent(ev("drag", [0.7, 0.6, 0], { ...free, start: screen(A) }));
        if (back) t.onEvent(ev("drag", [A[0] + 0.05, A[1], 0], { ...free, start: screen(A) }));
        t.onValue(text);
        expect(last(h)?.error).toBe(true);
        expect(last(h)?.text).toMatch(words);
        expect(h.ops).toEqual([]);
        t.onEvent(ev("drag", B, { ...free, start: screen(A) }));
        t.onEvent(ev("dragend", B, { ...free, start: screen(A) }));
        const c = drawn();
        clicks(make(c), A, B);
        await tick();
        expect(h.ops).toHaveLength(1);
        expect(h.ops).toEqual(c.ops);
        expect(last(h)).toEqual(c.statuses.at(-1));
      });
    }
  }
});

describe.each([
  { name: "Circle", make: (h: FakeHost) => new CircleTool(h) },
  {
    name: "Polygon",
    make: (h: FakeHost) => {
      const t = new CircleTool(h);
      t.cycleVariant();
      return t;
    },
  },
])("$name: a count typed while the button is down", ({ make }) => {
  it("changes the setting and leaves the drag going: the release draws with the new count, as the click after it would", async () => {
    const A: V3 = [0.5, 0.5, 0];
    const B: V3 = [0.9, 0.8, 0];
    const h = drawn();
    const t = make(h);
    t.onEvent(ev("down", A, free));
    t.onEvent(ev("drag", [0.7, 0.6, 0], { ...free, start: screen(A) }));
    t.onValue("8s");
    expect(last(h)?.error).toBe(false);
    t.onEvent(ev("drag", B, { ...free, start: screen(A) }));
    // The preview shows 8 sides now.
    const loop = t.view().overlay.find((o) => o.kind === "loop");
    expect(loop?.points).toHaveLength(8);
    t.onEvent(ev("dragend", B, { ...free, start: screen(A) }));
    const hc = drawn();
    const c = make(hc);
    c.onEvent(ev("down", A, free));
    c.onEvent(ev("click", A, free));
    c.onValue("8s");
    c.onEvent(ev("move", B, free));
    c.onEvent(ev("down", B, free));
    c.onEvent(ev("click", B, free));
    await tick();
    expect(h.ops).toHaveLength(1);
    expect(h.ops).toEqual(hc.ops);
    expect((h.ops[0] as unknown as { points: V3[] }).points).toHaveLength(8);
  });
});

describe("Line: the chain carries on from the release", () => {
  it("one segment from the press to the release, then a click draws the next from the release", async () => {
    const h = fakeHost({ outcome: { kind: "drawn", regions: [], faces: [] } as never });
    const t = new LineTool(h);
    drag(t, [0, 0, 0], [0.5, 0, 0], [[0.2, 0, 0]]);
    await tick();
    expect(h.ops).toHaveLength(1);
    expect(t.start()).toEqual([0.5, 0, 0]);
    t.onEvent(ev("move", [0.5, 0.4, 0], free));
    t.onEvent(ev("down", [0.5, 0.4, 0], free));
    t.onEvent(ev("click", [0.5, 0.4, 0], free));
    await tick();
    expect(h.ops).toHaveLength(2);
    expect((h.ops[1] as unknown as { points: V3[] }).points).toEqual([
      [0.5, 0, 0],
      [0.5, 0.4, 0],
    ]);
    // And a second drag from anywhere draws on from the chain's end.
    drag(t, [0.9, 0.9, 0], [0, 0.4, 0]);
    await tick();
    expect(h.ops).toHaveLength(3);
    expect((h.ops[2] as unknown as { points: V3[] }).points).toEqual([
      [0.5, 0.4, 0],
      [0, 0.4, 0],
    ]);
  });
});

describe("a value taken while the button is down that sends the shape ends the drag: the release draws nothing more", () => {
  it("Rectangle: the sizes typed draw from the press, and the release draws no second rectangle", async () => {
    const h = drawn();
    const t = new RectTool(h);
    t.onEvent(ev("down", [0, 0, 0], free));
    t.onEvent(ev("drag", [0.3, 0.2, 0], { ...free, start: screen([0, 0, 0]) }));
    t.onValue("8,6");
    await tick();
    t.onEvent(ev("drag", [0.5, 0.4, 0], { ...free, start: screen([0, 0, 0]) }));
    t.onEvent(ev("dragend", [0.5, 0.4, 0], { ...free, start: screen([0, 0, 0]) }));
    await tick();
    expect(h.ops).toHaveLength(1);
    const pts = (h.ops[0] as unknown as { points: V3[] }).points;
    expect(pts[0]).toEqual([0, 0, 0]);
    expect(pts[2][0]).toBeCloseTo(8 * 0.0254, 12);
    expect(pts[2][1]).toBeCloseTo(6 * 0.0254, 12);
    expect(t.busy()).toBe(false);
  });

  it("Rectangle: sizes typed before the drag began draw at the origin, as with no corner clicked; the drag and the release then place and draw nothing", async () => {
    const h = drawn();
    const t = new RectTool(h);
    const P: V3 = [0.5, 0.5, 0];
    t.onEvent(ev("down", P, free));
    t.onValue("8,6");
    await tick();
    expect(h.ops).toHaveLength(1);
    t.onEvent(ev("drag", [0.7, 0.6, 0], { ...free, start: screen(P) }));
    t.onEvent(ev("dragend", [0.9, 0.8, 0], { ...free, start: screen(P) }));
    await tick();
    expect(h.ops).toHaveLength(1);
    expect((h.ops[0] as unknown as { points: V3[] }).points[0]).toEqual([0, 0, 0]);
    expect(t.busy()).toBe(false);
  });

  it("Line: the length typed draws from the press, and the release adds no segment", async () => {
    const h = fakeHost({ outcome: { kind: "drawn", regions: [], faces: [] } as never });
    const t = new LineTool(h);
    t.onEvent(ev("down", [0, 0, 0], free));
    t.onEvent(ev("drag", [0.3, 0, 0], { ...free, start: screen([0, 0, 0]) }));
    t.onValue("2");
    await tick();
    t.onEvent(ev("drag", [0.5, 0.4, 0], { ...free, start: screen([0, 0, 0]) }));
    t.onEvent(ev("dragend", [0.5, 0.4, 0], { ...free, start: screen([0, 0, 0]) }));
    await tick();
    expect(h.ops).toHaveLength(1);
    const pts = (h.ops[0] as unknown as { points: V3[] }).points;
    expect(pts[0]).toEqual([0, 0, 0]);
    expect(pts[1][0]).toBeCloseTo(2 * 0.0254, 12);
    // The chain carries on from the typed end, for a click.
    expect(t.start()![0]).toBeCloseTo(2 * 0.0254, 12);
  });

  it("Circle: the radius typed draws the circle about the press, and the release draws nothing", async () => {
    const h = drawn();
    const t = new CircleTool(h);
    t.onEvent(ev("down", [0, 0, 0], free));
    t.onEvent(ev("drag", [0.3, 0, 0], { ...free, start: screen([0, 0, 0]) }));
    t.onValue("2");
    t.onEvent(ev("dragend", [0.5, 0.4, 0], { ...free, start: screen([0, 0, 0]) }));
    await tick();
    expect(h.ops).toHaveLength(1);
    expect(t.busy()).toBe(false);
  });
});

describe("Rectangle: sizes typed while the button is down, and after a drag", () => {
  it("typed after the drag began: the rectangle from the press, as after a click there; the release then draws nothing", async () => {
    const h = drawn();
    const t = new RectTool(h);
    t.onEvent(ev("down", [0, 0, 0], free));
    t.onEvent(ev("drag", [0.3, 0.2, 0], { ...free, start: screen([0, 0, 0]) }));
    t.onValue("8,6");
    const c = drawn();
    const r = new RectTool(c);
    r.onEvent(ev("down", [0, 0, 0], free));
    r.onEvent(ev("click", [0, 0, 0], free));
    r.onEvent(ev("move", [0.3, 0.2, 0], free));
    r.onValue("8,6");
    t.onEvent(ev("dragend", [0.3, 0.2, 0], { ...free, start: screen([0, 0, 0]) }));
    await tick();
    expect(h.ops).toHaveLength(1);
    expect(h.ops).toEqual(c.ops);
  });

  it("the Rotated Rectangle keeps to clicks: a drag is dropped with the words it shows today", () => {
    const h = drawn();
    const t = new RectTool(h);
    t.cycleVariant();
    drag(t, [0, 0, 0], [0.5, 0.5, 0]);
    expect(last(h)).toEqual({ text: "Click, move, then click again. A drag does not draw.", error: true });
    expect(h.ops).toEqual([]);
    expect(t.busy()).toBe(false);
  });
});

describe("Arc keeps to clicks", () => {
  it("a drag, long or short, places nothing and draws nothing, with the words it shows today", () => {
    for (const to of [
      [0.5, 0.5, 0],
      [0.05, 0, 0],
    ] as V3[]) {
      const h = drawn();
      const t = new ArcTool(h);
      drag(t, [0, 0, 0], to);
      expect(last(h)).toEqual({ text: "Click, move, then click again. A drag does not draw.", error: true });
      expect(h.ops).toEqual([]);
      expect(t.busy()).toBe(false);
    }
  });
});
