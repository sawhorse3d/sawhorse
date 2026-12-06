import { render, screen, waitFor } from "@testing-library/react";
import { lazy } from "react";
import { describe, expect, it, vi } from "vitest";
import { Deferred } from "./Deferred";

describe("Deferred", () => {
  it("draws the dialog once its script has loaded", async () => {
    const Dialog = lazy(() => Promise.resolve({ default: () => <p>the dialog</p> }));
    render(
      <Deferred what="Settings" fail={() => {}}>
        <Dialog />
      </Deferred>,
    );
    expect(await screen.findByText("the dialog")).toBeTruthy();
  });

  it("a script that cannot be fetched closes the dialog with one line, and draws nothing", async () => {
    const fail = vi.fn();
    const Dialog = lazy(() => Promise.reject(new Error("offline")));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(
      <Deferred what="Settings" fail={fail}>
        <Dialog />
      </Deferred>,
    );
    await waitFor(() => expect(fail).toHaveBeenCalledTimes(1));
    expect(fail).toHaveBeenCalledWith("Settings could not be loaded (offline). Reload the page and try again.");
    expect(container.innerHTML).toBe("");
    err.mockRestore();
  });
});
