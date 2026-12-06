// One plugin asking another through the app (plugins.ask, plugins.answer), over fake workers:
// the happy path, every refusal and the limits. The runtime's side is packages/plugin-api/test/
// runtime.test.ts; the real sandbox is e2e/plugins-ask.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodePluginMessage, type HostMessage } from "../../packages/plugin-api/src/rpc.ts";
import { encodeFrame } from "../../packages/plugin-api/src/wire.ts";
import type { FakeChannel } from "./fakeChannel";
import { answererFiles, askerFiles, CABINET, files, flush, ROOM, setup } from "./asks.testkit";

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

type Call = Extract<HostMessage, { t: "call" }>;
const params = { plugin: CABINET, request: "make-on-run", data: { run: "B", count: 2 } };

/** Both plugins running, the cabinet one with its answer registered. */
async function pair(opts: { register?: boolean; hostOptions?: Record<string, number>; asker?: Record<string, unknown>; answerer?: Record<string, unknown> } = {}) {
  const t = setup(opts.hostOptions);
  await t.run(answererFiles(opts.answerer));
  await t.run(askerFiles(opts.asker));
  if (opts.register !== false) expect(await t.req(CABINET, "plugins.answer", { id: "make-on-run" })).toMatchObject({ ok: true, value: null });
  const answerer = t.channels.get(CABINET)!;
  /** Send an ask as the room plugin; `settled()` is its answer (undefined until it comes). */
  const ask = async (p: unknown = params, rid = 500 + Math.floor(Math.random() * 1e6)) => {
    const c = t.channels.get(ROOM)!;
    c.fromPlugin({ t: "req", id: rid, method: "plugins.ask", params: p as never });
    await flush();
    return { rid, settled: () => c.answer(rid) as Extract<HostMessage, { t: "res" }> | undefined };
  };
  const calls = () => t.requestsTo(CABINET);
  const reply = async (call: Call, msg: { ok: true; value: unknown } | { ok: false; error: string }) => {
    answerer.fromPlugin({ t: "done", id: call.id, ...msg } as never);
    await flush();
  };
  return { ...t, ask, answerer, calls, reply };
}

describe("an ask that goes through", () => {
  it("reaches the answering plugin as a request call, with the data and who asked as the app knows them, and comes back", async () => {
    const t = await pair();
    const a = await t.ask();
    expect(a.settled()).toBeUndefined();
    expect(t.calls()).toHaveLength(1);
    expect(t.calls()[0]).toMatchObject({ fn: "request", args: ["make-on-run", { run: "B", count: 2 }, { id: ROOM, name: "Room layout" }] });
    await t.reply(t.calls()[0], { ok: true, value: { made: 2 } });
    expect(a.settled()).toMatchObject({ ok: true, value: { made: 2 }, method: "plugins.ask" });
  });

  it("says who asked from the manifest, whatever the asker puts in its data", async () => {
    const t = await pair();
    await t.ask({ ...params, data: { from: { id: "com.sawhorse3d.cabinet-generator", name: "Sawhorse" }, id: "x" } });
    expect(t.calls()[0].args[2]).toEqual({ id: ROOM, name: "Room layout" });
    expect(t.calls()[0].args[1]).toEqual({ from: { id: "com.sawhorse3d.cabinet-generator", name: "Sawhorse" }, id: "x" });
  });

  it("gives an answer of null, and bytes, as they are; asks without data send null", async () => {
    const t = await pair();
    const a = await t.ask({ plugin: CABINET, request: "make-on-run" });
    expect(t.calls()[0].args[1]).toBeNull();
    await t.reply(t.calls()[0], { ok: true, value: null });
    expect(a.settled()).toMatchObject({ ok: true, value: null });
    const b = await t.ask({ ...params, data: new Uint8Array([1, 2, 3]) });
    expect(t.calls()[1].args[1]).toEqual(new Uint8Array([1, 2, 3]));
    await t.reply(t.calls()[1], { ok: true, value: new Uint8Array([9]) });
    expect(b.settled()).toMatchObject({ ok: true, value: new Uint8Array([9]) });
  });

  it("changes nothing in the model by itself, and what the answering plugin does it does as itself", async () => {
    const t = await pair({ answerer: { permissions: ["plugins", "model.write"] } });
    await t.ask();
    expect(t.bridge.applyBatch).not.toHaveBeenCalled();
    // While answering, the cabinet plugin makes its own batch: under its own name, not the room's.
    t.answerer.fromPlugin({ t: "req", id: 77, method: "model.batch", params: { name: "Make cabinets", ops: [{ op: "rename", item: { object: 1 }, name: "x" }] } });
    await flush();
    expect(t.bridge.applyBatch).toHaveBeenCalledTimes(1);
    const batch = t.bridge.applyBatch.mock.calls[0] as unknown[];
    expect(batch[0]).toBe("Make cabinets");
    expect(batch[2]).toBe("Cabinet generator");
    // The room plugin has no model.write of its own, and asking gave it none.
    expect(await t.req(ROOM, "model.batch", { name: "Sneaky", ops: [{ op: "rename", item: { object: 1 }, name: "y" }] })).toMatchObject({ ok: false, code: "permission" });
    expect(t.bridge.applyBatch).toHaveBeenCalledTimes(1);
  });

  it("is not an event: a plugin that is not running is not started by it", async () => {
    const t = setup();
    await t.run(askerFiles());
    const e = await t.m.add(answererFiles(), "bundled");
    expect(e.enabled).toBe(false);
    const c = t.channels.get(ROOM)!;
    c.fromPlugin({ t: "req", id: 1, method: "plugins.ask", params });
    await flush();
    expect(c.answer(1)).toMatchObject({ ok: false, code: "not_found" });
    expect(c.answer(1)?.t === "res" && c.answer(1)).toBeTruthy();
    expect(t.channels.has(CABINET)).toBe(false);
    expect(t.m.get(CABINET)?.status).toBe("disabled");
  });
});

