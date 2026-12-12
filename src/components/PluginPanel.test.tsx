import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PanelField } from "../plugins/panel";
import { BUSY_MS, PluginPanel } from "./PluginPanel";

const IN = 0.0254;

describe("plugin panel length fields", () => {
  it("show a length the display would round in full, and leaving it untouched commits nothing", () => {
    const onChange = vi.fn();
    const fields: PanelField[] = [
      { type: "number", id: "stock", label: "Stock", unit: "length", value: (23 / 32) * IN },
      { type: "number", id: "fit", label: "Fit", unit: "length", value: 0.008 * IN },
    ];
    render(<PluginPanel panelKey="p" fields={fields} units="frac-in" onChange={onChange} onAction={() => {}} />);
    const stock = screen.getByLabelText("Stock") as HTMLInputElement;
    const fit = screen.getByLabelText("Fit") as HTMLInputElement;
    expect(stock.value).toBe("23/32");
    expect(fit.value).toBe("0.008");
    // Click in and out, or press Enter, without typing: no change is sent (it was 3/4 and 0).
    for (const input of [stock, fit]) {
      fireEvent.focus(input);
      fireEvent.blur(input);
      fireEvent.keyDown(input, { key: "Enter" });
    }
    expect(onChange).not.toHaveBeenCalled();
    // Typing a new length still commits it.
    fireEvent.change(stock, { target: { value: "3/4" } });
    fireEvent.keyDown(stock, { key: "Enter" });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe("stock");
    expect(onChange.mock.calls[0][1]).toBeCloseTo(0.75 * IN, 12);
  });
});

describe("a value that changes while its field is being typed in", () => {
  afterEach(cleanup);
  const panel = (value: number) => <PluginPanel panelKey="p" fields={[{ type: "number", id: "w", label: "Width", unit: "length", value: value * IN }]} units="frac-in" onChange={() => {}} onAction={() => {}} />;
  it("keeps the selection, so the next key types over the new value", () => {
    const { rerender } = render(panel(36));
    const w = screen.getByLabelText("Width") as HTMLInputElement;
    w.focus();
    w.select();
    rerender(panel(24));
    expect([w.value, w.selectionStart, w.selectionEnd]).toEqual(["24", 0, 2]);
  });
  it("keeps what is half typed, and follows the value again once the field is left", () => {
    const { rerender } = render(panel(36));
    const w = screen.getByLabelText("Width") as HTMLInputElement;
    w.focus();
    fireEvent.change(w, { target: { value: "1" } });
    rerender(panel(24));
    expect(w.value).toBe("1");
    fireEvent.keyDown(w, { key: "Escape" });
    expect(w.value).toBe("24");
    w.blur();
    rerender(panel(30));
    expect(w.value).toBe("30");
  });
});

describe("plugin panel sections", () => {
  it("show the label, the summary while closed, and report the opposite of their state when clicked", () => {
    const onChange = vi.fn();
    const closed: PanelField[] = [{ type: "section", id: "size", label: "1 · Size", summary: "24 × 34 1/2", value: false }];
    const { rerender } = render(<PluginPanel panelKey="p" fields={closed} units="frac-in" onChange={onChange} onAction={() => {}} />);
    const head = screen.getByRole("button", { name: /1 · Size/ });
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(head.textContent).toContain("24 × 34 1/2");
    fireEvent.click(head);
    expect(onChange).toHaveBeenCalledWith("size", true);
    rerender(<PluginPanel panelKey="p" fields={[{ ...closed[0], value: true } as PanelField]} units="frac-in" onChange={onChange} onAction={() => {}} />);
    expect(screen.getByRole("button", { name: /1 · Size/ }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /1 · Size/ }));
    expect(onChange).toHaveBeenLastCalledWith("size", false);
  });
});


