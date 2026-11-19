// The green answer and the warning, with the checker's result set by the test (no real file is
// ready, so the rules themselves are tested in src/c2d).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { C2dResult } from "../c2d/problem";

let answer: C2dResult = { ready: true, problems: [], warnings: [] };
vi.mock("../c2d/check", async () => ({ ...(await vi.importActual<object>("../c2d/check")), checkC2d: () => answer }));

import { C2dCheck } from "./C2dCheck";

afterEach(cleanup);

function pick() {
  fireEvent.change(screen.getByTestId("c2d-input"), { target: { files: [new File(["x"], "job.c2d")] } });
}

describe("Check Carbide Create file: the answers", () => {
  it("a green one-liner when there is nothing to say", async () => {
    answer = { ready: true, problems: [], warnings: [] };
    render(<C2dCheck />);
    pick();
    expect((await screen.findByTestId("c2d-ready")).textContent).toBe("Ready to cut");
    expect(screen.queryByTestId("c2d-problems")).toBeNull();
    expect(screen.queryByTestId("c2d-warnings")).toBeNull();
  });

  it("still ready with a warning, which is listed", async () => {
    answer = { ready: true, problems: [], warnings: [{ layer: "PROFILE_THRU", text: "is not the last toolpath, so parts can move before the rest is cut", fix: "Drag it to the end of the list" }] };
    render(<C2dCheck />);
    pick();
    expect((await screen.findByTestId("c2d-ready")).textContent).toBe("Ready to cut");
    expect(screen.getByTestId("c2d-warnings").textContent).toContain("PROFILE_THRU: is not the last toolpath, so parts can move before the rest is cut. Drag it to the end of the list.");
  });

  it("the same line twice is one line with its count", async () => {
    const p = { layer: "POCKET_6.35MM", text: "Stock to Leave is 0.5 mm, so the joint comes out 1 mm small", fix: "Set Stock to Leave to 0" };
    answer = { ready: false, problems: [p, p, { layer: null, text: "sheet thickness is not set", fix: "Set the thickness in Job Setup" }], warnings: [] };
    render(<C2dCheck />);
    pick();
    const items = [...(await screen.findByTestId("c2d-problems")).querySelectorAll("li")].map((li) => li.textContent);
    expect(items).toEqual(["POCKET_6.35MM: Stock to Leave is 0.5 mm, so the joint comes out 1 mm small. Set Stock to Leave to 0. (x2)", "sheet thickness is not set. Set the thickness in Job Setup."]);
  });
});
