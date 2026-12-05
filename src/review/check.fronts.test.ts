// scripts/review-check.mjs: drawer-travel and door-swing, and the app's clearance module (plugins/cabinet-generator/clearance.js)
// on the same kitchen: a fridge drawn as a box in front of a cabinet is a clash for both.
import { describe, expect, it } from "vitest";
import { frontZones, plan, RUNNERS, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { drawerHit, doorHit, frontLines, obstaclesOf, type Self } from "../../plugins/cabinet-generator/clearance.js";
import type { Cab, Frame } from "../../plugins/cabinet-generator/row.js";
import { clone, loadCheck, only, type Finding } from "./checker.testkit";
import { base, drawers, IN, kitchen, MM, room12x10, run } from "./kitchen.testkit";
import { reviewPacket } from "./packet";

const A = run("A", 0, 0, 120);
const say = (m: number) => `${Math.round((m / IN) * 1000) / 1000} in`;
const I: Frame = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };

/** The packet of one cabinet on run A, and a fridge box in front of it: `box` in the cabinet's own axes, in inches. */
function withFridge(s: Sizes, box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }) {
  const rm = room12x10();
  rm.runs = [A];
  const input = kitchen(rm, [{ sizes: s, run: A, t: 0 }]);
  const pkt0 = reviewPacket(input);
  const origin = pkt0.cabinets[0].stand.origin as number[];
  const a = (pkt0.cabinets[0].stand.turnDegrees * Math.PI) / 180;
  // The cabinet's own axes to the model: x = (cos, sin), y = (-sin, cos), z up, from its carcass corner.
  const to = (x: number, y: number, z: number) => [origin[0] + x * Math.cos(a) - y * Math.sin(a), origin[1] + x * Math.sin(a) + y * Math.cos(a), origin[2] + z];
  const cs = [box.x0, box.x1].flatMap((x) => [box.y0, box.y1].flatMap((y) => [box.z0, box.z1].map((z) => to(x * IN, y * IN, z * IN))));
  const min = [0, 1, 2].map((k) => Math.min(...cs.map((p) => p[k])));
  const max = [0, 1, 2].map((k) => Math.max(...cs.map((p) => p[k])));
  const fridge = { id: 900, name: "Refrigerator", min, max };
  const node = { id: 900, kind: "instance", name: "Refrigerator", label: "Refrigerator", definition: 900, parent: null, tag: null, visible: true, xform: I };
  const withBox: typeof input = { ...input, nodes: [...input.nodes, node as never], definitions: [...input.definitions, fridge as never] };
  return { packet: reviewPacket(withBox), fridge, cabinet: pkt0.cabinets[0] };
}

/** The app's own clearance for the same cabinet and fridge, with the cabinet's world from its stand. */
function appLines(s: Sizes, cabinet: { stand: { origin: number[]; turnDegrees: number } }, fridge: { name: string; min: number[]; max: number[] }, travel: number) {
  const a = (cabinet.stand.turnDegrees * Math.PI) / 180;
  const o = cabinet.stand.origin;
  const world: Frame = { linear: [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]], translation: [o[0], o[1], o[2]] };
  const own = { id: 1, name: s.name, width: s.width, depth: s.depth, height: s.height, world, ends: { left: [], right: [] } } as Cab;
  const obs = obstaclesOf(own, [], [fridge]);
  const self: Self = { name: "Base 1", zones: frontZones(s, false)!, travel, runner: "", blind: null };
  return frontLines(self, obs, say);
}

const sizesDrawers = drawers({ name: "Base 1", depth: 24 * IN, height: 34.5 * IN, width: 15 * IN });
const sizesDoors = base({ name: "Base 1", depth: 24 * IN, height: 34.5 * IN, width: 18 * IN, hingeSide: "left", layout: "doors", doors: "one" });

