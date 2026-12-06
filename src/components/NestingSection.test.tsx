import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handWorkLegend } from "../nesting/cnc";
import { gluedNesting, smallNesting } from "../nesting/fixture";
import { NestingSection, type NestingSectionProps } from "./NestingSection";
import { StockDialog, type StockDialogProps } from "./StockDialog";
import { CutListPane, type CutListPaneProps } from "./CutListPane";
import { bookshelf } from "../cutlist/fixture";
import { defaultShop } from "../cam/store";
import { jobSheet } from "../nesting/jobsheet";
import type { Nesting, StockPiece } from "../kernel/types";
import { parseLength } from "../lib/units";
import { fineU } from "../nesting/format";

afterEach(cleanup);

const IN = 0.0254;

/** The settings a change stored: the first argument of the last `onSettings` call (the second,
 * the patch applied to the settings as the kernel has them when the edit runs, is asserted
 * where a test is about it). */
function lastSettings(p: NestingSectionProps): unknown {
  const calls = (p.onSettings as unknown as { mock: { calls: unknown[][] } }).mock.calls;
  return calls[calls.length - 1]?.[0];
}

function props(over: Partial<NestingSectionProps> = {}): NestingSectionProps {
  return {
    nesting: smallNesting(),
    rounding: "sixteenth",
    units: "frac-in",
    onSettings: vi.fn(),
    onStock: vi.fn(),
    onHover: vi.fn(),
    onSelect: vi.fn(),
    onSvg: vi.fn(),
    onDxf: vi.fn(),
    onPdf: vi.fn(),
    ...over,
  };
}

