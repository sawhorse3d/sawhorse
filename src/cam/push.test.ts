// Your push on a bit's feed, from test cuts: how far it may go, what holds it back, and how it is
// kept. The cap is the bit's own maker's figure when its chart is carried, else the highest bit
// maker's (for a 1/8 in bit, the printed figure a light machine halves); the machine's feed limit
// holds it too; and with nothing to push against it does not move.
import { describe, expect, it } from "vitest";
import { COMPACT_ROUTER, SHAPEOKO_5_PRO_4X4 } from "./data";
import { computeFeeds, PUSH_MIN, timeSaved, type MachineView, type Spindle } from "./feeds";
import { feedsFor } from "./shop";
import { defaultShop, pushOf, readShop, withPush } from "./store";
import { seedTools, type Tool } from "./tools";

const IN = 0.0254;
const shapeoko: MachineView = { id: SHAPEOKO_5_PRO_4X4.id, name: "Shapeoko", feedWarn: { ipm: 200, sourced: SHAPEOKO_5_PRO_4X4.feedWarn }, maxShank: null };
const table: Spindle = { router: COMPACT_ROUTER, table: COMPACT_ROUTER.tables[0], rpm: null };
const [compression, downcut, endmill] = seedTools();
const at = (t: Tool, push: number | null, o: { spindle?: Spindle; machine?: MachineView; feedIpm?: number } = {}) => computeFeeds(t, "baltic-birch", "profile", o.machine ?? shapeoko, o.spindle ?? table, { push, thickness: 0.75 * IN, firstPass: 0.3 * IN, feedIpm: o.feedIpm });
const ids = (r: { warnings: { id: string }[] }) => r.warnings.map((w) => w.id);

describe("a push", () => {
  it("raises the feed by itself and keeps the dial: 125% is 25% faster, 20% less time", () => {
    const base = at(downcut, 1);
    const fast = at(downcut, 1.25);
    expect(fast.push).toMatchObject({ asked: 1.25, used: 1.25, limit: null });
    expect(fast.dial?.dial).toBe(base.dial?.dial);
    expect(fast.feedIpm! / base.feedIpm!).toBeCloseTo(1.25, 9);
    expect(fast.chipload! / base.chipload!).toBeCloseTo(1.25, 9);
    expect(timeSaved(1.25)).toBeCloseTo(0.2, 9);
    expect(fast.feedFrom.map((f) => f.what)).toContain("× 125%, your push");
  });

  it("never past the bit makers' figure: held there, and the chipload-high warning never shows", () => {
    const r = at(downcut, 3);
    expect(r.push!.cap).not.toBeNull();
    expect(r.push!.used).toBeLessThan(3);
    expect(["maker", "machine"]).toContain(r.push!.limit);
    expect(ids(r)).not.toContain("chipload-high");
    // At the cap exactly (when the maker's figure holds it, not the machine).
    const spindle: Spindle = { router: null, table: null, rpm: 8000 };
    const slow = at(downcut, 3, { spindle });
    expect(slow.push!.limit).toBe("maker");
    expect(slow.push!.used).toBeCloseTo(slow.push!.cap!, 9);
    expect(ids(slow)).not.toContain("chipload-high");
  });

  it("never past the machine's feed limit: a fast spindle's push stops at 200 IPM", () => {
    const spindle: Spindle = { router: null, table: null, rpm: 24000 };
    const r = at({ ...compression, maker: null }, 2, { spindle });
    expect(r.push!.limit).toBe("machine");
    expect(r.feedIpm!).toBeLessThanOrEqual(200 + 1e-9);
    expect(r.push!.capWhy).toMatch(/200 IPM/);
    // Never under the start for it.
    expect(r.push!.used).toBeGreaterThanOrEqual(1);
    expect(ids(r)).not.toContain("feed");
  });

  it("a 1/8 in bit's cap is the maker's printed figure, which a light machine starts at half of", () => {
    const r = at(endmill, 3);
    expect(r.push!.capWhy).toMatch(/printed figure for this 1\/8 in bit/);
    expect(r.push!.cap!).toBeGreaterThan(1);
  });

  it("does not move with nothing to push against: no bit maker's figure", () => {
    const odd = { ...downcut, id: "odd", diameter: 0.3 * IN, from: {} };
    const r = at(odd, 1.5);
    expect(r.push).toMatchObject({ used: 1, limit: "none" });
  });

  it("can slow down to half, not further, and a typed feed to check ignores it", () => {
    expect(at(downcut, 0.2).push!.used).toBe(PUSH_MIN);
    expect(at(downcut, 0.8).push!.used).toBeCloseTo(0.8, 9);
    expect(at(downcut, 1.5, { feedIpm: 100 }).push).toBeNull();
  });

  it("a bit whose own maker's chart is carried is held to it: the Amana 46170 in Baltic birch starts at Amana's figure, so it does not push", () => {
    const r = at(compression, 1.5);
    expect(r.push).toMatchObject({ used: 1, cap: 1, limit: "maker" });
    expect(r.push!.capWhy).toMatch(/^Amana Tool's own figure/);
    // The same bit with no maker named: the highest maker's figure.
    expect(at({ ...compression, maker: null }, 1.5).push!.used).toBeGreaterThan(1);
  });

  it("pushes the compression bit's first pass too", () => {
    const base = at({ ...compression, maker: null }, 1);
    const fast = at({ ...compression, maker: null }, 1.2);
    expect(fast.firstPass!.feedIpm! / base.firstPass!.feedIpm!).toBeCloseTo(fast.push!.used, 9);
  });
});

describe("the push is kept per bit and material, on this device", () => {
  it("withPush and pushOf round-trip, 1 clears it, and the shop reads it back", () => {
    let s = withPush(defaultShop(), "seed-downcut", "baltic-birch", 1.3);
    s = withPush(s, "seed-downcut", "mdf", 1.1);
    expect(pushOf(s, "seed-downcut", "baltic-birch")).toBe(1.3);
    expect(pushOf(s, "seed-downcut", "laminate-bb")).toBe(1);
    expect(readShop(JSON.parse(JSON.stringify(s))).push).toEqual({ "seed-downcut": { "baltic-birch": 1.3, mdf: 1.1 } });
    s = withPush(withPush(s, "seed-downcut", "mdf", 1), "seed-downcut", "baltic-birch", 1);
    expect(s.push).toEqual({});
  });

  it("drops what does not make sense: an unknown bit or material, out of range", () => {
    const raw = { ...defaultShop(), push: { "seed-downcut": { "baltic-birch": 9, mdf: 1.2, wood: 1.1 }, gone: { mdf: 1.2 } } };
    expect(readShop(JSON.parse(JSON.stringify(raw))).push).toEqual({ "seed-downcut": { mdf: 1.2 } });
  });

  it("feedsFor reads the shop's push for that bit and material", () => {
    const s = withPush(defaultShop(), "seed-downcut", "baltic-birch", 1.2);
    const tool = s.tools.find((t) => t.id === "seed-downcut")!;
    expect(feedsFor(tool, "baltic-birch", "pocket", {}, s).push!.asked).toBe(1.2);
    expect(feedsFor(tool, "mdf", "pocket", {}, s).push!.asked).toBe(1);
  });
});
