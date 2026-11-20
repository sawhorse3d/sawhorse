// The green answer and the warning, with the checker's result set by the test (no real file is
// ready, so the rules themselves are tested in src/c2d).
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { C2dCutRow, C2dResult } from "../c2d/problem";

let answer: C2dResult = { ready: true, problems: [], warnings: [], cuts: [] };
vi.mock("../c2d/check", async () => ({ ...(await vi.importActual<object>("../c2d/check")), checkC2d: () => answer }));

import { C2dCheck } from "./C2dCheck";

afterEach(cleanup);

function pick() {
  fireEvent.change(screen.getByTestId("c2d-input"), { target: { files: [new File(["x"], "job.c2d")] } });
}
const row = (o: Partial<C2dCutRow>): C2dCutRow => ({ layer: "POCKET_7.94MM", what: "Dados and grooves, 7.94 mm deep", shapes: 2, toolpath: "Pocket", bit: 6.35, depth: 7.94, state: "ok", ...o });
const warn = { layer: "PROFILE_THRU", text: "is not the last toolpath, so parts can move before the rest is cut", fix: "Drag it to the end of the list" };
const headings = (el: HTMLElement) => within(el).getAllByRole("heading").map((h) => h.textContent);

describe("Check Carbide Create file: the answers", () => {
  it("a green one-liner when there is nothing to say", async () => {
    answer = { ready: true, problems: [], warnings: [], cuts: [] };
    render(<C2dCheck />);
    pick();
    expect((await screen.findByTestId("c2d-ready")).textContent).toBe("Ready to cut");
    expect(screen.queryByTestId("c2d-problems")).toBeNull();
    expect(screen.queryByTestId("c2d-warnings")).toBeNull();
    expect(screen.queryByText("What this file cuts")).toBeNull();
    expect(screen.queryByText(/to check/)).toBeNull();
  });

  it("still ready with a warning, which is said under Check these and never as a problem", async () => {
    answer = { ready: true, problems: [], warnings: [warn], cuts: [] };
    render(<C2dCheck />);
    pick();
    expect((await screen.findByTestId("c2d-ready")).textContent).toBe("Ready to cut");
    expect(screen.getByText("1 to check")).toBeTruthy();
    expect(screen.queryByTestId("c2d-problems")).toBeNull();
    const w = screen.getByTestId("c2d-warnings");
    expect(w.getAttribute("role")).toBe("status");
    expect(headings(w)).toEqual(["Check these", "Part outlines, cut throughPROFILE_THRU"]);
    expect([...w.querySelectorAll("li > span")].map((s) => s.textContent)).toEqual(["Is not the last toolpath, so parts can move before the rest is cut.", "Fix: Drag it to the end of the list."]);
  });

  it("the same line twice is one line with its count; whole-file problems come first", async () => {
    const p = { layer: "POCKET_6.35MM", text: "Stock to Leave is 0.5 mm, so the joint comes out 1 mm small", fix: "Set Stock to Leave to 0" };
    answer = { ready: false, problems: [p, p, { layer: null, text: "sheet thickness is not set", fix: "Set the thickness in Job Setup" }], warnings: [warn, warn], cuts: [] };
    render(<C2dCheck />);
    pick();
    const box = await screen.findByTestId("c2d-problems");
    expect(headings(box)).toEqual(["Do not cut yet", "This file", "Dados and grooves, 6.35 mm deepPOCKET_6.35MM"]);
    expect(box.textContent).toContain("3 problems");
    expect(box.textContent).toContain("2 to check");
    expect(within(box).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Sheet thickness is not set.Fix: Set the thickness in Job Setup.",
      "Stock to Leave is 0.5 mm, so the joint comes out 1 mm small. (x2)Fix: Set Stock to Leave to 0.",
    ]);
  });

  it("the table says state, words, toolpath and bit, and depth; open when there is no problem", async () => {
    answer = {
      ready: true,
      problems: [],
      warnings: [warn],
      cuts: [row({}), row({ layer: "SCORE_3MM", what: "Score lines, 3 mm deep", toolpath: "Contour", state: "warning", depth: 3 }), row({ toolpath: null, bit: null, depth: null, state: "problem" })],
    };
    render(<C2dCheck />);
    pick();
    await screen.findByTestId("c2d-ready");
    const cuts = screen.getByText("What this file cuts").closest("details")!;
    expect(cuts.open).toBe(true);
    const rows = within(cuts).getAllByRole("row");
    expect(rows.map((r) => [within(r).getByRole("img").getAttribute("aria-label"), ...[...r.querySelectorAll("td")].slice(1).map((td) => td.textContent)])).toEqual([
      ["OK", "Dados and grooves, 7.94 mm deep", "Pocket, 6.35 mm bit", "7.94 mm"],
      ["Check", "Score lines, 3 mm deep", "Contour, 6.35 mm bit", "3 mm"],
      ["Problem", "Dados and grooves, 7.94 mm deep", "No toolpath", ""],
    ]);
  });
});
