import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { checkC2d } from "../c2d/check";
import { C2dFixCopy, fixedName } from "./C2dFixCopy";

afterEach(cleanup);

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const bytes = (name: string) => new Uint8Array(readFileSync(path.join(dir, name)));

function show(name: string, save = async (as: string) => as) {
  const file = bytes(name);
  const saved: { name: string; bytes: Uint8Array }[] = [];
  render(<C2dFixCopy name={name} file={file} result={checkC2d(file)} save={async (as, b) => (saved.push({ name: as, bytes: b }), save(as))} />);
  return saved;
}

describe("Save a fixed copy", () => {
  it("names the copy after the file", () => {
    expect(fixedName("sheet 1.c2d")).toBe("sheet 1-fixed.c2d");
    expect(fixedName("SHEET.C2D")).toBe("SHEET-fixed.c2d");
  });

  it("lists what it will change in plain words and says the copy comes out ready", () => {
    show("test-3-4-01.c2d");
    const box = screen.getByTestId("c2d-fixcopy");
    expect(box.textContent).toContain("Sawpeoko can fix 6 of 6 problems");
    const items = [...box.querySelectorAll("li")].map((li) => li.textContent);
    expect(items).toEqual([
      "5 mm holes, 11.5 mm deepDrilling → Pocket toolpath, same 3.175 mm bit, stepover half the bit, no Stock to Leave",
      "5 mm holes, 13 mm deepDrilling → Pocket toolpath, same 3.175 mm bit, stepover half the bit, no Stock to Leave",
      "Dados and grooves, 7.94 mm deepStock to Leave 0.5 mm → 0",
      "Dados and grooves, 6.35 mm deepStock to Leave 0.5 mm → 0",
      "Part outlines, cut throughDepth 19.075 mm → 19.575 mm, through the sheet",
    ]);
    expect(screen.getByTestId("c2d-after").textContent).toBe("The copy comes out ready to cut.");
    expect(screen.getByTestId("c2d-thick").textContent).toContain("Job Setup, 19.075 mm. Measure your sheet");
    expect(screen.queryByTestId("c2d-saved")).toBeNull();
  });

  it("saves a new file that checks as ready, under a new name, and says what to do next", async () => {
    const saved = show("test-3-4-01.c2d");
    fireEvent.click(screen.getByRole("button", { name: "Save a fixed copy" }));
    const note = await screen.findByTestId("c2d-saved");
    expect(note.textContent).toContain("Saved test-3-4-01-fixed.c2d.");
    expect(note.textContent).toContain("save it there before you cut");
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe("test-3-4-01-fixed.c2d");
    expect(checkC2d(saved[0].bytes).ready).toBe(true);
  });

  it("says how many problems are left for the person", () => {
    show("hlaf-inve-v3.c2d");
    expect(screen.getByTestId("c2d-fixcopy").textContent).toContain("Sawpeoko can fix 3 of 4 problems");
    expect(screen.getByTestId("c2d-after").textContent).toBe("1 problem left for you in Carbide Create.");
  });

  it("a cancelled save says nothing, and a failed one says nothing was written", async () => {
    show("quarter-inch.c2d", async () => null as unknown as string);
    fireEvent.click(screen.getByRole("button", { name: "Save a fixed copy" }));
    await waitFor(() => expect(screen.queryByTestId("c2d-saved")).toBeNull());
    cleanup();
    show("quarter-inch.c2d", async () => {
      throw new Error("disk");
    });
    fireEvent.click(screen.getByRole("button", { name: "Save a fixed copy" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Nothing was written");
  });

  it("shows nothing for a file that is ready, or that it cannot fix", () => {
    const file = bytes("quarter-inch.c2d");
    const { container } = render(<C2dFixCopy name="a.c2d" file={file} result={{ ready: true, problems: [], warnings: [], cuts: [] }} />);
    expect(container.textContent).toBe("");
  });
});
