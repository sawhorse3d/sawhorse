// Every length the Cabinet panel prints carries the document's unit (docs/ONE-FLOW.md): inch
// documents read "24 in", metric "600 mm", and feet and inches keep their own marks, never
// doubled. Drives the plugin's real panel code against a stand-in host in each unit system.
import { describe, expect, it, vi } from "vitest";
import { formatLength, UNIT_SYSTEMS, type UnitSystem } from "../lib/units";
import { differences } from "../../plugins/cabinet-generator/differ.js";
import { overFridgeSpace } from "../../plugins/cabinet-generator/overfridge.js";
import { writers } from "../../plugins/cabinet-generator/unitsay.js";
import { applyPreset, defaults, phrase } from "../../plugins/cabinet-generator/cabinet.js";
import { finishedLine } from "../../plugins/cabinet-generator/trim.js";

type Raw = { type: string; id?: string; value?: unknown; summary?: string; text?: string };
const host = { system: "frac-in" as UnitSystem, cfg: null as { onChange(id: string, values: Record<string, unknown>): Promise<void> } | null, body: [] as Raw[], fields: {} as Record<string, Record<string, unknown>> };

vi.mock("sawhorse", () => {
  const any = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : any()), apply: () => any() });
  const store = { get: async () => undefined, set: async () => {} };
  const known: Record<string, unknown> = { nodes: async () => [], selection: async () => [], document: async () => ({ context: null }), solids: async () => [], materials: async () => [], bounds: async () => null };
  const model = new Proxy(known, { get: (t, k) => (typeof k === "string" && k in t ? t[k] : any()) });
  const ui = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) =>
      k === "registerPanel"
        ? async (cfg: { id: string }) => {
            if (cfg.id === "cabinet") host.cfg = cfg as never;
            return { setBody: async (b: Raw[]) => void (cfg.id === "cabinet" && (host.body = b)), update: async (u: { fields: Record<string, Record<string, unknown>> }) => void (cfg.id === "cabinet" && Object.assign(host.fields, u.fields)) };
          }
        : any(),
  });
  const units = { system: () => host.system, short: () => UNIT_SYSTEMS.find((u) => u.id === host.system)!.short, format: (m: number) => formatLength(m, host.system) };
  // The plugin answers the Room layout's requests at the top level (plugin.answer); nothing here asks.
  const plugin = { answer: async () => {} };
  return { plugin, events: { on: () => {} }, model, storage: { app: store, document: store }, ui, units };
});

const INPUTS = ["text", "number", "select", "checkbox", "section"];
const settle = () => new Promise((r) => setTimeout(r, 200));
async function panelIn(system: UnitSystem) {
  vi.resetModules();
  host.system = system;
  host.body = [];
  host.fields = {};
  // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
  await import("../../plugins/cabinet-generator/main.js");
  await settle();
  const values = () => Object.fromEntries(host.body.filter((f) => INPUTS.includes(f.type)).map((f) => [f.id!, f.value]));
  await host.cfg!.onChange("preset", { ...values(), preset: "base" });
  await host.cfg!.onChange("secSize", { ...values(), secSize: true });
  await settle();
  const sum = (id: string) => String(host.body.find((f) => f.id === id)?.summary);
  return { sum, status: () => String(host.fields.status?.text), finished: () => String(host.body.find((f) => f.id === "finishedSize")?.text ?? host.fields.finishedSize?.text) };
}