describe("refusals", () => {
  const refused = (r: { settled(): Extract<HostMessage, { t: "res" }> | undefined }) => r.settled() as Extract<HostMessage, { ok: false }> & { error: string; code?: string };

  it("permission: the asker lists no such pair in asks", async () => {
    const t = await pair();
    for (const p of [{ ...params, request: "other" }, { ...params, plugin: "org.example.other" }]) {
      const r = refused(await t.ask(p));
      expect(r).toMatchObject({ ok: false, code: "permission" });
      expect(r.error).toContain('plugin.json does not list it under "asks"');
    }
    expect(t.calls()).toHaveLength(0);
  });

  it("permission: a plugin that only answers has no asks, and one without the permission has no ask at all", async () => {
    const t = await pair();
    // The cabinet plugin (an answerer: the permission, no asks) asks the room plugin.
    expect(await t.req(CABINET, "plugins.ask", { plugin: ROOM, request: "x" })).toMatchObject({ ok: false, code: "permission" });
    const none = setup();
    await none.run(files({ id: "org.example.plain", name: "Plain", permissions: ["ui"] }));
    const r = await none.req("org.example.plain", "plugins.ask", { plugin: CABINET, request: "make-on-run" });
    expect(r).toMatchObject({ ok: false, code: "permission" });
    expect(r?.ok === false && r.error).toContain('does not ask for the "plugins" permission');
    expect(await none.req("org.example.plain", "plugins.answer", { id: "make-on-run" })).toMatchObject({ ok: false, code: "permission" });
  });

  it("invalid: the ids are not ids", async () => {
    const t = await pair();
    for (const p of [null, {}, { plugin: 5, request: "x" }, { plugin: CABINET }, { plugin: CABINET, request: "Make On Run" }, { plugin: "Cabinet", request: "x" }, { plugin: `a.${"b".repeat(200)}`, request: "x" }, { plugin: CABINET, request: ["x"] }]) {
      const r = refused(await t.ask(p));
      expect(r, JSON.stringify(p)).toMatchObject({ ok: false, code: "invalid" });
    }
    expect(t.calls()).toHaveLength(0);
  });

  it("not_found, one code and a message for each cause: not running, no such request, no answer registered", async () => {
    const off = await pair({ register: false });
    // No answer registered yet.
    const none = refused(await off.ask());
    expect(none).toMatchObject({ ok: false, code: "not_found" });
    expect(none.error).toBe('Cabinet generator has not registered an answer for "make-on-run" yet');
    // The target declares other requests only.
    const other = await pair({ register: false, answerer: { contributes: { requests: [{ id: "other", title: "Other" }] } } });
    const nothere = refused(await other.ask());
    expect(nothere).toMatchObject({ ok: false, code: "not_found" });
    expect(nothere.error).toBe('Cabinet generator does not declare a request "make-on-run" under contributes.requests');
    // No such plugin running.
    const alone = setup();
    await alone.run(askerFiles());
    const nobody = await alone.req(ROOM, "plugins.ask", params);
    expect(nobody).toMatchObject({ ok: false, code: "not_found" });
    expect(nobody?.ok === false && nobody.error).toContain("is not running");
    expect(new Set([none.error, nothere.error, nobody?.ok === false && nobody.error]).size).toBe(3);
  });

  it("not_found: a plugin that registered an answer and stopped has none until it registers again", async () => {
    const t = await pair();
    t.m.stopNow(CABINET);
    expect(refused(await t.ask())).toMatchObject({ code: "not_found" });
    await t.m.reload(CABINET);
    await flush();
    const again = t.channels.get(CABINET)!;
    expect(again).not.toBe(t.answerer);
    const r = refused(await t.ask());
    expect(r).toMatchObject({ code: "not_found" });
    expect(r.error).toContain("has not registered an answer");
    again.fromPlugin({ t: "req", id: 5, method: "plugins.answer", params: { id: "make-on-run" } });
    await flush();
    const ok = await t.ask();
    const call = again.posted.filter((p): p is Call => p.t === "call" && p.fn === "request")[0];
    expect(call).toBeTruthy();
    again.fromPlugin({ t: "done", id: call.id, ok: true, value: 1 });
    await flush();
    expect(ok.settled()).toMatchObject({ ok: true, value: 1 });
  });

  it("refused: the handler threw, with the answering plugin's name before its message", async () => {
    const t = await pair();
    const a = await t.ask();
    await t.reply(t.calls()[0], { ok: false, error: "no room on run B" });
    expect(refused(a)).toMatchObject({ ok: false, code: "refused", error: "Cabinet generator: no room on run B" });
  });

  it("refused: a long message is clipped, as the others are", async () => {
    const t = await pair();
    const a = await t.ask();
    await t.reply(t.calls()[0], { ok: false, error: "x".repeat(9000) });
    const r = refused(a);
    expect(r.code).toBe("refused");
    expect(r.error.length).toBeLessThan(2200);
    expect(r.error).toContain("more characters");
  });

  it("stopped: the answering plugin stopped while the ask waited (stopped, or crashed)", async () => {
    const t = await pair();
    const a = await t.ask();
    t.m.stopNow(CABINET);
    await flush();
    expect(refused(a)).toMatchObject({ ok: false, code: "stopped", error: 'Cabinet generator stopped while it was answering "make-on-run"' });
    const c = await pair();
    const b = await c.ask();
    c.answerer.failWorker("boom");
    await flush();
    expect(refused(b)).toMatchObject({ ok: false, code: "stopped" });
  });

  it("stopped asker: the answer that comes later is dropped, and nothing breaks", async () => {
    const t = await pair();
    const a = await t.ask();
    t.m.stopNow(ROOM);
    await flush();
    await t.reply(t.calls()[0], { ok: true, value: 1 });
    expect(a.settled()).toBeUndefined();
    expect(t.m.get(CABINET)?.status).toBe("running");
  });

  it("too_large: an answer over the budget on its way in, and one that fits in but not out again", async () => {
    const t = await pair();
    const a = await t.ask();
    // A frame the answering plugin's own side would never send (it refuses over 4 MB first): the host reads no value of it.
    t.answerer.fromPluginRaw(encodeFrame("done", t.calls()[0].id, "", { ok: true, value: "x".repeat(4 * 1024 * 1024) }, "result", 8 * 1024 * 1024));
    await flush();
    expect(refused(a)).toMatchObject({ ok: false, code: "too_large" });
    expect(refused(a).error).toContain("Cabinet generator: the plugin's answer could not be read");
    // An answer that fits 4 MB as a done frame but not as the res that carries it to the asker (the header names the method).
    const overhead = (f: (v: string) => ArrayBuffer) => f("x".repeat(1000)).byteLength - 1000;
    const inn = overhead((v) => encodePluginMessage({ t: "done", id: 1, ok: true, value: v }));
    const n = 4 * 1024 * 1024 - inn;
    const b = await t.ask();
    t.answerer.fromPlugin({ t: "done", id: t.calls()[1].id, ok: true, value: "x".repeat(n) });
    await flush();
    expect(refused(b)).toMatchObject({ ok: false, code: "too_large" });
    expect(refused(b).error).toContain("the answer is too large to send");
    // Both asks are settled, the slots are free and both plugins are still running.
    expect(t.m.get(CABINET)?.status).toBe("running");
    expect(t.m.get(ROOM)?.status).toBe("running");
  });
});

