import { describe, expect, it } from "vitest";
import { SQ_FT, topCost, topFinish } from "../../plugins/room-layout/countertops.js";
import { DEFAULT_FINISHES, roomFinish } from "../finishes/finishes";

describe("the room's countertop follows Shop > Finishes", () => {
  it("reads what the app keeps for it", () => {
    const f = topFinish(roomFinish(DEFAULT_FINISHES));
    expect(f).toMatchObject({ name: "MSI Calacatta Miraggio", perSqFt: 65, texture: { mime: "image/jpeg" } });
  });
  it("is nothing (the old gray top) when there is none, or it makes no sense", () => {
    const good = roomFinish(DEFAULT_FINISHES);
    for (const bad of [null, undefined, 3, {}, { top: {} }, { top: { ...good.top, color: [1, 2, 3] } }, { top: { ...good.top, texture: { ...good.top.texture, size: [0, 1] } } }]) expect(topFinish(bad)).toBeNull();
  });
  it("costs the area at the listed price, and says nothing without one", () => {
    const f = topFinish(roomFinish(DEFAULT_FINISHES));
    expect(topCost(50 * SQ_FT, f)).toBe("About $3,250 installed: MSI Calacatta Miraggio at $65 a sq ft.");
    expect(topCost(0, f)).toBeNull();
    expect(topCost(1, topFinish(roomFinish({ ...DEFAULT_FINISHES, top: "carrara-marmi" })))).toBeNull();
    expect(topCost(1, null)).toBeNull();
  });
});
