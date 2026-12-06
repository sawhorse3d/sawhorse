import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSetup } from "../cam/project";
import type { DocState } from "../kernel/types";
import { specLines, StartCard, START_HIDDEN_KEY, type StartCardData } from "./StartCard";
import { defaultSetup, startHeights } from "../cam/project";
import { Outliner } from "./Outliner";

afterEach(cleanup);
beforeEach(() => localStorage.removeItem(START_HIDDEN_KEY));

const setup = { version: 1, cnc: true, tableSaw: false, trackSaw: true, head: "router", sheet: { width: 1.2192, length: 1.2192 } } as unknown as ProjectSetup;
function data(over: Partial<StartCardData> = {}): StartCardData {
  return { setup: null, metric: false, onProjectSetup: vi.fn(), onPlans: vi.fn(), onReview: vi.fn(), ...over };
}

describe("StartCard", () => {
  it("each step calls its handler", () => {
    const d = data();
    const go = vi.fn();
    render(<StartCard start={d} go={go} />);
    expect(screen.getByText("Kitchen on the Shapeoko")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Project setup" }));
    expect(d.onProjectSetup).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Draw the room" }));
    fireEvent.click(screen.getByRole("button", { name: "Make cabinets" }));
    expect(go.mock.calls).toEqual([["plugins"], ["plugins"]]);
    fireEvent.click(screen.getByRole("button", { name: "Nest and save files" }));
    expect(go).toHaveBeenLastCalledWith("cutlist");
    fireEvent.click(screen.getByRole("button", { name: "Build plans" }));
    fireEvent.click(screen.getByRole("button", { name: "Review file" }));
    expect(d.onPlans).toHaveBeenCalledTimes(1);
    expect(d.onReview).toHaveBeenCalledTimes(1);
    expect(screen.getByText("The whole path: docs/SHOP-WORKFLOW.md")).toBeTruthy();
  });

  it("shows a tick and the machine line once a setup is saved, and not before", () => {
    const { unmount } = render(<StartCard start={data()} />);
    expect(screen.queryByTestId("start-setup")).toBeNull();
    unmount();
    render(<StartCard start={data({ setup })} />);
    expect(screen.getByTestId("start-setup").textContent).toBe("✓ Shapeoko 5 Pro · 4 × 4 ft · track saw");
  });

  it("Hide keeps it hidden on this device", () => {
    const { unmount } = render(<StartCard start={data()} />);
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByTestId("start-card")).toBeNull();
    expect(localStorage.getItem(START_HIDDEN_KEY)).toBe("1");
    unmount();
    render(<StartCard start={data()} />);
    expect(screen.queryByTestId("start-card")).toBeNull();
  });

  it("the Outliner shows it under the empty text, and not with a node in the model", () => {
    const noop = () => {};
    const props = { selection: [], onSelect: noop, onAction: noop, onRename: noop, start: data() };
    const { unmount } = render(<Outliner state={null} {...props} />);
    expect(screen.getByText(/^Nothing yet\. Draw a shape/)).toBeTruthy();
    expect(screen.getByTestId("start-card")).toBeTruthy();
    unmount();
    const state = {
      tags: {},
      object_info: [{ id: 10, name: null, tag: null, material: null }],
      solids: [{ id: 10, number: 1, min: [0, 0, 0], max: [1, 1, 1], volume: 1 }],
      meshes: [],
      scenes: [],
      graph: { context: null, path: [], nodes: [], objects: [{ id: 10, parent: null, hidden: false, locked: false, visible: true }], meshes: [], sketches: [], definitions: [], tag_colors: {} },
    } as unknown as DocState;
    render(<Outliner state={state} {...props} />);
    expect(screen.queryByTestId("start-card")).toBeNull();
  });
});


describe("what the project specifies, on the start card", () => {
  const IN = 0.0254;
  it("with no setup says only what a typed size means", () => {
    expect(specLines(null, false)).toEqual(["Sizes: width and height are finished. Depth is the box; Size shows it with the doors."]);
  });

  it("lists the sheets by name and caliper thickness, the base, the edges and the heights", () => {
    const setup: ProjectSetup = {
      ...defaultSetup(),
      thickness: { carcass: 0.78 * IN, box: null, back: 0.227 * IN },
      carcassName: "Laminated birch",
      moreCarcass: [{ name: "Baltic birch", thickness: 0.709 * IN }],
      base: "frame",
      facing: { thickness: 0.0009, name: "Laminate" },
      heights: startHeights(false),
    };
    expect(specLines(setup, false)).toEqual([
      "Sheets: Laminated birch 0.780 in, Baltic birch 0.709 in, backs 0.227 in.",
      "Base: ladder base, no toe kicks.",
      "Edges: Laminate facing, 0.90 mm.",
      "Heights: counter 36 in, base boxes 31 5/16 in, uppers 54 in to 93 in.",
      "Sizes: width and height are finished. Depth is the box; Size shows it with the doors.",
    ]);
  });

  it("a plain setup says toe kicks and no edges or heights line", () => {
    const setup: ProjectSetup = { ...defaultSetup(), thickness: { carcass: 0.018, box: null, back: null } };
    expect(specLines(setup, true)).toEqual(["Sheets: carcass 18.00 mm.", "Base: a toe kick in each cabinet.", "Sizes: width and height are finished. Depth is the box; Size shows it with the doors."]);
  });
});
