import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { scopeNote } from "../cutlist/format";
import { firstSentence, FoldedNote } from "./FoldedNote";

afterEach(() => cleanup());

describe("firstSentence", () => {
  it("splits on the first sentence end, not inside a number or a fraction", () => {
    expect(firstSentence("Finished sizes, rounded to the nearest 1/16 in. Grain runs along L. Next.")).toEqual(["Finished sizes, rounded to the nearest 1/16 in.", "Grain runs along L. Next."]);
    expect(firstSentence("Rounded to 0.5 mm. Then more.")).toEqual(["Rounded to 0.5 mm.", "Then more."]);
    expect(firstSentence("One sentence only.")).toEqual(["One sentence only.", ""]);
  });

  it("gives back the cut list's two notes whole when put together again", () => {
    for (const banded of [false, true]) {
      for (const r of ["sixteenth", "thirty_second", "half_mm"] as const) {
        const text = scopeNote(r, banded);
        const [a, b] = firstSentence(text);
        expect(b).not.toBe("");
        expect(`${a} ${b}`).toBe(text);
        expect(a).toMatch(/^(Finished sizes|Sizes as drawn), rounded to the nearest (1\/16 in|1\/32 in|0\.5 mm)\.$/);
      }
    }
  });
});

describe("FoldedNote", () => {
  it("shows the first sentence and the closing line, the rest under Why?", () => {
    render(<FoldedNote testid="n" text="First one. Second one. Third one." after="Sizes in inches." />);
    const shown = screen.getByTestId("n").querySelector(":scope > p")!;
    expect(shown.textContent).toBe("First one. Sizes in inches.");
    const fold = screen.getByTestId("n").querySelector("details")!;
    expect(fold.querySelector("summary")?.textContent).toBe("Why?");
    expect(fold.open).toBe(false);
    expect(fold.querySelector("p")?.textContent).toBe("Second one. Third one.");
  });

  it("has no fold for a one-sentence note", () => {
    render(<FoldedNote testid="n" text="Only this." />);
    expect(screen.getByTestId("n").querySelector("details")).toBeNull();
  });
});
