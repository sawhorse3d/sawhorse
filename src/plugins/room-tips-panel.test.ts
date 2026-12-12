// The Tips switch in the Room panel: off to start; with it off the panel body is what it was but for the switch and its help
// line, and the check is untouched; with it on the check list grows one note for each tip, each with its Why. Drives the
// plugin's real panel code against a stand-in for the host that holds one room and one cabinet.
import { describe, expect, it, vi } from "vitest";
import { check, emptyRoom, frameOnRun, runEnds, type Cab, type Run } from "../../plugins/room-layout/room.js";

type Raw = { type: string; id?: string; text?: string; more?: string; tone?: string; value?: unknown; label?: string };
const IN = 0.0254;
const st = vi.hoisted(() => ({ cfg: undefined as undefined | { onChange(id: string, values: Record<string, unknown>): Promise<void> }, body: [] as Raw[], app: new Map<string, unknown>(), doc: new Map<string, unknown>(), nodes: [] as unknown[], defs: [] as unknown[] }));

vi.mock("sawhorse", () => {
  const any = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : any()), apply: () => any() });
  const open = <T extends object>(base: T) => new Proxy(base, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : any()) });
  const store = (m: Map<string, unknown>) => ({ get: async (k: string) => m.get(k), set: async (k: string, v: unknown) => void m.set(k, v) });
  const ui = open({
    registerPanel: async (cfg: { body: Raw[] }) => {
      st.cfg ??= cfg as never;
      st.body = cfg.body;
      return { setBody: async (b: Raw[]) => void (st.body = b), update: async () => {} };
    },
  });
  const model = open({ nodes: async () => st.nodes, definitions: async () => st.defs, solids: async () => [], selection: async () => [] });
  return { plugin: any(), events: any(), model, storage: { app: store(st.app), document: store(st.doc) }, ui, units: { system: () => "frac-in", short: () => "in", format: (m: number) => `${(m / IN).toFixed(3).replace(/\.?0+$/, "")}` } };
});

const fmt = (m: number) => `${(m / IN).toFixed(3).replace(/\.?0+$/, "")} in`;
/** A 144 x 120 in room with run A along wall 1 and one 142 in cabinet on it: a 2 in gap at the wall's far end. */
function kitchen() {
  const rm = emptyRoom(false);
  rm.walls.pts = [[0, 0], [144 * IN, 0], [144 * IN, 120 * IN], [0, 120 * IN]];
  rm.walls.closed = true;
  const run: Run = { id: "A", wall: 0, from: 0, to: 144 * IN, kind: "base", depth: 24 * IN, height: 34.5 * IN, bottom: 0 };
  rm.runs = [run];
  const box = { min: [0, -0.75 * IN, 0] as [number, number, number], max: [142 * IN, 23.25 * IN, 34.5 * IN] as [number, number, number] };
  const world = frameOnRun(rm, run, box, runEnds(rm, run).forward ? 0 : 2 * IN, 0);
  const cab: Cab = { id: 2, name: "A1 · Base", ...box, world };
  st.doc.set("rooms", { g1: rm });
  st.nodes = [
    { id: 1, kind: "group", parent: null, visible: true, label: "Room", name: "Room", definition: null, transform: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] } },
    { id: 2, kind: "instance", parent: null, visible: true, label: "A1 · Base", name: "A1 · Base", definition: 10, transform: world },
  ];
  st.defs = [{ id: 10, min: box.min, max: box.max }];
  return { rm, cab };
}

async function drive() {
  // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
  await import("../../plugins/room-layout/main.js");
  return st.cfg!;
}
const SWITCH = new Set(["tips", "tipsNote"]);

