// The enable dialog lists what "Work with other plugins" reaches, each ask and each answer on a
// line of its own, as plain text (a plugin's title is its own words, never markup).
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateManifest } from "../../packages/plugin-api/src/manifest.ts";
import { permissionLines } from "../plugins/manager";
import { PluginDialog } from "./PluginDialog";

afterEach(cleanup);

describe("the enable dialog for a plugin that works with others", () => {
  it("shows Ask <plugin id>: <request id> and Answer: <title>, titles as text", () => {
    const r = validateManifest({
      id: "org.example.test",
      name: "Test",
      version: "1.0.0",
      api: 1,
      description: "",
      author: "A",
      license: "MIT",
      permissions: ["plugins"],
      asks: [{ plugin: "com.sawhorse3d.cabinet-generator", request: "make-on-run" }],
      contributes: { requests: [{ id: "x", title: '<img src=x onerror="alert(1)"> Make' }] },
    });
    if (!r.ok) throw new Error(r.errors.join("; "));
    render(<PluginDialog onClose={() => undefined} state={{ kind: "permissions", name: "Test", version: "1.0.0", author: "A", description: "", lines: permissionLines(r.manifest), resolve: vi.fn() }} />);
    const line = screen.getByRole("dialog").querySelector('[data-permission="plugins"]') as HTMLElement;
    expect(within(line).getByText("Work with other plugins")).toBeTruthy();
    const items = [...line.querySelectorAll("[data-item]")].map((n) => n.textContent);
    expect(items).toEqual(["Ask com.sawhorse3d.cabinet-generator: make-on-run", 'Answer: <img src=x onerror="alert(1)"> Make']);
    // Text, not markup: nothing in the dialog was parsed as an element.
    expect(screen.getByRole("dialog").querySelector("img")).toBeNull();
  });

  it("asked again after an update: says so, and marks only what is new", () => {
    const lines = [
      { permission: "ui", title: "Add to the window", detail: "panels" },
      { permission: "plugins", title: "Work with other plugins", detail: "asks", items: ["Ask com.example.other: make"] },
    ];
    render(<PluginDialog onClose={() => undefined} state={{ kind: "permissions", name: "Room layout", version: "1", author: "A", description: "", lines, more: ["plugins"], resolve: vi.fn() }} />);
    const d = screen.getByRole("dialog");
    expect(within(d).getByText("Enable Room layout again?")).toBeTruthy();
    expect(d.querySelector("[data-more]")?.textContent).toBe("It was on. This version asks for more (marked new), so it is off until you say yes.");
    expect([...d.querySelectorAll("[data-new]")].map((n) => n.getAttribute("data-permission"))).toEqual(["plugins"]);
  });

  it("a first enable says nothing about an update", () => {
    render(<PluginDialog onClose={() => undefined} state={{ kind: "permissions", name: "T", version: "1", author: "A", description: "", lines: [{ permission: "ui", title: "Add to the window", detail: "panels" }], resolve: vi.fn() }} />);
    const d = screen.getByRole("dialog");
    expect(within(d).getByText("Enable T?")).toBeTruthy();
    expect(d.querySelector("[data-more]")).toBeNull();
    expect(d.querySelectorAll("[data-new]")).toHaveLength(0);
  });

  it("shows no list under a permission that has none", () => {
    render(<PluginDialog onClose={() => undefined} state={{ kind: "permissions", name: "T", version: "1", author: "A", description: "", lines: [{ permission: "ui", title: "Add to the window", detail: "panels" }], resolve: vi.fn() }} />);
    expect(screen.getByRole("dialog").querySelectorAll("[data-item]")).toHaveLength(0);
  });
});
