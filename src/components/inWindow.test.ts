import { describe, expect, it } from "vitest";
import { within } from "./inWindow";

// Where a menu starts so that it ends inside the window (#205). The menus themselves are
// measured in a browser: e2e/interface-size.spec.ts.
describe("within", () => {
  it("leaves a menu that fits where it was opened", () => {
    expect(within(100, 200, 1024)).toBe(100);
    expect(within(824, 200, 1024)).toBe(824);
  });

  it("moves one that would end past the edge back by as much as it is over, and by the gap", () => {
    expect(within(900, 200, 1024)).toBe(824);
    expect(within(900, 200, 1024, 4)).toBe(820);
  });

  it("starts one longer than the window at the near edge", () => {
    expect(within(300, 1200, 1024)).toBe(0);
    expect(within(300, 1200, 1024, 4)).toBe(4);
  });
});