describe("the Tips switch in the room panel", () => {
  it("is off to start, with its help line under it; the rest of the body is the same on or off but for the Tips group", async () => {
    const { rm, cab } = kitchen();
    const cfg = await drive();
    const off = st.body;
    expect(off.find((f) => f.id === "tips")).toMatchObject({ type: "checkbox", label: "Tips", value: false });
    expect(off.find((f) => f.id === "tipsNote")).toMatchObject({ type: "note", text: "Tips from kitchen guidelines, woodwork standards and makers; Why? says who. Off: nothing changes.", tone: "info" });
    expect(off.map((f) => f.id).indexOf("tipsNote")).toBe(off.map((f) => f.id).indexOf("tips") + 1);
    expect(off.some((f) => /^tip\d|tipsHead/.test(f.id ?? ""))).toBe(false);
    expect(off.map((f) => f.text ?? "").join("\n")).not.toMatch(/\b(NKBA|AWS|BK|JLC|BLUM)-[A-Z0-9]+\b/);
    // The check itself does not know about tips.
    expect(check(rm, [cab], fmt).map((f) => f.text)).toEqual(["Run A: 2 in at its left end, against the wall: scribe a filler to it (select a cabinet of that row: its checks offer one)."]);
    // What the body was before the switch existed: these fields, in this order, the status line first.
    expect(off.filter((f) => !SWITCH.has(f.id ?? "")).map((f) => f.id ?? f.type)).toEqual(["status", "f0", "fix0", "f1", "fix1", "snapOn", "snapNear", "walls", "room", "paint_wall", "paint_half", "paint_line", "paint_walkway", "paint_door", "paint_window", "pick", "wallHeight", "thickness", "paintNote", "unraise", "clearRoom", "wallTable", "editWall", "runs", "appliances", "openings", "cabinets", "tops", "lights"]);
    // The Walls control sits right after Snap and its distance: Full to start, Low, Hidden; the old button is gone.
    expect(off.find((f) => f.id === "walls")).toMatchObject({ type: "select", label: "Walls", value: "full", options: [{ value: "full", label: "Full" }, { value: "low", label: "Low" }, { value: "hidden", label: "Hidden" }] });
    expect(off.map((f) => f.id).indexOf("walls")).toBe(off.map((f) => f.id).indexOf("snapNear") + 1);
    expect(off.some((f) => f.id === "toggleWalls")).toBe(false);
    const offJson = JSON.stringify(off.filter((f) => !SWITCH.has(f.id ?? "")));

    await cfg.onChange("tips", { tips: true });
    const on = st.body;
    expect(on.find((f) => f.id === "tips")).toMatchObject({ value: true });
    const head = on.findIndex((f) => f.id === "tipsHead");
    expect(on[head]).toMatchObject({ type: "note", text: "Tips", tone: "info" });
    expect(on[head + 1]).toMatchObject({ type: "note", id: "tip0", tone: "info" });
    expect(on[head + 1].text).toContain("2 in left at wall 1");
    expect(on[head + 1].more).toContain("Barker Cabinets, a frameless cabinet maker, on its base cabinet filler page:");
    expect(on[head + 1].more).toContain("docs/DESIGN-TIPS.md");
    expect(on[head + 1].more).not.toMatch(/\b(NKBA|AWS|BK|JLC|BLUM)-[A-Z0-9]+\b/);
    // The tips come after the findings, and nothing else moved.
    expect(on.findIndex((f) => f.id === "f0")).toBeLessThan(head);
    expect(JSON.stringify(on.filter((f) => !SWITCH.has(f.id ?? "") && !/^tip\d|tipsHead/.test(f.id ?? "")))).toBe(offJson);

    await cfg.onChange("tips", { tips: false });
    expect(JSON.stringify(st.body.filter((f) => !SWITCH.has(f.id ?? "")))).toBe(offJson);
    expect(st.body.find((f) => f.id === "tips")).toMatchObject({ value: false });
  });

  it("keeps the switch in the app's settings, and shows none-found when there is nothing to say", async () => {
    const { rm } = kitchen();
    const cfg = await drive();
    await cfg.onChange("tips", { tips: true });
    expect((st.app.get("settings") as { tipsOn?: boolean }).tipsOn).toBe(true);
    // A run with no cabinets built: no tip to give.
    st.nodes = st.nodes.slice(0, 1);
    st.doc.set("rooms", { g1: { ...rm, runs: rm.runs } });
    await cfg.onChange("tips", { tips: true });
    expect(st.body.find((f) => f.id === "tipsHead")).toMatchObject({ text: "Tips: none for this room." });
    await cfg.onChange("tips", { tips: false });
    expect((st.app.get("settings") as { tipsOn?: boolean }).tipsOn).toBe(false);
  });
});
