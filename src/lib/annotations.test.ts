import { expect, it } from "vitest";
import type { DocState } from "../kernel/types";
import { annotationView } from "./annotations";

it("marks only the selected dimension, even when both numbers read the same (#225)", () => {
  const state = {
    dimensions: [
      { id: 4, a: [0, 0, 0], b: [1, 0, 0], offset: [0, 0.1, 0], length: 1 },
      { id: 7, a: [0, 0, 0], b: [0, 1, 0], offset: [0.1, 0, 0], length: 1 },
    ],
  } as DocState;
  const plain = annotationView(state, String, []);
  const picked = annotationView(state, String, [{ kind: "dimension", dimension: 7 }]);
  expect(picked.overlay[0]).toEqual(plain.overlay[0]);
  expect(picked.labels[0]).toEqual(plain.labels[0]);
  expect(picked.overlay[1].width).toBeGreaterThan(plain.overlay[1].width!);
  expect(picked.labels[1]).toEqual({ ...plain.labels[1], className: "dim sel" });
});
