import { expect, it } from "vitest";
import { placeAppliance, standIn, withoutCarried } from "../../plugins/room-layout/appliances.js";
import { fitRuns } from "../../plugins/room-layout/fit.js";
import { spotFor } from "../../plugins/room-layout/placespot.js";
import { applianceBox, emptyRoom, footprint, frameOnRun, IDENTITY, membership, standingOn, tops, withRun, type Cab, type Room, type Run, type V2 } from "../../plugins/room-layout/room.js";

const inch = 0.0254;
const pt = (x: number, y: number): V2 => [x * inch, y * inch];
const inches = (n: number) => Math.round(n / inch * 1000) / 1000;
const ctx = (room: Room) => ({ room, frames: [], reach: 12 * inch, grid: inch / 4, near: 2 * inch });
const run = (id: string, wall: Run["wall"], from: number, to: number): Run =>
  ({ id, wall, kind: "base", bottom: 0, height: 34.5 * inch, from: from * inch, to: to * inch, depth: 24 * inch });
const box = (id: number, width: number, depth: number): Cab =>
  ({ id, name: "Base " + id, min: [0, -0.75 * inch, 0], max: [width * inch, depth * inch, 34.5 * inch], world: IDENTITY, kind: "base" });

function kitchen() {
  const room = emptyRoom(false);
  room.walls.pts = [pt(0, 0), pt(129, 0), pt(129, 139)];
  room.halves = [{ id: 1, a: pt(129, 139), b: pt(59, 139), thickness: 0, height: 34.5 * inch }];
  const shelves = run("I", "h1b", 22, 70);
  room.runs = [run("F", 1, 0, 102), shelves];
  const row = [0, 1].map((i) => {
    const c = box(i + 1, 24, 12);
    return { ...c, world: frameOnRun(room, shelves, c, 24 * i * inch, 0, 0) };
  });
  return { room, row, deep: box(3, 22, 36) };
}

it("extends the 48 inch shelf row to 70, aligning the fronts even with a deeper run mark", () => {
  const { room, row, deep } = kitchen();
  const spot = spotFor(ctx(room), pt(118, 145), deep, row)!;
  expect(spot).toMatchObject({ ok: true, made: true, run: { id: "I", from: 0 } });
  expect(inches(spot.through!)).toBe(24);
  const corner = { ...deep, world: spot.frame };
  // 139 + 12 + 3/4 at the doors, minus the door and 36 inch box at the back.
  expect(footprint(corner).corners.map((p) => p.map(inches))).toEqual([[129, 151.75], [107, 151.75], [107, 115], [129, 115]]);
  const next = withRun(room, spot.run);
  expect(membership(next, [...row, corner]).loose).toEqual([]);
  expect(spotFor(ctx(next), pt(118, 145), deep, row)?.frame).toEqual(spot.frame);
  expect(fitRuns(next, [...row, corner], row)).toBe(next);
  expect(spotFor(ctx(room), pt(118, 145), box(3, 24, 36), row)?.ok).toBe(false);
  const blocker = box(4, 24, 23.25);
  blocker.world = frameOnRun(room, run("G", "h1a", 0, 24), blocker, 0, 0, 0);
  expect(spotFor(ctx(room), pt(118, 145), deep, [...row, blocker])).toMatchObject({ ok: false, why: "in Base 4" });
});

it("moves a dishwasher to the back of the return, leaving 36 for the sink and 55 for the blind", () => {
  const { room, row, deep } = kitchen();
  const spot = spotFor(ctx(room), pt(118, 145), deep, row)!;
  const cabs = [...row, { ...deep, world: spot.frame }];
  const start = placeAppliance(withRun(room, spot.run), cabs, { kind: "dishwasher" }, room.runs[0], 0);
  if ("error" in start) throw Error(start.error);
  const what = { id: start.appliance.id, kind: "dishwasher" } as const;
  const free = withoutCarried(start.room, what);
  const hit = spotFor(ctx(free), pt(122, 104), standIn(start.room, what)!, cabs)!;
  expect(hit).toMatchObject({ ok: true, caught: { kind: "cabinet", name: deep.name } });
  const moved = placeAppliance(start.room, cabs, what, hit.run, hit.t);
  if ("error" in moved) throw Error(moved.error);
  const ys = applianceBox(moved.room, moved.appliance)!.box.poly.map((p) => inches(p[1]));
  expect([Math.max(...ys), Math.min(...ys), Math.min(...ys) - 36]).toEqual([115, 91, 55]);
  const [wall, bar] = tops(moved.room, cabs);
  expect(Math.max(...wall.poly.map((p) => inches(p[1])))).toBe(114);
  expect(Math.min(...bar.poly.map((p) => inches(p[1])))).toBe(114);
  const higher = { ...moved.room, runs: moved.room.runs.map((r) => r.id === "F" ? { ...r, height: 37 * inch } : r) };
  expect(Math.max(...tops(higher, cabs)[0].poly.map((p) => inches(p[1])))).toBe(115);
  expect(standingOn({ ...free, halves: [] }, 1, cabs)).toEqual([]);
});

it("fits a changed shelf width on an invisible line and leaves ordinary rooms alone", () => {
  const { room, row } = kitchen();
  const before = JSON.stringify({ room, row });
  const resized = [row[0], { ...row[1], max: box(2, 20, 12).max }];
  expect(inches(fitRuns(room, resized, row).runs[1].to)).toBe(66);
  const solid = { ...room, halves: [{ ...room.halves[0], thickness: 4 * inch }] };
  expect(fitRuns(solid, resized, row)).toBe(solid);
  expect(JSON.stringify({ room, row })).toBe(before);
});
