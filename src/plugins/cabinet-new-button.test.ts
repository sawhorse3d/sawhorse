// The Cabinet panel's "New cabinet" button (docs/ONE-FLOW.md, F7): while a cabinet is selected
// the panel edits it and offers the button; a press leaves that cabinet, clears the selection and
// shows the next cabinet's draft, so a Start from picked then rebuilds nothing. Drives the
// plugin's real panel code against a stand-in host holding one cabinet of ours.
import { describe, expect, it, vi } from "vitest";

type Raw = { type: string; id?: string; label?: string; text?: string; tone?: string; value?: unknown };
type Cfg = { id: string; onChange(id: string, values: Record<string, unknown>): Promise<void>; onAction(id: string, values: Record<string, unknown>): Promise<unknown> };
const IDENTITY = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };
const CABINET = { id: 5, kind: "instance", name: "Base 1", label: "Base 1", definition: 1, parent: null, tag: null, hidden: false, locked: false, visible: true, transform: IDENTITY, inComponent: false };
const host = {
  cfg: null as Cfg | null,
  body: [] as Raw[],
  /** The latest text of each updated field. */
  fields: {} as Record<string, Record<string, unknown>>,
  selection: [] as { kind: string; id: number }[],
  selects: [] as unknown[],
  notes: [] as string[],
  /** Every model method called that writes or reads for a build. */
  writes: [] as string[],
  handlers: {} as Record<string, () => Promise<void> | void>,
  /** The model's nodes: the one cabinet the document starts with, and what a build adds. */
  nodes: [CABINET] as unknown[],
  /** While set, a build is refused (an update of the old cabinet has nothing to be made from). */
  refuse: true,
  docStore: new Map<string, unknown>(),
};
const GENERATED = { ...CABINET, id: 7, name: "Cabinet 1", label: "Cabinet 1", definition: 2 };

/** A batch that records itself and makes nothing: every call answers with another builder, and the commit adds the cabinet. */
function builder(): unknown {
  const self: unknown = new Proxy(function () {}, {
    get: (_t, k) => {
      if (k === "then") return undefined;
      if (k === "commit")
        return async () => {
          host.nodes = [...host.nodes, GENERATED];
          return { value: () => 7 };
        };
      return self;
    },
    apply: () => self,
  });
  return self;
}

vi.mock("sawhorse", () => {
  const any = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : any()), apply: () => any() });
  const docStore = new Map<string, unknown>([["cabinets", { n5: { d: { name: "Base 1" }, frame: IDENTITY } }]]);
  host.docStore = docStore;
  const storage = {
    app: { get: async () => undefined, set: async () => {} },
    document: { get: async (k: string) => docStore.get(k), set: async (k: string, v: unknown) => void docStore.set(k, v) },
  };
  const known: Record<string, unknown> = {
    nodes: async () => host.nodes,
    selection: async () => host.selection,
    select: async (items: { kind: string; id: number }[]) => {
      host.selects.push(items);
      host.selection = items;
    },
    document: async () => ({ context: null }),
    solids: async () => [],
    bounds: async () => null,
    materials: async () => [],
    // A build is recorded; its parts are not made (the stand-in has no kernel), but the cabinet
    // it names is added to the model the way a real build would add it.
    batch: () => {
      host.writes.push("batch");
      if (host.refuse) throw new Error("the stand-in builds nothing");
      return builder();
    },
  };
  const model = new Proxy(known, { get: (t, k) => (typeof k === "string" && k in t ? t[k] : any()) });
  const ui = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) => {
      if (k === "registerPanel")
        return async (cfg: Cfg) => {
          if (cfg.id === "cabinet") host.cfg = cfg;
          return {
            id: cfg.id,
            setBody: async (b: Raw[]) => void (cfg.id === "cabinet" && (host.body = b)),
            update: async (u: { fields: Record<string, Record<string, unknown>> }) => void (cfg.id === "cabinet" && Object.assign(host.fields, u.fields)),
          };
        };
      if (k === "notify") return async (t: string) => void host.notes.push(t);
      return any();
    },
  });
  const events = { on: (name: string, fn: () => Promise<void>) => void (host.handlers[name] = fn) };
  // The plugin answers the Room layout's requests at the top level (plugin.answer); nothing here asks.
  const plugin = { answer: async () => {} };
  return { plugin, events, model, storage, ui, units: { system: () => "frac-in", format: (m: number) => `${(m / 0.0254).toFixed(3)} in`, short: () => "in" } };
});

const INPUTS = ["text", "number", "select", "checkbox", "section"];
const values = () => {
  const v: Record<string, unknown> = {};
  for (const f of host.body) if (INPUTS.includes(f.type)) v[f.id!] = f.value;
  return v;
};
const button = (id: string) => host.body.find((f) => f.type === "button" && f.id === id);
const status = () => String(host.fields.status?.text ?? "");
const settle = () => new Promise((r) => setTimeout(r, 400));

