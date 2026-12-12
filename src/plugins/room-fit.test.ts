import { expect, it } from "vitest";
import { checkSlide, fitRuns, followUpper, opening } from "../../plugins/room-layout/fit.js";
import { applianceFindings, startSize } from "../../plugins/room-layout/appliances.js";
import { check, emptyRoom, footprint, frameOnRun, readHeights, readRoom, snapRuns, tops, type Cab, type Room, type Run, type V3 } from "../../plugins/room-layout/room.js";
import { spotFor } from "../../plugins/room-layout/placespot.js";

const I = 0.0254;
const project = { base: "frame", heights: { ceiling: 96*I, ceilingGap: 3*I, upperBottom: 55*I, counter: 36.5*I, counterThickness: 0.03, ladder: 3.5*I, ladderStock: "lumber" } };
const fmt = (n: number) => String(n / I);
function run(id: string, wall: number, kind: Run["kind"], from: number, to: number, height: number, depth: number): Run {
  return { id, wall, kind, from: from*I, to: to*I, height: height*I, depth: depth*I, bottom: kind === "wall" ? 55*I : 0 };
}
function cab(room: Room, r: Run, id: number, t: number, width: number, high: number, bottom = 0): Cab {
  const bounds = { min: [0,0,0] as V3, max: [width*I, r.depth, high*I] as V3 };
  return { id, name: r.id + id, kind: r.kind, ...bounds, world: frameOnRun(room, r, bounds, t*I, bottom*I) };
}
function kitchen() {
  const room = emptyRoom(false);
  room.walls.pts = [[0,139*I],[0,0],[128*I,0],[128*I,139*I]];
  room.sketch = true;
  const A = run("A", 0, "tall", 78,139,93,26);
  const B = run("B", 0, "wall", 78,115,38,26);
  const C = run("C", 0, "base", 8,55,35.3125,26);
  const D = run("D", 1, "base", 57.5,101.25,31.8125,24);
  const E = run("E", 0, "wall", 25,55,38,12);
  const F = run("F", 2, "base", 16,58,31.8125,24);
  room.runs = [A,B,C,D,E,F];
  room.appliances = [
    { ...startSize("refrigerator"), id: 1, name: "Refrigerator", kind: "refrigerator", run: "A", at: 24.5*I, opens: "front", bottom: 0 },
    { ...startSize("range"), id: 2, name: "Range", kind: "range", run: "D", at: 0, opens: "front", bottom: 0 },
  ];
  const blind = cab(room,F,9,0,42,31.8125,3.5);
  const cabs = [cab(room,A,1,0,24,89.5,3.5), cab(room,A,2,60,24,89.5,3.5), cab(room,B,3,0,37,22,71),
    cab(room,C,4,0,25.5,31.8125,3.5), cab(room,C,5,25.5,25.5,31.8125,3.5),
    cab(room,E,6,0,25.5,38,55), cab(room,E,7,25.5,25.5,38,55), cab(room,D,8,30,13.75,31.8125,3.5), blind];
  return { room, cabs, blind, A,B,C,D,E,F };
}

it("fits a saved layout without changing a box or pretending the pantry collision is gone", () => {
  const {room, cabs} = kitchen();
  const old = JSON.stringify({room,cabs});
  const next = fitRuns(room, cabs);
  expect(JSON.stringify({room,cabs})).toBe(old);
  expect(next.runs.map((r) => Math.round((r.to-r.from)/I*4)/4)).toEqual([84,37,51,43.75,51,42]);
  expect(next.runs[1].over).toBe(1);
  expect(next.runs[1].bottom/I).toBeCloseTo(71);
  expect(next.runs[1].height/I).toBeCloseTo(22);
  expect(fitRuns(next, cabs)).toBe(next);
  expect(next.runs[5].height/I).toBeCloseTo(35.3125);
  expect(tops(next,cabs).every((s) => Math.abs(s.z0/I-35.3125)<1e-6)).toBe(true);
  expect(snapRuns(readRoom(next)!,readHeights(project)!).runs[1]).toEqual(next.runs[1]);
  const notes = check(next,cabs,fmt,project).map((f) => f.text).join(" ");
  expect(notes).not.toMatch(/Runs A and B overlap|uppers start/);
  expect(notes).toContain("overlap");
  expect(applianceFindings(next,cabs,fmt).find((f) => f.text.includes("stands in"))?.fix).toEqual({ kind: "place", cab: 2 });
  expect(checkSlide(next,cabs,[2,4,5],I)).toBeTruthy();
  expect(checkSlide(next,cabs,[2,4,5,6,7],I)).toBeNull();
  expect(checkSlide(next,cabs,[2,4,5,6,7],6*I)).toBeTruthy();
});

