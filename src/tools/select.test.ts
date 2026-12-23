import { describe, expect, it } from "vitest";
import type { Entity, Picked } from "../kernel/types";
import { EraseTool } from "./erase";
import { ev, fakeHost } from "./fakeHost";
import { SelectTool, contextPick } from "./select";

const face: Entity = { kind: "face", object: 1, face: 2 };
const other: Entity = { kind: "face", object: 1, face: 3 };
const edge: Entity = { kind: "edge", owner: { kind: "object", id: 1 }, a: [0, 0, 1], b: [1, 0, 1], drawn: true };
const pickOf = (e: Entity): Picked => ({ entity: e, point: [0.5, 0.5, 1], surface: null });

describe("Select tool", () => {
  it("hovers, clicks, adds with Shift, toggles with Ctrl, clears on empty click", () => {
    const h = fakeHost();
    const t = new SelectTool(h);
    t.onEvent(ev("move", [0.5, 0.5, 1], { picked: pickOf(face) }));
    expect(h.hovered).toEqual(face);
    t.onEvent(ev("click", [0.5, 0.5, 1], { picked: pickOf(face) }));
    expect(h.sel).toEqual([face]);
    t.onEvent(ev("click", [0.5, 0.5, 1], { picked: pickOf(other), shift: true }));
    expect(h.sel).toEqual([face, other]);
    t.onEvent(ev("click", [0.5, 0.5, 1], { picked: pickOf(face), ctrl: true }));
    expect(h.sel).toEqual([other]);
    t.onEvent(ev("click", [0.5, 0.5, 1], { picked: pickOf(edge), ctrl: true }));
    expect(h.sel).toEqual([other, edge]);
    t.onEvent(ev("click", [5, 5, 0], { picked: null }));
    expect(h.sel).toEqual([]);
  });

  it("double-click selects the whole solid", () => {
    const h = fakeHost({ _state: { groups: [] } as never });
    const t = new SelectTool(h);
    t.onEvent(ev("dblclick", [0.5, 0.5, 1], { picked: pickOf(face) }));
    expect(h.sel).toEqual([{ kind: "object", object: 1 }]);
  });

  it("a click on a grouped solid selects the group; a double-click opens it", () => {
    let entered: number | null = null;
    const I = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };
    const graph = {
      context: null,
      path: [],
      nodes: [{ id: 3, kind: "group", name: "Carcass", label: "Carcass", definition: null, parent: null, tag: null, hidden: false, locked: false, visible: true, xform: I, in_component: false }],
      objects: [{ id: 1, parent: 3, hidden: false, locked: false, visible: true }],
      meshes: [],
      sketches: [],
      definitions: [],
      tag_colors: {},
    };
    const h = fakeHost({ _state: { groups: [], graph } as never, enterGroup: (g) => (entered = g) });
    const t = new SelectTool(h);
    t.onEvent(ev("move", [0.5, 0.5, 1], { picked: pickOf(face) }));
    expect(h.hovered).toEqual({ kind: "node", node: 3 });
    t.onEvent(ev("click", [0.5, 0.5, 1], { picked: pickOf(face) }));
    expect(h.sel).toEqual([{ kind: "node", node: 3 }]);
    expect(h.statuses.at(-1)?.text).toContain("group 'Carcass'");
    t.onEvent(ev("dblclick", [0.5, 0.5, 1], { picked: pickOf(face) }));
    expect(entered).toBe(3);
  });

  it("a click outside the open group closes it and selects what was clicked", async () => {
    const I = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };
    const graph = {
      context: 3,
      path: [3],
      nodes: [{ id: 3, kind: "group", name: "Carcass", label: "Carcass", definition: null, parent: null, tag: null, hidden: false, locked: false, visible: true, xform: I, in_component: false }],
      objects: [
        { id: 1, parent: null, hidden: false, locked: false, visible: true },
        { id: 2, parent: 3, hidden: false, locked: false, visible: true },
      ],
      meshes: [],
      sketches: [],
      definitions: [],
      tag_colors: {},
    };
    const h = fakeHost({ _state: { groups: [], graph } as never, outcome: { kind: "context_changed", context: null } });
    h.apply = async (op) => {
      h.ops.push(op);
      graph.context = null as never;
      graph.path = [];
      return { outcome: { kind: "context_changed", context: null }, scene: { mesh: null, state: h._state } } as never;
    };
    new SelectTool(h).onEvent(ev("click", [0.5, 0.5, 1], { picked: pickOf(face) }));
    await Promise.resolve();
    await Promise.resolve();
    expect(h.ops).toEqual([{ op: "set_context", node: null }]);
    expect(h.sel).toEqual([face]);
  });

  it("drags a window left to right and a crossing box right to left", () => {
    const h = fakeHost();
    const t = new SelectTool(h);
    t.onEvent(ev("drag", [1, 0, 0], { x: 100, y: 50, start: [10, 10] }));
    expect(t.view().box).toMatchObject({ x0: 10, x1: 100, crossing: false });
    expect(t.busy()).toBe(true);
    t.onEvent(ev("drag", [1, 0, 0], { x: 0, y: 50, start: [10, 10] }));
    expect(t.view().box?.crossing).toBe(true);
    expect(t.cancel()).toBe(true);
    expect(t.view().box).toBeNull();
  });
});

