// The checker's project-settings rule: each cabinet against what Project setup stored for the
// document (docs/PROJECT-DEFAULTS.md).
import { describe, expect, it } from "vitest";
import { base, IN, kitchen, room12x10, run } from "./kitchen.testkit";
import { reviewPacket } from "./packet";
// @ts-expect-error a plain .mjs script with no types
import { reviewCheck } from "../../scripts/review-check.mjs";

type Finding = { id: string; level: string; text: string; cabinet?: string };
const MM = 0.001;
const A = run("A", 0, 0, 120);
function check(projectStore: unknown, over: Parameters<typeof base>[0] = {}) {
  const rm = room12x10();
  rm.runs = [A];
  const packet = reviewPacket(kitchen(rm, [{ sizes: base({ name: "Base 1", ...over }), run: A, t: 0 }, { sizes: base({ name: "Base 2" }), run: A, t: 24 * IN }], { projectStore }));
  return { packet, mine: (reviewCheck(packet) as Finding[]).filter((f) => f.id === "project-settings") };
}
const T = base().thickness;
const project = (over: Record<string, unknown> = {}) => ({ v: 1, stocks: [{ name: "Laminated birch", thickness: T }], base: "toekick", facing: null, box: null, back: null, ...over });

describe("project-settings", () => {
  it("is skipped, with a note, when no project was applied", () => {
    const { packet, mine } = check(null);
    expect(packet.project.cabinetDefaults).toBeNull();
    expect(mine.map((f) => f.level)).toEqual(["note"]);
  });

  it("says nothing for cabinets that follow the project", () => {
    expect(check(project()).mine).toEqual([]);
  });

  it("doubts a toe kick where the project is on ladder bases", () => {
    const { mine } = check(project({ base: "frame" }));
    expect(mine.map((f) => f.level)).toEqual(["doubt", "doubt"]);
    expect(mine[0].text).toMatch(/has a toe kick/);
    expect(check(project({ base: "frame" }), { base: "none", height: 30.5 * IN }).mine).toHaveLength(1);
  });

  it("doubts a carcass thickness that is none of the project's sheets, beyond 0.1 mm", () => {
    const two = project({ stocks: [{ name: "Laminated birch", thickness: T + 1.8 * MM }, { name: "Baltic birch", thickness: T + 0.05 * MM }] });
    expect(check(two).mine).toEqual([]);
    const off = project({ stocks: [{ name: "Laminated birch", thickness: T + 1.8 * MM }] });
    expect(check(off).mine.map((f) => f.text).join(" ")).toMatch(/none of the project's carcass sheets \(Laminated birch/);
  });

  it("doubts edges that are not banded at the project's facing", () => {
    const faced = project({ facing: { thickness: 0.9 * MM, name: "Laminate" } });
    expect(check(faced).mine).toHaveLength(2);
    const { mine } = check(faced, { band: true, bandCount: 1, band1Size: "custom", band1Thick: 0.9 * MM, band1Name: "Laminate" });
    expect(mine.map((f) => f.cabinet)).toEqual([expect.stringContaining("Base 2")]);
  });

  it("a stored project that makes no sense is dropped, not trusted", () => {
    expect(check({ v: 2, stocks: [] }).packet.project.cabinetDefaults).toBeNull();
    expect(check({ v: 1, stocks: [{ name: "x", thickness: -1 }, { name: "ok", thickness: T }], base: "sideways", facing: { thickness: "thin" } }).packet.project.cabinetDefaults).toEqual({ stocks: [{ name: "ok", thickness: T }], base: "toekick", facing: null });
  });
});
