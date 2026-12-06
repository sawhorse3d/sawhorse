// The cabinet panel says little on screen: each help line is one short sentence and its reasons,
// sources and standards are folded under "Why?" (a note's `more`); a closed group's summary stops
// after three items. Drives the plugin's real panel code against a stand-in for the host.
import { describe, expect, it, vi } from "vitest";
import { checkField } from "./panel";

type Raw = { type: string; id?: string; text?: string; more?: string; tone?: string; value?: unknown; summary?: string };
const seen: { cfg?: { onChange(id: string, values: Record<string, unknown>): Promise<void> }; body: Raw[] } = { body: [] };

vi.mock("sawhorse", () => {
  const any = (): unknown => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : any()), apply: () => any() });
  const store = { get: async () => undefined, set: async () => {} };
  const ui = new Proxy({} as Record<string, unknown>, {
    get: (_t, k) =>
      k === "registerPanel"
        ? async (cfg: never) => {
            seen.cfg ??= cfg;
            return { setBody: async (b: Raw[]) => void (seen.body = b), update: async () => {} };
          }
        : any(),
  });
  // The plugin answers the Room layout's requests at the top level (plugin.answer); nothing here asks.
  const plugin = { answer: async () => {} };
  return { plugin, events: any(), model: any(), storage: { app: store, document: store }, ui, units: { system: () => "frac-in", format: (m: number) => `${(m / 0.0254).toFixed(3)} in` } };
});

const INPUTS = ["text", "number", "select", "checkbox", "section"];
async function drive() {
  // @ts-expect-error the plugin entry has no declaration file (it is a script, not a module others import)
  await import("../../plugins/cabinet-generator/main.js");
  const cfg = seen.cfg!;
  const set = async (id: string, value: unknown) => {
    const values: Record<string, unknown> = {};
    for (const f of seen.body) if (INPUTS.includes(f.type)) values[f.id!] = f.value;
    await cfg.onChange(id, { ...values, [id]: value });
  };
  return { set, notes: () => seen.body.filter((f) => f.type === "note" && f.tone === "info" && f.text) };
}

describe("cabinet panel words", () => {
  it("every help line in the wordiest groups is one short sentence, with its reasons folded", async () => {
    const { set, notes } = await drive();
    const shown: Record<string, Raw[]> = {};
    await set("secBuild", true);
    for (const [id, v] of [["joinery", "dowels"], ["top", "stretchers"], ["backType", "groove"], ["nailers", "top"], ["shelves", 2], ["shelfType", "adjustable"], ["lineBoring", "full"]] as const) await set(id, v);
    shown.dowels = notes();
    await set("joinery", "confirmat");
    shown.confirmat = notes();
    await set("secBand", true);
    await set("band", true);
    await set("bandCount", "3");
    shown.band = notes();
    await set("secTrim", true);
    for (const [id, v] of [["endLeft", "panel"], ["endRight", "scribe"], ["openLeft", "dishwasher"], ["sinkWidth", 0.7], ["kickSkin", "carcass"], ["blind", "left"]] as const) await set(id, v);
    shown.trim = notes();
    for (const [name, list] of Object.entries(shown)) {
      expect(list.length, name).toBeGreaterThan(2);
      for (const n of list) {
        expect(n.text!.length, `${name}: ${n.text}`).toBeLessThanOrEqual(100);
        expect(n.text!.split(/\s+/).length, `${name}: ${n.text}`).toBeLessThanOrEqual(16);
        expect((n.more ?? "").length, name).toBeLessThanOrEqual(2000);
        expect(() => checkField({ ...n, type: "note" }, name)).not.toThrow();
      }
    }
    // The sources stay one click away.
    expect(shown.band.map((n) => n.more).join(" ")).toContain("AWS standard (2009)");
    expect(shown.dowels.map((n) => n.more).join(" ")).toContain("The depths are Häfele's for its 8 mm assembly dowel.");
    expect(shown.trim.map((n) => n.more).join(" ")).toContain("Kohler's spec sheets");
  });

  it("a closed group's summary shows three items, then …", async () => {
    const { set } = await drive();
    await set("secBuild", true);
    await set("nailers", "both");
    await set("top", "stretchers");
    await set("backType", "groove");
    await set("secBuild", false);
    const sec = seen.body.find((f) => f.id === "secBuild")!;
    const items = String(sec.summary).split(" · ");
    expect(items).toHaveLength(4);
    expect(items[3]).toBe("…");
    // Three items fit as they are.
    await set("secBuild", true);
    await set("nailers", "none");
    await set("top", "full");
    await set("lineBoring", "shelves");
    await set("backType", "butt");
    await set("secBuild", false);
    const three = String(seen.body.find((f) => f.id === "secBuild")!.summary);
    expect(three.split(" · ")).toHaveLength(3);
    expect(three).not.toContain("…");
  });
});
