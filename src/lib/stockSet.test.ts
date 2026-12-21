// #58 (ADR-0014): which built-in stock set a document gets, read against the real WASM
// kernel where it is built (skipped with the rest of the kernel tests when it is not, unless
// REQUIRE_KERNEL=1).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Nesting, WasmDoc } from "../kernel/types";
import { logIsWorth } from "./autosave";
import { remakeIn, resetStockOp, stockSetOf, untouched, type DocNow, type Fresh } from "./stockSet";
import { UNIT_CHOICES } from "./units";

const pkg = path.resolve(__dirname, "../wasm/pkg");
const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
if (!built && process.env.REQUIRE_KERNEL === "1") throw new Error("REQUIRE_KERNEL=1 but src/wasm/pkg is missing: run npm run wasm");

type Doc = WasmDoc & { state_json(): string };
interface Mod {
  initSync(o: { module: Uint8Array }): void;
  document_new(): Doc;
  document_new_in(set: string): Doc;
  document_replay(ops: string): Doc;
}

async function kernel(): Promise<Mod> {
  const mod = (await import(/* @vite-ignore */ path.join(pkg, "sawhorse_wasm.js"))) as Mod;
  mod.initSync({ module: readFileSync(path.join(pkg, "sawhorse_wasm_bg.wasm")) });
  return mod;
}

const state = (d: Doc) => JSON.parse(d.state_json()) as DocNow & { log_len: number; nest_settings: Nesting["settings"] };
const fresh = (set: Fresh["set"], d: Doc): Fresh => ({ set, logHash: state(d).log_hash });

describe("#58: the stock set of the units", () => {
  it("millimetres, centimetres and metres are metric; the three inch systems are inch", () => {
    expect(UNIT_CHOICES.map((u) => [u, stockSetOf(u)])).toEqual([
      ["mm", "metric"],
      ["cm", "metric"],
      ["m", "metric"],
      ["in", "inch"],
      ["ft-in", "inch"],
      ["frac-in", "inch"],
    ]);
  });

  it("Reset in a metric unit sends set metric; in inches it sends none (the JSON every older log holds)", () => {
    for (const u of ["mm", "cm", "m"] as const) expect(JSON.stringify(resetStockOp(u))).toBe('{"op":"reset_stock_library","set":"metric"}');
    for (const u of ["in", "ft-in", "frac-in"] as const) expect(JSON.stringify(resetStockOp(u))).toBe('{"op":"reset_stock_library"}');
  });

  it("logIsWorth is false for new_sketch plus reset_stock_library, and true once there is an edit", () => {
    const made = ['{"op":"new_sketch","origin":[0.0,0.0,0.0],"normal":[0.0,0.0,1.0]}', '{"op":"reset_stock_library","set":"metric"}'];
    expect(logIsWorth(made)).toBe(false);
    expect(logIsWorth([...made, '{"op":"undo"}'])).toBe(false);
    expect(logIsWorth([made[0], '{"op":"reset_stock_library"}'])).toBe(false);
    expect(logIsWorth([...made, '{"op":"add_guide","point":[0.0,0.0,0.0],"dir":null}'])).toBe(true);
  });

  it("untouched needs an untitled document, its creation log hash, and nothing to undo or redo", () => {
    const f: Fresh = { set: "inch", logHash: "aa" };
    const s: DocNow = { log_hash: "aa", can_undo: false, can_redo: false };
    expect(untouched(f, s, true)).toBe(true);
    expect(untouched(null, s, true)).toBe(false);
    expect(untouched(f, null, true)).toBe(false);
    expect(untouched(f, s, false)).toBe(false);
    expect(untouched(f, { ...s, log_hash: "bb" }, true)).toBe(false);
    expect(untouched(f, { ...s, can_undo: true }, true)).toBe(false);
    expect(untouched(f, { ...s, can_redo: true }, true)).toBe(false);
    // A units change within one set remakes nothing.
    expect(remakeIn("cm", { set: "metric", logHash: "aa" }, s, true)).toBe(null);
    expect(remakeIn("ft-in", f, s, true)).toBe(null);
    expect(remakeIn("mm", f, s, true)).toBe("metric");
  });
});

