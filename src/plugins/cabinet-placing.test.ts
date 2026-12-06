// The Generate button says where the cabinet goes, and the Place choice, the corner filler and
// the depth over the fridge are kept with the document (the app's value for a document with
// none, then written to the document). A stored value is checked before it is used.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES, generateLabel, readLength, readPlace } from "../../plugins/cabinet-generator/placing.js";

type Raw = { type: string; id?: string; label?: string; value?: unknown };
const IDENTITY = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };
const CABINET = { id: 5, kind: "instance", name: "Pantry 1", label: "Pantry 1", definition: 1, parent: null, tag: null, hidden: false, locked: false, visible: true, transform: IDENTITY, inComponent: false };
const host = {
  cfg: null as { onChange(id: string, values: Record<string, unknown>): Promise<void> } | null,
  body: [] as Raw[],
  fields: {} as Record<string, Record<string, unknown>>,
  app: new Map<string, unknown>(),
  doc: new Map<string, unknown>(),
};

vi.mock("sawhorse", () => {
  const any = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : any()), apply: () => any() });
  const store = (m: () => Map<string, unknown>) => ({ get: async (k: string) => m().get(k), set: async (k: string, v: unknown) => void m().set(k, v) });
  const known: Record<string, unknown> = { nodes: async () => [CABINET], selection: async () => [], document: async () => ({ context: null }), solids: async () => [], materials: async () => [], bounds: async () => null };
  const model = new Proxy(known, { get: (t, k) => (typeof k === "string" && k in t ? t[k] : any()) });
  const ui = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) =>
      k === "registerPanel"
        ? async (cfg: { id: string; onChange: never }) => {
            if (cfg.id === "cabinet") host.cfg = cfg;
            return { setBody: async (b: Raw[]) => void (cfg.id === "cabinet" && (host.body = b)), update: async (u: { fields: Record<string, Record<string, unknown>> }) => void (cfg.id === "cabinet" && Object.assign(host.fields, u.fields)) };
          }
        : any(),
  });
  // The plugin answers the Room layout's requests at the top level (plugin.answer); nothing here asks.
  const plugin = { answer: async () => {} };
  return { plugin, events: { on: () => {} }, model, storage: { app: store(() => host.app), document: store(() => host.doc) }, ui, units: { system: () => "frac-in", format: (m: number) => `${(m / 0.0254).toFixed(3)} in`, short: () => "in" } };
});

const settle = () => new Promise((r) => setTimeout(r, 300));
async function start() {
  vi.resetModules();
  host.body = [];
  host.fields = {};
  host.doc.set("cabinets", { n5: { d: { name: "Pantry 1" }, frame: IDENTITY } });
  host.doc.set("last", 5);
  // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
  await import("../../plugins/cabinet-generator/main.js");
  await settle();
}
const generate = () => host.body.find((f) => f.id === "generate")!;
const field = (id: string) => host.body.find((f) => f.id === id);

describe("the Generate button's words", () => {
  it("names the place and the cabinet it goes against", () => {
    expect(generateLabel("right", "Pantry 1", false)).toBe("Generate right of Pantry 1");
    expect(generateLabel("left", "Pantry 1", false)).toBe("Generate left of Pantry 1");
    expect(generateLabel("cornerRight", "Pantry 1", false)).toBe("Generate around the corner, right of Pantry 1");
    expect(generateLabel("cornerLeft", "Pantry 1", false)).toBe("Generate around the corner, left of Pantry 1");
    expect(generateLabel("deadRight", "Pantry 1", false)).toBe("Generate closing a dead corner, right of Pantry 1");
    expect(generateLabel("deadLeft", "Pantry 1", false)).toBe("Generate closing a dead corner, left of Pantry 1");
    expect(generateLabel("apart", "Pantry 1", false)).toBe("Generate apart");
    // Nothing to go against: the button says what it always did. A cabinet being edited: a copy of it.
    expect(generateLabel("right", null, false)).toBe("Generate cabinet");
    expect(generateLabel("apart", null, false)).toBe("Generate cabinet");
    expect(generateLabel("right", "Pantry 1", true)).toBe("Add another like this");
  });
  it("checks what is stored before it is used", () => {
    for (const p of PLACES) expect(readPlace(p)).toBe(p);
    for (const bad of ["up", 3, null, undefined, {}, "__proto__"]) expect(readPlace(bad)).toBe("right");
    expect(readLength(0.05, 0.075)).toBe(0.05);
    for (const bad of ["x", NaN, Infinity, -1, 0, 11, null, undefined]) expect(readLength(bad, 0.075)).toBe(0.075);
    expect(readLength(0, 0.075, true)).toBe(0);
  });
});

describe("the Cabinet panel's Place, filler and fridge depth", () => {
  beforeEach(() => {
    host.app.clear();
    host.doc.clear();
  });
  it("a document with its own place keeps it, whatever the app holds", async () => {
    host.app.set("place", "left");
    host.doc.set("place", "cornerRight");
    host.doc.set("filler", 0.05);
    await start();
    expect(generate().label).toBe("Generate around the corner, right of Pantry 1");
    expect(host.doc.get("place")).toBe("cornerRight");
    expect(host.app.get("place")).toBe("left");
    expect(field("place")!.value).toBe("cornerRight");
    // One name for the select, as a new cabinet or as a copy.
    expect(field("place")!.label).toBe("Where it goes");
    expect((field("place") as unknown as { options: { label: string }[] }).options.map((o) => o.label)).toEqual([
      "Right of Pantry 1 (the end of its row)",
      "Left of Pantry 1 (the start of its row)",
      "Around the corner, right of Pantry 1's row",
      "Around the corner, left of Pantry 1's row",
      "Closing a dead corner, right of Pantry 1",
      "Closing a dead corner, left of Pantry 1",
      "Not on a row: beside the model",
    ]);
    expect(field("filler")!.value).toBe(0.05);
  });
  it("a document with none takes the app's, and keeps it from then on", async () => {
    host.app.set("place", "left");
    host.app.set("filler", 0.04);
    host.app.set("overDepth", 0.5);
    await start();
    expect(generate().label).toBe("Generate left of Pantry 1");
    expect(host.doc.get("place")).toBe("left");
    expect(host.doc.get("filler")).toBe(0.04);
    expect(host.doc.get("overDepth")).toBe(0.5);
    expect(field("overDepth")!.value).toBe(0.5);
  });
  it("neither has one: the starting values, and nothing written", async () => {
    await start();
    expect(generate().label).toBe("Generate right of Pantry 1");
    expect(host.doc.has("place")).toBe(false);
    expect(host.doc.has("overDepth")).toBe(false);
    expect(field("overDepth")!.value).toBeCloseTo(24 * 0.0254, 9);
  });
  it("a place or length that cannot be used is the starting value; a change is kept in both", async () => {
    host.doc.set("place", "../../x");
    host.doc.set("overDepth", "deep");
    await start();
    expect(generate().label).toBe("Generate right of Pantry 1");
    expect(field("overDepth")!.value).toBeCloseTo(24 * 0.0254, 9);
    const values = Object.fromEntries(host.body.filter((f) => ["text", "number", "select", "checkbox", "section"].includes(f.type)).map((f) => [f.id!, f.value]));
    await host.cfg!.onChange("place", { ...values, place: "apart" });
    await settle();
    expect(host.doc.get("place")).toBe("apart");
    expect(host.app.get("place")).toBe("apart");
    expect(host.fields.generate?.label).toBe("Generate apart");
  });
});
