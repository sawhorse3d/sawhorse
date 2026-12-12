import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CABINET_PLUGIN, ROOM_PLUGIN } from "../cam/project";
import type { PanelState, PluginEntry, PluginManager } from "../plugins/manager";
import { MANAGE, PluginsPane, type PluginsPaneProps } from "./PluginsPane";

afterEach(cleanup);

function pane(panels: Pick<PanelState, "key" | "pluginName" | "title">[], entries: PluginEntry[] = [], more: Partial<PluginsPaneProps> = {}) {
  const manager = {
    list: () => entries,
    panels: new Map(panels.map((p) => [p.key, { ...p, plugin: "x", id: p.key, fields: [] } as PanelState])),
    samplesPending: () => false,
    panelEvent: vi.fn(),
  } as unknown as PluginManager;
  const props: PluginsPaneProps = {
    manager,
    version: 0,
    units: "frac-in",
    desktop: false,
    canLoadFolder: false,
    onEnable: () => {},
    onInstall: () => {},
    onLoadFolder: () => {},
    onStatus: () => {},
    ...more,
  };
  const out = render(<PluginsPane {...props} />);
  return { ...out, again: (next: Partial<PluginsPaneProps>) => out.rerender(<PluginsPane {...props} {...next} />) };
}

describe("the Kitchen tab's jump bar", () => {
  it("offers the bundled tools in workflow order and asks permission only on Enable", () => {
    const onEnable = vi.fn();
    const tools = [CABINET_PLUGIN, ROOM_PLUGIN].map((id) => ({
      id, name: id, status: "disabled", source: "bundled", errors: [], logs: [], pkg: { manifest: { permissions: [] } },
    } as unknown as PluginEntry));
    const { container } = pane([], tools, { onEnable, request: { destination: "cabinet" } });
    expect([...container.querySelectorAll(".jump")].map((b) => b.textContent)).toEqual(["Room", "Cabinet", "Plugins"]);
    expect(document.activeElement).toBe(container.querySelector(`[data-jump="${CABINET_PLUGIN}/cabinet"] summary`));
    expect(onEnable).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Enable Cabinet…" }));
    expect(onEnable).toHaveBeenCalledExactlyOnceWith(CABINET_PLUGIN);
  });

  it("never presents a replacement as a built-in tool", () => {
    const entry = { id: ROOM_PLUGIN, source: "session", name: "Replacement", status: "disabled", errors: [], logs: [], pkg: { manifest: { permissions: [] } } } as unknown as PluginEntry;
    pane([], [entry], { request: { destination: "room" } });
    expect(screen.queryByRole("button", { name: "Enable Room layout…" })).toBeNull();
    expect(screen.getByText("Replacement")).toBeTruthy();
  });

  it("has a chip for each panel, then Plugins, and a chip brings its panel up, opened", () => {
    const scrolled: string[] = [];
    const was = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.dataset.jump ?? "");
    };
    try {
      const { container } = pane([
        { key: "room/room", pluginName: "Room layout", title: "Room layout" },
        { key: "cab/cabinet", pluginName: "Cabinet generator", title: "Cabinet" },
        { key: "cab/rows", pluginName: "Cabinet generator", title: "Rows and base frames" },
      ]);
      const chips = screen.getAllByRole("button").filter((b) => b.classList.contains("jump"));
      expect(chips.map((c) => c.textContent)).toEqual(["Room", "Cabinet", "Rows", "Plugins"]);
      expect(chips.map((c) => c.title)).toEqual(["Room layout", "Cabinet", "Rows and base frames", "Plugins"]);
      // Named apart from the top bar's Plugins menu.
      expect(screen.getByRole("button", { name: "Go to Plugins" })).toBe(chips[3]);
      // Folded by hand, then its chip: open again, and at the top.
      const cabinet = container.querySelector<HTMLDetailsElement>('[data-panel="cab/cabinet"]')!;
      cabinet.open = false;
      fireEvent.click(chips[1]);
      expect(cabinet.open).toBe(true);
      expect(chips[1].getAttribute("aria-current")).toBe("true");
      fireEvent.click(chips[3]);
      expect(scrolled).toEqual(["cab/cabinet", MANAGE]);
      expect(chips[1].getAttribute("aria-current")).toBeNull();
      expect(chips[3].getAttribute("aria-current")).toBe("true");
    } finally {
      HTMLElement.prototype.scrollIntoView = was;
    }
  });

  it("Manage Plugins… and an install bring the plugin list up, once the tab is shown, and only when asked again", () => {
    const scrolled: string[] = [];
    const was = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.dataset.jump ?? "");
    };
    try {
      const { again } = pane([{ key: "cab/cabinet", pluginName: "Cabinet generator", title: "Cabinet" }], [], { focusManage: 0, shown: false });
      expect(scrolled).toEqual([]);
      // Asked while another tab is shown: the list comes up when the tab does.
      again({ focusManage: 1, shown: false });
      expect(scrolled).toEqual([]);
      again({ focusManage: 1, shown: true });
      expect(scrolled).toEqual([MANAGE]);
      // Back to the tab later by hand: not scrolled again.
      again({ focusManage: 1, shown: false });
      again({ focusManage: 1, shown: true });
      expect(scrolled).toEqual([MANAGE]);
      again({ focusManage: 2, shown: true });
      expect(scrolled).toEqual([MANAGE, MANAGE]);
    } finally {
      HTMLElement.prototype.scrollIntoView = was;
    }
  });

  it("heads each panel with its own name, then the plugin's unless it is the same words", () => {
    const { container } = pane([
      { key: "room/room", pluginName: "Room layout", title: "Room layout" },
      { key: "cab/cabinet", pluginName: "Cabinet generator", title: "Cabinet" },
    ]);
    const heads = [...container.querySelectorAll(".plugin-section > summary")].map((h) => h.textContent?.trim());
    expect(heads).toEqual(["Room layout", "Cabinet Cabinet generator"]);
  });

  it("is not shown with no panel running: the tab is headed Plugins, as before", () => {
    pane([]);
    expect(screen.queryByRole("navigation", { name: "Go to" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Plugins" })).toBeTruthy();
  });
});

describe("a plugin's row", () => {
  it("folds what it does and its permissions under About; its buttons stay out", () => {
    const entry = {
      id: "org.example.a",
      name: "Example",
      version: "1.0.0",
      source: "bundled",
      status: "disabled",
      enabled: false,
      errors: [],
      logs: [],
      pkg: { manifest: { author: "Sawhorse", license: "MIT", description: "Does a thing at length.", permissions: ["model.read", "ui"], net: [] } },
    } as unknown as PluginEntry;
    const { container } = pane([], [entry]);
    const about = container.querySelector<HTMLDetailsElement>(".plugin-row details.plugin-about")!;
    expect(about.open).toBe(false);
    expect(about.textContent).toContain("Does a thing at length.");
    expect([...about.querySelectorAll(".plugin-chips li")].map((li) => li.textContent)).toEqual(["model.read", "ui"]);
    const enable = container.querySelector('.plugin-row [data-do="enable"]')!;
    expect(about.contains(enable)).toBe(false);
    expect(container.querySelector('.plugin-row [data-do="console"]')!.textContent).toBe("Console");
  });
});
