import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSetup } from "../cam/project";
import { withProjectBits } from "../cam/project";
import { smallNesting } from "../nesting/fixture";
import { ProjectSetupDialog } from "./ProjectSetupDialog";

afterEach(() => cleanup());

const IN = 0.0254;
const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));

describe("Project setup", () => {
  it("walks hardware, router, stock, check and bits, and will not apply until the carcass is measured", () => {
    const onApply = vi.fn();
    render(<ProjectSetupDialog units="frac-in" rounding="sixteenth" nesting={smallNesting()} tools={withProjectBits([])} initial={defaultSetup()} onApply={onApply} onClose={vi.fn()} />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["1 · Hardware", "2 · Router", "3 · Stock", "4 · Check", "5 · Bits"]);
    next();
    next();
    // Stock: the sheet starts at 48 x 48, the thickness is not assumed.
    expect((screen.getByLabelText("Sheet width") as HTMLInputElement).value).toBe("48 in");
    expect((screen.getByLabelText("Carcass and doors") as HTMLInputElement).value).toBe("");
    next();
    next();
    expect(screen.getByRole("button", { name: "Apply" }).hasAttribute("disabled")).toBe(true);
    expect(document.querySelector("[data-problem]")?.textContent).toMatch(/calipers/);
    fireEvent.click(screen.getByRole("tab", { name: "3 · Stock" }));
    const t = screen.getByLabelText("Carcass and doors");
    fireEvent.change(t, { target: { value: "0.752" } });
    fireEvent.keyDown(t, { key: "Enter" });
    fireEvent.click(screen.getByRole("tab", { name: "4 · Check" }));
    expect(screen.getByRole("list", { name: "Sheet changes" }).textContent).toContain("0.752 in");
    fireEvent.click(screen.getByRole("tab", { name: "5 · Bits" }));
    expect((screen.getByRole("combobox", { name: "Outlines" }) as HTMLSelectElement).value).toBe("sharpro-compression-14");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0].thickness.carcass).toBeCloseTo(0.752 * IN, 9);
  });

  it("without the CNC asks only hardware, stock and check", () => {
    render(<ProjectSetupDialog units="frac-in" rounding="sixteenth" nesting={null} tools={withProjectBits([])} initial={{ ...defaultSetup(), cnc: false }} onApply={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["1 · Hardware", "2 · Stock", "3 · Check"]);
  });
});
