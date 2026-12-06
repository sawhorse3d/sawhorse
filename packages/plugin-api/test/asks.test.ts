import { describe, expect, it } from "vitest";
import { askKey, describeAsk, describeRequest, pluginsItems } from "../src/asks.ts";

const ask = { plugin: "com.sawhorse3d.cabinet-generator", request: "make-on-run" };

describe("how an ask and a request read", () => {
  it("names an ask by its two ids and says it in the dialog's words", () => {
    expect(askKey(ask)).toBe("com.sawhorse3d.cabinet-generator:make-on-run");
    expect(describeAsk(ask)).toBe("Ask com.sawhorse3d.cabinet-generator: make-on-run");
    expect(describeRequest({ id: "make-on-run", title: "Make cabinets on a run" })).toBe("Answer: Make cabinets on a run");
  });

  it("lists each ask, then each request, and nothing for a plugin with neither", () => {
    expect(pluginsItems({ asks: [ask, { plugin: "org.example.x", request: "y" }], contributes: { requests: [{ id: "a", title: "A" }] } })).toEqual(["Ask com.sawhorse3d.cabinet-generator: make-on-run", "Ask org.example.x: y", "Answer: A"]);
    expect(pluginsItems({ asks: [], contributes: { requests: [] } })).toEqual([]);
  });

  it("gives two different asks two different keys", () => {
    // An id holds no colon, so "a.b:c" cannot be both ("a.b", "c") and ("a", "b:c").
    expect(new Set([askKey({ plugin: "a.b", request: "c" }), askKey({ plugin: "a.b", request: "d" }), askKey({ plugin: "a.c", request: "c" })]).size).toBe(3);
  });
});
