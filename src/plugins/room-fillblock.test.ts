// The block at the top of the Room panel that asks what to fill an empty run with: which run it is for, asked once for each run and
// length (and never waited for), the fields, and what a press does, against a stand-in for the Cabinet generator.
import { describe, expect, it, vi } from "vitest";
import { ASK_AGAIN_MS, createFill } from "../../plugins/room-layout/fillblock.js";
import { fillPlan } from "../../plugins/room-layout/fillrun.js";
import { emptyRoom, type Cab, type Room, type Run } from "../../plugins/room-layout/room.js";

const IN = 0.0254;
const P = (x: number, y: number): [number, number] => [x * IN, y * IN];
const say = (m: number) => `${Math.round((m / IN) * 1e4) / 1e4} in`.replace(/^28\.5 in$/, "28 1/2 in");
const run = (id: string, from: number, to: number, kind: Run["kind"] = "base"): Run => ({ id, wall: 0, from: from * IN, to: to * IN, kind, depth: 24 * IN, height: kind === "wall" ? 30 * IN : 34.5 * IN, bottom: kind === "wall" ? 54 * IN : 0 });
const room = (...runs: Run[]): Room => {
  const r = emptyRoom(false);
  r.walls.pts = [P(0, 0), P(144, 0), P(144, 96), P(0, 96)];
  r.walls.closed = true;
  return { ...r, runs };
};
const offers = (length: number, ok = [1, 2, 3]) => ({ offers: ok.map((count) => ({ count, width: (length * IN) / count, depth: 23.25 * IN, height: 34.8189 * IN })) });
/** A stand-in for the Cabinet generator. */
function stand(answer: (request: string, data: unknown) => unknown, after?: (run: string) => Promise<string>, uppers?: { can: (room: Room, run: string) => boolean; add: (run: string) => unknown }) {
  const asks: { request: string; data: unknown }[] = [];
  const notes: [string, string | undefined][] = [];
  const redraw = vi.fn();
  const clock = { t: 1_000_000 };
  const fill = createFill({
    ask: async (plugin, request, data) => {
      expect(plugin).toBe("com.sawhorse3d.cabinet-generator");
      asks.push({ request, data });
      return answer(request, data);
    },
    notify: (t, k) => void notes.push([t, k]),
    fmt: say,
    redraw,
    now: () => clock.t,
    ...(after ? { after } : {}),
    ...(uppers ? { uppers } : {}),
  });
  return { fill, asks, notes, redraw, clock };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const ids = (f: { id?: string }[]) => f.map((x) => x.id);

describe("which run the block is for", () => {
  it("a run just drawn: asked once, then a note and a button for each offer and Leave it empty", async () => {
    const { fill, asks, redraw } = stand(() => offers(57));
    const r = room(run("B", 10, 67));
    fill.drawn("B");
    expect(fill.fields(r, [], "")).toEqual([]);
    fill.sync(r, [], "");
    expect(asks).toEqual([{ request: "run-offers", data: { kind: "base", length: 57 * IN, counts: [1, 2, 3] } }]);
    // Not shown until the answer has come, and never waited for.
    expect(fill.fields(r, [], "")).toEqual([]);
    await settle();
    expect(redraw).toHaveBeenCalledTimes(1);
    const f = fill.fields(r, [], "");
    expect(f[0]).toEqual({ type: "note", id: "fillRun", text: "Run B · 57 in", tone: "info" });
    expect(f.slice(1)).toEqual([
      { type: "button", id: "fillRun_1", label: "1 × 57 in" },
      { type: "button", id: "fillRun_2", label: "2 × 28 1/2 in" },
      { type: "button", id: "fillRun_3", label: "3 × 19 in" },
      { type: "button", id: "fillRun_0", label: "Leave it empty" },
    ]);
  });

  it("never asked again for the same run and length, however often the panel is redrawn; asked again when the length changes", async () => {
    const { fill, asks } = stand((_r, d) => offers((d as { length: number }).length / IN));
    fill.drawn("B");
    for (let i = 0; i < 5; i++) fill.sync(room(run("B", 10, 67)), [], "");
    await settle();
    for (let i = 0; i < 5; i++) fill.sync(room(run("B", 10, 67)), [], "");
    expect(asks.length).toBe(1);
    fill.sync(room(run("B", 10, 60)), [], "");
    expect(asks.length).toBe(2);
  });

  it("a run picked in Runs gets the block too, and a run with a cabinet on it, or one left empty, does not", async () => {
    const { fill } = stand(() => offers(57));
    const r = room(run("A", 0, 40), run("B", 50, 107));
    fill.sync(r, [], "B");
    await settle();
    expect(ids(fill.fields(r, [], "B"))).toEqual(["fillRun", "fillRun_1", "fillRun_2", "fillRun_3", "fillRun_0"]);
    expect(fill.fields(r, [], "")).toEqual([]);
    // A cabinet standing on B: not empty.
    const on: Cab = { id: 1, name: "B1 · Base 1", min: [0, 0, 0], max: [28 * IN, 23.25 * IN, 34.5 * IN], world: { linear: [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], translation: [100 * IN, 23.25 * IN, 0] } };
    expect(fill.fields(r, [on], "B")).toEqual([]);
    // Leave it empty puts the line away for that run.
    await fill.press("fillRun_0", r, [], "B");
    expect(fill.fields(r, [], "B")).toEqual([]);
  });

  it("the cabinet plugin refuses (or is not running): make one there, then Place it, and only Leave it empty", async () => {
    const { fill } = stand(() => {
      throw new Error("not running");
    });
    const r = room(run("B", 10, 67));
    fill.drawn("B");
    fill.sync(r, [], "");
    await settle();
    expect(fill.fields(r, [], "")).toEqual([
      { type: "note", id: "fillRun", text: "Run B is empty · 57 in. Make a cabinet in the Cabinet panel, then Place it.", tone: "info" },
      { type: "button", id: "fillRun_0", label: "Leave it empty" },
    ]);
  });

  it("no answer is asked again once the Cabinet generator may be back, but not on every redraw; an answer is kept", async () => {
    let on = false;
    const { fill, asks, clock } = stand(() => {
      if (!on) throw new Error("not running");
      return offers(57);
    });
    const r = room(run("B", 10, 67));
    fill.drawn("B");
    fill.sync(r, [], "");
    await settle();
    expect(asks).toHaveLength(1);
    // Redraws right after (the answer's own redraw among them) ask nothing.
    fill.sync(r, [], "");
    clock.t += ASK_AGAIN_MS - 1;
    fill.sync(r, [], "");
    expect(asks).toHaveLength(1);
    // Later, the Cabinet generator is on: the next redraw asks, the old line stays up meanwhile, then the offers show.
    on = true;
    clock.t += 1;
    fill.sync(r, [], "");
    expect(asks).toHaveLength(2);
    expect(fill.fields(r, [], "")[0]).toMatchObject({ text: "Run B is empty · 57 in. Make a cabinet in the Cabinet panel, then Place it." });
    fill.sync(r, [], "");
    expect(asks).toHaveLength(2);
    await settle();
    expect(fill.fields(r, [], "")[0]).toMatchObject({ text: "Run B · 57 in" });
    clock.t += 10 * ASK_AGAIN_MS;
    fill.sync(r, [], "");
    expect(asks).toHaveLength(2);
  });

  it("an answer that is not offers is treated as no answer", async () => {
    const { fill } = stand(() => ({ nonsense: true }));
    const r = room(run("B", 10, 67));
    fill.drawn("B");
    fill.sync(r, [], "");
    await settle();
    expect(fill.fields(r, [], "")[0]).toMatchObject({ text: "Run B is empty · 57 in. Make a cabinet in the Cabinet panel, then Place it." });
  });

  it("no offers: one line, the planner's under Why?", async () => {
    const { fill } = stand(() => ({ offers: [], why: "The pull lands on a hinge cup." }));
    const r = room(run("B", 10, 16));
    fill.drawn("B");
    fill.sync(r, [], "");
    await settle();
    expect(fill.fields(r, [], "")).toEqual([
      { type: "note", id: "fillRun", text: "Run B is 6 in: no cabinet fits it.", more: "The pull lands on a hinge cup.", tone: "info" },
      { type: "button", id: "fillRun_0", label: "Leave it empty" },
    ]);
  });
});

describe("pressing a button", () => {
  async function ready(answer: (request: string, data: unknown) => unknown, ...more: Run[]) {
    const s = stand(answer);
    const r = room(run("B", 10, 67), ...more);
    s.fill.drawn("B");
    s.fill.sync(r, [], "");
    await settle();
    return { ...s, r };
  }
  it("2 × 28 1/2 in asks the cabinet plugin to make them, and says what was made, with the ladder", async () => {
    const { fill, asks, notes, r, redraw } = await ready((request) => (request === "run-offers" ? offers(57) : { ids: [7, 8], names: ["B1 · Base 1", "B2 · Base 2"], ladder: "Base frame 1" }));
    redraw.mockClear();
    await fill.press("fillRun_2", r, [], "");
    const made = asks.at(-1)!;
    expect(made.request).toBe("make-on-run");
    const d = made.data as { kind: string; count: number; width: number; labels: string[]; frames: { translation: number[] }[]; title: string };
    expect([d.kind, d.count, d.labels, d.title]).toEqual(["base", 2, ["B1", "B2"], "Fill run B with 2 cabinets"]);
    expect(d.width).toBeCloseTo(28.5 * IN, 12);
    expect(d.frames.map((f) => f.translation.map((v) => Math.round((v / IN) * 1e4) / 1e4 + 0))).toEqual([[67, 23.25, 0], [38.5, 23.25, 0]]);
    expect(notes).toEqual([["Run B: 2 cabinets, 28 1/2 in each, on Base frame 1.", undefined]]);
    expect(redraw).toHaveBeenCalled();
  });
  it("no ladder: the line stops at 'each'", async () => {
    const { fill, notes, r } = await ready((request) => (request === "run-offers" ? offers(57) : { ids: [7, 8], names: ["B1 · Base 1", "B2 · Base 2"], ladder: null }));
    await fill.press("fillRun_2", r, [], "");
    expect(notes.at(-1)).toEqual(["Run B: 2 cabinets, 28 1/2 in each.", undefined]);
  });
  it("what the room does after the cabinets are made is said in the same line, and it is told which run", async () => {
    const runs: string[] = [];
    const s = stand((request) => (request === "run-offers" ? offers(57) : { ids: [7, 8], names: ["B1 · Wall 1", "B2 · Wall 2"], ladder: null }), async (id) => (runs.push(id), "Run B is 12 3/4 in deep now, as they are."));
    const r = room(run("B", 10, 67, "wall"));
    s.fill.drawn("B");
    s.fill.sync(r, [], "");
    await settle();
    await s.fill.press("fillRun_2", r, [], "");
    expect(runs).toEqual(["B"]);
    expect(s.notes).toEqual([["Run B: 2 cabinets, 28 1/2 in each. Run B is 12 3/4 in deep now, as they are.", undefined]]);
  });
  it("nothing to say after, or the room's step failing: the line is the fill's alone, never a warning (the cabinets stand)", async () => {
    for (const after of [async () => "", async () => Promise.reject(new Error("no"))]) {
      const s = stand((request) => (request === "run-offers" ? offers(57) : { ids: [7, 8], names: [], ladder: null }), after);
      const r = room(run("B", 10, 67));
      s.fill.drawn("B");
      s.fill.sync(r, [], "");
      await settle();
      await s.fill.press("fillRun_2", r, [], "");
      expect(s.notes).toEqual([["Run B: 2 cabinets, 28 1/2 in each.", undefined]]);
    }
  });
  it("a refusal of the cabinet plugin says nothing after: the room's step is not taken", async () => {
    const after = vi.fn(async () => "never");
    const s = stand((request) => {
      if (request === "run-offers") return offers(57);
      throw new Error("no");
    }, after);
    const r = room(run("B", 10, 67));
    s.fill.drawn("B");
    s.fill.sync(r, [], "");
    await settle();
    await s.fill.press("fillRun_2", r, [], "");
    expect(after).not.toHaveBeenCalled();
    expect(s.notes).toEqual([["Run B: no", "warning"]]);
  });
  it("a refusal of the cabinet plugin is one warning line and nothing else", async () => {
    const { fill, notes, r } = await ready((request) => {
      if (request === "run-offers") return offers(57);
      throw new Error("Cabinet generator: B1 · Base 1 already stands where Base 2 would go: move it, or delete it first.");
    });
    await fill.press("fillRun_2", r, [], "");
    expect(notes).toEqual([["Run B: Cabinet generator: B1 · Base 1 already stands where Base 2 would go: move it, or delete it first.", "warning"]]);
  });
  it("a run the room would not take them on is refused before the cabinet plugin is asked", async () => {
    const door = { id: 1, wall: 0, from: 30 * IN, to: 60 * IN, kind: "door" as const, sill: 0, head: 80 * IN };
    const s = stand((request) => (request === "run-offers" ? offers(57) : { ids: [], names: [], ladder: null }));
    const r = { ...room(run("B", 10, 67)), openings: [door] };
    s.fill.drawn("B");
    s.fill.sync(r, [], "");
    await settle();
    await s.fill.press("fillRun_2", r, [], "");
    expect(s.asks.map((a) => a.request)).toEqual(["run-offers"]);
    expect(s.notes).toEqual([["B1 would stand in the door on wall 1: pick another fill, or shorten run B.", "warning"]]);
  });
  it("a button for a count that was not offered does nothing", async () => {
    const { fill, asks, notes, r } = await ready(() => offers(57, [2]));
    await fill.press("fillRun_1", r, [], "");
    await fill.press("fillRun_9", r, [], "");
    await fill.press("nonsense", r, [], "");
    expect(asks.map((a) => a.request)).toEqual(["run-offers"]);
    expect(notes).toEqual([]);
  });
});

describe("free space on a run with cabinets on it", () => {
  // Run B, 57 in; B1 (24 in) at its left end: 33 in free at its right end.
  const b1 = (r: Room): Cab => {
    const p = fillPlan(r, r.runs[0], { count: 1, width: 24 * IN, depth: 23.25 * IN, height: 34.5 * IN }, []);
    if (p.error !== undefined) throw new Error(p.error);
    return { ...p.cabs[0], id: 5, name: "B1 · Base 1" };
  };
  const answer = (request: string, data: unknown) => (request === "run-offers" ? offers((data as { length: number }).length / IN) : { ids: [7, 8], names: [], ladder: "Base frame 1" });
  it("nothing is asked or shown for a run with cabinets until the person asks to fill its space", async () => {
    const s = stand(answer);
    const r = room(run("B", 10, 67));
    const cabs = [b1(r)];
    s.fill.sync(r, cabs, "B");
    await settle();
    expect(s.asks).toEqual([]);
    expect(s.fill.fields(r, cabs, "B")).toEqual([]);
  });
  it("asked for the space: its length is the question, and the block says where it is", async () => {
    const s = stand(answer);
    const r = room(run("B", 10, 67));
    const cabs = [b1(r)];
    s.fill.gap("B", 24 * IN, 57 * IN, "at its right end");
    s.fill.sync(r, cabs, "");
    await settle();
    expect(s.asks.map((a) => [a.request, (a.data as { kind: string }).kind, Math.round((a.data as { length: number }).length / IN)])).toEqual([["run-offers", "base", 33]]);
    const f = s.fill.fields(r, cabs, "");
    expect(f[0]).toEqual({ type: "note", id: "fillRun", text: "Run B · 33 in free at its right end", tone: "info" });
    expect(ids(f)).toEqual(["fillRun", "fillRun_1", "fillRun_2", "fillRun_3", "fillRun_0"]);
  });
  it("a press makes them in the space, labelled after B1, and the block goes once the space is taken", async () => {
    const s = stand(answer);
    const r = room(run("B", 10, 67));
    const cabs = [b1(r)];
    s.fill.gap("B", 24 * IN, 57 * IN, "at its right end");
    s.fill.sync(r, cabs, "");
    await settle();
    await s.fill.press("fillRun_2", r, cabs, "");
    const d = s.asks.at(-1)!.data as { count: number; width: number; labels: string[]; frames: { translation: number[] }[] };
    expect(s.asks.at(-1)!.request).toBe("make-on-run");
    expect([d.count, d.labels]).toEqual([2, ["B2", "B3"]]);
    expect(d.width).toBeCloseTo(16.5 * IN, 12);
    // The run's left end is x = 67: B1 takes 67 to 43, the new ones 43 to 26.5 and 26.5 to 10 (a frame's origin is its left front corner).
    expect(d.frames.map((f) => Math.round((f.translation[0] / IN) * 1e4) / 1e4)).toEqual([43, 26.5]);
    expect(s.notes).toEqual([["Run B: 2 cabinets, 16.5 in each, on Base frame 1.", undefined]]);
    // With the space taken the block is gone.
    const p = fillPlan(r, r.runs[0], { count: 2, width: 16.5 * IN, depth: 23.25 * IN, height: 34.5 * IN }, cabs, { a: 24 * IN, b: 57 * IN });
    if (p.error !== undefined) throw new Error(p.error);
    expect(s.fill.fields(r, [...cabs, ...p.cabs.map((c, i) => ({ ...c, id: 7 + i }))], "")).toEqual([]);
  });
  it("Leave it empty puts the question away and does not mark the run as left; a run drawn after takes the block", async () => {
    const s = stand(answer);
    const r = room(run("B", 10, 67), run("C", 80, 120));
    const cabs = [b1(r)];
    s.fill.gap("B", 24 * IN, 57 * IN, "at its right end");
    s.fill.sync(r, cabs, "");
    await settle();
    await s.fill.press("fillRun_0", r, cabs, "");
    expect(s.fill.fields(r, cabs, "")).toEqual([]);
    s.fill.gap("B", 24 * IN, 57 * IN, "at its right end");
    expect(s.fill.fields(r, cabs, "").length).toBe(5);
    s.fill.drawn("C");
    s.fill.sync(r, cabs, "");
    await settle();
    expect(s.fill.fields(r, cabs, "")[0]).toMatchObject({ text: "Run C · 40 in" });
  });
});

describe("which run the block is asking about, for the room's own lines", () => {
  const answer = (request: string, data: unknown) => (request === "run-offers" ? offers((data as { length: number }).length / IN) : { ids: [], names: [], ladder: null });
  it("none until a run is drawn or picked; then that run; none again once it is left empty", async () => {
    const s = stand(answer);
    const r = room(run("B", 10, 67), run("C", 80, 120));
    expect(s.fill.shown(r, [], "")).toBeNull();
    s.fill.drawn("C");
    expect(s.fill.shown(r, [], "")).toBe("C");
    expect(s.fill.shown(r, [], "B")).toBe("B");
    s.fill.sync(r, [], "");
    await settle();
    await s.fill.press("fillRun_0", r, [], "");
    expect(s.fill.shown(r, [], "")).toBeNull();
    // The room's line for the run has the button: it asks again.
    s.fill.drawn("C");
    expect(s.fill.shown(r, [], "")).toBe("C");
  });
  it("an empty run with an appliance on it is not asked about whole", () => {
    const s = stand(answer);
    const r = { ...room(run("B", 10, 67)), appliances: [{ run: "B", at: 20 * IN, width: 30 * IN, clear: { left: 0, right: 0 } }] } as unknown as Room;
    s.fill.drawn("B");
    expect(s.fill.shown(r, [], "")).toBeNull();
    expect(s.fill.fields(r, [], "")).toEqual([]);
    s.fill.gap("B", 0, 20 * IN, "at its left end");
    expect(s.fill.shown(r, [], "")).toBe("B");
  });
});

describe("after a base run is filled: uppers over it?", () => {
  const answer = (request: string, data: unknown) => (request === "run-offers" ? offers((data as { length: number }).length / IN) : { ids: [7, 8], names: [], ladder: null });
  /** Run B filled with two: the cabinets as the room then reads them. */
  async function filled(kind: Run["kind"], can = true) {
    const added: string[] = [];
    const s = stand(answer, undefined, { can: () => can, add: (run) => void added.push(run) });
    const r = room(run("B", 10, 67, kind));
    s.fill.drawn("B");
    s.fill.sync(r, [], "");
    await settle();
    await s.fill.press("fillRun_2", r, [], "");
    const p = fillPlan(r, r.runs[0], { count: 2, width: 28.5 * IN, depth: 23.25 * IN, height: 34.5 * IN }, []);
    if (p.error !== undefined) throw new Error(p.error);
    const cabs = p.cabs.map((c, i) => ({ ...c, id: 7 + i }));
    return { ...s, r, cabs, added };
  }
  it("asks in the block's place, with a button that adds them and one that does not", async () => {
    const { fill, r, cabs } = await filled("base");
    expect(fill.fields(r, cabs, "")).toEqual([
      { type: "note", id: "fillNext", text: "Run B is filled. Uppers over it?", tone: "info" },
      { type: "button", id: "fillRun_uppers", label: "Add uppers over run B" },
      { type: "button", id: "fillRun_nouppers", label: "No uppers" },
    ]);
  });
  it("Add uppers over run B asks the room for them, once, and the question is gone", async () => {
    const { fill, r, cabs, added, redraw } = await filled("base");
    redraw.mockClear();
    await fill.press("fillRun_uppers", r, cabs, "");
    expect(added).toEqual(["B"]);
    expect(fill.fields(r, cabs, "")).toEqual([]);
    expect(redraw).toHaveBeenCalled();
    await fill.press("fillRun_uppers", r, cabs, "");
    expect(added).toEqual(["B"]);
  });
  it("No uppers puts the question away and adds nothing", async () => {
    const { fill, r, cabs, added } = await filled("base");
    await fill.press("fillRun_nouppers", r, cabs, "");
    expect(added).toEqual([]);
    expect(fill.fields(r, cabs, "")).toEqual([]);
  });
  it("not asked for an uppers or tall run, nor where no uppers can go over it, nor once the run is gone or another question is up", async () => {
    for (const kind of ["wall", "tall"] as const) {
      const { fill, r, cabs } = await filled(kind);
      expect(fill.fields(r, cabs, "")).toEqual([]);
    }
    const no = await filled("base", false);
    expect(no.fill.fields(no.r, no.cabs, "")).toEqual([]);
    const gone = await filled("base");
    expect(gone.fill.fields({ ...gone.r, runs: [] }, [], "")).toEqual([]);
    const other = await filled("base");
    other.fill.drawn("C");
    expect(other.fill.fields(other.r, other.cabs, "")).toEqual([]);
  });
  it("a refused fill asks nothing", async () => {
    const s = stand((request) => {
      if (request === "run-offers") return offers(57);
      throw new Error("no");
    }, undefined, { can: () => true, add: () => {} });
    const r = room(run("B", 10, 67));
    s.fill.drawn("B");
    s.fill.sync(r, [], "");
    await settle();
    await s.fill.press("fillRun_2", r, [], "");
    expect(s.fill.fields(r, [], "").map((f) => f.id)).toEqual(["fillRun", "fillRun_1", "fillRun_2", "fillRun_3", "fillRun_0"]);
  });
});

describe("the shop's standard widths in the block", () => {
  const packs = [{ widths: [36 * IN, 21 * IN], depth: 23.25 * IN, height: 34.8189 * IN }, { widths: [30 * IN, 27 * IN], depth: 23.25 * IN, height: 34.8189 * IN }];
  const answer = (request: string) => (request === "run-offers" ? { ...offers(57), packs } : { ids: [7, 8], names: [], ladder: "Base frame 1" });
  async function ready(a: (request: string) => unknown = answer) {
    const s = stand(a);
    const r = room(run("B", 10, 67));
    s.fill.drawn("B");
    s.fill.sync(r, [], "");
    await settle();
    return { ...s, r };
  }
  it("the packs' buttons come first, then the equal widths", async () => {
    const { fill, r } = await ready();
    const f = fill.fields(r, [], "");
    expect(ids(f)).toEqual(["fillRun", "fillRun_p0", "fillRun_p1", "fillRun_1", "fillRun_2", "fillRun_3", "fillRun_0"]);
    expect(f.slice(1, 3).map((x) => ("label" in x ? x.label : ""))).toEqual(["36 in + 21 in", "30 in + 27 in"]);
  });
  it("36 in + 21 in asks for a 36 and a 21, the 36 at the run's left end, and says what was made", async () => {
    const { fill, r, asks, notes } = await ready();
    await fill.press("fillRun_p0", r, [], "");
    const d = asks.at(-1)!.data as { count: number; width: number; widths: number[]; labels: string[]; frames: { translation: number[] }[] };
    expect(asks.at(-1)!.request).toBe("make-on-run");
    expect([d.count, d.labels, d.widths.map((w) => Math.round((w / IN) * 1e4) / 1e4)]).toEqual([2, ["B1", "B2"], [36, 21]]);
    // The run's left end is x = 67: the 36 in cabinet's left front corner is at x = 67, the 21 in one's at x = 31.
    expect(d.frames.map((f) => Math.round((f.translation[0] / IN) * 1e4) / 1e4)).toEqual([67, 31]);
    expect(notes).toEqual([["Run B: 2 cabinets, 36 in + 21 in, on Base frame 1.", undefined]]);
  });
  it("only packs fit (no equal width does): the block still offers them, and does not say no cabinet fits", async () => {
    const { fill, r } = await ready((request) => (request === "run-offers" ? { offers: [], packs, why: "A 57 in door sags." } : {}));
    const f = fill.fields(r, [], "");
    expect(f[0]).toMatchObject({ text: "Run B · 57 in" });
    expect(ids(f)).toEqual(["fillRun", "fillRun_p0", "fillRun_p1", "fillRun_0"]);
  });
  it("a pack that was not offered does nothing", async () => {
    const { fill, r, asks } = await ready();
    await fill.press("fillRun_p5", r, [], "");
    expect(asks.map((a) => a.request)).toEqual(["run-offers"]);
  });
});

describe("measuring a stretch for both rows", () => {
  const setup = async () => {
    const r = room(run("A", 10, 106));
    const ask = vi.fn(async (_plugin: string, request: string, data: unknown) => {
      if (request !== "run-offers") return { ids: [1, 2, 3, 4] };
      const upper = (data as { kind: string }).kind === "wall";
      return { offers: offers(56).offers.map(o => upper ? { ...o, depth: 12 * IN, height: 30 * IN } : o) };
    });
    const after = vi.fn(async (_id: string, _rm?: Room) => "");
    const fill = createFill({ ask, after, fmt: say, notify: vi.fn(), redraw: vi.fn(), wall: () => ({ bottom: 54 * IN, height: 30 * IN, depth: 12 * IN }) });
    fill.gap("A", 10 * IN, 66 * IN, "in the measured stretch");
    fill.sync(r, [], "");
    await settle();
    return { r, fill, ask, after };
  };
  it("keeps the long run and puts the matching row directly over the measured gap", async () => {
    const { r, fill, ask, after } = await setup();
    await fill.press("fillRun_mode_both", r, [], "");
    expect(fill.fields(r, [], "")).toContainEqual(expect.objectContaining({ id: "fillRun_2", primary: true }));
    await fill.press("fillRun_2", r, [], "");
    const [base, upper] = after.mock.calls[0][1]!.runs;
    expect(base).toEqual(r.runs[0]);
    // Left facing wall 1 is x=106. 106−10=96 and 106−66=40.
    expect([upper.from, upper.to]).toEqual([expect.closeTo(40 * IN), expect.closeTo(96 * IN)]);
    const data = ask.mock.calls.at(-1)![2];
    expect(data).toMatchObject({ labels: ["A1", "A2"], uppers: { labels: ["B1", "B2"], width: expect.closeTo(28 * IN) } });
    fill.reset();
    expect(fill.fields(r, [], "")).toEqual([]);
  });
  it("makes neither row when a window blocks an already selected pair", async () => {
    const { r, fill, ask, after } = await setup();
    await fill.press("fillRun_mode_both", r, [], "");
    r.openings.push({ kind: "window", id: 1, wall: 0, from: 50 * IN, to: 66 * IN, sill: 40 * IN, head: 80 * IN });
    await fill.press("fillRun_2", r, [], "");
    expect(ask.mock.calls.map(c => c[1])).toEqual(["run-offers", "run-offers"]);
    expect(after).not.toHaveBeenCalled();
    expect(ids(fill.fields(r, [], ""))).not.toContain("fillRun_mode_both");
  });
});