describe.skipIf(!built)("#58: new documents through the WASM kernel", () => {
  it("a new document created in mm has kerf 0.003 and joint loss 0.003, two ops and nothing to undo", async () => {
    const mod = await kernel();
    const d = mod.document_new_in(stockSetOf("mm"));
    const s = state(d);
    expect(s.nest_settings).toEqual({ kerf: 0.003, trim: 0, algorithm: "guillotine", jointLoss: 0.003 });
    expect(s.log_len).toBe(2);
    expect([s.can_undo, s.can_redo]).toEqual([false, false]);
    expect((JSON.parse(d.nest("{}")) as Nesting).library.stocks).toHaveLength(26);
    // In inches: the plain new document, byte for byte.
    const inch = mod.document_new_in(stockSetOf("frac-in"));
    expect(inch.op_log_json()).toBe(mod.document_new().op_log_json());
    expect(state(inch).nest_settings.kerf).toBe(0.0254 / 8);
    expect(() => mod.document_new_in("imperial")).toThrow();
  });

  it("a units change on an untouched document remakes it in the new set, with nothing to undo and nothing unsaved", async () => {
    const mod = await kernel();
    const d = mod.document_new();
    const f = fresh("inch", d);
    const set = remakeIn("mm", f, state(d), true);
    expect(set).toBe("metric");
    const remade = mod.document_new_in(set!);
    const s = state(remade);
    expect([s.can_undo, s.can_redo]).toEqual([false, false]);
    expect(s.nest_settings.kerf).toBe(0.003);
    // The app takes the remade document as saved: its own log hash is the clean one, and it is
    // untouched in its turn, so going back to inches remakes it again.
    const g = fresh("metric", remade);
    expect(untouched(g, s, true)).toBe(true);
    expect(remakeIn("in", g, s, true)).toBe("inch");
    // Undo has nothing to take back.
    expect(() => remade.undo()).toThrow();
  });

  it("a units change after one edit changes nothing, nor after that edit is undone", async () => {
    const mod = await kernel();
    const d = mod.document_new();
    const f = fresh("inch", d);
    d.apply_op(JSON.stringify({ op: "add_guide", point: [0, 0, 0], dir: null }));
    expect(remakeIn("mm", f, state(d), true)).toBe(null);
    d.undo();
    // Back to the ground sketch alone, but with the edit to redo and the undo in the log.
    expect(state(d).can_redo).toBe(true);
    expect(remakeIn("mm", f, state(d), true)).toBe(null);
    // A file (named) changes nothing either.
    const n = mod.document_new();
    expect(remakeIn("mm", fresh("inch", n), state(n), false)).toBe(null);
  });

  it("a document rebuilt from its log is still untouched, and follows the units (#199)", async () => {
    const mod = await kernel();
    for (const [set, units, other] of [
      ["inch", "mm", "metric"],
      ["metric", "in", "inch"],
    ] as const) {
      const d = mod.document_new_in(set);
      const f = fresh(set, d);
      const s = state(mod.document_replay(d.op_log_json()));
      expect([s.can_undo, s.can_redo, s.log_hash]).toEqual([false, false, f.logHash]);
      expect(untouched(f, s, true)).toBe(true);
      expect(remakeIn(units, f, s, true)).toBe(other);
      // With an edit in it, or with that edit undone, a rebuilt document is not.
      d.apply_op(JSON.stringify({ op: "add_guide", point: [0, 0, 0], dir: null }));
      const edited = state(mod.document_replay(d.op_log_json()));
      expect([edited.can_undo, edited.can_redo]).toEqual([true, false]);
      expect(remakeIn(units, f, edited, true)).toBe(null);
      d.undo();
      const undone = state(mod.document_replay(d.op_log_json()));
      expect([undone.can_undo, undone.can_redo]).toEqual([false, true]);
      expect(remakeIn(units, f, undone, true)).toBe(null);
    }
  });

  it("Reset with the metric set stores the metric library; Undo puts back the one before", async () => {
    const mod = await kernel();
    const d = mod.document_new();
    d.apply_op(JSON.stringify(resetStockOp("mm")));
    expect(state(d).nest_settings.kerf).toBe(0.003);
    d.undo();
    expect(state(d).nest_settings.kerf).toBe(0.0254 / 8);
    expect("jointLoss" in state(d).nest_settings).toBe(false);
  });
});