describe("plugin panel notes", () => {
  afterEach(cleanup);
  const render1 = (fields: PanelField[]) => render(<PluginPanel panelKey="p" fields={fields} units="frac-in" onChange={() => {}} onAction={() => {}} />);

  it("a note without `more` is one paragraph and nothing else", () => {
    const { container } = render1([{ type: "note", id: "n", text: "Plain.", tone: "info" }]);
    expect(container.querySelector(".plugin-panel")!.innerHTML).toBe('<p class="pf-note info" data-note="n">Plain.</p>');
    expect(container.querySelector("details")).toBeNull();
  });

  it("a note with `more` shows its text and a closed Why? that opens to the reasons", () => {
    const { container } = render1([{ type: "note", id: "n", text: "Short.", more: "The long reasons.", tone: "info" }]);
    const why = container.querySelector("details") as HTMLDetailsElement;
    expect(screen.getByText("Short.")).toBeTruthy();
    expect(why.open).toBe(false);
    expect(why.querySelector("summary")!.textContent).toBe("Why?");
    expect(why.textContent).toContain("The long reasons.");
    // Opening is the browser's own (a <details>): no state, no handler; its text is in the page already.
    expect(why.hasAttribute("open")).toBe(false);
    why.open = true;
    expect(why.hasAttribute("open")).toBe(true);
  });
});

describe("plugin panel buttons", () => {
  afterEach(cleanup);
  const fields: PanelField[] = [{ type: "button", id: "go", label: "Go" }];
  it("ignore the second click of a double-click", () => {
    const onAction = vi.fn();
    render(<PluginPanel panelKey="p" fields={fields} units="frac-in" onChange={() => {}} onAction={onAction} />);
    const go = screen.getByRole("button", { name: "Go" });
    fireEvent.click(go, { detail: 1 });
    fireEvent.click(go, { detail: 2 });
    expect(onAction).toHaveBeenCalledTimes(1);
    // A click on its own later (a new click count) goes through; so does the keyboard (detail 0).
    fireEvent.click(go, { detail: 1 });
    fireEvent.click(go, { detail: 0 });
    expect(onAction).toHaveBeenCalledTimes(3);
  });

  it("ignore clicks while the press before is still being handled", async () => {
    let finish = () => {};
    const onAction = vi.fn(() => new Promise<void>((r) => (finish = r)));
    render(<PluginPanel panelKey="p" fields={fields} units="frac-in" onChange={() => {}} onAction={onAction} />);
    const go = screen.getByRole("button", { name: "Go" });
    fireEvent.click(go, { detail: 1 });
    fireEvent.click(go, { detail: 1 });
    expect(onAction).toHaveBeenCalledTimes(1);
    finish();
    await Promise.resolve();
    await Promise.resolve();
    fireEvent.click(go, { detail: 1 });
    expect(onAction).toHaveBeenCalledTimes(2);
  });

  it("free a button whose press never finishes after BUSY_MS", () => {
    vi.useFakeTimers();
    try {
      const onAction = vi.fn(() => new Promise<void>(() => {}));
      render(<PluginPanel panelKey="p" fields={fields} units="frac-in" onChange={() => {}} onAction={onAction} />);
      const go = screen.getByRole("button", { name: "Go" });
      fireEvent.click(go, { detail: 1 });
      vi.advanceTimersByTime(BUSY_MS - 1);
      fireEvent.click(go, { detail: 1 });
      expect(onAction).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      fireEvent.click(go, { detail: 1 });
      expect(onAction).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a plugin panel's section head", () => {
  it("is one line when folded: label, summary (whole on hover), arrow; open, the summary is not offered", () => {
    const onChange = vi.fn();
    const fields: PanelField[] = [{ type: "section", id: "secSize", label: "1 · Size", summary: "24 × 34 1/2 × 23 1/4 in · 4 in toe kick", value: false }];
    const { container, rerender } = render(<PluginPanel panelKey="p" fields={fields} units="frac-in" onChange={onChange} onAction={() => {}} />);
    const head = container.querySelector('[data-section="secSize"] .pf-section-head')!;
    expect([...head.children].map((c) => c.className)).toEqual(["pf-section-label", "pf-section-summary", "pf-chevron"]);
    expect(head.getAttribute("title")).toBe("24 × 34 1/2 × 23 1/4 in · 4 in toe kick");
    fireEvent.click(container.querySelector('[data-section="secSize"]')!);
    expect(onChange).toHaveBeenCalledWith("secSize", true);
    rerender(<PluginPanel panelKey="p" fields={[{ ...fields[0], value: true } as PanelField]} units="frac-in" onChange={onChange} onAction={() => {}} />);
    expect(container.querySelector('[data-section="secSize"] .pf-section-head')!.getAttribute("title")).toBeNull();
    cleanup();
  });
});
