// Typing a thickness keeps the project sheet's name while the thicknesses are still that sheet's;
// otherwise the Sheet select reads "Typed by hand" (and so does the Fronts sheet select).
import { describe, expect, it, vi } from "vitest";
import { sheetNamed } from "../../plugins/cabinet-generator/sheetname.js";

type Raw = { type: string; id?: string; label?: string; value?: unknown; options?: { value: string; label: string }[] };
const host = { cfg: null as { onChange(id: string, values: Record<string, unknown>): Promise<void> } | null, body: [] as Raw[], fields: {} as Record<string, Record<string, unknown>> };
const A = { name: "Laminated birch", thickness: 0.02 };
const B = { name: "Baltic birch", thickness: 0.018 };

vi.mock("sawhorse", () => {
  const any = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : any()), apply: () => any() });
  const doc = new Map<string, unknown>([["project", { v: 1, stocks: [A, B], base: "toekick", facing: null, box: null, back: null }]]);
  const app = { get: async () => undefined, set: async () => {} };
  const known: Record<string, unknown> = { nodes: async () => [], selection: async () => [], document: async () => ({ context: null }), solids: async () => [], materials: async () => [], bounds: async () => null };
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
  return { plugin, events: { on: () => {} }, model, storage: { app, document: { get: async (k: string) => doc.get(k), set: async (k: string, v: unknown) => void doc.set(k, v) } }, ui, units: { system: () => "frac-in", format: (m: number) => `${(m / 0.0254).toFixed(3)} in`, short: () => "in" } };
});

describe("the project sheet a cabinet still is", () => {
  const project = { stocks: [A, B, { name: "Twin", thickness: 0.018 }] };
  it("keeps its own name while the thicknesses fit, names another sheet of that thickness, else none", () => {
    expect(sheetNamed(project, { stock: "Twin", thickness: 0.018, frontThickness: 0.018 })).toBe("Twin");
    expect(sheetNamed(project, { stock: "", thickness: 0.018, frontThickness: 0.018 })).toBe("Baltic birch");
    expect(sheetNamed(project, { stock: "Laminated birch", thickness: 0.018, frontThickness: 0.018 })).toBe("Baltic birch");
    expect(sheetNamed(project, { stock: "Laminated birch", thickness: 0.02, frontThickness: 0.0185 })).toBe("");
    expect(sheetNamed(project, { stock: "Laminated birch", thickness: 0.019, frontThickness: 0.019 })).toBe("");
    expect(sheetNamed(null, { stock: "x", thickness: 0.02, frontThickness: 0.02 })).toBe("");
  });
});

describe("the Sheet select while a thickness is typed", () => {
  it("follows the numbers: a project sheet by name, else Typed by hand", async () => {
    // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
    await import("../../plugins/cabinet-generator/main.js");
    const cfg = host.cfg!;
    const INPUTS = ["text", "number", "select", "checkbox", "section"];
    const values = () => Object.fromEntries(host.body.filter((f) => INPUTS.includes(f.type)).map((f) => [f.id!, f.value]));
    await cfg.onChange("secMaterials", { ...values(), secMaterials: true });
    const sheet = host.body.find((f) => f.id === "sheet")!;
    expect(sheet.options!.map((o) => o.label)).toEqual(["Laminated birch · 0.787 in", "Baltic birch · 0.709 in", "Typed by hand"]);
    const shows = () => (host.fields.sheet as { value: string }).value;
    let v: Record<string, unknown> = { ...values(), sheet: "0" };
    await cfg.onChange("sheet", v);
    expect(shows()).toBe("0");
    // The carcass typed to the other sheet's thickness: the faces are still the first sheet's, so it is no sheet.
    v = { ...v, thickness: 0.018 };
    await cfg.onChange("thickness", v);
    expect(shows()).toBe("typed");
    // Both: the other sheet, by its name.
    v = { ...v, frontThickness: 0.018 };
    await cfg.onChange("frontThickness", v);
    expect(shows()).toBe("1");
    // A thickness that is no sheet's.
    v = { ...v, thickness: 0.0185, frontThickness: 0.0185 };
    await cfg.onChange("thickness", v);
    expect(shows()).toBe("typed");
    // Typed back to the first sheet's: its name again.
    v = { ...v, thickness: 0.02, frontThickness: 0.02 };
    await cfg.onChange("thickness", v);
    expect(shows()).toBe("0");
  });
});