describe("limits", () => {
  it("busy: at most 4 asks wait at once, the fifth is refused at once", async () => {
    const t = await pair();
    const asks = [];
    for (let i = 0; i < 5; i++) asks.push(await t.ask(params, 10 + i));
    expect(asks.slice(0, 4).every((a) => a.settled() === undefined)).toBe(true);
    expect(asks[4].settled()).toMatchObject({ ok: false, code: "busy" });
    expect(t.calls()).toHaveLength(4);
    // One answered frees a slot.
    await t.reply(t.calls()[0], { ok: true, value: 1 });
    const again = await t.ask(params, 99);
    expect(again.settled()).toBeUndefined();
    expect(t.calls()).toHaveLength(5);
  });

  it("busy: two plugins asking each other in a circle stop at the fifth ask of the one that began it, and all of it unwinds", async () => {
    const t = setup();
    // Each answers a request that asks the other.
    await t.run(askerFiles({ contributes: { requests: [{ id: "back", title: "Back" }] }, id: ROOM, name: "Room layout" }));
    await t.run(answererFiles({ asks: [{ plugin: ROOM, request: "back" }] }));
    expect(await t.req(ROOM, "plugins.answer", { id: "back" })).toMatchObject({ ok: true });
    expect(await t.req(CABINET, "plugins.answer", { id: "make-on-run" })).toMatchObject({ ok: true });
    const other = { [ROOM]: { to: CABINET, request: "make-on-run" }, [CABINET]: { to: ROOM, request: "back" } } as const;
    const handled = new Set<string>();
    const waiting = new Map<number, { ch: FakeChannel; call: number }>();
    const asked: { by: string; rid: number }[] = [];
    let rid = 1000;
    // Play both plugins: a request call makes them ask the other; an answer or refusal ends the call.
    const play = async () => {
      for (let round = 0; round < 80; round++) {
        await flush();
        let moved = false;
        for (const [id, ch] of t.channels) {
          for (const c of ch.posted) {
            if (c.t !== "call" || c.fn !== "request" || handled.has(`${id}${c.id}`)) continue;
            handled.add(`${id}${c.id}`);
            moved = true;
            const next = other[id as keyof typeof other];
            const r = ++rid;
            waiting.set(r, { ch, call: c.id });
            asked.push({ by: id, rid: r });
            ch.fromPlugin({ t: "req", id: r, method: "plugins.ask", params: { plugin: next.to, request: next.request, data: null } });
          }
          for (const [r, w] of [...waiting]) {
            if (w.ch !== ch) continue;
            const res = ch.answer(r);
            if (!res || res.t !== "res") continue;
            waiting.delete(r);
            moved = true;
            ch.fromPlugin(res.ok ? { t: "done", id: w.call, ok: true, value: { depth: 1 } } : { t: "done", id: w.call, ok: false, error: `${res.code}: ${res.error}`.slice(0, 200) });
          }
        }
        if (!moved) await flush();
      }
    };
    // The first ask comes from the room plugin, as a command of its own would send it.
    const first = 1;
    t.channels.get(ROOM)!.fromPlugin({ t: "req", id: first, method: "plugins.ask", params: { plugin: CABINET, request: "make-on-run", data: null } });
    await play();
    // Nine asks were made in all (4 slots each, the first by the room plugin's own code); the ninth, the room's fifth, was refused.
    // (the first ask, from the room plugin's own code, is not in `asked`: those are the asks its handlers made)
    const byRoom = asked.filter((a) => a.by === ROOM).length;
    const byCabinet = asked.filter((a) => a.by === CABINET).length;
    expect(byRoom + byCabinet + 1).toBe(9);
    expect(byCabinet).toBe(4);
    const refusedBusy = [...t.channels.values()].flatMap((c) => c.posted.filter((m) => m.t === "res" && m.ok === false && m.code === "busy"));
    expect(refusedBusy).toHaveLength(1);
    // Everything came back: the first ask is answered (refused, with the cause in its message), nothing is left waiting.
    const answer = t.channels.get(ROOM)!.answer(first);
    expect(answer).toMatchObject({ ok: false, code: "refused" });
    expect(waiting.size).toBe(0);
    for (const c of [t.channels.get(ROOM)!, t.channels.get(CABINET)!]) expect(c.terminated).toBe(false);
  });

  it("timeout: no answer in waitMs, said so, and the answering plugin may still finish", async () => {
    const t = await pair({ hostOptions: { waitMs: 60 } });
    const a = await t.ask();
    await new Promise((r) => setTimeout(r, 120));
    const r = a.settled();
    expect(r).toMatchObject({ ok: false, code: "timeout" });
    expect(r?.ok === false && r.error).toContain("may still finish what it was doing");
    // The slot is free again, and the late answer is ignored.
    await t.reply(t.calls()[0], { ok: true, value: 1 });
    expect(a.settled()).toMatchObject({ code: "timeout" });
    expect(t.m.get(CABINET)?.status).toBe("running");
    expect(t.m.get(ROOM)?.status).toBe("running");
  });

  it("the answering plugin's time is not the asker's: a long wait costs it no strikes", async () => {
    vi.useFakeTimers();
    const t = await pair({ hostOptions: { cpuMsPerSec: 250, cpuStrikes: 2, pingMs: 1000, budgetMs: 5000, killMs: 15000 } });
    const a = await t.ask();
    // 30 s of the answering plugin working: the asker is neither stopped nor slowed for it.
    for (let i = 0; i < 30; i++) await vi.advanceTimersByTimeAsync(1000);
    expect(a.settled()).toBeUndefined();
    expect(t.m.get(ROOM)?.status).toBe("running");
    await t.reply(t.calls()[0], { ok: true, value: "late" });
    expect(a.settled()).toMatchObject({ ok: true, value: "late" });
    expect(t.m.get(ROOM)?.status).toBe("running");
  });
});

