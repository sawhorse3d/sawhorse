// A plugin's lines in the 3D view's right-click menu: which lines a click gets, and what the
// command is told (ADR-0016).
import { describe, expect, it } from "vitest";
import type { Manifest } from "../../packages/plugin-api/src/manifest.ts";
import { clickedFace, viewClick, viewLinesOf } from "./viewLines";

const plugin = (id: string, name: string, menus: unknown[], permissions = ["model.read", "ui"]) => ({ id, name, permissions, contributes: { commands: [], panels: [], tools: [], shortcuts: [], menus } }) as unknown as Manifest;
const cmds = (...keys: string[]) => new Map(keys.map((k) => [k, { title: `T ${k.split("/")[1]}`, pluginName: k.startsWith("b.") ? "Bravo" : "Alpha" }]));

describe("viewLinesOf", () => {
  const alpha = plugin("a.x", "Alpha", [{ command: "one", where: "view" }, { command: "two", where: "view", on: "face" }, { command: "three" }, { command: "four", where: "plugins" }]);
  const bravo = plugin("b.x", "Bravo", [{ command: "one", where: "view", on: "any" }]);
  const all = cmds("a.x/one", "a.x/two", "a.x/three", "a.x/four", "b.x/one");

  it("takes only view lines, the plugins in name order, each plugin's in manifest order", () => {
    expect(viewLinesOf([bravo, alpha], all, true).map((l) => l.key)).toEqual(["a.x/one", "a.x/two", "b.x/one"]);
  });

  it("drops a face line when the click was not on a face", () => {
    expect(viewLinesOf([alpha, bravo], all, false).map((l) => l.key)).toEqual(["a.x/one", "b.x/one"]);
  });

  it("words a line as the command's title and the plugin's name, so it is not taken for the app's own", () => {
    expect(viewLinesOf([alpha], all, false)).toEqual([{ key: "a.x/one", plugin: "Alpha", label: "T one (Alpha)" }]);
  });

  it("skips a command that is not registered, and a plugin without model.read", () => {
    expect(viewLinesOf([alpha], cmds("a.x/two"), true).map((l) => l.key)).toEqual(["a.x/two"]);
    expect(viewLinesOf([plugin("a.x", "Alpha", [{ command: "one", where: "view" }], ["ui"])], all, true)).toEqual([]);
    expect(viewLinesOf([], all, true)).toEqual([]);
  });
});

describe("viewClick", () => {
  it("holds the ray, the snap and the pick as a tool's event does, and the selection before", () => {
    const surface = { at: { kind: "face" as const, object: 7, face: 3 }, frame: { origin: [0, 0, 0], normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, point: [0, 0, 0], t: 1 };
    const e = { ray: { origin: [0, 0, 1], dir: [0, 0, -1] }, snap: { point: [0, 0, 0], kind: "on-face", tip: "On Face", surface, entity: null, lines: [] }, picked: null };
    const at = viewClick(e as never, [{ kind: "object", object: 7 }, { kind: "face", object: 7, face: 3 }], null) as Record<string, unknown>;
    expect(Object.keys(at).sort()).toEqual(["picked", "ray", "selection", "snap"]);
    expect(at.selection).toEqual([{ kind: "solid", id: 7 }, { kind: "face", solid: 7, face: 3 }]);
    expect(at.snap).toMatchObject({ surface: { at: { kind: "face", solid: 7, face: 3 } } });
    expect(at.picked).toBeNull();
  });

  it("is plain data: it survives a JSON round trip unchanged", () => {
    const at = viewClick({ ray: { origin: [0, 0, 1], dir: [0, 0, -1] }, snap: null, picked: null } as never, [], null);
    expect(JSON.parse(JSON.stringify(at))).toEqual(at);
  });
});

describe("clickedFace", () => {
  it("is true for a face of a solid only", () => {
    expect(clickedFace({ surface: { at: { kind: "face", object: 1, face: 2 } } } as never)).toBe(true);
    expect(clickedFace({ surface: { at: { kind: "region", sketch: 1, region: 2 } } } as never)).toBe(false);
    expect(clickedFace({ surface: null })).toBe(false);
    expect(clickedFace(null)).toBe(false);
  });
});
