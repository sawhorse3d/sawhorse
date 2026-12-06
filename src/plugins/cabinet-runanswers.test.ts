// The Cabinet generator answers the Room layout's two requests ("run-offers", "make-on-run"): the entry registers both with
// plugin.answer, the offers change nothing, a bad request throws one line before any batch is started, and a good one makes the
// cabinets in one batch titled as asked, each named by its label. Drives the plugin's real entry against a stand-in host with an
// empty model; the planning itself is tested in cabinet-runmake.test.ts, and the cabinets really made in e2e/run-fill-new.spec.ts.
import { describe, expect, it, vi } from "vitest";

const IDENTITY = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };
const host = {
  answers: {} as Record<string, (data: unknown, from: { id: string; name: string }) => Promise<unknown>>,
  /** Every batch started: its title and the renames made in it. */
  batches: [] as { title: string; renames: string[]; committed: boolean }[],
  selects: [] as unknown[],
  notes: [] as string[],
  docStore: new Map<string, unknown>(),
};

vi.mock("sawhorse", () => {
  const any = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : any()), apply: () => any() });
  const storage = {
    app: { get: async () => undefined, set: async () => {} },
    document: { get: async (k: string) => host.docStore.get(k), set: async (k: string, v: unknown) => void host.docStore.set(k, v) },
  };
  const known: Record<string, unknown> = {
    nodes: async () => [],
    selection: async () => [],
    select: async (items: unknown) => void host.selects.push(items),
    document: async () => ({ context: null }),
    solids: async () => [],
    bounds: async () => null,
    materials: async () => [],
    batch: (title: string) => {
      const b = { title, renames: [] as string[], committed: false };
      host.batches.push(b);
      let n = 100;
      const builder: unknown = new Proxy(function () {}, {
        get: (_t, k) => {
          if (k === "then") return undefined;
          if (k === "rename") return (_r: unknown, name: string) => void b.renames.push(name);
          if (k === "commit")
            return async () => {
              b.committed = true;
              return { value: () => n++ };
            };
          return builder;
        },
        apply: () => builder,
      });
      return builder;
    },
  };
  const model = new Proxy(known, { get: (t, k) => (typeof k === "string" && k in t ? t[k] : any()) });
  const ui = new Proxy({} as Record<string, unknown>, { get: (_t, k) => (k === "notify" ? async (t: string) => void host.notes.push(t) : () => Promise.resolve({ id: "x", setBody: async () => {}, update: async () => {} })) });
  const plugin = { answer: async (id: string, fn: never) => void (host.answers[id] = fn) };
  return { plugin, events: { on: () => {} }, model, storage, ui, units: { system: () => "frac-in", format: (m: number) => `${(m / 0.0254).toFixed(3)} in`, short: () => "in" } };
});

const IN = 0.0254;
const from = { id: "com.sawhorse3d.room-layout", name: "Room layout" };
const frame = (x: number) => ({ linear: IDENTITY.linear, translation: [x * IN, 0, 0] });
const good = { kind: "base", count: 2, width: 28.5 * IN, frames: [frame(0), frame(28.5)], labels: ["B1", "B2"], title: "Fill run B with 2 cabinets" };
const line = async (data: unknown) => {
  try {
    await host.answers["make-on-run"](data, from);
  } catch (e) {
    return (e as Error).message;
  }
  return null;
};

describe("the Cabinet generator's answers to the Room layout", () => {
  it("registers both requests", async () => {
    // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
    await import("../../plugins/cabinet-generator/main.js");
    await new Promise((r) => setTimeout(r, 300));
    expect(Object.keys(host.answers).sort()).toEqual(["make-on-run", "run-offers"]);
  });

  it("run-offers answers what fits and starts no batch; a bad question is one line", async () => {
    const a = (await host.answers["run-offers"]({ kind: "base", length: 57 * IN, counts: [1, 2, 3] }, from)) as { offers: { count: number; width: number }[] };
    expect(a.offers.map((o) => o.count)).toEqual([1, 2, 3]);
    expect(a.offers.map((o) => Math.round((o.width / IN) * 1e4) / 1e4)).toEqual([57, 28.5, 19]);
    expect(host.batches).toEqual([]);
    await expect(host.answers["run-offers"]({ kind: "floor", length: 1, counts: [1] }, from)).rejects.toThrow("The kind of run is base, wall or tall.");
    expect(host.batches).toEqual([]);
  });

  it("make-on-run refuses bad data with one line and starts no batch", async () => {
    for (const bad of [null, { ...good, kind: "floor" }, { ...good, count: 3 }, { ...good, width: 0 }, { ...good, labels: ["B1", "B1"] }, { ...good, frames: [frame(0), { linear: [[2, 0, 0], [0, 2, 0], [0, 0, 2]], translation: [0, 0, 0] }] }, { ...good, width: 100 * IN }]) {
      expect(await line(bad), JSON.stringify(bad).slice(0, 60)).toMatch(/^[A-Z].*\.$/);
    }
    expect(host.batches).toEqual([]);
    expect(host.selects).toEqual([]);
  });

  it("make-on-run makes the cabinets in one batch with the title asked, each named by its label, and selects them", async () => {
    const a = (await host.answers["make-on-run"](good, from)) as { ids: number[]; names: string[]; ladder: string | null };
    expect(host.batches.map((b) => [b.title, b.committed])).toEqual([["Fill run B with 2 cabinets", true]]);
    expect(host.batches[0].renames).toEqual(["B1 · Base 1", "B2 · Base 2"]);
    expect(a).toEqual({ ids: [100, 101], names: ["B1 · Base 1", "B2 · Base 2"], ladder: null });
    expect(host.selects).toEqual([[{ kind: "instance", id: 100 }, { kind: "instance", id: 101 }]]);
    // Kept in the document as cabinets of ours, under their bare names.
    const kept = host.docStore.get("cabinets") as Record<string, { d?: { name?: string } }>;
    expect(Object.keys(kept).sort()).toEqual(["n100", "n101"]);
  });
});
