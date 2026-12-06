// A plugin's checker is a download of its own (loader.ts): if it cannot be loaded, a plugin is
// refused with one line, and nothing else breaks.
import { describe, expect, it, vi } from "vitest";

vi.mock("../../packages/plugin-api/src/source.ts", () => {
  throw new Error("the checker chunk could not be fetched");
});

describe("loadPackage without its checker", () => {
  it("refuses the plugin with one line, naming it", async () => {
    const { loadPackage } = await import("./loader");
    const manifest = JSON.stringify({ id: "org.x.y", name: "Half", version: "1.0.0", api: 1, entry: "main.js", permissions: [], author: "x", license: "MIT", description: "x" });
    const r = await loadPackage({ "plugin.json": manifest, "main.js": "" }, "session");
    expect(r).toMatchObject({ ok: false, id: "org.x.y", name: "Half", errors: ["the plugin's checker could not be loaded: reload the page to try again"] });
  });
});
