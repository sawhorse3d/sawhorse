import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSetup, startHeights, startPulls } from "../cam/project";
import { withProjectBits } from "../cam/project";
import { smallNesting } from "../nesting/fixture";
import { ProjectSetupDialog } from "./ProjectSetupDialog";

afterEach(() => cleanup());

const IN = 0.0254;
const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));

describe("Project setup", () => {
  it("walks hardware, router, stock, bits, cabinets and check, and will not apply until the carcass is measured", () => {
    const onApply = vi.fn();
    render(<ProjectSetupDialog units="frac-in" rounding="sixteenth" nesting={smallNesting()} tools={withProjectBits([])} initial={defaultSetup()} onApply={onApply} onClose={vi.fn()} />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["1 · Hardware", "2 · Router", "3 · Stock", "4 · Bits", "5 · Cabinets", "6 · Check"]);
    next();
    next();
    // Stock: the sheet starts at 48 x 48, the thickness is not assumed.
    expect((screen.getByLabelText("Sheet width") as HTMLInputElement).value).toBe("48 in");
    expect((screen.getByLabelText("Carcass and doors") as HTMLInputElement).value).toBe("");
    next();
    next();
    next();
    expect(screen.getByRole("button", { name: "Apply" }).hasAttribute("disabled")).toBe(true);
    expect(document.querySelector("[data-problem]")?.textContent).toMatch(/calipers/);
    fireEvent.click(screen.getByRole("tab", { name: "3 · Stock" }));
    const t = screen.getByLabelText("Carcass and doors");
    fireEvent.change(t, { target: { value: "0.752" } });
    fireEvent.keyDown(t, { key: "Enter" });
    fireEvent.click(screen.getByRole("tab", { name: "6 · Check" }));
    expect(screen.getByRole("list", { name: "Sheet changes" }).textContent).toContain("0.752 in");
    fireEvent.click(screen.getByRole("tab", { name: "4 · Bits" }));
    expect((screen.getByRole("combobox", { name: "Outlines" }) as HTMLSelectElement).value).toBe("sharpro-compression-14");
    fireEvent.click(screen.getByRole("tab", { name: "6 · Check" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0].thickness.carcass).toBeCloseTo(0.752 * IN, 9);
  });

  it("without the CNC asks only hardware, stock, cabinets and check", () => {
    render(<ProjectSetupDialog units="frac-in" rounding="sixteenth" nesting={null} tools={withProjectBits([])} initial={{ ...defaultSetup(), cnc: false }} onApply={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["1 · Hardware", "2 · Stock", "3 · Cabinets", "4 · Check"]);
  });

  it("the numbers stay in order when the CNC is ticked or not, and Check is always last", () => {
    render(<ProjectSetupDialog units="frac-in" rounding="sixteenth" nesting={null} tools={withProjectBits([])} initial={defaultSetup()} onApply={vi.fn()} onClose={vi.fn()} />);
    const names = () => screen.getAllByRole("tab").map((t) => t.textContent);
    expect(names().at(-1)).toBe("6 · Check");
    fireEvent.click(screen.getByLabelText(/^CNC: Shapeoko 5 Pro/));
    expect(names()).toEqual(["1 · Hardware", "2 · Stock", "3 · Cabinets", "4 · Check"]);
    fireEvent.click(screen.getByLabelText(/^CNC: Shapeoko 5 Pro/));
    expect(names()).toEqual(["1 · Hardware", "2 · Router", "3 · Stock", "4 · Bits", "5 · Cabinets", "6 · Check"]);
  });

  const commit = (label: string, value: string) => {
    const f = screen.getByLabelText(label);
    fireEvent.change(f, { target: { value } });
    fireEvent.keyDown(f, { key: "Enter" });
  };
  const open = (initial = { ...defaultSetup(), thickness: { carcass: 0.752 * IN, box: null, back: null } }, onApply = vi.fn()) => {
    render(<ProjectSetupDialog units="mm" rounding="sixteenth" nesting={smallNesting()} tools={withProjectBits([])} initial={initial} onApply={onApply} onClose={vi.fn()} />);
    return onApply;
  };
  const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));

  it("adds carcass sheets, up to three, each with a name and a thickness, and removes one", () => {
    const onApply = open();
    tab("3 · Stock");
    expect(screen.getByLabelText("Carcass name")).toBeTruthy();
    const add = () => fireEvent.click(screen.getByRole("button", { name: "Add a carcass sheet" }));
    add();
    fireEvent.change(screen.getByLabelText("Carcass 2 name"), { target: { value: "Baltic birch" } });
    commit("Carcass 2", "18");
    add();
    add();
    expect(screen.queryByRole("button", { name: "Add a carcass sheet" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove carcass 4" }));
    expect(screen.getByRole("button", { name: "Add a carcass sheet" })).toBeTruthy();
    // The third sheet has no name or thickness yet: nothing is applied.
    tab("6 · Check");
    expect(document.querySelector("[data-problem]")?.textContent).toMatch(/Name/);
    expect(screen.getByRole("button", { name: "Apply" }).hasAttribute("disabled")).toBe(true);
    tab("3 · Stock");
    fireEvent.click(screen.getByRole("button", { name: "Remove carcass 3" }));
    tab("6 · Check");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply.mock.calls[0][0].moreCarcass).toEqual([{ name: "Baltic birch", thickness: expect.closeTo(0.018, 9) }]);
  });

  it("Cabinets: toe kick or ladder base, edges as each cabinet says or a laminate facing with its thickness and name", () => {
    const onApply = open();
    tab("5 · Cabinets");
    expect((screen.getByLabelText("Toe kick in each cabinet") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("As each cabinet says") as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText("Facing thickness")).toBeNull();
    fireEvent.click(screen.getByLabelText("Ladder base, no toe kicks"));
    fireEvent.click(screen.getByLabelText("Laminate facing"));
    // Not measured: not assumed, and not applied.
    tab("6 · Check");
    expect(document.querySelector("[data-problem]")?.textContent).toMatch(/Facing/);
    tab("5 · Cabinets");
    commit("Facing thickness", "0.9");
    fireEvent.change(screen.getByLabelText("Facing name"), { target: { value: "White laminate" } });
    tab("6 · Check");
    expect(screen.getByRole("list", { name: "Cabinet defaults" }).textContent).toBe("Ladder base, no toe kicksWhite laminate facing, 0.90 mm");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    const a = onApply.mock.calls[0][0];
    expect([a.base, a.facing.name, Math.round(a.facing.thickness * 1e6)]).toEqual(["frame", "White laminate", 900]);
  });

  it("Check lists the extra sheets with the others, and says nothing of the base or facing when they are the defaults", () => {
    open({ ...defaultSetup(), thickness: { carcass: 0.752 * IN, box: null, back: null }, carcassName: "Laminated birch", moreCarcass: [{ name: "Baltic birch", thickness: 0.018 }] });
    tab("6 · Check");
    const sheets = within(screen.getByRole("list", { name: "Sheet changes" })).getAllByRole("listitem").map((l) => l.textContent);
    expect(sheets.some((x) => x?.includes("(Laminated birch)"))).toBe(true);
    expect(sheets.some((x) => x?.includes("(Baltic birch)") && x.includes("added at"))).toBe(true);
    expect(screen.queryByRole("list", { name: "Cabinet defaults" })).toBeNull();
  });

  it("Cabinets: heights are off to start; on shows the fields and the read-out, which follows a typed ceiling; Apply passes them", () => {
    const onApply = vi.fn();
    render(<ProjectSetupDialog units="mm" rounding="half_mm" nesting={smallNesting()} tools={withProjectBits([])} initial={{ ...defaultSetup(), thickness: { carcass: 0.752 * IN, box: null, back: null } }} onApply={onApply} onClose={vi.fn()} />);
    tab("5 · Cabinets");
    expect((screen.getByLabelText("Set the heights") as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByLabelText("Ceiling")).toBeNull();
    fireEvent.click(screen.getByLabelText("Set the heights"));
    expect(["Ceiling", "Below the ceiling", "Counter height", "Countertop", "Uppers start at"].every((l) => screen.queryByLabelText(l))).toBe(true);
    // Toe kicks: no ladder fields.
    expect(screen.queryByLabelText("Ladder height")).toBeNull();
    fireEvent.click(screen.getByLabelText("Ladder base, no toe kicks"));
    expect((screen.getByLabelText("Ladder height") as HTMLInputElement).value).toBe("89 mm");
    expect(Array.from((screen.getByLabelText("Ladder stock") as HTMLSelectElement).options).map((o) => o.text)).toEqual(["2x4 lumber", "Plywood strips"]);
    const readout = () => document.querySelector('[data-readout="cabinets"]')?.textContent;
    expect(readout()).toBe("Base boxes 796 mm, uppers 995 mm, pantries 2276 mm");
    commit("Ceiling", "2500");
    expect(readout()).toBe("Base boxes 796 mm, uppers 1055 mm, pantries 2336 mm");
    tab("6 · Check");
    expect(document.querySelector('[data-readout="check"]')?.textContent).toBe("Base boxes 796 mm, uppers 1055 mm, pantries 2336 mm");
    tab("6 · Check");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply.mock.calls[0][0].heights).toMatchObject({ ceiling: 2.5, ladderStock: "lumber", ladder: 0.089 });
  });

  it("the read-out in fractions: Base boxes 31 5/16 in, uppers 39 in, pantries 89 1/2 in; with toe kicks it says with the kick", () => {
    const initial = { ...defaultSetup(), thickness: { carcass: 0.752 * IN, box: null, back: null }, base: "frame" as const, heights: startHeights(false) };
    render(<ProjectSetupDialog units="frac-in" rounding="sixteenth" nesting={null} tools={withProjectBits([])} initial={initial} onApply={vi.fn()} onClose={vi.fn()} />);
    tab("5 · Cabinets");
    expect(document.querySelector('[data-readout="cabinets"]')?.textContent).toBe("Base boxes 31 5/16 in, uppers 39 in, pantries 89 1/2 in");
    fireEvent.click(screen.getByLabelText("Toe kick in each cabinet"));
    expect(document.querySelector('[data-readout="cabinets"]')?.textContent).toMatch(/^Base cabinets 34 13\/16 in with the kick, uppers 39 in, pantries 93 in$/);
    expect(screen.queryByLabelText("Ladder height")).toBeNull();
  });

  it("Cabinets: pulls are off to start; on shows each rule at its starting values; a saved pull shows its spacing, a rule takes it, and Apply passes it", () => {
    const onApply = open();
    tab("5 · Cabinets");
    expect((screen.getByLabelText("Set the pulls") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByLabelText("Set the pulls"));
    expect((screen.getByLabelText("Pull hole") as HTMLInputElement).value).toBe("5 mm");
    expect((screen.getByLabelText("Base doors: hole spacing") as HTMLInputElement).value).toBe("96 mm");
    expect((screen.getByLabelText("Tall doors: nearer hole from the bottom") as HTMLInputElement).value).toBe("760 mm");
    expect((screen.getByLabelText("Drawers: pull") as HTMLSelectElement).value).toBe("center");
    fireEvent.change(screen.getByLabelText("Saved pull name"), { target: { value: "Amerock 128" } });
    commit("Saved pull spacing", "128");
    fireEvent.click(screen.getByRole("button", { name: "Save pull" }));
    expect(screen.getByRole("list", { name: "Saved pulls" }).textContent).toContain("Amerock 128: 128 mm");
    fireEvent.change(screen.getByLabelText("Base doors: hole spacing: saved pull"), { target: { value: "Amerock 128" } });
    expect((screen.getByLabelText("Base doors: hole spacing") as HTMLInputElement).value).toBe("128 mm");
    tab("6 · Check");
    expect(screen.getByRole("list", { name: "Cabinet defaults" }).textContent).toContain("Pulls: base, wall and tall doors and drawers");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    const a = onApply.mock.calls[0][0];
    expect(a.pulls.base.spacing).toBeCloseTo(0.128, 9);
    expect(a.pulls.saved).toEqual([{ name: "Amerock 128", spacing: 0.128 }]);
  });

  it("Cabinets: a known pull is offered under Known pulls without any saved pull; picking it sets the rule's spacing and the pull hole, and shows its note", () => {
    const onApply = open();
    tab("5 · Cabinets");
    fireEvent.click(screen.getByLabelText("Set the pulls"));
    const sel = screen.getByLabelText("Base doors: hole spacing: saved pull") as HTMLSelectElement;
    const group = sel.querySelector("optgroup");
    expect(group?.label).toBe("Known pulls");
    const opt = group?.querySelector("option") as HTMLOptionElement;
    expect(opt.textContent).toBe("Goldenwarm edge pull 128 mm, champagne bronze (LS7030)");
    expect(document.querySelector("[data-pull-note]")).toBeNull();
    fireEvent.change(sel, { target: { value: opt.value } });
    expect((screen.getByLabelText("Base doors: hole spacing") as HTMLInputElement).value).toBe("128 mm");
    expect((screen.getByLabelText("Pull hole") as HTMLInputElement).value).toBe("4.5 mm");
    expect((screen.getByLabelText("Wall doors: hole spacing") as HTMLInputElement).value).toBe("96 mm");
    expect(document.querySelectorAll("[data-pull-note]").length).toBe(1);
    expect(document.querySelector("[data-pull-note]")?.textContent).toContain("M4 screws");
    // The rule no longer has the pull's spacing: the note goes.
    commit("Base doors: hole spacing", "96");
    expect(document.querySelector("[data-pull-note]")).toBeNull();
    fireEvent.change(screen.getByLabelText("Drawers: hole spacing: saved pull"), { target: { value: opt.value } });
    expect((screen.getByLabelText("Drawers: hole spacing") as HTMLInputElement).value).toBe("128 mm");
    tab("6 · Check");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    const a = onApply.mock.calls[0][0];
    expect(a.pulls.hole).toBeCloseTo(0.0045, 9);
    expect(a.pulls.drawer.spacing).toBeCloseTo(0.128, 9);
    expect(a.pulls.base.spacing).toBeCloseTo(0.096, 9);
    expect(a.pulls.saved).toEqual([]); // a known pull is never copied into the project's saved pulls
  });

  it("Cabinets: picking nothing leaves the setup as it was (the same Apply JSON with pulls on, picked or not)", () => {
    const onApply = open();
    tab("5 · Cabinets");
    fireEvent.click(screen.getByLabelText("Set the pulls"));
    tab("6 · Check");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply.mock.calls[0][0].pulls).toEqual(startPulls(true));
  });
});

describe("No grain on a carcass sheet", () => {
  const measured = { ...defaultSetup(), thickness: { carcass: 0.752 * IN, box: null, back: null } };
  const render1 = (initial = measured, onApply = vi.fn()) => {
    render(<ProjectSetupDialog units="frac-in" rounding="sixteenth" nesting={smallNesting()} tools={withProjectBits([])} initial={initial} onApply={onApply} onClose={vi.fn()} />);
    return onApply;
  };
  const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
  const box = (field: string) => document.querySelector<HTMLInputElement>(`input[data-field="${field}"]`)!;

  it("is off to start; ticking it on the main sheet is applied, and the summary line says no grain", () => {
    const onApply = render1();
    tab("3 · Stock");
    expect(box("carcass-no-grain").checked).toBe(false);
    fireEvent.click(box("carcass-no-grain"));
    tab("6 · Check");
    expect(screen.getByRole("list", { name: "Sheet changes" }).textContent).toContain("no grain");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply.mock.calls[0][0].carcassNoGrain).toBe(true);
  });

  it("each extra carcass sheet has its own box, and its reason is under Why?", () => {
    const onApply = render1({ ...measured, moreCarcass: [{ name: "Baltic birch", thickness: 0.709 * IN }] });
    tab("3 · Stock");
    fireEvent.click(box("carcass-no-grain-2"));
    expect(document.querySelector("details summary")?.textContent).toBe("Why?");
    tab("6 · Check");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply.mock.calls[0][0].moreCarcass[0].noGrain).toBe(true);
    expect(onApply.mock.calls[0][0].carcassNoGrain).toBe(false);
  });

  it("the saw box reads Finish on the saw, its sentence under it", () => {
    render1({ ...measured, cnc: true, tableSaw: true });
    tab("1 · Hardware");
    const label = box("finish-saw").closest("label")!;
    expect(label.textContent).toBe("Finish on the saw");
    expect(label.nextElementSibling?.textContent).toBe("The CNC cuts the dados and holes and scores each outline; the saw cuts the parts out along the scores.");
  });
});
