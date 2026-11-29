import { describe, expect, it, vi } from "vitest";
import { guardedSave } from "./exportGuard";
import { isBlocking, type NestProblem } from "./cnc";
import { smallNesting } from "./fixture";
import { nestingDxf } from "./dxf";
import { lastCheck, leadProblems, sheetGate } from "./sheetGate";

const IN = 0.0254;
const bit = { diameter: IN / 4, name: "1/4 in" };

describe("the last check on a sheet's file", () => {
  const n = smallNesting();
  const router = { ...n, pieces: n.pieces.map((p) => ({ ...p, kerf: (5 * IN) / 16, trim: IN / 2 })) };

  it("passes the file the writer makes when the parts are spaced for the bit", () => {
    // Re-place the parts 5/16 in apart: the fixture's second shelf starts 1/8 in after the first.
    const spaced = structuredClone(router);
    for (const p of spaced.pieces) p.placements.forEach((q, i) => { q.x = i * (q.dx + (5 * IN) / 16) + IN / 2; q.y = IN / 2; });
    const files = spaced.pieces.map((_, i) => ({ index: i, text: nestingDxf(spaced, "lwpolyline", undefined, { piece: i, overcut: true }) }));
    expect(sheetGate(spaced, files, bit)).toEqual([]);
  });

  it("stops a file whose parts are closer than the bit, naming the sheet and the kind once", () => {
    const tight = structuredClone(router);
    const board = tight.pieces[0];
    board.placements[1].x = board.placements[0].x + board.placements[0].dx + IN / 8;
    const files = tight.pieces.map((_, i) => ({ index: i, text: nestingDxf(tight, "lwpolyline", undefined, { piece: i, overcut: true }) }));
    const found = sheetGate(tight, files, bit);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "spacing", name: "Board 1 of 1", text: "parts are too close for the bit." });
  });

  it("stops a file that is not what it should be, and does not check the track saw's sheets", () => {
    const files = [{ index: 0, text: nestingDxf(router, "lwpolyline", undefined, { piece: 0, overcut: true }).replace("$INSUNITS\n 70\n4", "$INSUNITS\n 70\n1") }];
    expect(sheetGate(router, files, bit).map((x) => x.kind)).toContain("sheetcheck");
    const saw = structuredClone(router);
    saw.pieces[0].saw = true;
    expect(sheetGate(saw, files, bit)).toEqual([]);
  });
});

describe("an export with the parts too close for the bit saves nothing", () => {
  const exportOnce = async (kerf: number, chosen: typeof bit | null, trim = IN / 2) => {
    const n = smallNesting();
    n.settings = { ...n.settings, kerf };
    for (const p of n.pieces) {
      p.kerf = kerf;
      p.trim = trim;
    }
    const board = n.pieces[0];
    board.placements.forEach((q, i) => { q.x = IN / 2 + i * (q.dx + kerf); q.y = IN / 2; });
    const save = vi.fn();
    const asked: NestProblem[][] = [];
    const files = () => n.pieces.map((_, i) => ({ index: i, text: nestingDxf(n, "lwpolyline", undefined, { piece: i, overcut: true }) }));
    await guardedSave<undefined, NestProblem>(n, {
      blocked: () => null,
      problems: (m) => leadProblems(m, "sixteenth", chosen),
      ask: (problems) => asked.push(problems),
      refuse: () => undefined,
      // What the app's save does: the last check on the files, then the save dialogs.
      save: (m) => {
        const failed = lastCheck(m, files(), chosen);
        if (failed.length) asked.push(failed);
        else save();
      },
    });
    return { save, asked };
  };

  it("a margin of 1/4 in: a sheet out of square would lose the parts at its edge, so it is blocking, and nothing is saved", async () => {
    const { save, asked } = await exportOnce((5 * IN) / 16, bit, IN / 4);
    expect(save).not.toHaveBeenCalled();
    expect(asked).toEqual([[{ kind: "spacing", tag: "", name: "Sheet margin", text: "1/4 in at the sheet's edge; a sheet out of square needs 1/2 in." }]]);
    expect(isBlocking(asked[0])).toBe(true);
  });

  it("kerf 1/8 in with a 1/4 in bit: the question is blocking, and nothing is saved", async () => {
    const { save, asked } = await exportOnce(IN / 8, bit);
    expect(save).not.toHaveBeenCalled();
    expect(asked).toHaveLength(1);
    expect(asked[0][0]).toMatchObject({ kind: "spacing", text: "parts are 1/8 in apart; your 1/4 in bit needs 5/16 in." });
    expect(isBlocking(asked[0])).toBe(true);
  });

  it("no profile bit chosen: blocking, nothing is saved", async () => {
    const { save, asked } = await exportOnce(IN / 8, null);
    expect(save).not.toHaveBeenCalled();
    expect(asked[0][0].kind).toBe("nobit");
  });

  it("even with the question bypassed, the last check stops the files", async () => {
    const n = smallNesting();
    for (const p of n.pieces) p.trim = IN / 2;
    const files = n.pieces.map((_, i) => ({ index: i, text: nestingDxf(n, "lwpolyline", undefined, { piece: i, overcut: true }) }));
    expect(lastCheck(n, files, bit).some((x) => x.kind === "spacing")).toBe(true);
    expect(lastCheck(n, files, null)[0].kind).toBe("nobit");
  });

  it("spaced for the bit (5/16 in), the files pass and are saved", async () => {
    const { save, asked } = await exportOnce((5 * IN) / 16, bit);
    expect(asked).toEqual([]);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
