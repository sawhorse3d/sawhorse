import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PanelField } from "../plugins/panel";
import CabinetEditor from "./CabinetEditor";

afterEach(cleanup);

function editor(fields: PanelField[]) {
  const onChange = vi.fn();
  const onAction = vi.fn();
  const props = { panelKey: "p", units: "frac-in" as const, onChange, onAction };
  const out = render(<CabinetEditor {...props} fields={fields} />);
  return { ...out, onChange, onAction, update: (next: PanelField[]) => out.rerender(<CabinetEditor {...props} fields={next} />) };
}

it("uses the generator's current sections, values, and validation without inventing fields", () => {
  const size: PanelField = { type: "section", id: "secSize", label: "1 · Size", value: false, summary: "24 × 30" };
  const build: PanelField = { type: "button", id: "generate", label: "Generate cabinet", disabled: true };
  const warning: PanelField = { type: "note", id: "status", text: "Check the width.", tone: "warning" };
  const { onAction, onChange, update } = editor([size, build, warning]);
  expect(screen.queryByText("Hardware")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Size 24/ }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith("secSize", true);
  expect(screen.getByText("Check the width.").closest(".cabinet-footer")).toBeTruthy();
  fireEvent.click(screen.getByText("Generate cabinet"));
  expect(onAction).not.toHaveBeenCalled();
  update([{ ...size, value: true }, { type: "number", id: "width", label: "Width", unit: "length", value: 0.6096 }, { ...build, disabled: false }]);
  expect((screen.getByLabelText("Width") as HTMLInputElement).value).toBe("24");
  fireEvent.click(screen.getByText("Generate cabinet"));
  expect(onAction).toHaveBeenCalledExactlyOnceWith("generate");
  fireEvent.click(screen.getByText("Overview"));
  expect(onChange).toHaveBeenLastCalledWith("secSize", false);
});

it("keeps an edit separate from duplicating the selected cabinet", () => {
  const { onAction } = editor([
    { type: "button", id: "newCabinet", label: "New cabinet" },
    { type: "text", id: "name", label: "Name", value: "Base 1" },
    { type: "button", id: "generate", label: "Add another like this" },
  ]);
  expect(screen.getByText("Editing · Base 1")).toBeTruthy();
  fireEvent.click(screen.getByText("New cabinet"));
  expect(onAction).toHaveBeenCalledExactlyOnceWith("newCabinet");
});