describe("the New cabinet button", () => {
  it("shows while a cabinet is selected, and a press leaves it: the draft, numbered on, and nothing rebuilt", async () => {
    // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
    await import("../../plugins/cabinet-generator/main.js");
    await settle();
    const cfg = host.cfg!;
    // Nothing selected: a new cabinet, no New cabinet button.
    expect(button("newCabinet")).toBeUndefined();
    expect(status()).toMatch(/^Adds Cabinet 1:/);

    // The cabinet clicked: the panel edits it and says how to start the next one.
    host.selection = [{ kind: "instance", id: 5 }];
    await host.handlers.selectionChanged();
    await settle();
    expect(button("newCabinet")).toEqual({ type: "button", id: "newCabinet", label: "New cabinet" });
    expect(host.body[0].id).toBe("newCabinet");
    expect(status()).toBe("Base 1 is selected: this panel edits it. New cabinet starts the next one. Next: Cut list > Nesting.");
    expect((host.body.find((f) => f.id === "place") as Raw | undefined)?.label).toBe("Where it goes");
    expect(button("generate")!.label).toBe("Add another like this");
    expect(host.fields.generate?.label).toBe("Add another like this");
    // A change while it is selected is built on it (the stand-in's build is recorded, not made).
    await cfg.onChange("shelves", { ...values(), shelves: 2 });
    await settle();
    expect(host.writes).toContain("batch");

    // New cabinet: the selection is cleared, the button goes, the status is the next cabinet's.
    host.writes.length = 0;
    await cfg.onAction("newCabinet", values());
    expect(host.selects).toEqual([[]]);
    expect(button("newCabinet")).toBeUndefined();
    expect(status()).toMatch(/^Adds Cabinet 1:/);
    expect(host.notes.at(-1)).toBe("New cabinet: Cabinet 1. Generate adds it.");

    // A Start from picked now is the draft's: the first cabinet is not rebuilt.
    await cfg.onChange("preset", { ...values(), preset: "drawers" });
    await settle();
    expect(host.writes).toEqual([]);
    expect(status()).toMatch(/^Adds Drawer base 1:/);
    expect(button("newCabinet")).toBeUndefined();
  });

  it("after Generate, New cabinet and a Start from pick leave the made cabinet as it is", async () => {
    // A fresh plugin on an empty model.
    vi.resetModules();
    host.nodes = [];
    host.selection = [];
    host.selects.length = 0;
    host.notes.length = 0;
    host.body = [];
    host.fields = {};
    // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
    await import("../../plugins/cabinet-generator/main.js");
    await settle();
    const cfg = host.cfg!;
    const madeBefore = () => JSON.stringify([host.nodes.filter((n) => (n as { id: number }).id === 7), (host.docStore.get("cabinets") as Record<string, unknown>)?.n7]);
    host.refuse = false;
    host.writes.length = 0;
    await cfg.onAction("generate", values());
    await settle();
    // Generated: it is selected, and the panel edits it.
    expect(host.writes).toEqual(["batch"]);
    expect(host.selection).toEqual([{ kind: "instance", id: 7 }]);
    await host.handlers.selectionChanged();
    await settle();
    expect(button("newCabinet")).toBeDefined();
    const made = madeBefore();
    expect(made).toContain('"definition":2');
    expect(host.notes.at(-1)).toMatch(/^Made Cabinet 1: .*New cabinet starts the next one\.$/);

    // New cabinet, then Start from: the made cabinet is neither rebuilt nor changed, and the draft is the preset.
    host.writes.length = 0;
    await cfg.onAction("newCabinet", values());
    await cfg.onChange("preset", { ...values(), preset: "drawers" });
    await settle();
    expect(host.writes).toEqual([]);
    expect(madeBefore()).toBe(made);
    expect(values().name).toBe("Drawer base 2");
    expect(status()).toMatch(/^Adds Drawer base 2:/);
    expect(button("newCabinet")).toBeUndefined();
  });

  it("a width typed before a Start from pick stays, and the next pick sets its own", async () => {
    vi.resetModules();
    host.nodes = [];
    host.selection = [];
    host.body = [];
    host.fields = {};
    // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
    await import("../../plugins/cabinet-generator/main.js");
    await settle();
    const cfg = host.cfg!;
    await cfg.onChange("secSize", { ...values(), secSize: true });
    // The panel sends every field's current value with each change, a typed width included.
    const typed = { ...values(), width: 0.5 };
    await cfg.onChange("width", typed);
    await cfg.onChange("preset", { ...typed, preset: "drawers" });
    await settle();
    expect(values().width).toBe(0.5);
    expect(values().name).toMatch(/^Drawer base/);
    // The width was kept once: another pick sets the preset's own.
    await cfg.onChange("preset", { ...values(), preset: "base" });
    await settle();
    expect(values().width).not.toBe(0.5);
  });
});