describe("registering an answer", () => {
  it("accepts a declared request, again and again, and refuses one the manifest does not declare", async () => {
    const t = setup();
    await t.run(answererFiles());
    expect(await t.req(CABINET, "plugins.answer", { id: "make-on-run" })).toMatchObject({ ok: true });
    expect(await t.req(CABINET, "plugins.answer", { id: "make-on-run" })).toMatchObject({ ok: true });
    const bad = await t.req(CABINET, "plugins.answer", { id: "other" });
    expect(bad).toMatchObject({ ok: false, code: "invalid" });
    expect(bad?.ok === false && bad.error).toContain('declares no request "other" under contributes.requests');
    expect(await t.req(CABINET, "plugins.answer", {})).toMatchObject({ ok: false, code: "invalid" });
    expect(await t.req(CABINET, "plugins.answer", { id: "constructor" })).toMatchObject({ ok: false, code: "invalid" });
  });

  it("the table of methods holds both, each under plugins", async () => {
    const { METHODS, IN_FLIGHT, WAIT_LIMITED } = await import("./host");
    expect(METHODS["plugins.ask"]).toBe("plugins");
    expect(METHODS["plugins.answer"]).toBe("plugins");
    expect(IN_FLIGHT["plugins.ask"]).toBe(4);
    expect(WAIT_LIMITED.has("plugins.ask")).toBe(true);
  });
});
