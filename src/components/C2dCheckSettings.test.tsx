// The check settings in the Carbide Create check: they show, a change is kept on this device and
// checks the file already picked again, and blocked storage is not a crash. Real fixtures.
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPTIONS_KEY } from "../c2d/options-store";
import { C2dCheck } from "./C2dCheck";

const dir = path.resolve(__dirname, "../../tests/fixtures/c2d");
const file = (name: string) => new File([new Uint8Array(readFileSync(path.join(dir, name)))], name);
const pick = (f: File) => fireEvent.change(screen.getByTestId("c2d-input"), { target: { files: [f] } });
const kept = () => JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "null");
const loose = "o part has tabs";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Check settings", () => {
  it("is closed, under the button, with three labelled controls at their defaults", () => {
    render(<C2dCheck />);
    const box = screen.getByText("Check settings").closest("details")!;
    expect(box.open).toBe(false);
    const hold = within(box).getByLabelText("Parts held by") as HTMLSelectElement;
    expect(hold).toBe(screen.getByTestId("c2d-hold"));
    expect([...hold.options].map((o) => o.textContent)).toEqual(["Not said", "Tabs", "Onion skin", "Tape, screws or vacuum"]);
    expect(hold.value).toBe("unsaid");
    const through = within(box).getByLabelText("Cut through by") as HTMLInputElement;
    expect(through).toBe(screen.getByTestId("c2d-through"));
    expect([through.type, through.value, through.step]).toEqual(["number", "0.5", "0.1"]);
    const chips = within(box).getByLabelText("Sheet chips easily (melamine, laminate)") as HTMLInputElement;
    expect(chips).toBe(screen.getByTestId("c2d-chips"));
    expect(chips.checked).toBe(false);
    expect(kept()).toBeNull();
  });

  it("starts from what is kept on this device, a bad field being the default", () => {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify({ hold: "skin", through: 9, chips: true }));
    render(<C2dCheck />);
    expect((screen.getByTestId("c2d-hold") as HTMLSelectElement).value).toBe("skin");
    expect((screen.getByTestId("c2d-through") as HTMLInputElement).value).toBe("0.5");
    expect((screen.getByTestId("c2d-chips") as HTMLInputElement).checked).toBe(true);
  });

  it("a change is kept, and checks the file already picked again at once", async () => {
    render(<C2dCheck />);
    pick(file("test-3-4-01.c2d"));
    const before = await screen.findByTestId("c2d-warnings");
    expect(before.textContent).toContain(loose);
    expect(screen.getByTestId("c2d-problems").textContent).not.toContain(loose);

    fireEvent.change(screen.getByTestId("c2d-hold"), { target: { value: "tabs" } });
    expect(kept()).toEqual({ hold: "tabs", through: 0.5, chips: false });
    expect(screen.getByTestId("c2d-problems").textContent).toContain("Add tabs to every part.");
    expect(screen.getByTestId("c2d-warnings").textContent).not.toContain(loose);
    expect(screen.getByText("test-3-4-01.c2d")).toBeTruthy();

    fireEvent.change(screen.getByTestId("c2d-hold"), { target: { value: "other" } });
    expect(screen.getByTestId("c2d-problems").textContent).not.toContain(loose);
    // What is left to check is the up-cut #201 picked for cuts planned with a down-cut bit.
    expect(screen.getByTestId("c2d-warnings").textContent).not.toContain(loose);
    expect(screen.getByTestId("c2d-warnings").textContent).not.toContain("is an up-cut bit");

    fireEvent.click(screen.getByTestId("c2d-chips"));
    expect(kept()).toEqual({ hold: "other", through: 0.5, chips: true });
    expect(screen.getByTestId("c2d-warnings").textContent).toContain("is an up-cut bit");

    fireEvent.click(screen.getByTestId("c2d-chips"));
    expect(screen.getByTestId("c2d-warnings").textContent).not.toContain("is an up-cut bit");
    // Five checks and five fixed copies of a real file: slow beside the rest of the suite.
  }, 30_000);

  it("the cut-through box changes the fix and holds to 0.3 to 3 mm, keeping what is typed until it is left", async () => {
    render(<C2dCheck />);
    pick(file("quarter-inch.c2d"));
    await screen.findByTestId("c2d-problems");
    const fix = () => screen.getByTestId("c2d-problems").textContent;
    expect(fix()).toContain("Cut 6.901 mm deep.");
    const box = screen.getByTestId("c2d-through") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "1.5" } });
    expect(fix()).toContain("Cut 7.901 mm deep.");
    expect(kept().through).toBe(1.5);
    fireEvent.change(box, { target: { value: "10" } });
    expect(box.value).toBe("10");
    expect(kept().through).toBe(3);
    expect(fix()).toContain("Cut 9.401 mm deep.");
    fireEvent.change(box, { target: { value: "0" } });
    expect(kept().through).toBe(0.3);
    fireEvent.change(box, { target: { value: "" } });
    expect(kept().through).toBe(0.3);
    fireEvent.blur(box);
    expect(box.value).toBe("0.3");
  });

  it("a setting changed before any file is picked applies to the next one", async () => {
    render(<C2dCheck />);
    fireEvent.change(screen.getByTestId("c2d-hold"), { target: { value: "tabs" } });
    expect(screen.queryByTestId("c2d-problems")).toBeNull();
    pick(file("rotated.c2d"));
    expect((await screen.findByTestId("c2d-problems")).textContent).toContain("Add tabs to every part.");
  });

  it("a second file is checked with the same settings", async () => {
    render(<C2dCheck />);
    fireEvent.change(screen.getByTestId("c2d-hold"), { target: { value: "tabs" } });
    pick(file("rotated.c2d"));
    await screen.findByTestId("c2d-problems");
    pick(file("shifted-batch01.c2d"));
    await waitFor(() => expect(screen.getByText("shifted-batch01.c2d")).toBeTruthy());
    expect(screen.getByTestId("c2d-problems").textContent).toContain("Add tabs to every part.");
  });

  it("blocked storage does not crash: the defaults load, and a change still re-checks", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<C2dCheck />);
    expect((screen.getByTestId("c2d-hold") as HTMLSelectElement).value).toBe("unsaid");
    pick(file("test-3-4-01.c2d"));
    await screen.findByTestId("c2d-warnings");
    fireEvent.change(screen.getByTestId("c2d-hold"), { target: { value: "tabs" } });
    expect(screen.getByTestId("c2d-problems").textContent).toContain("Add tabs to every part.");
  });
});