describe("Erase tool", () => {
  it("erases what is clicked through the kernel, and reports refusals", async () => {
    const h = fakeHost();
    const t = new EraseTool(h);
    t.onEvent(ev("click", [0.5, 0, 1], { picked: pickOf(edge) }));
    await Promise.resolve();
    expect(h.ops).toEqual([{ op: "erase_edge", object: 1, a: [0, 0, 1], b: [1, 0, 1] }]);
    t.onEvent(ev("click", [0, 0, 1], { picked: pickOf({ kind: "vertex", owner: { kind: "object", id: 1 }, at: [0, 0, 1] }) }));
    expect(h.statuses.at(-1)?.error).toBe(true);
    expect(h.ops).toHaveLength(1);
  });

  it("a drag across edges erases them all as one batch", async () => {
    const h = fakeHost();
    const t = new EraseTool(h);
    const e2: Entity = { ...edge, a: [1, 0, 1], b: [1, 1, 1] } as Entity;
    t.onEvent(ev("drag", [0.5, 0, 1], { picked: pickOf(edge), start: [0, 0] }));
    t.onEvent(ev("drag", [1, 0.5, 1], { picked: pickOf(e2), start: [0, 0] }));
    t.onEvent(ev("drag", [1, 0.6, 1], { picked: pickOf(e2), start: [0, 0] }));
    expect(t.view().overlay[0].points).toHaveLength(4);
    t.onEvent(ev("dragend", [1, 1, 1], { start: [0, 0] }));
    await Promise.resolve();
    expect(h.ops).toHaveLength(1);
    expect(h.ops[0]).toMatchObject({ op: "batch" });
    expect((h.ops[0] as { ops: unknown[] }).ops).toHaveLength(2);
  });
});

// #129: Select asks for a dimension's whole hit area (number and extension lines), and a
// dimension picked there selects it.
describe("Select and dimensions", () => {
  it("asks for dimensions' numbers and extension lines; a click on one selects it and says Delete erases it", () => {
    const h = fakeHost();
    const t = new SelectTool(h);
    expect(t.inferContext()).toEqual({ pickDimensions: true });
    const dim: Entity = { kind: "dimension", dimension: 4 };
    t.onEvent(ev("click", [0, 0, 0], { picked: pickOf(dim) }));
    expect(h.sel).toEqual([dim]);
    expect(h.statuses.at(-1)?.text).toBe("Selected a dimension. Delete erases it.");
  });
});

// #212: the kernel's pick on an edge names a guide point there; it is never nearer the cursor
// than the edge it is on.
describe("Select and a guide point on an edge (#212)", () => {
  const own: Entity = { kind: "edge", owner: { kind: "object", id: 1 }, a: [0, 0, 1], b: [1, 0, 1], drawn: false };
  const both: Picked = { ...pickOf(own), guide_point: { guide: 7, point: [0.5, 0, 1] } };
  const point: Entity = { kind: "guide", guide: 7 };
  const inComponent = () => {
    const I = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };
    const node = { id: 3, kind: "instance", name: null, label: "Side", definition: 1, parent: null, tag: null, hidden: false, locked: false, visible: true, xform: I, in_component: false };
    return { groups: [], graph: { context: null, path: [], nodes: [node], objects: [{ id: 1, parent: 3, hidden: false, locked: false, visible: true }], meshes: [], sketches: [], definitions: [{ id: 1, name: "Side", instances: 1 }], tag_colors: {} } } as never;
  };

  it("hovers and selects the point, not the edge nor the closed component the edge is in; Shift adds it", () => {
    for (const _state of [null, inComponent()]) {
      const h = fakeHost({ _state });
      const t = new SelectTool(h);
      t.onEvent(ev("move", [0.5, 0, 1], { picked: both }));
      expect(h.hovered).toEqual(point);
      t.onEvent(ev("click", [0.5, 0, 1], { picked: both }));
      expect(h.sel).toEqual([point]);
      expect(h.statuses.at(-1)?.text).toBe("Selected a guide. Delete erases it.");
      h.sel = [other];
      t.onEvent(ev("click", [0.5, 0, 1], { picked: both, shift: true }));
      expect(h.sel).toEqual([other, point]);
      // A little way along, where the kernel names no point: the edge, or its component.
      t.onEvent(ev("click", [0.6, 0, 1], { picked: pickOf(own) }));
      expect(h.sel).toEqual([_state ? { kind: "node", node: 3 } : own]);
    }
  });

  it("a double-click there still opens the component, or selects the solid, as on the rest of the edge", () => {
    let entered: number | null = null;
    const h = fakeHost({ _state: inComponent(), enterGroup: (g) => (entered = g) });
    new SelectTool(h).onEvent(ev("dblclick", [0.5, 0, 1], { picked: both }));
    expect(entered).toBe(3);
    const loose = fakeHost();
    new SelectTool(loose).onEvent(ev("dblclick", [0.5, 0, 1], { picked: both }));
    expect(loose.sel).toEqual([{ kind: "object", object: 1 }]);
  });

  it("a right-click is on the point, as a click is; a section plane in front of it still wins", () => {
    const h = fakeHost({ _state: inComponent() });
    const e = ev("click", [0.5, 0, 1], { picked: both });
    expect(contextPick(e, h)).toEqual({ entity: point, outside: null });
    const sections = [{ id: 5, parent: null, visible: true }];
    const cut = fakeHost({ _state: { groups: [], graph: { context: null, path: [], nodes: [], objects: [], meshes: [], sketches: [], definitions: [], sections } } as never, pickSection: () => ({ section: 5, control: false, t: 1 }) as never });
    expect(contextPick(e, cut).entity).toEqual({ kind: "section", section: 5 });
  });
});
