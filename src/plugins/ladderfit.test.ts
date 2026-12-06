// Whether a row's ladder base reaches every cabinet of it, and what the Rows panel says when it does not
// (plugins/cabinet-generator/ladderfit.js). Worked by hand: cabinets 0.6 m wide, 0.6 m deep, side by side.
import { describe, expect, it } from "vitest";
import { fingerprint, ladderNote, ladderState } from "../../plugins/cabinet-generator/ladderfit.js";

type V = [number, number, number];
type M = { linear: number[][]; translation: V };
const ID: M = { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] };
const move = (t: V): M => ({ linear: ID.linear, translation: t });
const W = 0.6;
const D = 0.6;
const H = 0.1; // the frame's height

type Cab = Parameters<typeof ladderState>[0][number];
type Base = Parameters<typeof ladderState>[1][number];
/** A cabinet at x, its bottom at z (the frame's top by default). */
const cab = (id: number, x: number, name: string, z = H): Cab => ({ id, name, width: W, depth: D, height: 0.9, world: move([x, 0, z]), parent: ID, frame: ID, node: { id, name, kind: "instance", parent: null }, sizes: {}, owner: id }) as unknown as Cab;
/** A frame from x = 0 to `length`, made for `fit`. */
const frame = (id: number, length: number, fit: string, name = `Base frame ${id}`, at: V = [0, 0, 0]): Base => ({ id, node: { id, name, kind: "instance", parent: null }, sizes: { height: H }, world: move(at), parent: ID, frame: ID, kept: { length, depth: D, fit } }) as unknown as Base;

describe("which frames a row stands on and which cabinets are on none", () => {
  const two = [cab(2, 0, "Pantry 29"), cab(3, W, "Pantry 30")];
  const fitTwo = fingerprint(two);

  it("the fingerprint is the joints, the length and the depth, in half millimetres (starts 0 and 1200, length 2400, depth 1200: 0.6 m is 1200 of them)", () => {
    expect(fingerprint(two)).toBe("0,1200,2400,1200");
    expect(fingerprint([two[0]])).toBe("0,1200,1200");
  });

  it("a frame under every cabinet, made for this row: on one frame, none off, nothing changed", () => {
    const s = ladderState(two, [frame(1, 2 * W, fitTwo)]);
    expect(s.frames.map((b) => b.id)).toEqual([1]);
    expect(s.off).toEqual([]);
    expect(s.changed).toBe(false);
    expect(ladderNote(s)).toBeNull();
  });

  it("a frame under the first cabinet only: the second is named, with the fit button", () => {
    const s = ladderState(two, [frame(1, W, fingerprint([two[0]]))]);
    expect(s.frames.map((b) => b.id)).toEqual([1]);
    expect(s.off.map((c) => c.name)).toEqual(["Pantry 30"]);
    expect(ladderNote(s)).toEqual({ text: "Pantry 30 is not on Base frame 1.", fit: true });
  });

  it("a new cabinet generated beside a framed row (at the frame's height, flush with its end) is the one cabinet off one frame", () => {
    const made = [cab(2, 0, "Pantry 29"), cab(3, W, "Pantry 30", H)];
    const s = ladderState(made, [frame(1, W, fingerprint([made[0]]))]);
    expect(s.frames.map((b) => b.id)).toEqual([1]);
    expect(s.off.map((c) => c.id)).toEqual([3]);
  });

  it("several cabinets off the frame: 'are', their names joined with commas", () => {
    const three = [cab(2, 0, "Base 1"), cab(3, W, "Base 2"), cab(4, 2 * W, "Base 3")];
    const s = ladderState(three, [frame(1, W, fingerprint([three[0]]))]);
    expect(ladderNote(s)).toEqual({ text: "Base 2, Base 3 are not on Base frame 1.", fit: true });
  });

  it("every cabinet on the frame, but the row is wider than when the frame was made: the row has changed", () => {
    const s = ladderState(two, [frame(1, 2 * W, "0,1000,2000,1200")]);
    expect(s.off).toEqual([]);
    expect(s.changed).toBe(true);
    expect(ladderNote(s)).toEqual({ text: "The row has changed since Base frame 1 was made.", fit: true });
  });

  it("a cabinet off the frame is named before 'changed' is (the fit button is the same)", () => {
    const s = ladderState(two, [frame(1, W, "something else")]);
    expect(s.changed).toBe(true);
    expect(ladderNote(s)?.text).toBe("Pantry 30 is not on Base frame 1.");
  });

  it("two frames under the row: both named, no fit button (the app does not guess which to keep)", () => {
    const s = ladderState(two, [frame(1, W, "a"), frame(2, W, "b", "Base frame 2", [W, 0, 0])]);
    expect(s.frames.map((b) => b.id)).toEqual([1, 2]);
    expect(s.off).toEqual([]);
    expect(s.changed).toBe(false);
    expect(ladderNote(s)).toEqual({ text: "This row stands on Base frame 1 and Base frame 2.", more: "Delete one, then fit the other to the row.", fit: false });
  });

  it("frames are named in the order of their names, not the order they are stored in", () => {
    const three = [cab(2, 0, "A"), cab(3, W, "B"), cab(4, 2 * W, "C")];
    const s = ladderState(three, [frame(10, W, "c", "Base frame 10", [2 * W, 0, 0]), frame(2, W, "b", "Base frame 2", [W, 0, 0]), frame(1, W, "a")]);
    expect(s.frames.map((b) => b.id)).toEqual([1, 2, 10]);
  });

  it("three frames: all named, 'all but one'", () => {
    const three = [cab(2, 0, "A"), cab(3, W, "B"), cab(4, 2 * W, "C")];
    const s = ladderState(three, [frame(1, W, "a"), frame(2, W, "b", "Base frame 2", [W, 0, 0]), frame(3, W, "c", "Base frame 3", [2 * W, 0, 0])]);
    expect(ladderNote(s)).toEqual({ text: "This row stands on Base frame 1, Base frame 2 and Base frame 3.", more: "Delete all but one, then fit it to the row.", fit: false });
  });

  it("a frame under nothing in the row, or no frame at all: no frames, no note", () => {
    expect(ladderNote(ladderState(two, []))).toBeNull();
    const far = frame(1, W, "a", "Base frame 1", [5, 0, 0]);
    const s = ladderState(two, [far]);
    expect(s.frames).toEqual([]);
    expect(s.off.map((c) => c.id)).toEqual([2, 3]);
    expect(ladderNote(s)).toBeNull();
  });

  it("a cabinet on the floor beside the frame (not at its top) is off it", () => {
    const low = [cab(2, 0, "Pantry 29"), cab(3, W, "Pantry 30", 0)];
    const s = ladderState(low, [frame(1, 2 * W, fingerprint(low))]);
    expect(s.off.map((c) => c.name)).toEqual(["Pantry 30"]);
  });
});
