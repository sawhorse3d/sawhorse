import { fireEvent, screen } from "@testing-library/react";
import { expect, vi } from "vitest";

/** Stand in for App's bubble-phase key handler while a selected row or tab opens its menu (#213). */
export function checkMenuEscape(target: HTMLElement, name: string) {
  const onKey = vi.fn();
  window.addEventListener("keydown", onKey);
  try {
    fireEvent.contextMenu(target);
    expect(screen.getByRole("menu", { name })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onKey).not.toHaveBeenCalled();
    expect(target.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onKey).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener("keydown", onKey);
  }
}