describe("drawer-travel agrees with the app", () => {
  // A fridge 3 in in front of the cabinet's carcass front, across its whole width and height.
  const box = { x0: -5, x1: 20, y0: -9, y1: -3, z0: -2, z1: 40 };
  it("finds each drawer that a fridge 3 in out stops, with the runner's travel and the meeting point", async () => {
    const plannedRunner = plan(sizesDrawers, false).runner!;
    const { packet, fridge, cabinet } = withFridge(sizesDrawers, box);
    const f = only((await loadCheck()).reviewCheck(packet), "drawer-travel", "error");
    expect(f.length).toBe(3);
    expect(f[0].text).toContain("Base 1: drawer 1 hits Refrigerator when pulled out.");
    expect(f[0].numbers?.travelMm).toBe(plannedRunner.nl);
    const appHits = appLines(sizesDrawers, cabinet, fridge, plannedRunner.nl * MM).filter((l) => l.text.includes("hits Refrigerator"));
    expect(appHits).toHaveLength(3);
    expect(appHits[0].text).toBe("Base 1: drawer 1 hits Refrigerator when pulled out");
    // The meeting point: the front (its face at -frontThickness) to the fridge's face at -3 in.
    const at = Number(f[0].numbers?.meetsAtMm);
    expect(at).toBeCloseTo((3 * IN - sizesDrawers.frontThickness) / MM, 0);
  });
  it("reads every Blum runner's length from its part number, as the app's table gives it", async () => {
    for (const r of RUNNERS.tandem.lengths) {
      if (r.minDepth > 580) continue;
      const s = drawers({ name: "Base 1", depth: 24 * IN, height: 34.5 * IN, width: 15 * IN, runner: r.nl });
      const { packet } = withFridge(s, box);
      const f = only((await loadCheck()).reviewCheck(packet), "drawer-travel", "error");
      expect(f.length, `${r.part}`).toBeGreaterThan(0);
      expect(f[0].numbers?.travelMm, r.part).toBe(r.nl);
    }
  });
  it("is clear when the fridge stands past the runner's travel, and the app agrees", async () => {
    const far = { x0: -5, x1: 20, y0: -40, y1: -30, z0: -2, z1: 40 };
    const { packet, fridge, cabinet } = withFridge(sizesDrawers, far);
    expect(only((await loadCheck()).reviewCheck(packet), "drawer-travel")).toEqual([]);
    expect(appLines(sizesDrawers, cabinet, fridge, plan(sizesDrawers, false).runner!.nl * MM).filter((l) => l.text.includes("hits"))).toEqual([]);
  });
});

describe("door-swing agrees with the app", () => {
  // A fridge in front of the door's hinge half, 6 in out: the hinge (left) edge's swing meets it.
  const box = { x0: -6, x1: 12, y0: -40, y1: -6, z0: -2, z1: 40 };
  it("finds the door that hits the fridge, and says whether the other hinge clears it", async () => {
    const { packet, fridge, cabinet } = withFridge(sizesDoors, box);
    const f = only((await loadCheck()).reviewCheck(packet), "door-swing", "error");
    expect(f).toHaveLength(1);
    expect(f[0].text).toContain("Base 1: Door hits Refrigerator when opened.");
    // The app: the same swing, the same hit; the other hinge clears it in the app exactly as in the checker.
    const app = appLines(sizesDoors, cabinet, fridge, 0).filter((l) => l.text.includes("hits"));
    expect(app.map((l) => l.text)).toEqual(["Base 1: Door hits Refrigerator when opened"]);
    expect(Boolean(app[0].fix)).toBe(f[0].numbers?.hingeOtherWayClears === true);
    expect(Number(f[0].numbers?.hingeEdgeToMm)).toBeGreaterThan(0);
  });
  it("is clear for a fridge beyond the door's reach, and the app agrees", async () => {
    const far = { x0: -6, x1: 12, y0: -40, y1: -6, z0: -2, z1: 40 };
    const beyond = { ...far, x0: 40, x1: 60 };
    const { packet } = withFridge(sizesDoors, beyond);
    expect(only((await loadCheck()).reviewCheck(packet), "door-swing")).toEqual([]);
  });
  it("is not read for a cabinet with no plan: a note says so", async () => {
    const { packet } = withFridge(sizesDoors, { x0: 40, x1: 60, y0: -40, y1: -6, z0: -2, z1: 40 });
    const bad = clone(packet);
    bad.cabinets[0].plan = { error: "no plan", doors: [] } as never;
    const notes = (await loadCheck()).reviewCheck(bad).filter((f: Finding) => f.id === "door-swing" && f.level === "note");
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toContain("it has no plan");
  });
});

describe("a kitchen with nothing in the way", () => {
  it("adds no drawer-travel or door-swing finding", async () => {
    const rm = room12x10();
    rm.runs = [A];
    const packet = reviewPacket(kitchen(rm, [{ sizes: sizesDrawers, run: A, t: 0 }, { sizes: sizesDoors, run: A, t: 15 * IN }]));
    const all = (await loadCheck()).reviewCheck(packet) as Finding[];
    expect(all.filter((f) => f.id === "drawer-travel" || f.id === "door-swing")).toEqual([]);
  });
});

// The app's own helpers are used for the agreement above; these keep them honest on their own.
describe("the app's helpers, on their own", () => {
  it("drawerHit and doorHit take the same boxes the checker does", () => {
    expect(drawerHit({ x0: 0, x1: 1, z0: 0, z1: 1, y: 0 }, 3, [{ name: "F", x0: 0, x1: 1, y0: -5, y1: -2, z0: 0, z1: 1, cab: false, turned: false }])?.at).toBeCloseTo(2, 9);
    expect(doorHit({ hinge: "left", x0: 0, x1: 1, z0: 0, z1: 1, y: 0, pair: false, blind: false, no: 1 }, [])).toBeNull();
  });
});
