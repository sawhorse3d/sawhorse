import { describe, expect, it } from "vitest";
import { checkModel, problemLine } from "./check";
import { contourJson, pocketJson, sourceOf, POCKET, PROFILE } from "./fix-source";
import { buildModel } from "./model";
import { cleanJob, rect, toolpath } from "./synthetic";

const lines = (m = cleanJob()) => checkModel(m).problems.map(problemLine);
const group = (enabled: unknown, uuid = "{g}") => ({ rowid: 200, type: "toolpath_group", json: { enabled, expanded: true, name: "Group", uuid } });

describe("a disabled toolpath group", () => {
  const tps: [number, Record<string, unknown>][] = [[1, pocketJson("a", [POCKET])]];
  const built = (g?: ReturnType<typeof group>) => {
    const src = sourceOf(tps);
    if (g) src.items.push(g);
    return buildModel(src);
  };
  it("a toolpath in a disabled group is off", () => {
    expect(built(group(false)).toolpaths[0]).toMatchObject({ enabled: true, groupOff: true });
  });
  it("a toolpath in an enabled group is on", () => {
    expect(built(group(true)).toolpaths[0].groupOff).toBe(false);
  });
  it("a group uuid that is not in the file is not off, and a group of another uuid does not count", () => {
    expect(built().toolpaths[0].groupOff).toBe(false);
    expect(built(group(false, "{other}")).toolpaths[0].groupOff).toBe(false);
  });
  it("a group listed after its toolpath still switches it off", () => {
    const src = sourceOf(tps);
    src.items.unshift(group(false));
    expect(buildModel(src).toolpaths[0].groupOff).toBe(true);
  });
  it("a group whose enabled is not true or false is unreadable", () => {
    const m = built(group("yes"));
    expect(m.unreadable).toHaveLength(1);
    expect(m.unreadable[0]).toContain("item 200");
  });
  it("a group-off toolpath cuts nothing: its layer is uncovered", () => {
    const m = cleanJob();
    m.toolpaths[1] = { ...m.toolpaths[1], groupOff: true };
    expect(lines(m)).toContain("POCKET_6.35MM: cut won't be made, no enabled toolpath. Link an enabled toolpath to this layer.");
    expect(lines()).toEqual([]);
  });
});

describe("a toolpath that cuts a layer that is not for cutting", () => {
  const msg = (layer: string, n: number) => `${layer}: a toolpath cuts ${n} shape${n === 1 ? "" : "s"} here, and this layer is not for cutting. Unlink the toolpath, or move the shapes to a cut layer.`;
  it("linked by shape id to a STOCK shape", () => {
    const m = cleanJob();
    m.shapes[0] = { ...m.shapes[0], id: "stock-1" };
    m.toolpaths[1] = { ...m.toolpaths[1], shapes: ["stock-1"] };
    expect(lines(m)).toContain(msg("STOCK", 1));
  });
  it("linked to the DEFAULT layer", () => {
    const m = cleanJob();
    m.shapes.push(rect("DEFAULT", 0, 0, 10, 10, "d1"), rect("DEFAULT", 20, 0, 30, 10, "d2"));
    m.toolpaths[1] = { ...m.toolpaths[1], layers: ["{DEFAULT}"] };
    expect(lines(m)).toContain(msg("DEFAULT", 2));
  });
  it("a disabled toolpath is not judged", () => {
    const m = cleanJob();
    m.shapes[0] = { ...m.shapes[0], id: "stock-1" };
    m.toolpaths[1] = { ...m.toolpaths[1], shapes: ["stock-1"], enabled: false };
    expect(lines(m).join("\n")).not.toContain("not for cutting");
  });
  it("a shape id on a cut layer is fine", () => {
    const m = cleanJob();
    m.toolpaths[1] = { ...m.toolpaths[1], shapes: ["p1"] };
    expect(lines(m).join("\n")).not.toContain("not for cutting");
  });
  it("a toolpath linked to the STOCK layer itself is left to the existing rule, not said twice", () => {
    const m = cleanJob();
    m.toolpaths[1] = { ...m.toolpaths[1], layers: ["{STOCK}"] };
    const l = lines(m);
    expect(l).toContain("STOCK: has a toolpath, so the sheet outline or labels get cut. Unlink the toolpath from this layer.");
    expect(l.join("\n")).not.toContain("not for cutting");
  });
});

