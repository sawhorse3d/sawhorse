// The Cabinet panel's words, from docs/ONE-FLOW-TEXT.md: a refusal on the line and its reason
// under Why?, a setting named as its control reads, no repo path or source first-name on the
// screen, and the Start from select keeping the preset it applied. Drives the plugin's real panel
// code against a stand-in host.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { formatLength } from "../lib/units";

type Opt = { value: string; label: string };
type Raw = { type: string; id?: string; label?: string; value?: unknown; text?: string; more?: string; options?: Opt[] };
const host = { cfg: null as { onChange(id: string, values: Record<string, unknown>): Promise<void> } | null, body: [] as Raw[] };

vi.mock("sawhorse", () => {
  const any = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : any()), apply: () => any() });
  const store = { get: async () => undefined, set: async () => {} };
  const known: Record<string, unknown> = { nodes: async () => [], selection: async () => [], document: async () => ({ context: null }), solids: async () => [], materials: async () => [], bounds: async () => null };
  const model = new Proxy(known, { get: (t, k) => (typeof k === "string" && k in t ? t[k] : any()) });
  const ui = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) =>
      k === "registerPanel"
        ? async (cfg: { id: string }) => {
            if (cfg.id === "cabinet") {
              host.cfg = cfg as never;
              host.body = (cfg as unknown as { body: Raw[] }).body;
            }
            return { setBody: async (b: Raw[]) => void (cfg.id === "cabinet" && (host.body = b)), update: async () => {} };
          }
        : any(),
  });
  // The plugin answers the Room layout's requests at the top level (plugin.answer); nothing here asks.
  const plugin = { answer: async () => {} };
  return { plugin, events: { on: () => {} }, model, storage: { app: store, document: store }, ui, units: { system: () => "frac-in", format: (m: number) => formatLength(m, "frac-in"), short: () => "in" } };
});

const INPUTS = ["text", "number", "select", "checkbox", "section"];
const values = () => Object.fromEntries(host.body.filter((f) => INPUTS.includes(f.type)).map((f) => [f.id!, f.value]));
const set = (id: string, value: unknown, extra: Record<string, unknown> = {}) => host.cfg!.onChange(id, { ...values(), ...extra, [id]: value });
const open = (id: string) => set(id, true);
const notes = () => host.body.filter((f) => f.type === "note");
const everything = () => JSON.stringify(host.body);
const field = (id: string) => host.body.find((f) => f.id === id);

describe("the Cabinet panel's words", () => {
  beforeAll(async () => {
    // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
    await import("../../plugins/cabinet-generator/main.js");
    await new Promise((r) => setTimeout(r, 200));
  });

  it("Start from keeps showing the preset it applied", async () => {
    expect(field("preset")!.value).toBe("");
    await set("preset", "drawers");
    expect(field("preset")!.value).toBe("drawers");
    await set("preset", "base");
    expect(field("preset")!.value).toBe("base");
    expect(field("preset")!.options![0]).toEqual({ value: "", label: "Choose a cabinet..." });
  });

  it("through dados: what it does is the line, where it is refused is under Why?", async () => {
    await open("secBuild");
    await set("dadoEnd", "through");
    const n = notes().find((x) => /^Dados run out of the front/.test(x.text ?? ""))!;
    expect(n.text).toBe("Dados run out of the front, so the rails are plain rectangles (no notches).");
    expect(n.more).toBe("Not with inset fronts, fixed shelves or edge banding on the carcass: those are refused.");
  });

  it("dowel stretchers: the width and the three dowels, in the document's unit", async () => {
    await set("joinery", "dowels");
    await set("top", "stretchers");
    const text = JSON.stringify(notes());
    expect(text).toContain("Häfele's pattern of three dowels in each end.");
    expect(text).toContain("at least ~ 4 5/8 in wide: Häfele's pattern");
  });

  it("pull holes: the checkbox's own words and its group", async () => {
    await open("secHardware");
    await set("hardware", false);
    await open("secFronts");
    expect(notes().some((x) => x.text === "Pull holes are drilled when Drill hinge, runner and pull holes (6 · Hardware) is on.")).toBe(true);
    expect(everything()).not.toContain("Hardware > Drill holes");
  });

  it("sections: a front shared with the section below", async () => {
    await set("layout", "sections");
    await open("secLayout");
    const labels = host.body.filter((f) => f.type === "select").flatMap((f) => f.options ?? []).map((o) => o.label);
    expect(labels).toContain("Shared with the section below");
    expect(labels).not.toContain("The one below goes on up");
  });

  it("ends: openings named by their side, the microwave said plainly, no repo path or bare source name", async () => {
    await set("preset", "wall");
    await open("secTrim");
    expect(field("openLeft")!.label).toBe("Opening on the left");
    expect(field("openRight")!.label).toBe("Opening on the right");
    expect(field("otr")!.label).toBe("A microwave over the range hangs under this cabinet");
    await set("openLeft", "dishwasher");
    await set("endLeft", "panel");
    await set("endRight", "scribe");
    const all = everything();
    expect(all).not.toContain("docs/research");
    expect(all).not.toContain("Decor's guide uses");
    expect(all).toContain("Decor Cabinets' installation guide");
    expect(all).not.toMatch(/\bJLC\b|Decor's guide|\bSutherland,|\(sources?: /);
    expect(all).toContain("Architectural Woodwork Standards, AWS");
  });

  it("the sections' groups say no repo path", async () => {
    await set("layout", "sections");
    await set("sections", 3);
    await open("secLayout");
    for (const id of ["secLayout", "secBuild", "secTrim", "secMaterials", "secFronts"]) {
      await open(id);
      expect(everything(), id).not.toContain("docs/research");
    }
    await set("preset", "farmhouse");
    await open("secTrim");
    await open("secLayout");
    expect(everything()).not.toContain("docs/research");
  });
});