describe("Nesting section", () => {
  it("shows the tiles, the parts no stock takes, and a diagram per piece", () => {
    render(<NestingSection {...props()} />);
    expect(screen.getByTestId("tile-nest-sheets").textContent).toContain("1");
    expect(screen.getByTestId("tile-nest-sheets").textContent).toContain("4 x 8 sheet, 1/4");
    expect(screen.getByTestId("tile-nest-boards").textContent).toContain("1 × 4/4, 8.0 bd ft");
    expect(screen.getByTestId("tile-nest-yield").textContent).toContain("3 of 4 parts placed");
    const alert = screen.getByTestId("nest-unplaced");
    expect(alert.textContent).toContain("Top");
    expect(alert.textContent).toContain("only with its grain across");
    const figs = document.querySelectorAll("figure.nest-piece");
    expect(figs.length).toBe(2);
    expect(figs[0].querySelectorAll("g.part").length).toBe(2);
    expect(figs[0].querySelectorAll("line.cut").length).toBe(4);
    expect(figs[0].textContent).toContain("Board 1 of 1");
    expect(within(figs[0] as HTMLElement).getAllByText(/Rip to 11 in/).length).toBe(2);
    expect(screen.getByTestId("nest-note").textContent).toContain("Kerf 1/8 in");
  });

  it("hovering a part lights it in the model, clicking selects it, and the model lights it back", () => {
    const p = props();
    const { rerender } = render(<NestingSection {...p} />);
    const part = document.querySelector('g.part[data-tag="1b"]')!;
    fireEvent.mouseEnter(part);
    expect(p.onHover).toHaveBeenLastCalledWith(expect.objectContaining({ tag: "1b", item: { node: 4 } }));
    expect(part.getAttribute("class")).toContain("on");
    fireEvent.click(part);
    expect(p.onSelect).toHaveBeenCalledWith(expect.objectContaining({ tag: "1b" }));
    fireEvent.mouseLeave(part.closest("svg")!);
    expect(p.onHover).toHaveBeenLastCalledWith(null);
    rerender(<NestingSection {...p} lit="2" />);
    expect(document.querySelector('g.part[data-tag="2"]')!.getAttribute("class")).toContain("on");
  });

  it("a part clicked in a diagram shows its grain, and picking No grain sets it (every copy)", () => {
    const onGrain = vi.fn();
    render(<NestingSection {...props({ onGrain })} />);
    expect(screen.queryByTestId("nest-pick")).toBeNull();
    fireEvent.click(document.querySelector('g.part[data-tag="1b"]')!);
    const bar = screen.getByTestId("nest-pick");
    expect(bar.textContent).toContain("1b");
    const select = bar.querySelector("select")!;
    expect(select.value).toBe("length");
    expect([...select.options].map((o) => o.textContent)).toEqual(["Along the length", "Across the width", "No grain (free to turn)"]);
    fireEvent.change(select, { target: { value: "none" } });
    expect(onGrain).toHaveBeenCalledWith(expect.objectContaining({ tag: "1b" }), "none");
    // Without the handler there is no bar.
    cleanup();
    render(<NestingSection {...props()} />);
    fireEvent.click(document.querySelector('g.part[data-tag="1b"]')!);
    expect(screen.queryByTestId("nest-pick")).toBeNull();
  });

  it("kerf and trim take typed lengths, the saw switches, and bad input says why", () => {
    vi.useFakeTimers();
    const p = props();
    render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    expect(kerf.value).toBe("1/8 in");
    fireEvent.change(kerf, { target: { value: "3/32" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect(p.onSettings).toHaveBeenLastCalledWith({ kerf: (3 / 32) * IN, trim: 0, algorithm: "guillotine" }, { kerf: (3 / 32) * IN });
    // A pause after typing commits too.
    const trim = screen.getByLabelText("Trim") as HTMLInputElement;
    fireEvent.change(trim, { target: { value: "1/4" } });
    vi.advanceTimersByTime(800);
    expect(p.onSettings).toHaveBeenLastCalledWith({ kerf: IN / 8, trim: IN / 4, algorithm: "guillotine" }, { trim: IN / 4 });
    const calls = (p.onSettings as ReturnType<typeof vi.fn>).mock.calls.length;
    fireEvent.change(kerf, { target: { value: "2 in" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect((p.onSettings as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls);
    expect(kerf.closest("label")!.getAttribute("title")).toContain("0 to 1 in");
    fireEvent.change(screen.getByLabelText("Nesting algorithm"), { target: { value: "maxrects" } });
    expect(p.onSettings).toHaveBeenLastCalledWith({ kerf: IN / 8, trim: 0, algorithm: "maxrects" }, { algorithm: "maxrects" });
    vi.useRealTimers();
  });

  it("#49: the joint loss takes a typed length, 0 to 1/2 in, and keeps the other settings", () => {
    const p = props();
    render(<NestingSection {...p} />);
    const joint = screen.getByLabelText("Joint loss") as HTMLInputElement;
    // Absent from the document's settings: the 1/8 in default.
    expect(joint.value).toBe("1/8 in");
    fireEvent.change(joint, { target: { value: "1/16" } });
    fireEvent.keyDown(joint, { key: "Enter" });
    expect(p.onSettings).toHaveBeenLastCalledWith({ kerf: IN / 8, trim: 0, algorithm: "guillotine", jointLoss: IN / 16 }, { jointLoss: IN / 16 });
    fireEvent.change(joint, { target: { value: "1 in" } });
    fireEvent.keyDown(joint, { key: "Enter" });
    expect(p.onSettings).toHaveBeenCalledTimes(1);
    expect(joint.closest("label")!.getAttribute("title")).toContain("0 to 1/2 in");
  });

  it("#57: the minimum strip is empty (auto) until set, takes a typed length, 0 to 12 in, and clears back to auto", () => {
    const p = props();
    const { rerender } = render(<NestingSection {...p} />);
    const min = screen.getByLabelText("Minimum strip") as HTMLInputElement;
    // Absent from the document's settings: empty, the #56 rule.
    expect(min.value).toBe("");
    expect(min.placeholder).toBe("auto");
    expect(min.closest("label")!.getAttribute("title")).toContain("1 1/2 in, or a quarter of the board");
    fireEvent.change(min, { target: { value: "2" } });
    fireEvent.keyDown(min, { key: "Enter" });
    expect(lastSettings(p)).toEqual({ kerf: IN / 8, trim: 0, algorithm: "guillotine", minStrip: 2 * IN });
    // Out of range: refused, nothing sent.
    fireEvent.change(min, { target: { value: "13" } });
    fireEvent.keyDown(min, { key: "Enter" });
    expect(p.onSettings).toHaveBeenCalledTimes(1);
    expect(min.closest("label")!.getAttribute("title")).toContain("0 to 12 in");
    // Set in the document: shown; cleared: the setting goes, not a 0.
    const n = smallNesting();
    n.settings = { ...n.settings, minStrip: 2 * IN };
    rerender(<NestingSection {...p} nesting={n} />);
    expect(min.value).toBe("2 in");
    fireEvent.change(min, { target: { value: "" } });
    fireEvent.keyDown(min, { key: "Enter" });
    expect(p.onSettings).toHaveBeenCalledTimes(2);
    const last = (p.onSettings as unknown as { mock: { calls: [Record<string, unknown>][] } }).mock.calls[1][0];
    expect(last).toEqual({ kerf: IN / 8, trim: 0, algorithm: "guillotine" });
    expect("minStrip" in last).toBe(false);
    // Cleared is also a patch the kernel's current settings take it out of (see patchSettings).
    const calls = (p.onSettings as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    expect(calls[calls.length - 1][1]).toEqual({ minStrip: undefined });
    expect(Object.keys(calls[calls.length - 1][1] as object)).toEqual(["minStrip"]);
    // 0 is a value (never even out), not auto.
    fireEvent.change(min, { target: { value: "0" } });
    fireEvent.keyDown(min, { key: "Enter" });
    expect(lastSettings(p)).toEqual({ kerf: IN / 8, trim: 0, algorithm: "guillotine", minStrip: 0 });
  });

  it("#57: a pause on an emptied Minimum strip field clears nothing; Enter or leaving the field does", () => {
    vi.useFakeTimers();
    try {
      const n = smallNesting();
      n.settings = { ...n.settings, minStrip: 2 * IN };
      const p = props({ nesting: n });
      render(<NestingSection {...p} />);
      const min = screen.getByLabelText("Minimum strip") as HTMLInputElement;
      // Backspaced to empty on the way to typing another length: the pause sends nothing.
      fireEvent.change(min, { target: { value: "" } });
      act(() => vi.advanceTimersByTime(2000));
      expect(p.onSettings).not.toHaveBeenCalled();
      // A length typed then pauses commit as before.
      fireEvent.change(min, { target: { value: "3" } });
      act(() => vi.advanceTimersByTime(800));
      expect(lastSettings(p)).toEqual({ kerf: IN / 8, trim: 0, algorithm: "guillotine", minStrip: 3 * IN });
      // Emptied and left: cleared.
      fireEvent.change(min, { target: { value: "" } });
      fireEvent.blur(min);
      expect(p.onSettings).toHaveBeenCalledTimes(2);
      expect(lastSettings(p)).toEqual({ kerf: IN / 8, trim: 0, algorithm: "guillotine" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("#57: the minimum strip reads millimetres in a metric document and takes 12 in written any way", () => {
    const n = smallNesting();
    n.settings = { ...n.settings, minStrip: 0.038 };
    const p = props({ nesting: n, units: "mm", rounding: "half_mm" });
    render(<NestingSection {...p} />);
    const min = screen.getByLabelText("Minimum strip") as HTMLInputElement;
    expect(min.value).toBe("38 mm");
    // 12 in exactly, as 304.8 mm, 1 ft and 12 in: each taken, none refused as past 12 in.
    for (const [typed, m] of [["304.8", 0.3048], ["1'", 0.3048], ["12in", 12 * IN]] as const) {
      fireEvent.change(min, { target: { value: typed } });
      fireEvent.keyDown(min, { key: "Enter" });
      expect(lastSettings(p)).toEqual({ kerf: IN / 8, trim: 0, algorithm: "guillotine", minStrip: m });
    }
    expect(p.onSettings).toHaveBeenCalledTimes(3);
    fireEvent.change(min, { target: { value: "304.9" } });
    fireEvent.keyDown(min, { key: "Enter" });
    expect(p.onSettings).toHaveBeenCalledTimes(3);
    expect(min.closest("label")!.getAttribute("title")).toContain("0 to 304.8 mm");
  });

  it("#57 (lane 56): the minimum strip's top is exactly 0.3048 m, the float above it refused", () => {
    // The neighbouring doubles of 0.3048, by their bits.
    const step = (x: number, by: 1n | -1n) => {
      const b = new BigInt64Array(new Float64Array([x]).buffer);
      b[0] += by;
      return new Float64Array(b.buffer)[0];
    };
    const above = step(0.3048, 1n);
    const below = step(0.3048, -1n);
    // Typed in metres, each reads as exactly that double.
    const typed = (m: number) => `${m} m`;
    for (const m of [0.3048, above, below]) {
      const r = parseLength(typed(m), "frac-in");
      expect(r.ok && r.metres === m).toBe(true);
    }
    expect(above).toBe(0.30480000000000007);
    const p = props();
    render(<NestingSection {...p} />);
    const min = screen.getByLabelText("Minimum strip") as HTMLInputElement;
    // 0.3048 m and the double under it are taken (a top moved one step down refuses 0.3048).
    for (const m of [0.3048, below]) {
      fireEvent.change(min, { target: { value: typed(m) } });
      fireEvent.keyDown(min, { key: "Enter" });
      expect(lastSettings(p)).toEqual({ kerf: IN / 8, trim: 0, algorithm: "guillotine", minStrip: m });
    }
    expect(p.onSettings).toHaveBeenCalledTimes(2);
    // The double above it is refused (a top moved one step up takes it), and nothing is sent.
    fireEvent.change(min, { target: { value: typed(above) } });
    fireEvent.keyDown(min, { key: "Enter" });
    expect(p.onSettings).toHaveBeenCalledTimes(2);
    expect(min.closest("label")!.getAttribute("title")).toContain("Minimum strip: 0 to 12 in.");
  });

  it("#57 (lane 56): a minimum strip set to 0 shows 0 in the document's units, not auto", () => {
    for (const [units, rounding, shown] of [
      ["frac-in", "sixteenth", "0 in"],
      ["mm", "half_mm", "0 mm"],
    ] as const) {
      const n = smallNesting();
      n.settings = { ...n.settings, minStrip: 0 };
      const p = props({ nesting: n, units, rounding });
      render(<NestingSection {...p} />);
      const min = screen.getByLabelText("Minimum strip") as HTMLInputElement;
      expect(min.value).toBe(shown);
      // Shown as set, Enter on it sends nothing; emptied, it clears back to auto.
      fireEvent.keyDown(min, { key: "Enter" });
      expect(p.onSettings).not.toHaveBeenCalled();
      fireEvent.change(min, { target: { value: "" } });
      fireEvent.keyDown(min, { key: "Enter" });
      expect(lastSettings(p)).toEqual({ kerf: IN / 8, trim: 0, algorithm: "guillotine" });
      cleanup();
    }
  });

  it("#89: the 1/8 in kerf and joint loss read 3.18 mm, and Enter on them or leaving them keeps exactly 1/8 in", () => {
    const p = props({ units: "mm", rounding: "half_mm" });
    render(<NestingSection {...p} />);
    for (const label of ["Kerf", "Joint loss"]) {
      const f = screen.getByLabelText(label) as HTMLInputElement;
      expect(f.value).toBe("3.18 mm");
      fireEvent.keyDown(f, { key: "Enter" });
      fireEvent.blur(f);
    }
    // 3.18 mm read back would be 0.005 mm wider than the 1/8 in the document holds.
    expect(p.onSettings).not.toHaveBeenCalled();
  });

  it("#92: Enter and blur keep the exact kerf when the decimal display rounds up", () => {
    const nesting = smallNesting();
    nesting.settings.kerf = (3 / 16) * IN;
    const p = props({ nesting, units: "in", rounding: { r: "sixteenth", style: "decimal" } });
    render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    expect(kerf.value).toBe("0.188 in");
    fireEvent.keyDown(kerf, { key: "Enter" });
    fireEvent.blur(kerf);
    expect(p.onSettings).not.toHaveBeenCalled();
  });

  it("#92: a kerf and joint loss reading 1/32 in or 0.188 in keep their exact length on Enter or leaving the field", () => {
    for (const [units, rounding, length, shown] of [
      ["frac-in", "sixteenth", (3 / 128) * IN, "1/32 in"],
      ["in", { r: "sixteenth", style: "decimal" }, (3 / 16) * IN, "0.188 in"],
    ] as const) {
      const n = smallNesting();
      n.settings = { ...n.settings, kerf: length, jointLoss: length };
      const p = props({ nesting: n, units, rounding });
      render(<NestingSection {...p} />);
      for (const label of ["Kerf", "Joint loss"]) {
        const f = screen.getByLabelText(label) as HTMLInputElement;
        expect(f.value).toBe(shown);
        fireEvent.keyDown(f, { key: "Enter" });
        fireEvent.blur(f);
      }
      // Read back, 1/32 in is 1/128 in wider and 0.188 in 0.0005 in wider than what is held.
      expect(p.onSettings).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("#101: a new reading clears a refused length's error, but unchanged text keeps it", () => {
    const n = smallNesting();
    n.settings = { ...n.settings, kerf: 0.00318 };
    const p = props({ nesting: n, units: "mm", rounding: "half_mm" });
    const { rerender } = render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;

    fireEvent.change(kerf, { target: { value: "999" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect(kerf.closest("label")!.getAttribute("title")).toContain("Kerf: 0 to");

    // A rerender with the same reading does not replace the refused text, so the mark stays.
    rerender(<NestingSection {...p} nesting={n} />);
    expect(kerf.closest("label")!.getAttribute("title")).toContain("Kerf: 0 to");

    // Leaving the field ends typing; a later Undo/Redo reading replaces the refused text.
    fireEvent.blur(kerf);
    const redone = smallNesting();
    redone.settings = { ...redone.settings, kerf: 0.0031 };
    rerender(<NestingSection {...p} nesting={redone} />);
    expect(kerf.value).toBe("3.1 mm");
    expect(kerf.closest("label")!.className).toBe("");
    expect(kerf.closest("label")!.getAttribute("title")).not.toContain("Kerf: 0 to");
  });

  it("#93: a committed field that reads the same still gets its unit back", () => {
    // A typed value that rounds to the text already shown leaves the raw text in the box:
    // the `shown` string does not change, so the effect that resets it never runs. #93.
    // Millimetres: the built-in 1/8 in (3.175 mm) reads "3.18 mm"; typing 3.18 reads the
    // same, so the committed value must still be shown with its unit.
    {
      const p = props({ units: "mm", rounding: "half_mm" });
      render(<NestingSection {...p} />);
      const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
      expect(kerf.value).toBe("3.18 mm");
      fireEvent.change(kerf, { target: { value: "3.18" } });
      fireEvent.keyDown(kerf, { key: "Enter" });
      expect(lastSettings(p)).toEqual({ kerf: 0.00318, trim: 0, algorithm: "guillotine" });
      expect(kerf.value).toBe("3.18 mm");
      cleanup();
    }
    // Fractional inches: typing 0.13 in rounds to 1/8 in, the text already shown.
    {
      const p = props();
      render(<NestingSection {...p} />);
      const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
      expect(kerf.value).toBe("1/8 in");
      fireEvent.change(kerf, { target: { value: "0.13" } });
      fireEvent.keyDown(kerf, { key: "Enter" });
      expect(kerf.value).toBe("1/8 in");
      cleanup();
    }
  });

  // #93, more cases: the settings as the app holds them after a commit, Undo or Redo.
  const at93 = (s: Partial<ReturnType<typeof smallNesting>["settings"]>) => {
    const n = smallNesting();
    return { ...n, settings: { ...n.settings, ...s } };
  };

  it("#93: leaving the field commits a length that reads the same, and Undo and Redo keep the unit", () => {
    const p = props({ units: "mm", rounding: "half_mm" });
    const { rerender } = render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    fireEvent.change(kerf, { target: { value: "3.18" } });
    fireEvent.blur(kerf);
    expect(p.onSettings).toHaveBeenCalledTimes(1);
    expect(lastSettings(p)).toEqual({ kerf: 0.00318, trim: 0, algorithm: "guillotine" });
    expect(kerf.value).toBe("3.18 mm");
    // The app applies it; then Undo (back to 1/8 in) and Redo: the reading never changes.
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.00318 })} />);
    expect(kerf.value).toBe("3.18 mm");
    rerender(<NestingSection {...p} nesting={at93({})} />);
    expect(kerf.value).toBe("3.18 mm");
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.00318 })} />);
    expect(kerf.value).toBe("3.18 mm");
    // Enter and leaving the field again commit nothing more.
    fireEvent.keyDown(kerf, { key: "Enter" });
    fireEvent.blur(kerf);
    expect(p.onSettings).toHaveBeenCalledTimes(1);
  });

  it("#93: Trim, Joint loss and Minimum strip get their unit back too, and so do decimal inches", () => {
    {
      const p = props({ units: "mm", rounding: "half_mm", nesting: at93({ minStrip: 0.0381 }) });
      render(<NestingSection {...p} />);
      const trim = screen.getByLabelText("Trim") as HTMLInputElement;
      expect(trim.value).toBe("0 mm");
      fireEvent.change(trim, { target: { value: "0" } });
      fireEvent.keyDown(trim, { key: "Enter" });
      expect(trim.value).toBe("0 mm");
      expect(p.onSettings).not.toHaveBeenCalled();
      const loss = screen.getByLabelText("Joint loss") as HTMLInputElement;
      fireEvent.change(loss, { target: { value: "3.18" } });
      fireEvent.keyDown(loss, { key: "Enter" });
      expect(lastSettings(p)).toEqual({ kerf: IN / 8, trim: 0, jointLoss: 0.00318, minStrip: 0.0381, algorithm: "guillotine" });
      expect(loss.value).toBe("3.18 mm");
      const min = screen.getByLabelText("Minimum strip") as HTMLInputElement;
      expect(min.value).toBe("38.1 mm");
      fireEvent.change(min, { target: { value: "38.1" } });
      fireEvent.keyDown(min, { key: "Enter" });
      expect(min.value).toBe("38.1 mm");
      cleanup();
    }
    {
      const p = props({ units: "in", rounding: { r: "sixteenth", style: "decimal" } });
      render(<NestingSection {...p} />);
      const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
      expect(kerf.value).toBe("0.125 in");
      fireEvent.change(kerf, { target: { value: "0.1251" } });
      fireEvent.keyDown(kerf, { key: "Enter" });
      expect(p.onSettings).toHaveBeenCalledTimes(1);
      expect(kerf.value).toBe("0.125 in");
      cleanup();
    }
  });

  it("#93: the pause commits a length that reads the same but leaves the typed text until Enter or leaving the field", () => {
    vi.useFakeTimers();
    try {
      const p = props({ units: "mm", rounding: "half_mm" });
      const { rerender } = render(<NestingSection {...p} />);
      const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
      fireEvent.change(kerf, { target: { value: "3.18" } });
      vi.advanceTimersByTime(800);
      expect(lastSettings(p)).toEqual({ kerf: 0.00318, trim: 0, algorithm: "guillotine" });
      rerender(<NestingSection {...p} nesting={at93({ kerf: 0.00318 })} />);
      // Still what was typed: the person may be going on to type 3.185.
      expect(kerf.value).toBe("3.18");
      fireEvent.blur(kerf);
      expect(kerf.value).toBe("3.18 mm");
      expect(p.onSettings).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("#93: a length that reads differently keeps the typed text until the new value arrives, then reads it", () => {
    vi.useFakeTimers();
    try {
      const p = props({ units: "mm", rounding: "half_mm" });
      const { rerender } = render(<NestingSection {...p} />);
      const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
      fireEvent.change(kerf, { target: { value: "5" } });
      fireEvent.keyDown(kerf, { key: "Enter" });
      expect(lastSettings(p)).toEqual({ kerf: 0.005, trim: 0, algorithm: "guillotine" });
      // Not the old 3.18 mm while the app works it out.
      expect(kerf.value).toBe("5");
      rerender(<NestingSection {...p} nesting={at93({ kerf: 0.005 })} />);
      expect(kerf.value).toBe("5 mm");
      // The same by the pause.
      fireEvent.change(kerf, { target: { value: "4" } });
      vi.advanceTimersByTime(800);
      expect(lastSettings(p)).toEqual({ kerf: 0.004, trim: 0, algorithm: "guillotine" });
      expect(kerf.value).toBe("4");
      rerender(<NestingSection {...p} nesting={at93({ kerf: 0.004 })} />);
      expect(kerf.value).toBe("4 mm");
    } finally {
      vi.useRealTimers();
    }
  });

  it("#93: a length that is refused stays as typed, with the reason", () => {
    const p = props({ units: "mm", rounding: "half_mm" });
    render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    for (const typed of ["abc", "2 in"]) {
      fireEvent.change(kerf, { target: { value: typed } });
      fireEvent.keyDown(kerf, { key: "Enter" });
      expect(kerf.value).toBe(typed);
      expect(kerf.closest("label")!.className).toBe("err");
      fireEvent.blur(kerf);
      expect(kerf.value).toBe(typed);
    }
    expect(p.onSettings).not.toHaveBeenCalled();
  });

  it("#93: a stored kerf over the field's top, typed as it reads, is refused and stays as typed", () => {
    // A file can hold a kerf the field would refuse: 1.2 in, over the 1 in top.
    const p = props({ units: "mm", rounding: "half_mm", nesting: at93({ kerf: 1.2 * IN }) });
    render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    expect(kerf.value).toBe("30.48 mm");
    fireEvent.change(kerf, { target: { value: "30.48" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect(kerf.value).toBe("30.48");
    expect(kerf.closest("label")!.className).toBe("err");
    expect(kerf.closest("label")!.title).toBe("Kerf: 0 to 25.4 mm.");
    expect(p.onSettings).not.toHaveBeenCalled();
  });

  // #98: text typed into a focused length field is not replaced when the reading of the
  // stored value changes meanwhile; the new reading waits for Enter, leaving or Escape.
  it("#98: the pause stores what was typed, and the next keys land in the typed text", () => {
    vi.useFakeTimers();
    try {
      const p = props({ units: "mm", rounding: "half_mm" });
      const { rerender } = render(<NestingSection {...p} />);
      const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
      act(() => kerf.focus());
      fireEvent.change(kerf, { target: { value: "3.1" } });
      act(() => void vi.advanceTimersByTime(800));
      expect(lastSettings(p)).toEqual({ kerf: 3.1 * 0.001, trim: 0, algorithm: "guillotine" });
      // The app applies the pause's length; the field is still being typed in.
      rerender(<NestingSection {...p} nesting={at93({ kerf: 0.0031 })} />);
      expect(kerf.value).toBe("3.1");
      fireEvent.change(kerf, { target: { value: "3.15" } });
      expect(kerf.value).toBe("3.15");
      fireEvent.keyDown(kerf, { key: "Enter" });
      expect(lastSettings(p)).toEqual({ kerf: 3.15 * 0.001, trim: 0, algorithm: "guillotine" });
      rerender(<NestingSection {...p} nesting={at93({ kerf: 0.00315 })} />);
      expect(kerf.value).toBe("3.15 mm");
      expect(kerf.closest("label")!.className).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("#98: a late refresh that changes the reading leaves the typed text, and Enter stores it", () => {
    vi.useFakeTimers();
    try {
      const p = props({ units: "mm", rounding: "half_mm" });
      const { rerender } = render(<NestingSection {...p} />);
      const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
      act(() => kerf.focus());
      fireEvent.change(kerf, { target: { value: "5" } });
      // Undo from elsewhere lands before the pause: the stored kerf now reads 2 mm.
      rerender(<NestingSection {...p} nesting={at93({ kerf: 0.002 })} />);
      expect(kerf.value).toBe("5");
      fireEvent.keyDown(kerf, { key: "Enter" });
      expect(lastSettings(p)).toEqual({ kerf: 0.005, trim: 0, algorithm: "guillotine" });
      rerender(<NestingSection {...p} nesting={at93({ kerf: 0.005 })} />);
      expect(kerf.value).toBe("5 mm");
    } finally {
      vi.useRealTimers();
    }
  });

  it("#98: the new reading shows after leaving the field or Escape", () => {
    const p = props({ units: "mm", rounding: "half_mm" });
    const { rerender } = render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    // Leaving: a reading that changed meanwhile is shown once the typed one is committed.
    act(() => kerf.focus());
    fireEvent.change(kerf, { target: { value: "5" } });
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.002 })} />);
    expect(kerf.value).toBe("5");
    fireEvent.blur(kerf);
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.005 })} />);
    expect(kerf.value).toBe("5 mm");
    // Escape gives the typed text up for the reading now stored.
    act(() => kerf.focus());
    fireEvent.change(kerf, { target: { value: "7" } });
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.002 })} />);
    expect(kerf.value).toBe("7");
    fireEvent.keyDown(kerf, { key: "Escape" });
    expect(kerf.value).toBe("2 mm");
  });

  it("#98: all four length fields keep the typed text through a late refresh, and Enter stores it", () => {
    for (const [label, key] of [["Kerf", "kerf"], ["Trim", "trim"], ["Joint loss", "jointLoss"], ["Minimum strip", "minStrip"]] as const) {
      const p = props({ units: "mm", rounding: "half_mm" });
      const { rerender } = render(<NestingSection {...p} />);
      const field = screen.getByLabelText(label, { exact: true }) as HTMLInputElement;
      act(() => field.focus());
      fireEvent.change(field, { target: { value: "5" } });
      rerender(<NestingSection {...p} nesting={at93({ [key]: 0.002 })} />);
      expect(field.value, label).toBe("5");
      fireEvent.keyDown(field, { key: "Enter" });
      expect(lastSettings(p), label).toEqual(expect.objectContaining({ [key]: 0.005 }));
      rerender(<NestingSection {...p} nesting={at93({ [key]: 0.005 })} />);
      expect(field.value, label).toBe("5 mm");
      cleanup();
    }
  });

  it("#98: a focused field with nothing typed, or typed back to its reading, follows a new reading", () => {
    const p = props({ units: "mm", rounding: "half_mm" });
    const { rerender } = render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    const was = kerf.value;
    // Focus alone is not typing.
    act(() => kerf.focus());
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.002 })} />);
    expect(kerf.value).toBe("2 mm");
    // A key and then back to the reading shown: nothing of the person's to keep.
    fireEvent.change(kerf, { target: { value: "2 mm5" } });
    fireEvent.change(kerf, { target: { value: "2 mm" } });
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.003 })} />);
    expect(kerf.value).toBe("3 mm");
    // And the field goes on following the stored value.
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.00318 })} />);
    expect(kerf.value).toBe(was);
    expect(p.onSettings).not.toHaveBeenCalled();
  });

  it("#98: a refused length stays as typed when a new reading arrives; Escape then shows that reading", () => {
    const p = props({ units: "mm", rounding: "half_mm" });
    const { rerender } = render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    act(() => kerf.focus());
    fireEvent.change(kerf, { target: { value: "abc" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect(kerf.closest("label")!.className).toBe("err");
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.002 })} />);
    expect(kerf.value).toBe("abc");
    expect(kerf.closest("label")!.className).toBe("err");
    fireEvent.keyDown(kerf, { key: "Escape" });
    expect(kerf.value).toBe("2 mm");
    expect(kerf.closest("label")!.className).toBe("");
    // Refused and then left: the person is done with it, and a new reading replaces it.
    act(() => kerf.focus());
    fireEvent.change(kerf, { target: { value: "abc" } });
    fireEvent.blur(kerf);
    expect(kerf.value).toBe("abc");
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.003 })} />);
    expect(kerf.value).toBe("3 mm");
    expect(p.onSettings).not.toHaveBeenCalled();
  });

  it("#98: after the pause, a reading from elsewhere is shown on Escape, and nothing is stored again", () => {
    vi.useFakeTimers();
    try {
      const p = props({ units: "mm", rounding: "half_mm" });
      const { rerender } = render(<NestingSection {...p} />);
      const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
      act(() => kerf.focus());
      fireEvent.change(kerf, { target: { value: "3.1" } });
      act(() => void vi.advanceTimersByTime(800));
      rerender(<NestingSection {...p} nesting={at93({ kerf: 0.0031 })} />);
      // A plugin sets the kerf while the field still holds the typed 3.1.
      rerender(<NestingSection {...p} nesting={at93({ kerf: 0.002 })} />);
      expect(kerf.value).toBe("3.1");
      act(() => void vi.advanceTimersByTime(2000));
      fireEvent.keyDown(kerf, { key: "Escape" });
      expect(kerf.value).toBe("2 mm");
      expect(p.onSettings).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("#98: typing again before its own commit's refresh keeps the new text", () => {
    const p = props({ units: "mm", rounding: "half_mm" });
    const { rerender } = render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    act(() => kerf.focus());
    fireEvent.change(kerf, { target: { value: "5" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    fireEvent.change(kerf, { target: { value: "6" } });
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.005 })} />);
    expect(kerf.value).toBe("6");
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect(lastSettings(p)).toEqual({ kerf: 0.006, trim: 0, algorithm: "guillotine" });
    rerender(<NestingSection {...p} nesting={at93({ kerf: 0.006 })} />);
    expect(kerf.value).toBe("6 mm");
  });

  it("#98: a field that lost focus without a blur event follows a new reading", () => {
    const p = props({ units: "mm", rounding: "half_mm" });
    const { rerender } = render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    act(() => kerf.focus());
    fireEvent.change(kerf, { target: { value: "5" } });
    // Focus went elsewhere and no blur reached the field (say it was hidden or moved).
    const gone = vi.spyOn(document, "activeElement", "get").mockReturnValue(document.body);
    try {
      rerender(<NestingSection {...p} nesting={at93({ kerf: 0.002 })} />);
      expect(kerf.value).toBe("2 mm");
    } finally {
      gone.mockRestore();
    }
    expect(p.onSettings).not.toHaveBeenCalled();
  });

  // #101: a refused length keeps its mark and its reason while it is the field's text, and
  // both go when a new reading replaces that text.
  const FIELDS101 = [
    ["Kerf", "kerf", IN / 16],
    ["Trim", "trim", IN / 16],
    ["Joint loss", "jointLoss", IN / 16],
    ["Minimum strip", "minStrip", IN],
  ] as const;
  const UNITS101 = [
    ["mm", "half_mm"],
    ["frac-in", "sixteenth"],
    ["in", { r: "sixteenth", style: "decimal" }],
  ] as const;
  const tip = (f: HTMLInputElement) => f.closest("label")!.getAttribute("title")!;
  const marked = (f: HTMLInputElement) => f.closest("label")!.className;
  const TIP = /\(type a length: 1\/8, 3\/32, 3mm\)$/;

  it("#101: a refused length that was left gives way to a new reading with no mark or reason, in every field and unit", () => {
    for (const [units, rounding] of UNITS101) {
      for (const [label, key, m] of FIELDS101) {
        for (const typed of ["abc", "999"]) {
          const p = props({ units, rounding });
          const { rerender } = render(<NestingSection {...p} />);
          const field = screen.getByLabelText(label, { exact: true }) as HTMLInputElement;
          const at = `${label}, ${units}, ${typed}`;
          act(() => field.focus());
          fireEvent.change(field, { target: { value: typed } });
          fireEvent.keyDown(field, { key: "Enter" });
          expect(marked(field), at).toBe("err");
          const reason = tip(field);
          expect(reason, at).not.toMatch(TIP);
          fireEvent.blur(field);
          expect(field.value, at).toBe(typed);
          expect(tip(field), at).toBe(reason);
          // Redo from elsewhere: the new reading replaces the text, and the mark goes with it.
          rerender(<NestingSection {...p} nesting={at93({ [key]: m })} />);
          expect(field.value, at).toBe(fineU(m, rounding));
          expect(marked(field), at).toBe("");
          expect(tip(field), at).toMatch(TIP);
          expect(p.onSettings, at).not.toHaveBeenCalled();
          cleanup();
        }
      }
    }
  });

  it("#101: a refused length still in the focused field keeps its mark and reason through a new reading", () => {
    vi.useFakeTimers();
    try {
      for (const [label, key, m] of FIELDS101) {
        const p = props({ units: "mm", rounding: "half_mm" });
        const { rerender } = render(<NestingSection {...p} />);
        const field = screen.getByLabelText(label, { exact: true }) as HTMLInputElement;
        act(() => field.focus());
        // Refused by Enter, then by the pause.
        for (const commit of ["Enter", "pause"]) {
          fireEvent.change(field, { target: { value: commit === "Enter" ? "999" : "abc" } });
          if (commit === "Enter") fireEvent.keyDown(field, { key: "Enter" });
          else act(() => void vi.advanceTimersByTime(800));
          const typed = field.value;
          expect(marked(field), label).toBe("err");
          const reason = tip(field);
          rerender(<NestingSection {...p} nesting={at93({ [key]: commit === "Enter" ? m : 2 * m })} />);
          expect(field.value, label).toBe(typed);
          expect(marked(field), label).toBe("err");
          expect(tip(field), label).toBe(reason);
          // Nothing comes back later to clear or set it again.
          act(() => void vi.advanceTimersByTime(2000));
          expect(marked(field), label).toBe("err");
          expect(tip(field), label).toBe(reason);
        }
        // Escape gives it up for the reading stored now.
        fireEvent.keyDown(field, { key: "Escape" });
        expect(field.value, label).toBe(fineU(2 * m, "half_mm"));
        expect(marked(field), label).toBe("");
        expect(p.onSettings, label).not.toHaveBeenCalled();
        cleanup();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("#101: a change of units keeps a refused length being typed, and replaces one that was left", () => {
    const p = props({ units: "mm", rounding: "half_mm" });
    const { rerender } = render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    act(() => kerf.focus());
    fireEvent.change(kerf, { target: { value: "999" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    const reason = tip(kerf);
    expect(reason).toBe("Kerf: 0 to 25.4 mm.");
    // Fractions chosen while the field is still being typed in: the text and its reason stay.
    rerender(<NestingSection {...p} units="frac-in" rounding="sixteenth" />);
    expect(kerf.value).toBe("999");
    expect(marked(kerf)).toBe("err");
    expect(tip(kerf)).toBe(reason);
    // Left, then decimal inches: the reading in the new units, no mark.
    fireEvent.blur(kerf);
    expect(marked(kerf)).toBe("err");
    rerender(<NestingSection {...p} units="in" rounding={{ r: "sixteenth", style: "decimal" }} />);
    expect(kerf.value).toBe("0.125 in");
    expect(marked(kerf)).toBe("");
    expect(tip(kerf)).toMatch(TIP);
    expect(p.onSettings).not.toHaveBeenCalled();
  });

  it("#101: a refused Minimum strip that was left gives way to auto, and a rerender with the same reading keeps the mark", () => {
    const p = props({ units: "mm", rounding: "half_mm", nesting: at93({ minStrip: 0.03 }) });
    const { rerender } = render(<NestingSection {...p} />);
    const min = screen.getByLabelText("Minimum strip") as HTMLInputElement;
    expect(min.value).toBe("30 mm");
    act(() => min.focus());
    fireEvent.change(min, { target: { value: "1 m" } });
    fireEvent.blur(min);
    expect(marked(min)).toBe("err");
    const reason = tip(min);
    // The same reading again (the pane worked out the same settings): the refused text and
    // its mark stay.
    rerender(<NestingSection {...p} nesting={at93({ minStrip: 0.03 })} />);
    expect(min.value).toBe("1 m");
    expect(tip(min)).toBe(reason);
    // Undo back to auto: empty, the placeholder shown, no mark.
    rerender(<NestingSection {...p} nesting={at93({})} />);
    expect(min.value).toBe("");
    expect(marked(min)).toBe("");
    expect(tip(min)).toMatch(TIP);
    expect(p.onSettings).not.toHaveBeenCalled();
  });

  it("#49: a glued part lists its glue-up, each strip at its own width, and the model lights every strip", () => {
    const n = smallNesting();
    const piece = n.pieces[0];
    // A 15 x 34 1/2 in shelf glued from the 12 in board: 12 + 3 1/8 (1/8 in joint loss).
    const strip = (k: number, y: number, w: number) => ({ ...piece.placements[0], tag: `1a.${k}`, y: y * IN, dy: w * IN, size: [0.75 * IN, 15 * IN, 34.5 * IN] as [number, number, number], strip: { n: k, of: 2 } });
    piece.placements = [strip(1, 0, 12), { ...strip(2, 0, 3.125), x: 34.625 * IN }, piece.placements[1]];
    n.glue_ups = [{ row: 0, copy: 1, tag: "1a", name: "Shelf", item: piece.placements[0].item, stock: "4/4 x 12 x 96", widths: [12 * IN, 3.125 * IN] }];
    const p = props({ nesting: n, lit: "1a" });
    render(<NestingSection {...p} />);
    expect(screen.getByTestId("nest-glued").textContent).toContain("1a Shelf: glued up from 2 strips of 4/4 x 12 x 96, 12 + 3 1/8 in");
    const parts = within(screen.getAllByRole("figure")[0]).getAllByRole("listitem").map((li) => li.textContent);
    expect(parts).toContain("1a.1 Shelf, strip 1 of 2 12 × 34 1/2 in");
    expect(parts).toContain("1a.2 Shelf, strip 2 of 2 3 1/8 × 34 1/2 in");
    // The model's part lights both strips, and not the other shelf.
    const lit = [...document.querySelectorAll(".nest-diagram .part.on")].map((g) => g.getAttribute("data-tag"));
    expect(lit.sort()).toEqual(["1a.1", "1a.2"]);
    // The footer names the joint loss when something is glued up.
    expect(screen.getByTestId("nest-note").textContent).toContain("joint loss 1/8 in");
  });

  // Lane 30, from the #33 review: the field's 700 ms pause timer kept the value, the shown
  // text and the settings of the render it was set in.
  it("Enter commits a typed kerf once: the pause after the typing does not commit it again", () => {
    vi.useFakeTimers();
    const p = props();
    const { rerender } = render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    // Typed the way the field shows lengths, so the shown text will not change it back.
    fireEvent.change(kerf, { target: { value: "3/16 in" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect(p.onSettings).toHaveBeenCalledTimes(1);
    // The app applies it and the field shows it.
    const n = smallNesting();
    rerender(<NestingSection {...p} nesting={{ ...n, settings: { ...n.settings, kerf: (3 / 16) * IN } }} />);
    expect(kerf.value).toBe("3/16 in");
    vi.advanceTimersByTime(800);
    expect(p.onSettings).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("a value changed from outside while a typed one waits is kept: the timer neither commits again nor undoes the other field", () => {
    vi.useFakeTimers();
    const p = props();
    const { rerender } = render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    fireEvent.change(kerf, { target: { value: "3/16 in" } });
    vi.advanceTimersByTime(300);
    // A plugin (or Redo) sets the kerf to what was typed and the trim to 1/4 in.
    const n = smallNesting();
    rerender(<NestingSection {...p} nesting={{ ...n, settings: { ...n.settings, kerf: (3 / 16) * IN, trim: IN / 4 } }} />);
    expect(kerf.value).toBe("3/16 in");
    expect((screen.getByLabelText("Trim") as HTMLInputElement).value).toBe("1/4 in");
    vi.advanceTimersByTime(800);
    // Nothing to commit: the kerf already is 3/16, and the trim must not go back to 0.
    expect(p.onSettings).not.toHaveBeenCalled();
    // Typing after that commits against the settings as they are now.
    fireEvent.change(kerf, { target: { value: "1/16" } });
    vi.advanceTimersByTime(800);
    expect(p.onSettings).toHaveBeenLastCalledWith({ kerf: IN / 16, trim: IN / 4, algorithm: "guillotine" }, { kerf: IN / 16 });
    expect(p.onSettings).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("exports: every SVG, one piece's SVG, both DXFs and the PDF", () => {
    const p = props();
    render(<NestingSection {...p} />);
    const row = document.querySelector(".nesting > .btnrow")!;
    fireEvent.click(within(row as HTMLElement).getByRole("button", { name: "SVG" }));
    expect(p.onSvg).toHaveBeenLastCalledWith(null);
    fireEvent.click(within(row as HTMLElement).getByRole("button", { name: "DXF" }));
    expect(p.onDxf).toHaveBeenLastCalledWith("lwpolyline");
    fireEvent.click(within(row as HTMLElement).getByRole("button", { name: "DXF R12" }));
    expect(p.onDxf).toHaveBeenLastCalledWith("r12");
    fireEvent.click(within(row as HTMLElement).getByRole("button", { name: "PDF" }));
    expect(p.onPdf).toHaveBeenCalled();
    const fig = document.querySelectorAll("figure.nest-piece")[1] as HTMLElement;
    fireEvent.click(within(fig).getByRole("button", { name: "SVG" }));
    expect(p.onSvg).toHaveBeenLastCalledWith(expect.objectContaining({ index: 2 }));
    fireEvent.click(screen.getByRole("button", { name: "Stock…" }));
    expect(p.onStock).toHaveBeenCalled();
  });

  it("no file is saved from a nesting that is not of the model as it is: every file button is off and says why", () => {
    const p = props({ onCnc: vi.fn(), blocked: "Nothing was saved: the model changed and the nesting is being worked out again. Save again in a moment." });
    const { rerender } = render(<NestingSection {...p} />);
    const row = document.querySelector(".nesting > .btnrow") as HTMLElement;
    expect(row.getAttribute("data-blocked")).toBe("true");
    const buttons = [...row.querySelectorAll("button"), ...document.querySelectorAll("figure.nest-piece summary button")] as HTMLButtonElement[];
    expect(buttons.map((b) => b.textContent)).toEqual(["SVG", "DXF", "DXF R12", "CNC files", "PDF", "SVG", "SVG"]);
    for (const b of buttons) {
      expect(b.disabled, b.textContent ?? "").toBe(true);
      expect(b.title).toBe("Not now: the model changed and the nesting is being worked out again. Save again in a moment.");
      fireEvent.click(b);
    }
    for (const f of [p.onSvg, p.onDxf, p.onCnc, p.onPdf]) expect(f).not.toHaveBeenCalled();
    // The nesting caught up: the buttons are back, with their own titles.
    rerender(<NestingSection {...p} blocked={null} />);
    expect(row.getAttribute("data-blocked")).toBeNull();
    for (const b of buttons) expect(b.disabled, b.textContent ?? "").toBe(false);
    expect((within(row).getByRole("button", { name: "CNC files" }) as HTMLButtonElement).title).toContain("One DXF per sheet");
    fireEvent.click(within(row).getByRole("button", { name: "CNC files" }));
    expect(p.onCnc).toHaveBeenCalledTimes(1);
  });

  it("a nesting that failed keeps the old diagrams and says no file is saved from them", () => {
    render(<NestingSection {...props({ problem: "The nesting could not be worked out: a stock is missing.", blocked: "Nothing was saved: the nesting could not be worked out for the model as it is now." })} />);
    expect(screen.getByText(/a stock is missing\. The diagrams below are of the model before that: no file is saved from them\./)).toBeTruthy();
    expect(document.querySelectorAll("figure.nest-piece").length).toBe(2);
    expect((screen.getByRole("button", { name: "PDF" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says why when there is no nesting, and nothing to export", () => {
    render(<NestingSection {...props({ nesting: null, problem: "Nesting is worked out by the kernel, which is not loaded." })} />);
    expect(screen.getByText(/not loaded/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "PDF" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Stock dialog", () => {
  function dprops(over: Partial<StockDialogProps> = {}): StockDialogProps {
    return {
      library: smallNesting().library,
      materials: ["Oak", "3/4 birch ply"],
      rounding: "sixteenth",
      units: "frac-in",
      onDefine: vi.fn(),
      onDelete: vi.fn(),
      onDefault: vi.fn(),
      onReset: vi.fn(),
      onSheetSize: vi.fn(),
      onClose: vi.fn(),
      ...over,
    };
  }

  it("the sheet-set button says what it adds in the document's units: 23/32, 15/32, 7/32 in, or 18, 12 and 6 mm", () => {
    const onSheetSet = vi.fn();
    const { rerender } = render(<StockDialog {...dprops({ onSheetSet })} />);
    const button = () => document.querySelector('[data-action="sheet-set"]') as HTMLButtonElement;
    expect(button().textContent).toBe("Use 4 × 4 plywood (3/4, 1/2, 1/4)");
    expect(button().title).toContain("23/32, 15/32 and 7/32 in actual");
    expect(button().title).not.toContain("mm");
    for (const units of ["mm", "cm", "m"] as const) {
      rerender(<StockDialog {...dprops({ onSheetSet, units })} />);
      expect(button().textContent).toBe("Use 4 × 4 plywood (18, 12, 6 mm)");
      expect(button().title).toContain("1220 x 1220 mm plywood sheets, 18, 12 and 6 mm thick");
      expect(button().title).not.toContain("23/32");
    }
    // The footprint asked for is the same; the app makes it metric in a metric document.
    fireEvent.click(button());
    expect(onSheetSet).toHaveBeenLastCalledWith({ width: 48 * IN, length: 48 * IN });
  });

  it("sets a material's stock, adds, edits and deletes stock", () => {
    const p = dprops();
    render(<StockDialog {...p} />);
    fireEvent.change(screen.getByLabelText("Stock for Oak"), { target: { value: "4/4 x 12 x 96" } });
    expect(p.onDefault).toHaveBeenLastCalledWith("Oak", "4/4 x 12 x 96");
    fireEvent.change(screen.getByLabelText("Stock for Oak"), { target: { value: "" } });
    expect(p.onDefault).toHaveBeenLastCalledWith("Oak", null);
    // Add a 5 x 5 sheet.
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "5 x 5 birch, 1/2" } });
    fireEvent.change(screen.getByLabelText("Width"), { target: { value: "60" } });
    fireEvent.change(screen.getByLabelText("Length"), { target: { value: "5'" } });
    fireEvent.change(screen.getByLabelText("Actual thickness"), { target: { value: "1/2" } });
    fireEvent.click(screen.getByRole("button", { name: "Add stock" }));
    expect(p.onDefine).toHaveBeenLastCalledWith({ name: "5 x 5 birch, 1/2", kind: "sheet", width: 60 * IN, length: 60 * IN, thickness: 0.5 * IN, nominal: null, grain: "length" }, null);
    // Edit the board: the form fills in with units; saving names the one replaced.
    fireEvent.click(screen.getByRole("button", { name: "Edit 4/4 x 12 x 96" }));
    expect((screen.getByLabelText("Width") as HTMLInputElement).value).toBe("12 in");
    expect((screen.getByLabelText("Nominal") as HTMLInputElement).value).toBe("4/4");
    fireEvent.change(screen.getByLabelText("Length"), { target: { value: "10'" } });
    fireEvent.click(screen.getByRole("button", { name: "Save stock" }));
    expect(p.onDefine).toHaveBeenLastCalledWith(expect.objectContaining({ name: "4/4 x 12 x 96", kind: "board", length: 120 * IN, nominal: "4/4" }), "4/4 x 12 x 96");
    // Nest sheet goods on a footprint already in the library. A preset only fills the form.
    // Each size says its unit once, after the pair.
    expect(Array.from((screen.getByLabelText("Nest sheet goods on") as HTMLSelectElement).options).map((o) => o.textContent)).toContain("48 × 96 in");
    fireEvent.change(screen.getByLabelText("Nest sheet goods on"), { target: { value: "0" } });
    expect(p.onSheetSize).toHaveBeenLastCalledWith({ width: 48 * IN, length: 96 * IN });
    const defines = (p.onDefine as ReturnType<typeof vi.fn>).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "4×4" }));
    expect((screen.getByLabelText("Width") as HTMLInputElement).value).toMatch(/48/);
    expect((screen.getByLabelText("Length") as HTMLInputElement).value).toMatch(/48/);
    expect(p.onDefine).toHaveBeenCalledTimes(defines);
    expect(p.onSheetSize).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Delete 4 x 8 sheet, 1/4" }));
    expect(p.onDelete).toHaveBeenCalledWith("4 x 8 sheet, 1/4");
    fireEvent.click(screen.getByRole("button", { name: "Built-in stock" }));
    expect(p.onReset).toHaveBeenCalled();
  });

  it("#58: Built-in stock's tooltip says what it puts back in the document's units", () => {
    const title = (over: Partial<StockDialogProps>) => {
      const { unmount } = render(<StockDialog {...dprops(over)} />);
      const t = screen.getByRole("button", { name: "Built-in stock" }).getAttribute("title");
      unmount();
      return t;
    };
    expect(title({})).toBe("Back to the built-in sheets and boards: kerf 1/8 in, no trim, joint loss 1/8 in, minimum strip auto, table saw");
    expect(title({ rounding: "half_mm", units: "mm" })).toBe("Back to the built-in sheets and boards: kerf 3.18 mm, no trim, joint loss 3.18 mm, minimum strip auto, table saw");
    expect(title({ rounding: { r: "sixteenth", style: "decimal" }, units: "in" })).toBe("Back to the built-in sheets and boards: kerf 0.125 in, no trim, joint loss 0.125 in, minimum strip auto, table saw");
  });

  it("fills the actual thickness from the nominal until it is typed (lane 15)", () => {
    const p = dprops();
    render(<StockDialog {...p} />);
    const actual = () => (screen.getByLabelText("Actual thickness") as HTMLInputElement).value;
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ply 3/4" } });
    fireEvent.change(screen.getByLabelText("Nominal"), { target: { value: "3/4" } });
    expect(actual()).toBe("23/32 in");
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "board" } });
    fireEvent.change(screen.getByLabelText("Nominal"), { target: { value: "8/4" } });
    expect(actual()).toBe("1 3/4 in");
    fireEvent.change(screen.getByLabelText("Nominal"), { target: { value: "5/4" } });
    expect(actual()).toBe("1 1/16 in");
    // An override sticks: the nominal no longer changes it.
    fireEvent.change(screen.getByLabelText("Actual thickness"), { target: { value: "1-1/8\"" } });
    fireEvent.change(screen.getByLabelText("Nominal"), { target: { value: "6/4" } });
    expect(actual()).toBe('1-1/8"');
    fireEvent.click(screen.getByRole("button", { name: "Add stock" }));
    expect(p.onDefine).toHaveBeenLastCalledWith(expect.objectContaining({ name: "Ply 3/4", kind: "board", thickness: 1.125 * IN, nominal: "6/4" }), null);
    // A sheet keeps its nominal too.
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ply half" } });
    fireEvent.change(screen.getByLabelText("Nominal"), { target: { value: "1/2" } });
    expect(actual()).toBe("15/32 in");
    fireEvent.click(screen.getByRole("button", { name: "Add stock" }));
    expect(p.onDefine).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "sheet", thickness: (15 / 32) * IN, nominal: "1/2" }), null);
  });

  // Lane 15 verifier: the list rounded actual thicknesses to the cut list's 1/16 in, so
  // 23/32, 15/32 and 7/32 plywood read "3/4 in actual", "1/2 in actual", "1/4 in actual".
  it("lists each stock's actual thickness at the saw's precision, not the cut list's rounding", () => {
    const sheet = (nominal: string, t: number) => ({ name: `4 x 8 ply, ${nominal}`, kind: "sheet" as const, width: 48 * IN, length: 96 * IN, thickness: t * IN, nominal, grain: "length" as const });
    const library = { ...smallNesting().library, stocks: [sheet("3/4", 23 / 32), sheet("1/2", 15 / 32), sheet("1/4", 7 / 32)] };
    render(<StockDialog {...dprops({ library })} />);
    const list = screen.getByRole("table", { name: "Stock library" }).textContent ?? "";
    expect(list).toContain("sheet 3/4 nominal · 48 × 96 × 23/32 in actual");
    expect(list).toContain("sheet 1/2 nominal · 48 × 96 × 15/32 in actual");
    expect(list).toContain("sheet 1/4 nominal · 48 × 96 × 7/32 in actual");
    expect(list).not.toContain("× 3/4 in actual");
    cleanup();
    render(<StockDialog {...dprops({ library, rounding: "half_mm" })} />);
    expect(screen.getByRole("table", { name: "Stock library" }).textContent).toContain("1219 × 2438.5 × 18.26 mm actual");
  });

  it("refuses stock nobody can cut from, and says why", () => {
    const p = dprops();
    render(<StockDialog {...p} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Odd" } });
    fireEvent.change(screen.getByLabelText("Actual thickness"), { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "Add stock" }));
    expect(p.onDefine).not.toHaveBeenCalled();
    expect(screen.getByText(/thicker than it is wide/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Width"), { target: { value: "wide" } });
    fireEvent.click(screen.getByRole("button", { name: "Add stock" }));
    expect(screen.getByText(/Width:/)).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(p.onClose).toHaveBeenCalled();
  });
});

describe("Cut list pane with nesting", () => {
  function cprops(over: Partial<CutListPaneProps> = {}): CutListPaneProps {
    return {
      list: bookshelf(),
      rounding: "sixteenth",
      onRounding: vi.fn(),
      visibleOnly: false,
      onVisibleOnly: vi.fn(),
      selected: new Set(),
      onSelectRows: vi.fn(),
      onGrain: vi.fn(),
      onStock: vi.fn(),
      onCsv: vi.fn(),
      onPdf: vi.fn(),
      onPrint: vi.fn(),
      onLabels: vi.fn(),
      ...over,
    };
  }

  it("the Nesting button opens and closes the section under the list", () => {
    const onNest = vi.fn();
    const { rerender } = render(<CutListPane {...cprops({ onNest, nestOpen: false })} />);
    const b = screen.getByRole("button", { name: "Nesting ›" });
    expect(b.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(b);
    expect(onNest).toHaveBeenCalled();
    rerender(<CutListPane {...cprops({ onNest, nestOpen: true, nesting: <NestingSection {...props()} /> })} />);
    expect(screen.getByRole("button", { name: "Nesting ‹" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("nesting")).toBeTruthy();
  });

  it("#56: a glued row says what it is glued from while the nesting is there, and reads as before without it", () => {
    // The bookshelf's shelves (row 1), all four glued from the 12 in board.
    const list = bookshelf();
    const nodes = [3, 4, 5, 6];
    list.rows[1].occurrences = nodes.map((node) => ({ item: { node }, visible: true, handed: false }) as never);
    const n = smallNesting();
    n.glue_ups = nodes.map((node, k) => ({ row: 1, copy: k + 1, tag: `2${"abcd"[k]}`, name: "Shelf", item: { node }, stock: "4/4 x 12 x 96", widths: [12 * IN, 3.125 * IN] }));
    const notes = () => screen.getByRole("row", { name: /^Shelf/ }).querySelector("td.part")!.textContent;
    const { rerender } = render(<CutListPane {...cprops({ list, nestOpen: true, nested: n })} />);
    expect(notes()).toContain("glued from 2 (4/4 x 12 x 96)");
    // The other rows have no such note.
    expect(screen.getByRole("row", { name: /^Side/ }).textContent).not.toContain("glued");
    // Without the nesting (its section closed), the row reads as before.
    rerender(<CutListPane {...cprops({ list, nestOpen: false, nested: null })} />);
    expect(notes()).not.toContain("glued");
  });

  it("#56: a board's caption and label count a glued part once, with its strips", () => {
    render(<NestingSection {...props({ nesting: gluedNesting() })} />);
    const fig = screen.getAllByRole("figure")[0];
    expect(fig.querySelector("summary")!.textContent).toContain("4 cuts, 2 parts in 3 pieces");
    expect(within(fig).getByRole("img").getAttribute("aria-label")).toContain(": 2 parts in 3 pieces, ");
    // The sheet, with no strips, reads as before.
    expect(screen.getAllByRole("figure")[1].querySelector("summary")!.textContent).toContain("2 cuts, 1 part");
  });
});

// #100: the settings stored now (`stored`, from the state the app reads after every change,
// Undo and Redo included) are what a change is laid over and what a typed length is compared
// with, not the last nesting worked out (`nesting.settings`), which lags 200 ms behind.
describe("Nesting settings after Undo or Redo (#100)", () => {
  const MM = 0.001;
  // What a length typed in millimetres is read as, to the bit.
  const typed = (t: string) => {
    const r = parseLength(t, "mm");
    if (!r.ok) throw new Error(r.error);
    return r.metres;
  };
  // The pane's last nesting: kerf and trim 3.1 mm. Undo has since put trim back to 0.
  const lagging = () => {
    const n = smallNesting();
    return { ...n, settings: { ...n.settings, kerf: 3.1 * MM, trim: 3.1 * MM } };
  };
  const mm = (over: Partial<NestingSectionProps>) => props({ units: "mm", rounding: "half_mm", nesting: lagging(), ...over });

  it("a change to one setting keeps the others as stored now, not as last nested", () => {
    const p = mm({ stored: { kerf: 3.1 * MM, trim: 0, algorithm: "guillotine" } });
    render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    fireEvent.change(kerf, { target: { value: "3.15" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect(p.onSettings).toHaveBeenCalledTimes(1);
    expect(lastSettings(p)).toEqual({ kerf: typed("3.15"), trim: 0, algorithm: "guillotine" });
  });

  it("the fields show the stored settings at once, before the nesting catches up", () => {
    render(<NestingSection {...mm({ stored: { kerf: IN / 8, trim: 0, algorithm: "maxrects", jointLoss: 2 * MM, minStrip: 30 * MM } })} />);
    expect((screen.getByLabelText("Kerf") as HTMLInputElement).value).toBe("3.18 mm");
    expect((screen.getByLabelText("Trim") as HTMLInputElement).value).toBe("0 mm");
    expect((screen.getByLabelText("Joint loss") as HTMLInputElement).value).toBe("2 mm");
    expect((screen.getByLabelText("Minimum strip") as HTMLInputElement).value).toBe("30 mm");
    expect((screen.getByLabelText("Nesting algorithm") as HTMLSelectElement).value).toBe("maxrects");
  });

  it("a typed length is compared with the stored value: Enter after Undo stores it", () => {
    // Kerf 3.1 mm was set, then Undo put the 1/8 in kerf back; the nesting still says 3.1.
    const p = mm({ stored: { kerf: IN / 8, trim: 3.1 * MM, algorithm: "guillotine" } });
    render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    fireEvent.change(kerf, { target: { value: "3.1" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect(p.onSettings).toHaveBeenCalledTimes(1);
    expect(lastSettings(p)).toEqual({ kerf: typed("3.1"), trim: 3.1 * MM, algorithm: "guillotine" });
  });

  it("the saw, the joint loss and clearing the minimum strip keep the stored settings too", () => {
    const stored = { kerf: IN / 8, trim: 0, algorithm: "guillotine" as const, minStrip: 30 * MM };
    const p = mm({ stored });
    render(<NestingSection {...p} />);
    fireEvent.change(screen.getByLabelText("Nesting algorithm"), { target: { value: "maxrects" } });
    expect(lastSettings(p)).toEqual({ ...stored, algorithm: "maxrects" });
    const joint = screen.getByLabelText("Joint loss") as HTMLInputElement;
    fireEvent.change(joint, { target: { value: "2" } });
    fireEvent.keyDown(joint, { key: "Enter" });
    expect(lastSettings(p)).toEqual({ ...stored, jointLoss: typed("2") });
    const min = screen.getByLabelText("Minimum strip") as HTMLInputElement;
    fireEvent.change(min, { target: { value: "" } });
    fireEvent.keyDown(min, { key: "Enter" });
    expect(lastSettings(p)).toEqual({ kerf: IN / 8, trim: 0, algorithm: "guillotine" });
    expect(p.onSettings).toHaveBeenCalledTimes(3);
  });

  it("the controls still wait for a first nesting, stored settings or not", () => {
    render(<NestingSection {...mm({ nesting: null, stored: { kerf: IN / 8, trim: 0, algorithm: "guillotine" } })} />);
    expect(screen.queryByLabelText("Kerf")).toBeNull();
    expect(screen.queryByLabelText("Nesting algorithm")).toBeNull();
    expect(screen.getByText("Nesting the parts…")).toBeTruthy();
  });

  it("while the nesting is worked out again, the footer naming its settings is dimmed with the diagrams", () => {
    const { rerender } = render(<NestingSection {...mm({ stored: { kerf: 3.1 * MM, trim: 0, algorithm: "guillotine" }, busy: true })} />);
    const note = screen.getByTestId("nest-note");
    // The fields show the settings stored now; the footer still names the nesting drawn.
    expect((screen.getByLabelText("Trim") as HTMLInputElement).value).toBe("0 mm");
    expect(note.textContent).toContain("trim 3.1 mm per edge");
    expect(note.className).toBe("note nest-note busy");
    expect(note.getAttribute("aria-busy")).toBe("true");
    rerender(<NestingSection {...mm({ stored: { kerf: 3.1 * MM, trim: 0, algorithm: "guillotine" }, busy: false })} />);
    expect(note.className).toBe("note nest-note");
    expect(note.getAttribute("aria-busy")).toBe("false");
  });

  it("with no stored settings (an older caller), the last nesting's are used as before", () => {
    const p = mm({});
    render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    expect(kerf.value).toBe("3.1 mm");
    fireEvent.change(kerf, { target: { value: "3.15" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect(lastSettings(p)).toEqual({ kerf: typed("3.15"), trim: 3.1 * MM, algorithm: "guillotine" });
  });
});

describe("Nesting section: the track saw for what the CNC cannot take", () => {
  /** A 4 x 4 CNC shop whose 71 1/4 in back panel is on no stock (too large). */
  const cncOnly = () => {
    const n = smallNesting();
    n.settings = { ...n.settings, algorithm: "maxrects", kerf: 0.375 * IN, trim: 0.5 * IN, sheetSize: { width: 48 * IN, length: 48 * IN } };
    n.library = { ...n.library, settings: n.settings };
    n.unplaced.push({ row: 1, copy: 1, tag: "2", name: "Back panel", item: { node: 7 }, size: [0.25 * IN, 34.5 * IN, 71.25 * IN], material: null, stock: "4 x 4 sheet, 1/4", sheet: true, reason: "too_large" });
    n.pieces = n.pieces.slice(0, 1);
    return n;
  };

  it("offers the track saw for parts too large for the CNC's sheet, and the switch beside the kerf", () => {
    const onOverflow = vi.fn();
    render(<NestingSection {...props({ nesting: cncOnly(), onOverflow })} />);
    const offer = screen.getByRole("button", { name: "Cut it on the track saw" });
    fireEvent.click(offer);
    expect(onOverflow).toHaveBeenLastCalledWith(true);
    const box = document.querySelector('[data-field="overflow"]') as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(onOverflow).toHaveBeenLastCalledWith(true);
    // No saw yet: no saw kerf, no badges.
    expect(screen.queryByLabelText("Saw kerf")).toBeNull();
    expect(document.querySelector(".via")).toBeNull();
  });

  it("with the saw on: its kerf and trim, a badge on every sheet, and the switch turns it off", () => {
    const n = cncOnly();
    n.unplaced = n.unplaced.filter((u) => u.tag !== "2");
    const back = smallNesting().pieces[1];
    n.pieces.push({ ...back, saw: true, trim: IN / 4 });
    n.settings = { ...n.settings, overflow: { sheetSize: { width: 48 * IN, length: 96 * IN }, kerf: IN / 8, trim: IN / 4 } };
    const onOverflow = vi.fn();
    const onSettings = vi.fn();
    render(<NestingSection {...props({ nesting: n, onOverflow, onSettings })} />);
    expect(screen.queryByRole("button", { name: /on the track saw/ })).toBeNull();
    const figs = document.querySelectorAll("figure.nest-piece");
    expect(figs[0].querySelector(".via")?.textContent).toBe("CNC");
    expect(figs[1].querySelector(".via.saw")?.textContent).toBe("Track saw");
    expect(figs[1].getAttribute("data-saw")).toBe("true");
    const kerf = screen.getByLabelText("Saw kerf") as HTMLInputElement;
    expect(kerf.value).toBe("1/8 in");
    fireEvent.change(kerf, { target: { value: "3/32" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    // The change goes with the settings as a patch, for the app to apply to the settings as they
    // are now: only the field that was typed, so Saw kerf then Saw trim both land.
    const saw = { sheetSize: { width: 48 * IN, length: 96 * IN }, kerf: (3 / 32) * IN, trim: IN / 4 };
    expect(onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ overflow: saw }), { overflow: { kerf: (3 / 32) * IN } });
    const trim = screen.getByLabelText("Saw trim") as HTMLInputElement;
    fireEvent.change(trim, { target: { value: "1/2" } });
    fireEvent.keyDown(trim, { key: "Enter" });
    expect(onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ overflow: { ...saw, kerf: IN / 8, trim: IN / 2 } }), { overflow: { trim: IN / 2 } });
    fireEvent.click(document.querySelector('[data-field="overflow"]') as HTMLInputElement);
    expect(onOverflow).toHaveBeenLastCalledWith(false);
  });

  it("lists the saw's parts with cuts to do by hand", () => {
    const work = [{ tag: "2", name: "Back panel", sheet: "Sheet 1 of 1 · 4 x 8 sheet, 1/4", pockets: 2, holes: 12, cutouts: 0, shaped: false, lines: ["Pocket 3/4 × 33 1/2, 1/4 deep: 10 to 10 3/4 from end A, 1/2 to 34 from edge B"] }] as unknown as NonNullable<NestingSectionProps["handWork"]>;
    render(<NestingSection {...props({ handWork: work })} />);
    const box = screen.getByTestId("nest-handwork");
    expect(box.textContent).toContain("1 track saw part has cuts to do by hand");
    expect(box.textContent).toContain("Back panel: 2 pockets, 12 holes");
    expect(box.querySelector("li")?.getAttribute("title")).toContain("Pocket 3/4");
    // Where the positions are measured from is said with the list, as in the saved file.
    expect(screen.getByTestId("nest-handwork-legend").textContent).toContain(handWorkLegend("sixteenth"));
  });

  it("says so when the saw's parts could not be measured, with or without a list", () => {
    const note = "The track saw's parts could not be measured, so their dados and holes are not listed: mark each from the model.";
    // No list at all: the note alone, never an empty section that reads as "nothing to do".
    const { rerender } = render(<NestingSection {...props({ handWork: [], handWorkNote: note })} />);
    expect(screen.getByTestId("nest-handwork-note").textContent).toBe(note);
    expect(screen.getByTestId("nest-handwork").textContent).not.toContain("cuts to do by hand");
    const work = [{ tag: "2", name: "Back panel", sheet: "Sheet 1 of 1", pockets: 1, holes: 0, cutouts: 0, shaped: false, lines: [] }] as unknown as NonNullable<NestingSectionProps["handWork"]>;
    rerender(<NestingSection {...props({ handWork: work, handWorkNote: "The cuts on Left side could not be measured, so it is missing from the hand work list: mark it from the model." })} />);
    expect(screen.getByTestId("nest-handwork").textContent).toContain("1 track saw part has cuts to do by hand");
    expect(screen.getByTestId("nest-handwork-note").textContent).toContain("Left side");
    rerender(<NestingSection {...props({ handWork: work })} />);
    expect(screen.queryByTestId("nest-handwork-note")).toBeNull();
    rerender(<NestingSection {...props({ handWork: [] })} />);
    expect(screen.queryByTestId("nest-handwork")).toBeNull();
  });

  it("shows no switch without a CNC sheet size", () => {
    render(<NestingSection {...props({ onOverflow: vi.fn() })} />);
    expect(document.querySelector('[data-field="overflow"]')).toBeNull();
    expect(screen.queryByRole("button", { name: /on the track saw/ })).toBeNull();
  });
});

describe("a router sheet's Job sheet", () => {
  /** The job sheet of a piece, as the app works it out (outlines only, no cuts measured). */
  const jobOf = (n: Nesting) => async (piece: StockPiece) => {
    const shop = defaultShop();
    shop.profileTool = "seed-compression";
    return jobSheet({ n, index: n.pieces.indexOf(piece), measured: { features: new Map(), skipped: [], flipped: [] }, shop, units: "sixteenth", file: "K 02 CNC.dxf", ownerOf: () => null });
  };

  it("ticks a cut layer, has no box for STOCK and LABELS, keeps its lists valid, and starts its ticks again with a new nesting", async () => {
    const n = smallNesting();
    const p = props({ nesting: n, jobSheetOf: jobOf(n) });
    const { rerender } = render(<NestingSection {...p} />);
    const fig = document.querySelector('figure.nest-piece[data-piece="2"]') as HTMLElement;
    fireEvent.click(within(fig).getByRole("button", { name: "Job sheet" }));
    await within(fig).findByRole("heading", { name: /Layers: 0 of 1 with a toolpath/ });
    const view = within(fig).getByTestId("job-sheet");
    // STOCK and LABELS: reference, no box.
    expect(view.querySelector('li[data-layer="STOCK"] input')).toBeNull();
    expect(view.querySelector('li[data-layer="LABELS"] input')).toBeNull();
    expect(view.querySelector('li[data-layer="STOCK"]')!.textContent).toContain("reference: no toolpath");
    // A dl holds only dt, dd and div.
    for (const dl of view.querySelectorAll("dl")) for (const c of dl.children) expect(["DT", "DD", "DIV"]).toContain(c.tagName);
    fireEvent.click(within(view).getByRole("checkbox", { name: "PROFILE_THRU has its toolpath" }));
    expect(within(view).getByRole("heading", { name: /Layers: 1 of 1 with a toolpath/ })).toBeTruthy();
    // A new nesting (the same pieces, worked out again): the ticks start again.
    const again: Nesting = { ...n, hash: `${n.hash}-2` };
    rerender(<NestingSection {...p} nesting={again} jobSheetOf={jobOf(again)} />);
    const fig2 = document.querySelector('figure.nest-piece[data-piece="2"]') as HTMLElement;
    await within(fig2).findByRole("heading", { name: /Layers: 0 of 1 with a toolpath/ });
    const fresh = within(fig2).getByTestId("job-sheet");
    expect((within(fresh).getByRole("checkbox", { name: "PROFILE_THRU has its toolpath" }) as HTMLInputElement).checked).toBe(false);
  });
});


describe("the spacing line above the diagrams", () => {
  const bit = { diameter: IN / 4, name: "1/4 in end mill" };

  it("one line and one button when the parts are closer than the bit needs", () => {
    const onRenest = vi.fn();
    render(<NestingSection {...props({ bit, onRenest })} />);
    const line = screen.getByTestId("nest-spacing");
    expect(line.textContent).toBe("Parts are 1/8 in apart; your 1/4 in bit needs 5/16 in. Re-nest for my bit");
    fireEvent.click(within(line).getByRole("button", { name: "Re-nest for my bit" }));
    expect(onRenest).toHaveBeenCalledTimes(1);
    // Above the diagrams.
    expect(line.compareDocumentPosition(document.querySelector("figure.nest-piece")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("with no bit chosen, asks for one and opens CNC setup", () => {
    const onCncSetup = vi.fn();
    render(<NestingSection {...props({ bit: null, onCncSetup })} />);
    const line = screen.getByTestId("nest-spacing");
    expect(line.textContent).toBe("Choose the bit that cuts the outlines. CNC setup…");
    fireEvent.click(within(line).getByRole("button", { name: "CNC setup…" }));
    expect(onCncSetup).toHaveBeenCalledTimes(1);
  });

  it("says nothing when the gap is enough, or when the parent does not pass a bit", () => {
    const n = smallNesting();
    n.settings = { ...n.settings, kerf: (5 * IN) / 16 };
    for (const p of n.pieces) p.trim = IN / 2;
    render(<NestingSection {...props({ nesting: n, bit })} />);
    expect(screen.queryByTestId("nest-spacing")).toBeNull();
    cleanup();
    render(<NestingSection {...props()} />);
    expect(screen.queryByTestId("nest-spacing")).toBeNull();
  });

  it("Kerf takes up to 1 in", () => {
    const p = props();
    render(<NestingSection {...p} />);
    const kerf = screen.getByLabelText("Kerf") as HTMLInputElement;
    fireEvent.change(kerf, { target: { value: "13/16" } });
    fireEvent.keyDown(kerf, { key: "Enter" });
    expect(p.onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ kerf: (13 * IN) / 16 }), { kerf: (13 * IN) / 16 });
  });
});

describe("Finish on the saw", () => {
  const on = (over: Partial<Nesting["settings"]> = {}) => {
    const n = smallNesting();
    n.settings = { ...n.settings, finishSaw: true, ...over };
    return n;
  };

  it("is off until ticked, and ticking it sets 1/16 in (1.5 mm in a metric document) with the setting", () => {
    const p = props();
    render(<NestingSection {...p} />);
    const box = screen.getByLabelText("Finish on the saw") as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.queryByLabelText("Score depth")).toBeNull();
    fireEvent.click(box);
    expect(p.onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ finishSaw: true, scoreDepth: IN / 16, trim: IN / 2 }), { finishSaw: true, scoreDepth: IN / 16, trim: IN / 2 });
    cleanup();
    const m = props({ units: "mm", rounding: "half_mm" });
    render(<NestingSection {...m} />);
    fireEvent.click(screen.getByLabelText("Finish on the saw"));
    expect(m.onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ finishSaw: true, scoreDepth: 0.0015, trim: 0.013 }), { finishSaw: true, scoreDepth: 0.0015, trim: 0.013 });
  });

  it("ticking it leaves a Trim that is already wide enough as it is", () => {
    const n = smallNesting();
    n.settings = { ...n.settings, trim: IN };
    const p = props({ nesting: n });
    render(<NestingSection {...p} />);
    fireEvent.click(screen.getByLabelText("Finish on the saw"));
    expect(p.onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ trim: IN }), { finishSaw: true, scoreDepth: IN / 16 });
  });

  it("on, it shows the score depth (default 1/16 in), takes a typed length, and the layout is table saw", () => {
    const p = props({ nesting: on() });
    render(<NestingSection {...p} />);
    const depth = screen.getByLabelText("Score depth") as HTMLInputElement;
    expect(depth.value).toBe("1/16 in");
    expect((screen.getByLabelText("Nesting algorithm") as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByTestId("nest-finish-saw").textContent).toBe("Finish on the saw: sheets are in straight cuts. The router scores each part, then stop and cut the lines on the saw.");
    fireEvent.change(depth, { target: { value: "1/32" } });
    fireEvent.keyDown(depth, { key: "Enter" });
    expect(p.onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ finishSaw: true, scoreDepth: IN / 32 }), { scoreDepth: IN / 32 });
    // Less than 0.5 mm is held to 0.5 mm.
    fireEvent.change(depth, { target: { value: "0.1mm" } });
    fireEvent.keyDown(depth, { key: "Enter" });
    expect(p.onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ scoreDepth: 0.0005 }), { scoreDepth: 0.0005 });
  });

  it("unticking clears both settings, so a file saved after reads as one before", () => {
    const p = props({ nesting: on({ scoreDepth: 0.002 }) });
    render(<NestingSection {...p} />);
    fireEvent.click(screen.getByLabelText("Finish on the saw"));
    expect(p.onSettings).toHaveBeenLastCalledWith(expect.anything(), { finishSaw: undefined, scoreDepth: undefined });
  });
});

describe("Nesting section: share sheets", () => {
  it("ticking it stores share, and on it says so in one line", () => {
    const p = props();
    const { unmount } = render(<NestingSection {...p} />);
    expect(screen.queryByTestId("nest-share")).toBeNull();
    fireEvent.click(screen.getByLabelText("Share sheets"));
    expect(p.onSettings).toHaveBeenLastCalledWith(expect.objectContaining({ share: true }), { share: true });
    unmount();
    const n = smallNesting();
    render(<NestingSection {...props({ nesting: { ...n, settings: { ...n.settings, share: true } } })} />);
    expect((screen.getByLabelText("Share sheets") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByTestId("nest-share").textContent).toBe("Sheets shared across materials. Grain kept.");
  });
  it("Carbide Create files is the one primary file button, and Build plans ends the row", () => {
    const onPlans = vi.fn();
    render(<NestingSection {...props({ onC2d: vi.fn(), onPlans })} />);
    const row = screen.getByRole("button", { name: "DXF R12" }).parentElement!;
    const primary = [...row.querySelectorAll("button.primary")];
    expect(primary.map((b) => b.textContent)).toEqual(["Carbide Create files"]);
    const last = row.lastElementChild as HTMLButtonElement;
    expect(last.textContent).toBe("Build plans");
    fireEvent.click(last);
    expect(onPlans).toHaveBeenCalledTimes(1);
  });
});