describe("the bit shape", () => {
  const flat = "the bit is not a flat end mill (a V or ball bit leaves a sloped or round floor). Pick a flat end mill.";
  it.each([["toolType", 1], ["toolAngle", 45], ["toolCorner", 1.5]] as const)("%s not 0 is a problem", (field, v) => {
    const m = cleanJob();
    m.toolpaths[1] = { ...m.toolpaths[1], [field]: v };
    expect(lines(m)).toContain(`POCKET_6.35MM: ${flat}`);
  });
  it("a flat bit, and a bit that does not say, are not judged", () => {
    expect(lines().join("\n")).not.toContain("flat end mill");
    const m = cleanJob();
    m.toolpaths[1] = { ...m.toolpaths[1], toolType: null, toolAngle: null, toolCorner: null };
    expect(lines(m).join("\n")).not.toContain("flat end mill");
  });
  it("is read from the tool record; absent keys are null", () => {
    const j = pocketJson("a", [POCKET]);
    const t = j.tool as Record<string, unknown>;
    expect(buildModel(sourceOf([[1, j]])).toolpaths[0]).toMatchObject({ toolType: 0, toolAngle: 0, toolCorner: 0 });
    j.tool = { ...t, type: 2, angle: 60, corner_radius: 1 };
    expect(buildModel(sourceOf([[1, j]])).toolpaths[0]).toMatchObject({ toolType: 2, toolAngle: 60, toolCorner: 1 });
    const { type: _t, angle: _a, corner_radius: _c, ...bare } = t;
    j.tool = bare;
    expect(buildModel(sourceOf([[1, j]])).toolpaths[0]).toMatchObject({ toolType: null, toolAngle: null, toolCorner: null });
  });
});

describe("a setting that is there but not readable", () => {
  const read = (j: Record<string, unknown>) => buildModel(sourceOf([[7, j]]));
  const bad: [string, Record<string, unknown>][] = [
    ["stock_to_leave", { stock_to_leave: "lots" }],
    ["stepdown", { stepdown: "x" }],
    ["depth_per_pass", { depth_per_pass: {} }],
    ["stepover", { stepover: null }],
    ["tab_height", { tab_height: "tall" }],
    ["ofset_dir", { ofset_dir: "left" }],
    ["ignore_tabs", { ignore_tabs: "yes" }],
    ["flip_inside_outside", { flip_inside_outside: 1 }],
  ];
  it.each(bad)("%s makes the toolpath unreadable", (_k, o) => {
    const m = read(contourJson("c", [PROFILE], o));
    expect(m.toolpaths).toHaveLength(0);
    expect(m.unreadable).toEqual(["item 7 (a toolpath's fields) cannot be read"]);
  });
  it.each(["feedrate", "plungerate", "rpm"])("speeds.%s makes it unreadable", (k) => {
    const j = pocketJson("p", [POCKET]);
    j.speeds = { feedrate: 1905, plungerate: 381, rpm: 18000, [k]: "fast" };
    expect(read(j).unreadable).toHaveLength(1);
  });
  it("a number written as text still reads; absent keys keep their defaults", () => {
    const m = read(contourJson("c", [PROFILE], { stepover: "3", stock_to_leave: "0.5" }));
    expect(m.unreadable).toEqual([]);
    expect(m.toolpaths[0]).toMatchObject({ stepover: 3, stockToLeave: 0.5 });
    const j = contourJson("c", [PROFILE]);
    delete j.ofset_dir;
    delete j.tab_height;
    delete j.ignore_tabs;
    delete j.stock_to_leave;
    j.speeds = {};
    const n = read(j);
    expect(n.unreadable).toEqual([]);
    expect(n.toolpaths[0]).toMatchObject({ offsetDir: null, tabHeight: null, ignoreTabs: false, stockToLeave: 0, feed: null });
  });
  it("the unreadable toolpath is a problem on the file", () => {
    expect(lines(read(pocketJson("p", [POCKET], { stepover: "wide" }))).join("\n")).toContain("cannot be read");
  });
});

describe("toolpath helper", () => {
  it("toolpath() defaults are clean", () => {
    expect(toolpath(1, [POCKET])).toMatchObject({ groupOff: false, toolType: 0, toolAngle: 0, toolCorner: 0 });
  });
});
