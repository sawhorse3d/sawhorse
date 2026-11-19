import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NestProblemDialog } from "./NestProblemDialog";

describe("nest problem dialog", () => {
  const problems = [
    { kind: "unplaced" as const, tag: "9", name: "Pantry side", text: "larger than every sheet" },
    { kind: "material" as const, tag: "1", name: "Door", text: 'Door plywood is set to 1/2" 4x4, but it went on 4 x 8 sheet, 3/4' },
  ];
  it("names every part and saves only when asked", () => {
    const onSave = vi.fn();
    const onStock = vi.fn();
    const onClose = vi.fn();
    render(<NestProblemDialog req={{ what: "the CNC files", problems, onSave, onStock }} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "The nesting has problems" }).textContent).toContain("2 parts will not be cut as drawn");
    expect(screen.getByText(/Pantry side/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save the CNC files anyway" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Open Stock..." }));
    expect(onStock).toHaveBeenCalledTimes(1);
  });
});

describe("nest problem dialog with a fix", () => {
  it("shows a tool warning before saving and does not offer unrelated stock settings", () => {
    const onSave = vi.fn();
    const view = render(<NestProblemDialog req={{ what: "the DXF", problems: [{ kind: "toolfit", tag: "1", name: "Side", text: "POCKET_7.94MM: check cutter size in CAM" }], onSave, onStock: () => {} }} onClose={() => {}} />);
    expect(view.container.textContent).toContain("Check your bits");
    expect(within(view.container).queryByRole("button", { name: "Open Stock..." })).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(within(view.container).getByRole("button", { name: "Save the DXF anyway" }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });
  it("spacing is blocking: Re-nest for my bit first, then Cancel, and never Save anyway", () => {
    const run = vi.fn();
    const onSave = vi.fn();
    const { container } = render(
      <NestProblemDialog
        req={{ what: "the CNC files", problems: [{ kind: "spacing", tag: "", name: "Every sheet", text: "parts are 1/8 in apart; your 1/4 in bit needs 5/16 in." }], onSave, onStock: () => {}, fixes: [{ label: "Re-nest for my bit", run }] }}
        onClose={() => {}}
      />,
    );
    const mine = within(container);
    expect(mine.queryByRole("button", { name: "Open Stock..." })).toBeNull();
    expect([...container.querySelectorAll("button")].map((x) => x.textContent)).toEqual(["Re-nest for my bit", "Cancel"]);
    expect(mine.queryByRole("button", { name: /anyway/ })).toBeNull();
    fireEvent.click(mine.getByRole("button", { name: "Re-nest for my bit" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("no profile bit is blocking: CNC setup and Cancel", () => {
    const onCnc = vi.fn();
    const { container } = render(
      <NestProblemDialog req={{ what: "the CNC files", problems: [{ kind: "nobit", tag: "", name: "Profile bit", text: "choose the bit that cuts the outlines." }], onSave: () => {}, onStock: () => {}, onCnc }} onClose={() => {}} />,
    );
    expect(container.querySelector("header")?.textContent).toBe("No profile bit chosen");
    expect([...container.querySelectorAll("button")].map((x) => x.textContent)).toEqual(["CNC setup…", "Cancel"]);
    fireEvent.click(within(container).getByRole("button", { name: "CNC setup…" }));
    expect(onCnc).toHaveBeenCalledTimes(1);
  });

  it("a thickness that is not the drawing's is blocking: its fixes, Stock and Cancel, never Save anyway", () => {
    const { container } = render(
      <NestProblemDialog
        req={{ what: "the DXF", problems: [{ kind: "thickness", tag: "", name: "3/4 in parts", text: "x" }], onSave: () => {}, onStock: () => {}, fixes: [{ label: "My sheets are as drawn", run: () => {} }] }}
        onClose={() => {}}
      />,
    );
    expect([...container.querySelectorAll("button")].map((x) => x.textContent)).toEqual(["My sheets are as drawn", "Open Stock...", "Cancel"]);
  });

  it("a file that failed its check, with a spacing line, is blocking and offers the re-nest", () => {
    const { container } = render(
      <NestProblemDialog
        req={{ what: "the CNC files", problems: [{ kind: "sheetcheck", tag: "", name: "Sheet 1 of 2", text: "an outline is not closed." }, { kind: "spacing", tag: "", name: "Sheet 2 of 2", text: "parts are too close for the bit." }], onSave: () => {}, onStock: () => {}, fixes: [{ label: "Re-nest for my bit", run: () => {} }] }}
        onClose={() => {}}
      />,
    );
    expect([...container.querySelectorAll("button")].map((x) => x.textContent)).toEqual(["Re-nest for my bit", "Cancel"]);
  });

  it("the caliper question: Yes, cut and Edit stock, no Save anyway", () => {
    const yes = vi.fn();
    const onStock = vi.fn();
    const { container } = render(
      <NestProblemDialog req={{ what: "the CNC files", problems: [{ kind: "measure", tag: "", name: "Cut from", text: "3/4 sheet = 0.719 in" }], onSave: () => {}, onStock, fixes: [{ label: "Yes, cut", run: yes }] }} onClose={() => {}} />,
    );
    expect(container.querySelector("header")?.textContent).toBe("Measured with calipers?");
    expect([...container.querySelectorAll("button")].map((x) => x.textContent)).toEqual(["Yes, cut", "Edit stock…", "Cancel"]);
    fireEvent.click(within(container).getByRole("button", { name: "Edit stock…" }));
    expect(onStock).toHaveBeenCalledTimes(1);
  });
});

describe("nest problem dialog, short", () => {
  it("one line per problem, the parts on a quieter line, every fix first", () => {
    const a = vi.fn();
    const b = vi.fn();
    const { container } = render(
      <NestProblemDialog
        req={{
          what: "the CNC files",
          problems: [{ kind: "thickness", tag: "", name: "3/4 in parts", text: "4 x 4 sheet, 3/4 is 23/32 in, 1/32 in thinner. Joints will be loose.", detail: "Door, Left side" }],
          onSave: () => {},
          onStock: () => {},
          fixes: [{ label: "Use Amana 46170", run: a }, { label: "My sheets are as drawn", run: b }],
        }}
        onClose={() => {}}
      />,
    );
    expect(container.querySelector("header")?.textContent).toBe("Sheet thickness doesn't match the drawing");
    expect(container.querySelector(".nest-problems .detail")?.textContent).toBe("Door, Left side");
    const buttons = [...container.querySelectorAll("button")].map((x) => x.textContent);
    expect(buttons.slice(0, 2)).toEqual(["Use Amana 46170", "My sheets are as drawn"]);
    fireEvent.click(within(container).getByRole("button", { name: "My sheets are as drawn" }));
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
  });
});

describe("nest problem dialog for cuts that would be wrong", () => {
  it("names them, offers Stock only for a thickness, and saves only when asked", () => {
    const onSave = vi.fn();
    const cuts = [{ kind: "cuts" as const, tag: "2", name: "Left side", text: "some of its cuts could not be placed on the part and would be left out of the file" }];
    const first = render(<NestProblemDialog req={{ what: "the CNC files", problems: cuts, onSave, onStock: () => {} }} onClose={() => {}} />);
    const mine = within(first.container);
    expect(first.container.textContent).toContain("Some parts will not be cut as drawn");
    expect(first.container.textContent).toContain("Left side");
    expect(mine.queryByRole("button", { name: "Open Stock..." })).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(mine.getByRole("button", { name: "Save the CNC files anyway" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    first.unmount();
    const thick = [{ kind: "thickness" as const, tag: "", name: "Door", text: "drawn 3/4 in thick but nested on 4 x 4 sheet, 3/4 (23/32 in)" }];
    const second = render(<NestProblemDialog req={{ what: "the CNC files", problems: thick, onSave, onStock: () => {} }} onClose={() => {}} />);
    expect(within(second.container).getByRole("button", { name: "Open Stock..." })).toBeTruthy();
    expect(within(second.container).queryByRole("button", { name: /anyway/ })).toBeNull();
  });

  it("counts parts only when every problem is one part: a sheet of another size, or a thickness beside a part on no stock, is 'Some parts'", () => {
    const sheet = [{ kind: "footprint" as const, tag: "1a, 1b, 2", name: "4 x 8 sheet, 3/4", text: "a sheet 48 x 96 in, not the 48 x 48 in the router is set to" }];
    const first = render(<NestProblemDialog req={{ what: "the CNC files", problems: sheet, onSave: () => {}, onStock: () => {} }} onClose={() => {}} />);
    // One line, three parts on it: never "1 part".
    expect(first.container.querySelector("header")?.textContent).toBe("Some parts will not be cut as drawn");
    expect(within(first.container).getByRole("button", { name: "Open Stock..." })).toBeTruthy();
    first.unmount();
    const mixed = [
      { kind: "unplaced" as const, tag: "3", name: "Top", text: "too large" },
      { kind: "thickness" as const, tag: "", name: "Door, Left side", text: "drawn 3/4 in thick" },
    ];
    const second = render(<NestProblemDialog req={{ what: "the DXF", problems: mixed, onSave: () => {}, onStock: () => {} }} onClose={() => {}} />);
    expect(second.container.querySelector("header")?.textContent).toBe("Some parts will not be cut as drawn");
    second.unmount();
    const parts = [
      { kind: "unplaced" as const, tag: "3", name: "Top", text: "too large" },
      { kind: "material" as const, tag: "4", name: "Back", text: "went on another sheet" },
    ];
    const third = render(<NestProblemDialog req={{ what: "the DXF", problems: parts, onSave: () => {}, onStock: () => {} }} onClose={() => {}} />);
    expect(third.container.querySelector("header")?.textContent).toBe("2 parts will not be cut as drawn");
  });
});

describe("a missing sheet margin", () => {
  it("is titled for the margin, not the spacing", () => {
    const { container } = render(
      <NestProblemDialog req={{ what: "the CNC files", problems: [{ kind: "spacing", tag: "", name: "Every sheet", text: "Finish on the saw needs a sheet margin." }], onSave: () => {}, onStock: () => {}, fixes: [{ label: "Re-nest for my bit", run: () => {} }] }} onClose={() => {}} />,
    );
    expect(container.textContent).toContain("No sheet margin");
    expect(container.textContent).not.toContain("Parts too close");
  });
});
