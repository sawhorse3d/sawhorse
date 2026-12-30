// The Display section of Settings (interface size, high contrast, #205).
import { describe, expect, it, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SettingsDialog } from "./SettingsDialog";
import { CONTRAST_KEY, loadContrast, loadUiScale, UI_SCALE_KEY } from "../lib/a11y";

const noop = () => {};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.uiScale;
  delete document.documentElement.dataset.contrast;
});

describe("SettingsDialog Display settings", () => {
  it("offers three interface sizes and switches the scale on <html>", () => {
    render(<SettingsDialog url={null} status="off" onUrl={noop} onRecheck={noop} onClose={noop} />);
    expect(document.documentElement.dataset.uiScale).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "150%" }));
    expect(document.documentElement.dataset.uiScale).toBe("150");
    expect(loadUiScale()).toBe("150");
    fireEvent.click(screen.getByRole("button", { name: "100%" }));
    expect(document.documentElement.dataset.uiScale).toBeUndefined();
  });

  it("switches the palette to high contrast and back", () => {
    render(<SettingsDialog url={null} status="off" onUrl={noop} onRecheck={noop} onClose={noop} />);
    fireEvent.click(screen.getByRole("button", { name: "High" }));
    expect(document.documentElement.dataset.contrast).toBe("high");
    expect(loadContrast()).toBe("high");
    fireEvent.click(screen.getByRole("button", { name: "Normal" }));
    expect(document.documentElement.dataset.contrast).toBeUndefined();
  });

  it("starts from the saved values", () => {
    localStorage.setItem(UI_SCALE_KEY, "125");
    localStorage.setItem(CONTRAST_KEY, "high");
    render(<SettingsDialog url={null} status="off" onUrl={noop} onRecheck={noop} onClose={noop} />);
    expect(screen.getByRole("button", { name: "125%" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "High" }).getAttribute("aria-pressed")).toBe("true");
  });
});
