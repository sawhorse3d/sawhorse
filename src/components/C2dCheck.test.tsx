import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { smallNesting } from "../nesting/fixture";
import { C2dCheck } from "./C2dCheck";
import { NestingSection } from "./NestingSection";

afterEach(cleanup);

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const file = (name: string, as = name) => new File([new Uint8Array(readFileSync(path.join(dir, name)))], as);

function pick(f: File) {
  fireEvent.change(screen.getByTestId("c2d-input"), { target: { files: [f] } });
}
const texts = (el: Element, sel: string) => [...el.querySelectorAll(sel)].map((n) => n.textContent);
const headings = (el: HTMLElement) => within(el).getAllByRole("heading").map((h) => h.textContent);

describe("Check Carbide Create file", () => {
  it("has a button, a file input that takes .c2d and a hint to drop one", () => {
    render(<C2dCheck />);
    expect(screen.getByRole("button", { name: "Check Carbide Create file" })).toBeTruthy();
    expect(screen.getByTestId("c2d-input").getAttribute("accept")).toBe(".c2d");
    expect(screen.getByText("or drop the .c2d here")).toBeTruthy();
    expect(screen.queryByTestId("c2d-ready")).toBeNull();
    expect(screen.queryByTestId("c2d-problems")).toBeNull();
  });

  it("says a real file's problem under its layer, with the fix on its own line", async () => {
    render(<C2dCheck />);
    pick(file("quarter-inch.c2d"));
    const box = await screen.findByTestId("c2d-problems");
    expect(box.getAttribute("role")).toBe("alert");
    expect(headings(box)).toEqual(["Do not cut yet", "Part outlines, cut throughPROFILE_THRU"]);
    expect(box.textContent).toContain("1 problem");
    const li = within(box).getAllByRole("listitem");
    expect(li.length).toBe(1);
    expect(texts(li[0], ":scope > span")).toEqual(["Depth 6.401 mm only reaches the bottom, so parts may not cut free and a thin skin tears the edge.", "Fix: Cut 6.901 mm deep."]);
    expect(li[0].querySelector("b")?.textContent).toBe("Fix:");
    expect(screen.queryByTestId("c2d-ready")).toBeNull();
    expect(screen.getByText("quarter-inch.c2d")).toBeTruthy();
    expect(screen.queryByText("or drop the .c2d here")).toBeNull();
  });

  it("lists what the file cuts, closed when there are problems", async () => {
    render(<C2dCheck />);
    pick(file("quarter-inch.c2d"));
    await screen.findByTestId("c2d-problems");
    const cuts = screen.getByText("What this file cuts").closest("details")!;
    expect(cuts.open).toBe(false);
    const rows = within(cuts).getAllByRole("row");
    expect(rows.length).toBe(1);
    expect(within(rows[0]).getByRole("img").getAttribute("aria-label")).toBe("Problem");
    expect(texts(rows[0], "td").slice(1)).toEqual(["Part outlines, cut through", "Contour, 6.35 mm bit", "6.401 mm"]);
  });

  it("says each problem of the 2of3 file by layer, its warning apart, and the table", async () => {
    render(<C2dCheck />);
    pick(file("2of3.c2d"));
    const box = await screen.findByTestId("c2d-problems");
    expect(box.textContent).toContain("2 problems");
    expect(box.textContent).toContain("2 to check");
    expect(headings(box)).toEqual(["Do not cut yet", "Part outlines, cut throughPROFILE_THRU", "35 mm holes, 13 mm deepDRILL_D35MM_13MM"]);
    expect(within(box).getAllByRole("listitem").length).toBe(2);
    expect(texts(box, ".c2d-fix")).toContain("Fix: Set Stock to Leave to 0.");
    const warn = screen.getByTestId("c2d-warnings");
    expect(headings(warn)).toEqual(["Check these", "Part outlines, cut throughPROFILE_THRU", "35 mm holes, 13 mm deepDRILL_D35MM_13MM"]);
    expect(warn.textContent).toContain("corners come out rounder");
    expect(warn.textContent).toContain("Fix: Pick the named bit");
    const rows = within(screen.getByText("What this file cuts").closest("details")!).getAllByRole("row");
    expect(rows.map((r) => texts(r, "td").slice(1))).toEqual([
      ["Part outlines, cut through", "Contour, 6.35 mm bit", "19.075 mm"],
      ["35 mm holes, 13 mm deep", "Pocket, 6.35 mm bit", "13 mm"],
    ]);
    expect(rows.map((r) => within(r).getByRole("img").getAttribute("aria-label"))).toEqual(["Problem", "Problem"]);
  });

  it("says a file that is not a Carbide Create file is not one, under This file", async () => {
    render(<C2dCheck />);
    pick(new File(["G21 G90\n".repeat(200)], "job.nc"));
    const box = await screen.findByTestId("c2d-problems");
    expect(headings(box)).toEqual(["Do not cut yet", "This file"]);
    expect(texts(box, "li > span")).toEqual(["Not a Carbide Create file.", "Fix: Pick the .c2d you saved in Carbide Create."]);
    expect(screen.queryByText("What this file cuts")).toBeNull();
    expect(screen.queryByTestId("c2d-ready")).toBeNull();
  });

  it("a second file replaces the first one's answer", async () => {
    render(<C2dCheck />);
    pick(file("quarter-inch.c2d"));
    await screen.findByTestId("c2d-problems");
    pick(file("synthetic.sqlite", "other.c2d"));
    await waitFor(() => expect(screen.getByTestId("c2d-problems").textContent).toContain("Not a Carbide Create file"));
    expect(screen.getByText("other.c2d")).toBeTruthy();
  });

  it("checks a .c2d dropped on the box, and lights the box while a file is over it", async () => {
    render(<C2dCheck />);
    const box = screen.getByTestId("c2d-check");
    const over = { dataTransfer: { types: ["Files"], files: [] } };
    fireEvent.dragEnter(box, over);
    expect(box.hasAttribute("data-over")).toBe(true);
    fireEvent.dragLeave(box, over);
    expect(box.hasAttribute("data-over")).toBe(false);
    fireEvent.dragEnter(box, over);
    fireEvent.drop(box, { dataTransfer: { types: ["Files"], files: [file("quarter-inch.c2d")] } });
    expect(box.hasAttribute("data-over")).toBe(false);
    expect((await screen.findByTestId("c2d-problems")).textContent).toContain("PROFILE_THRU");
    expect(screen.getByText("quarter-inch.c2d")).toBeTruthy();
  });

  it("ignores a drag that is not a file", () => {
    render(<C2dCheck />);
    const box = screen.getByTestId("c2d-check");
    const text = { dataTransfer: { types: ["text/plain"], files: [] } };
    fireEvent.dragEnter(box, text);
    expect(box.hasAttribute("data-over")).toBe(false);
    fireEvent.drop(box, text);
    expect(screen.queryByTestId("c2d-problems")).toBeNull();
  });

  it("is in the Nesting section", () => {
    render(<NestingSection nesting={smallNesting()} rounding="sixteenth" units="frac-in" onSettings={() => {}} onStock={() => {}} onHover={() => {}} onSelect={() => {}} />);
    expect(screen.getByTestId("c2d-check")).toBeTruthy();
  });
});