describe("the Cabinet panel's lengths carry the document's unit", () => {
  it("an inch document reads in", async () => {
    const p = await panelIn("frac-in");
    expect(p.sum("secSize")).toBe("24 × 34 1/2 × 23 1/4 in · 4 in toe kick");
    expect(p.sum("secFronts")).toBe("Full overlay · 1/8 in gaps · hinged left");
    expect(p.sum("secMaterials")).toMatch(/^23\/32 in carcass · /);
    expect(p.sum("secMaterials")).toMatch(/ · 7\/32 in back$/);
    expect(p.status()).toMatch(/^Adds Base 1: 24 × 34 1\/2 × 23 1\/4 in, doors, 1 adjustable shelf/);
    expect(p.finished()).toBe("Finished: 24 in wide, 34 1/2 in tall, 23 31/32 in deep with the doors");
  });
  it("a metric document reads mm", async () => {
    const p = await panelIn("mm");
    expect(p.sum("secSize")).toBe("600 × 870 × 560 mm · 100 mm toe kick");
    expect(p.sum("secFronts")).toBe("Full overlay · 3 mm gaps · hinged left");
    expect(p.sum("secMaterials")).toMatch(/^18 mm carcass · /);
    expect(p.sum("secMaterials")).toMatch(/ · 6 mm back$/);
    expect(p.status()).toMatch(/^Adds Base 1: 600 × 870 × 560 mm, doors/);
    expect(p.finished()).toBe("Finished: 600 mm wide, 870 mm tall, 578 mm deep with the doors");
  });
  it("feet and inches keep their own marks, with no unit added", async () => {
    const p = await panelIn("ft-in");
    expect(p.sum("secSize")).toBe(`2' 0" × 2' 10 1/2" × 1' 11 1/4" · 4" toe kick`);
    expect(p.sum("secMaterials")).toMatch(/^23\/32 in carcass/);
  });
});

describe("the text modules write the document's unit", () => {
  const frac = writers({ system: () => "frac-in", short: () => "in", format: (m) => formatLength(m, "frac-in") });
  const mm = writers({ system: () => "mm", short: () => "mm", format: (m) => formatLength(m, "mm") });
  const ft = writers({ system: () => "ft-in", short: () => "ft-in", format: (m) => formatLength(m, "ft-in") });
  it("writers: one length, or text of lengths, with the unit once", () => {
    expect(frac.said(0.6096)).toBe("24 in");
    expect(mm.said(0.6)).toBe("600 mm");
    expect(ft.said(0.6096)).toBe(`2' 0"`);
    expect(frac.unit("24 × 34 1/2")).toBe("24 × 34 1/2 in");
  });
  it("what Generate will say it makes: the triplet, one unit", () => {
    const s = applyPreset(defaults(false), "base", false);
    expect(phrase(s, (m) => formatLength(m, "frac-in"), false, frac.unit)).toMatch(/^24 × 34 1\/2 × 23 1\/4 in, /);
    expect(phrase(s, (m) => formatLength(m, "frac-in"), false)).toMatch(/^24 × 34 1\/2 × 23 1\/4, /);
    expect(finishedLine(s, frac.said)).toBe("Finished: 24 in wide, 34 1/2 in tall, ~ 24 in deep with the doors");
  });
  it("the project differ: the height and its button say the unit", () => {
    const heights = { ceiling: 2.4384, ceilingGap: 0.0762, counter: 0.9144, counterThickness: 0.0381, ladder: 0.0889, ladderStock: "plywood" as const, upperBottom: 1.3716 };
    const project = { v: 1 as const, stocks: [], base: "toekick" as const, facing: null, box: null, back: null, heights };
    const s = { ...applyPreset(defaults(false), "base", false), height: 96 * 0.0254 };
    const h = differences(s, project, () => "", frac.said).find((d) => d.fix === "height")!;
    expect(h.text).toBe("96 in tall, the project's base boxes are 34 1/2 in");
    expect(h.label).toBe("Make it 34 1/2 in tall");
    expect(differences(s, project, () => "", mm.said).find((d) => d.fix === "height")!.label).toBe("Make it 876.3 mm tall");
  });
  it("over the refrigerator: the refusal says the unit the document uses", () => {
    const space = { left: 1, right: 1.9, top: 1.7, upperTop: 1.72, beside: [] };
    expect((overFridgeSpace({ ...space, fmt: mm.said }) as { error: string }).error).toMatch(/^There is no room above the refrigerator: its top with its clearance is 1725.4 mm, the upper top 1720 mm:/);
    // As it was with no writer: eighths of an inch.
    expect((overFridgeSpace(space) as { error: string }).error).toMatch(/is 67.875 in, the upper top 67.75 in:/);
  });
});
