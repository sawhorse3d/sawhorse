import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

describe("Check Carbide Create file", () => {
  it("has a button and a file input that takes .c2d", () => {
    render(<C2dCheck />);
    expect(screen.getByRole("button", { name: "Check Carbide Create file" })).toBeTruthy();
    expect(screen.getByTestId("c2d-input").getAttribute("accept")).toBe(".c2d");
    expect(screen.queryByTestId("c2d-ready")).toBeNull();
    expect(screen.queryByTestId("c2d-problems")).toBeNull();
  });

  it("lists a real file's problems, one line each: layer, problem, fix", async () => {
    render(<C2dCheck />);
    pick(file("quarter-inch.c2d"));
    const box = await screen.findByTestId("c2d-problems");
    expect(box.getAttribute("role")).toBe("alert");
    expect(box.textContent).toContain("Do not cut yet: 1 problem");
    const items = [...box.querySelectorAll("li")].map((li) => li.textContent);
    expect(items).toEqual(["PROFILE_THRU: depth 6.401 mm only reaches the bottom, so parts may not cut free and a thin skin tears the edge. Cut 6.901 mm deep."]);
    expect(screen.queryByTestId("c2d-ready")).toBeNull();
    expect(screen.getByText("quarter-inch.c2d")).toBeTruthy();
  });

  it("says each problem of the 2of3 file and the count, and its warning apart", async () => {
    render(<C2dCheck />);
    pick(file("2of3.c2d"));
    const box = await screen.findByTestId("c2d-problems");
    expect(box.textContent).toContain("2 problems");
    expect(box.querySelectorAll("li").length).toBe(2);
    expect(screen.getByTestId("c2d-warnings").textContent).toContain("corners come out rounder");
  });

  it("says a file that is not a Carbide Create file is not one", async () => {
    render(<C2dCheck />);
    pick(new File(["G21 G90\n".repeat(200)], "job.nc"));
    const box = await screen.findByTestId("c2d-problems");
    expect(box.textContent).toContain("Not a Carbide Create file. Pick the .c2d you saved in Carbide Create.");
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

  it("is in the Nesting section", () => {
    render(<NestingSection nesting={smallNesting()} rounding="sixteenth" units="frac-in" onSettings={() => {}} onStock={() => {}} onHover={() => {}} onSelect={() => {}} />);
    expect(screen.getByTestId("c2d-check")).toBeTruthy();
  });
});