it("turns the blind base into the free corner by the range and keeps its front facing the room", () => {
  const {room, cabs, blind} = kitchen();
  const ctx = { room, frames: [], reach: 12*I, grid: I, near: 2*I };
  const spot = spotFor(ctx,[121*I,8*I],blind,cabs)!;
  expect(spot.ok).toBe(true);
  expect(spot.run.wall).toBe(2);
  const fp = footprint({...blind,world:spot.frame});
  expect(Math.min(...fp.corners.map((p) => p[1]))).toBeCloseTo(0);
  expect(fp.corners[0][0]/I).toBeCloseTo(104);
  expect(spotFor(ctx,[121*I,8*I],blind,cabs,1)?.ok).toBeFalsy();
  room.appliances![1].clear.left = 5*I;
  expect(spotFor(ctx,[121*I,8*I],blind,cabs)?.ok).toBeFalsy();
});

it("preserves allowances, the appliance's wall position and an unrelated cabinet's geometry", () => {
  const {room, A,C} = kitchen();
  const one = cab(room,A,1,0,26,93);
  const other = cab(room,C,2,0,25,35.3125);
  room.runs = [{ ...A, to: 137*I }, C];
  room.appliances = [{...room.appliances![0],at:22.5*I}];
  const old = opening(room,room.appliances![0]);
  const top = JSON.stringify(tops(room,[other]));
  const next = fitRuns(room,[one,other]);
  expect(next.runs[0].to/I).toBeCloseTo(139);
  expect(opening(next,next.appliances![0])!.from).toBeCloseTo(old!.from);
  expect(next.runs[1]).toBe(C);
  expect(JSON.stringify(tops(next,[other]))).toBe(top);
});

it("follows a retreating edge and refuses to extend across a walkway", () => {
  const {room,C} = kitchen();
  room.runs = [C];
  const make = (w: number) => [cab(room,C,3,0,w,35.3125)];
  expect(fitRuns(room,make(39),make(47)).runs[0].from/I).toBeCloseTo(16);
  room.openings = [{id:1,kind:"walkway",wall:0,from:0,to:7*I,sill:0,head:80*I}];
  expect(fitRuns(room,make(51),make(47))).toBe(room);
});

it("keeps the drawn length when packing a cabinet to the other end of a run", () => {
  const { room, C } = kitchen();
  room.runs = [C];
  room.appliances = [];
  const before = [cab(room, C, 3, 35, 12, 35.3125)];
  const after = [cab(room, C, 3, 0, 12, 35.3125)];
  expect(fitRuns(room, after, before)).toBe(room);
});

it("moves a linked upper with its appliance, refusing a move into a pantry or up through the ceiling", () => {
  const {room,cabs} = kitchen();
  const fitted = fitRuns(room,cabs);
  const change = (at: number, height = 70) => ({...fitted, appliances: [{...fitted.appliances![0],at:at*I,height:height*I}]});
  const plan = followUpper(fitted,change(23.5),[cabs[2]]);
  if ("error" in plan) throw Error(plan.error);
  expect(plan.moves.get(3)!.translation[1]/I).toBeCloseTo(23);
  expect(followUpper(fitted,change(23.5),cabs)).toHaveProperty("error");
  expect(followUpper(fitted,change(24.5,72),cabs)).toHaveProperty("error");
});
