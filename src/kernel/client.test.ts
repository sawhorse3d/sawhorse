// Lane 16 (D1-D3): the kernel client keeps the document's op log, and replaces a worker
// that traps, dies or hangs, rebuilding the document in a fresh one; a worker that keeps
// failing is given up on, and later calls are refused at once instead of waiting forever.
// Driven with a stand-in worker; the real one is driven in e2e/containment.spec.ts.
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUSY_AFTER_MS, DEADLINES, KernelClient, KernelRestarted, KernelUnavailableError, type RestartInfo } from "./client";
import { CancelHandle, RequestDropped } from "./cancel";
import type { SceneData, WorkerRequest, WorkerResponse } from "./types";

const scene = { state: { log_len: 0 } } as unknown as SceneData;

class FakeWorker {
  onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  posted: WorkerRequest[] = [];
  terminated = false;
  postMessage(m: WorkerRequest) {
    this.posted.push(m);
  }
  terminate() {
    this.terminated = true;
  }
  /** Answer the last request. */
  answer(r: Partial<WorkerResponse> & { ok: boolean }) {
    const id = this.posted[this.posted.length - 1].id;
    this.onmessage?.({ data: { id, ...r } as WorkerResponse } as MessageEvent<WorkerResponse>);
  }
  last(): WorkerRequest {
    return this.posted[this.posted.length - 1];
  }
}

function client() {
  const made: FakeWorker[] = [];
  const c = new KernelClient(() => {
    const w = new FakeWorker();
    made.push(w);
    return w as unknown as Worker;
  });
  const restarts: RestartInfo[] = [];
  c.onRestart = (i) => restarts.push(i);
  return { c, made, restarts, w: () => made[made.length - 1] };
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** Apply an op that the worker accepts, logging `text`. */
async function applied(k: ReturnType<typeof client>, text: string) {
  const p = k.c.apply({ op: "noop" } as never);
  await flush();
  const known = k.w().last().known ?? 0;
  k.w().answer({ ok: true, outcome: {} as never, scene, logSync: { from: known, tail: [text] } });
  await p;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the kernel client", () => {
  it("keeps the op log from the tails the worker sends, and starts over when told to", async () => {
    const k = client();
    await applied(k, '{"op":"a"}');
    await applied(k, '{"op":"b"}');
    expect(k.c.logTexts()).toEqual(['{"op":"a"}', '{"op":"b"}']);
    expect(k.w().last().known).toBe(1);
    // A compacted log comes back whole, from 0.
    const p = k.c.apply({ op: "noop" } as never);
    await flush();
    k.w().answer({ ok: true, outcome: {} as never, scene, logSync: { from: 0, tail: ['{"op":"restore"}'] } });
    await p;
    expect(k.c.logJson()).toBe('[{"op":"restore"}]');
  });

  it("asks for the guarded replay only when told the log is an older build's, with its mark (#149, #123)", async () => {
    const k = client();
    await flush();
    const plain = k.c.replay('[{"op":"a"}]');
    await flush();
    expect(k.w().last()).toEqual(expect.objectContaining({ kind: "replay", json: '[{"op":"a"}]' }));
    expect((k.w().last() as { rules?: number }).rules).toBeUndefined();
    k.w().answer({ ok: true, scene });
    await plain;
    for (const rules of [0, 1]) {
      const guarded = k.c.replay('[{"op":"b"}]', { rules });
      await flush();
      expect(k.w().last()).toMatchObject({ kind: "replay", json: '[{"op":"b"}]', rules });
      k.w().answer({ ok: true, scene });
      await guarded;
    }
  });

  it("a trap refuses the request, starts a fresh worker and rebuilds the document from the log", async () => {
    const k = client();
    await applied(k, '{"op":"a"}');
    const first = k.w();
    const p = k.c.importFile("x.stl", new Uint8Array(4));
    await flush();
    first.answer({ ok: false, error: "RuntimeError: unreachable", fatal: true });
    await expect(p).rejects.toBeInstanceOf(KernelRestarted);
    expect(first.terminated).toBe(true);
    expect(k.made).toHaveLength(2);
    // The fresh worker is given the log to replay; a request made meanwhile waits for it.
    const replay = k.w().last();
    expect(replay).toMatchObject({ kind: "replay", json: '[{"op":"a"}]' });
    // Its own log, made by this build: never the guarded replay of older unsaved work (#149).
    expect((replay as { rules?: number }).rules).toBeUndefined();
    const waiting = k.c.version();
    await flush();
    expect(k.w().posted).toHaveLength(1);
    k.w().answer({ ok: true, scene });
    await flush();
    expect(k.restarts).toEqual([{ reason: "RuntimeError: unreachable", scene }]);
    expect(k.w().last().kind).toBe("version");
    k.w().answer({ ok: true, version: "1" });
    await expect(waiting).resolves.toBe("1");
  });

  it("an edit inside a closed component is one request; a kernel that stops in it is rebuilt from before it (#78)", async () => {
    const k = client();
    await applied(k, '{"op":"a"}');
    const inside = { node: 4, back: null };
    const posted = k.w().posted.length;
    const p = k.c.apply({ op: "noop" } as never, inside);
    await flush();
    expect(k.w().posted).toHaveLength(posted + 1);
    expect(k.w().last()).toMatchObject({ kind: "apply", op: { op: "noop" }, inside });
    k.w().answer({ ok: false, error: "going back failed", fatal: true });
    await expect(p).rejects.toBeInstanceOf(KernelRestarted);
    expect(k.w().last()).toMatchObject({ kind: "replay", json: '[{"op":"a"}]' });
    k.w().answer({ ok: true, scene });
    await flush();
    const ok = k.c.apply({ op: "noop" } as never, inside);
    await flush();
    k.w().answer({ ok: true, outcome: { kind: "face_moved" }, scene, logSync: { from: 1, tail: ["1", "2", "3"] } });
    await expect(ok).resolves.toEqual({ outcome: { kind: "face_moved" }, scene });
    expect(k.c.logTexts()).toHaveLength(4);
    void k.c.undo(null).catch(() => undefined);
    await flush();
    expect(k.w().last()).toMatchObject({ kind: "undo", back: null });
    void k.c.redo().catch(() => undefined);
    await flush();
    expect(k.w().last()).not.toHaveProperty("back");
  });

  it("a worker that dies (a JavaScript error escaping it) is replaced, and nothing is left waiting", async () => {
    const k = client();
    const p = k.c.version();
    await flush();
    k.w().onerror?.({ message: "out of memory", preventDefault() {} } as unknown as ErrorEvent);
    await expect(p).rejects.toBeInstanceOf(KernelRestarted);
    // No log yet: the fresh worker starts a new document.
    expect(k.w().last().kind).toBe("init");
  });

  it("a request past its deadline is taken for hung: the worker is replaced", async () => {
    vi.useFakeTimers();
    const k = client();
    const p = k.c.importFile("big.obj", new Uint8Array(4));
    const caught = p.catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(DEADLINES.importFile + 1);
    expect(await caught).toBeInstanceOf(KernelRestarted);
    expect((await caught as Error).message).toContain("importFile ran for more than 180 s");
    expect(k.made[0].terminated).toBe(true);
  });

  it("Cancel replaces the worker the same way", async () => {
    const k = client();
    const p = k.c.openShz(new Uint8Array(4));
    await flush();
    void k.c.cancel("cancelled by you");
    await expect(p).rejects.toThrow("cancelled by you");
    expect(k.made).toHaveLength(2);
  });

  it("gives up after more than three restarts in half a minute; later calls are refused at once", async () => {
    const k = client();
    for (let i = 0; i < 4; i++) {
      const w = k.w();
      w.onerror?.({ message: "will not load", preventDefault() {} } as unknown as ErrorEvent);
      await flush();
      // Each rebuild fails too: the fresh worker dies before answering.
      if (i < 3) {
        k.w().onerror?.({ message: "will not load", preventDefault() {} } as unknown as ErrorEvent);
        await flush();
      }
    }
    await flush();
    const last = k.restarts[k.restarts.length - 1];
    expect(last.scene).toBeNull();
    expect(last.error).toMatch(/failed \d times in half a minute/);
    await expect(k.c.version()).rejects.toBeInstanceOf(KernelUnavailableError);
  });

  // #155: the request that meets the restart one too many used to be refused with "was
  // restarted from your last step", which then replaced "reload the page" on the status line.
  /** Three restarts, each rebuilt (a new document: there is no log). */
  async function threeRestarts(k: ReturnType<typeof client>) {
    for (let i = 0; i < 3; i++) {
      k.w().onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
      await flush();
      k.w().answer({ ok: true, scene });
      await flush();
    }
    expect(k.restarts).toHaveLength(3);
    expect(k.restarts.every((r) => r.scene === scene && r.error === undefined)).toBe(true);
  }
  const saysReload = (e: unknown, k: ReturnType<typeof client>) => {
    expect(e).toBeInstanceOf(KernelUnavailableError);
    expect((e as Error).message).toMatch(/failed 4 times in half a minute \(.+\); reload the page\.$/);
    expect((e as Error).message).not.toContain("was restarted");
    expect(k.restarts).toHaveLength(4);
    expect(k.restarts[3]).toMatchObject({ scene: null, error: (e as Error).message });
    expect(k.made).toHaveLength(4);
  };

  it("a kernel failure that is one too many refuses its request with the words that say to reload (#155)", async () => {
    const k = client();
    for (let i = 0; i < 3; i++) {
      const p = k.c.importFile("x.stl", new Uint8Array(4));
      await flush();
      k.w().answer({ ok: false, error: "RuntimeError: unreachable", fatal: true });
      await expect(p).rejects.toBeInstanceOf(KernelRestarted);
      k.w().answer({ ok: true, scene });
      await flush();
    }
    const p = k.c.importFile("x.stl", new Uint8Array(4)).catch((e: unknown) => e);
    await flush();
    k.w().answer({ ok: false, error: "RuntimeError: unreachable", fatal: true });
    saysReload(await p, k);
  });

  it("a worker that dies one time too many refuses what was running the same way (#155)", async () => {
    const k = client();
    await threeRestarts(k);
    const p = k.c.version().catch((e: unknown) => e);
    await flush();
    k.w().onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
    saysReload(await p, k);
  });

  // #162: this test said that a Cancel after three failures was the one too many. A Cancel is
  // no longer counted, so it restarts as before; the fresh worker that then fails is the one
  // too many, and the request waiting for it is refused with the words that say to reload.
  it("a Cancel after three failures restarts; the fresh worker that then fails is one too many (#155, #162)", async () => {
    const k = client();
    await threeRestarts(k);
    const p = k.c.openShz(new Uint8Array(4)).catch((e: unknown) => e);
    await flush();
    void k.c.cancel("cancelled by you");
    const e = await p;
    expect(e).toBeInstanceOf(KernelRestarted);
    expect((e as Error).message).toContain("(cancelled by you) and was restarted");
    expect(k.made).toHaveLength(5);
    const q = k.c.version().catch((x: unknown) => x);
    await flush();
    k.w().onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
    const r = await q;
    expect(r).toBeInstanceOf(KernelUnavailableError);
    // The rebuild counts its worker under its own reason, the Cancel's (as before #162).
    expect((r as Error).message).toBe("The kernel failed 4 times in half a minute (cancelled by you); reload the page.");
    expect(k.restarts).toHaveLength(4);
    expect(k.restarts[3]).toMatchObject({ scene: null, error: (r as Error).message });
    expect(k.made).toHaveLength(5);
  });

  it("a wait the app was told of ends when the restart one too many refuses it (#155)", async () => {
    for (const how of ["died", "cancel"] as const) {
      vi.useFakeTimers({ now: 0 });
      const k = client();
      const seen: (number | null)[] = [];
      k.c.onBusy = (since) => seen.push(since);
      await threeRestarts(k);
      const p = k.c.openShz(new Uint8Array(4)).catch((e: unknown) => e);
      await flush();
      vi.advanceTimersByTime(1_500);
      expect(seen.at(-1)).not.toBeNull();
      if (how === "died") {
        k.w().onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
        saysReload(await p, k);
      } else {
        // #162: the Cancel is not counted and restarts; the rebuild's wait is told of, and the
        // fresh worker failing is the one too many (this arm said the Cancel was, before #162).
        void k.c.cancel("cancelled by you");
        expect(await p).toBeInstanceOf(KernelRestarted);
        vi.advanceTimersByTime(1_500);
        expect(seen.at(-1)).toBe(1_500);
        k.w().onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
        await flush();
        expect(k.restarts.at(-1)).toMatchObject({ scene: null, error: expect.stringMatching(/failed 4 times in half a minute/) });
      }
      // "Working" goes: the app is told the wait ended, and nothing is left timed.
      expect(seen.at(-1)).toBeNull();
      expect(k.c.busySince()).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      vi.useRealTimers();
    }
  });

  it("restarts more than half a minute apart never give the kernel up (#155)", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    // Six restarts 11 s apart: never more than three in any half minute.
    for (let i = 0; i < 6; i++) {
      k.w().onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
      await flush();
      k.w().answer({ ok: true, scene });
      await flush();
      vi.setSystemTime(Date.now() + 11_000);
    }
    expect(k.restarts).toHaveLength(6);
    expect(k.restarts.every((r) => r.scene === scene && r.error === undefined)).toBe(true);
    expect(k.made).toHaveLength(7);
    const v = k.c.version();
    await flush();
    k.w().answer({ ok: true, version: "1" });
    await expect(v).resolves.toBe("1");
  });

  it("on the give-up the worker is stopped and no fresh one is made (#155)", async () => {
    const k = client();
    await threeRestarts(k);
    const last = k.w();
    last.onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
    await flush();
    expect(k.restarts).toHaveLength(4);
    expect(k.restarts[3].error).toMatch(/failed 4 times in half a minute/);
    expect(last.terminated).toBe(true);
    expect(k.made).toHaveLength(4);
    expect(k.w()).toBe(last);
  });

  it("after the give-up a Cancel or a late worker error tells the app nothing more (#155)", async () => {
    const k = client();
    await threeRestarts(k);
    k.w().onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
    await flush();
    const words = k.restarts[3].error!;
    expect(words).toMatch(/failed 4 times in half a minute \(.+\); reload the page\.$/);
    await k.c.cancel("cancelled by you");
    k.w().onerror?.({ message: "late", preventDefault() {} } as unknown as ErrorEvent);
    await flush();
    expect(k.restarts).toHaveLength(4);
    expect(k.c.restarts).toBe(4);
    expect(k.made).toHaveLength(4);
    const e = await k.c.version().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(KernelUnavailableError);
    expect((e as Error).message).toBe(words);
  });

  it("a fresh worker that dies while rebuilding is replaced in turn, and the rebuild finishes", async () => {
    const k = client();
    await applied(k, '{"op":"a"}');
    k.w().onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
    await flush();
    expect(k.w().last().kind).toBe("replay");
    // The rebuilding worker dies before answering (it used to leave every later call waiting).
    k.w().onerror?.({ message: "boom again", preventDefault() {} } as unknown as ErrorEvent);
    await flush();
    expect(k.made).toHaveLength(3);
    expect(k.w().last()).toMatchObject({ kind: "replay", json: '[{"op":"a"}]' });
    k.w().answer({ ok: true, scene });
    await flush();
    expect(k.restarts).toEqual([{ reason: "the kernel worker failed (boom)", scene }]);
    const v = k.c.version();
    await flush();
    k.w().answer({ ok: true, version: "2" });
    await expect(v).resolves.toBe("2");
  });

  it("a log that traps every time it is replayed gives way to a new document, and the app is told why", async () => {
    const k = client();
    await applied(k, '{"op":"poison"}');
    const p = k.c.apply({ op: "x" } as never);
    await flush();
    k.w().answer({ ok: false, error: "RuntimeError: unreachable", fatal: true });
    await expect(p).rejects.toBeInstanceOf(KernelRestarted);
    for (let i = 0; i < 2; i++) {
      await flush();
      expect(k.w().last().kind).toBe("replay");
      k.w().answer({ ok: false, error: "RuntimeError: unreachable", fatal: true });
    }
    await flush();
    expect(k.w().last().kind).toBe("init");
    k.w().answer({ ok: true, scene });
    await flush();
    expect(k.restarts).toHaveLength(1);
    expect(k.restarts[0]).toMatchObject({ scene, error: expect.stringContaining("unreachable") });
  });

  it("hands the bytes of an import to the worker without copying them", async () => {
    const k = client();
    const bytes = new Uint8Array(16);
    const posted: Transferable[][] = [];
    const w = k.w();
    w.postMessage = ((m: WorkerRequest, t?: Transferable[]) => {
      w.posted.push(m);
      posted.push(t ?? []);
    }) as FakeWorker["postMessage"];
    void k.c.importFile("a.stl", bytes).catch(() => undefined);
    await flush();
    expect(posted[0]).toEqual([bytes.buffer]);
  });
});

// #162: Cancel restarts the kernel because the person asked, so that restart is not counted
// toward the limit (more than three restarts in half a minute gives the kernel up). Every other
// restart is counted as before, Cancels or none between. The clock is held still
// (vi.useFakeTimers), so every step below falls within one half minute.
describe("#203, #204: what a refused request and the app are told of the rebuild", () => {
  type K = ReturnType<typeof client>;
  const boom = (w: FakeWorker) => w.onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
  const words = (reason: string) => `The kernel stopped (${reason}) and was restarted from your last step; this did not change the model.`;
  /** How a promise stands: "waiting", or what it settled with. */
  const end = (p: Promise<unknown>) => {
    let e: unknown = "waiting";
    p.then(
      (v) => (e = v),
      (x: unknown) => (e = x),
    );
    return () => e;
  };
  /** The three ways a kernel stops at work: a Cancel, a trap, and a worker that dies. */
  const stops: [string, string, (k: K) => void][] = [
    ["a Cancel", "cancelled by you", (k) => void k.c.cancel("cancelled by you")],
    ["a trap", "RuntimeError: unreachable", (k) => k.w().answer({ ok: false, error: "RuntimeError: unreachable", fatal: true })],
    ["a dead worker", "the kernel worker failed (boom)", (k) => boom(k.w())],
  ];
  /** An import stopped, and a request made while the model is rebuilt. */
  async function stopped(k: K, stop: (k: K) => void) {
    const refused = end(k.c.importFile("x.stl", new Uint8Array(4)));
    await flush();
    stop(k);
    await flush();
    const e = refused() as KernelRestarted;
    const behind = end(k.c.version());
    await flush();
    return { e, behind, ended: end(e.ended) };
  }

  for (const [name, reason, stop] of stops) {
    it(`${name}, and a rebuild that works: refused at once, told when the model is there, and no new document`, async () => {
      const k = client();
      await applied(k, '{"op":"a"}');
      const { e, behind, ended } = await stopped(k, stop);
      expect(e).toBeInstanceOf(KernelRestarted);
      expect(e.message).toBe(words(reason));
      expect(k.w().last().kind).toBe("replay");
      expect([ended(), behind(), k.restarts.length]).toEqual(["waiting", "waiting", 0]);
      k.w().answer({ ok: true, scene });
      await flush();
      expect(k.restarts).toEqual([{ reason, scene }]);
      expect(ended()).toBe(k.restarts[0]);
      k.w().answer({ ok: true, version: "1" });
      await flush();
      expect(behind()).toBe("1");
    });

    it(`${name}, and a log refused: told of the new document, the set it is made in and the log that is gone`, async () => {
      const k = client();
      const made = k.c.init("metric");
      await flush();
      k.w().answer({ ok: true, scene, logSync: { from: 0, tail: ['{"op":"a"}'] } });
      await made;
      await applied(k, '{"op":"b"}');
      const { e, behind, ended } = await stopped(k, stop);
      expect(e.message).toBe(words(reason));
      const w = k.w();
      w.answer({ ok: false, error: "op 1: no region #0 in this sketch" });
      await flush();
      expect(w.last()).toMatchObject({ kind: "init" });
      expect([ended(), behind(), k.restarts.length]).toEqual(["waiting", "waiting", 0]);
      w.answer({ ok: true, scene, logSync: { from: 0, tail: ['{"op":"new"}'] } });
      await flush();
      expect(k.restarts).toEqual([{ reason, scene, error: "op 1: no region #0 in this sketch", instead: { set: "metric", lost: ['{"op":"a"}', '{"op":"b"}'] } }]);
      expect(ended()).toBe(k.restarts[0]);
      expect(k.c.logTexts()).toEqual(['{"op":"new"}']);
      w.answer({ ok: true, version: "1" });
      await flush();
      expect(behind()).toBe("1");
    });

    it(`${name}, and the kernel given up on while rebuilding: told that, and everything waiting is refused`, async () => {
      const k = client();
      await applied(k, '{"op":"a"}');
      const { e, behind, ended } = await stopped(k, stop);
      expect(e.message).toBe(words(reason));
      for (let i = 0; i < 6 && ended() === "waiting"; i++) {
        boom(k.w());
        await flush();
      }
      expect(k.restarts).toHaveLength(1);
      expect(k.restarts[0]).toMatchObject({ reason, scene: null, error: expect.stringContaining("reload the page") });
      expect(k.restarts[0].instead).toBeUndefined();
      expect(ended()).toBe(k.restarts[0]);
      expect(behind()).toBeInstanceOf(KernelUnavailableError);
    });
  }

  it("two workers in a row dying on the log: the log that is gone is told as for one the kernel refuses", async () => {
    const k = client();
    await applied(k, '{"op":"a"}');
    await applied(k, '{"op":"b"}');
    const { behind, ended } = await stopped(k, stops[0][2]);
    for (let i = 0; i < 2; i++) {
      expect(k.w().last().kind).toBe("replay");
      boom(k.w());
      await flush();
    }
    expect(k.w().last().kind).toBe("init");
    k.w().answer({ ok: true, scene, logSync: { from: 0, tail: ['{"op":"new"}'] } });
    await flush();
    expect(k.restarts).toEqual([{ reason: "cancelled by you", scene, error: expect.stringContaining("(the kernel worker failed (boom))"), instead: { set: "inch", lost: ['{"op":"a"}', '{"op":"b"}'] } }]);
    expect(ended()).toBe(k.restarts[0]);
    k.w().answer({ ok: true, version: "1" });
    await flush();
    expect(behind()).toBe("1");
  });

  it("a log refused and then the new document too: told once, with no scene, and nothing is left waiting", async () => {
    const k = client();
    await applied(k, '{"op":"a"}');
    const { behind, ended } = await stopped(k, stops[0][2]);
    const w = k.w();
    w.answer({ ok: false, error: "refused" });
    await flush();
    w.answer({ ok: false, error: "no kernel", missing: true });
    await flush();
    expect(k.restarts).toEqual([{ reason: "cancelled by you", scene: null, error: "refused" }]);
    expect(ended()).toBe(k.restarts[0]);
    w.answer({ ok: false, error: "no kernel", missing: true });
    await flush();
    expect(behind()).toBeInstanceOf(KernelUnavailableError);
  });

  it("the app hears of the rebuild before the refused request's end does, and requests are taken again by then", async () => {
    const k = client();
    await applied(k, '{"op":"a"}');
    const heard: string[] = [];
    k.c.onRestart = () => heard.push("app");
    const { e, behind } = await stopped(k, stops[0][2]);
    const next = e.ended.then(() => {
      heard.push("request");
      return k.c.version();
    });
    k.w().answer({ ok: true, scene });
    await flush();
    expect(heard).toEqual(["app", "request"]);
    // The request that waited for the rebuild and the one made at its end: both are sent.
    const w = k.w();
    const sent = w.posted.filter((m) => m.kind === "version");
    expect(sent).toHaveLength(2);
    for (const m of sent) w.onmessage?.({ data: { id: m.id, ok: true, version: "1" } } as MessageEvent<WorkerResponse>);
    await expect(next).resolves.toBe("1");
    await flush();
    expect(behind()).toBe("1");
  });

  it("the test hook fails one rebuild, by a step more in the log that is replayed, and leaves the kept log as it is", async () => {
    const k = client();
    await applied(k, '{"op":"a"}');
    k.c.failNextRebuildForTest();
    for (const json of ['[{"op":"a"},{"op":"extrude","sketch":1,"region":0,"distance":1}]', '[{"op":"a"}]']) {
      await stopped(k, stops[0][2]);
      expect(k.w().last()).toMatchObject({ kind: "replay", json });
      expect(k.c.logTexts()).toEqual(['{"op":"a"}']);
      k.w().answer({ ok: true, scene });
      await flush();
      k.w().answer({ ok: true, version: "1" });
      await flush();
    }
  });
});

describe("#162: a Cancel is not counted as a kernel failure", () => {
  type K = ReturnType<typeof client>;
  const boom = (w: FakeWorker, message = "boom") => w.onerror?.({ message, preventDefault() {} } as unknown as ErrorEvent);
  /** A long open, cancelled: refused with the restart words, and the fresh worker rebuilds. */
  async function cancelled(k: K) {
    const made = k.made.length;
    const told = k.restarts.length;
    const p = k.c.openShz(new Uint8Array(4)).catch((e: unknown) => e);
    await flush();
    void k.c.cancel("cancelled by you");
    const e = await p;
    expect(e).toBeInstanceOf(KernelRestarted);
    expect((e as Error).message).toContain("(cancelled by you) and was restarted");
    expect(k.made).toHaveLength(made + 1);
    k.w().answer({ ok: true, scene });
    await flush();
    expect(k.restarts).toHaveLength(told + 1);
    expect(k.restarts[told]).toEqual({ reason: "cancelled by you", scene });
  }
  /** The worker dies by itself, and the fresh one rebuilds. */
  async function died(k: K) {
    const told = k.restarts.length;
    boom(k.w());
    await flush();
    k.w().answer({ ok: true, scene });
    await flush();
    expect(k.restarts).toHaveLength(told + 1);
    expect(k.restarts[told]).toEqual({ reason: "the kernel worker failed (boom)", scene });
  }
  /** A request runs on the kernel. */
  async function works(k: K) {
    const v = k.c.version();
    await flush();
    k.w().answer({ ok: true, version: "1" });
    await expect(v).resolves.toBe("1");
  }
  /** The worker dies by itself with a request waiting: the fourth failure gives the kernel up. */
  async function fourthFailure(k: K) {
    const p = k.c.version().catch((e: unknown) => e);
    await flush();
    const made = k.made.length;
    boom(k.w());
    const e = await p;
    expect(e).toBeInstanceOf(KernelUnavailableError);
    expect((e as Error).message).toBe("The kernel failed 4 times in half a minute (the kernel worker failed (boom)); reload the page.");
    expect(k.restarts.at(-1)).toEqual({ reason: "the kernel worker failed (boom)", scene: null, error: (e as Error).message });
    expect(k.made).toHaveLength(made);
    return (e as Error).message;
  }

  for (const n of [4, 5, 8]) {
    it(`${n} Cancels in a row within half a minute do not give the kernel up`, async () => {
      vi.useFakeTimers({ now: 0 });
      const k = client();
      for (let i = 0; i < n; i++) await cancelled(k);
      expect(k.restarts).toHaveLength(n);
      // `restarts` (the e2e hook reads it) still counts every restart, a Cancel's included.
      expect(k.c.restarts).toBe(n);
      expect(k.made).toHaveLength(n + 1);
      await works(k);
    });
  }

  for (const between of [1, 3]) {
    it(`a worker that fails by itself is given up on at its fourth failure, with ${between} Cancel${between > 1 ? "s" : ""} before each`, async () => {
      vi.useFakeTimers({ now: 0 });
      const k = client();
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < between; j++) await cancelled(k);
        await died(k);
      }
      for (let j = 0; j < between; j++) await cancelled(k);
      await works(k);
      await fourthFailure(k);
      expect(k.c.restarts).toBe(4 * between + 4);
      await expect(k.c.version()).rejects.toBeInstanceOf(KernelUnavailableError);
    });
  }

  it("a fresh worker that fails while rebuilding after a Cancel is counted", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    await applied(k, '{"op":"a"}');
    // The replay is answered: three failures, each rebuilt from the log.
    for (let i = 0; i < 3; i++) await died(k);
    const p = k.c.openShz(new Uint8Array(4)).catch((e: unknown) => e);
    await flush();
    void k.c.cancel("cancelled by you");
    // The Cancel is not the fourth: what ran is refused with the restart words.
    expect(await p).toBeInstanceOf(KernelRestarted);
    expect(k.made).toHaveLength(5);
    expect(k.w().last()).toMatchObject({ kind: "replay", json: '[{"op":"a"}]' });
    const q = k.c.version().catch((e: unknown) => e);
    await flush();
    // The worker rebuilding after the Cancel dies: that is the fourth failure.
    boom(k.w(), "boom while rebuilding");
    const e = await q;
    expect(e).toBeInstanceOf(KernelUnavailableError);
    expect((e as Error).message).toBe("The kernel failed 4 times in half a minute (cancelled by you); reload the page.");
    expect(k.restarts).toHaveLength(4);
    expect(k.restarts[3]).toEqual({ reason: "cancelled by you", scene: null, error: (e as Error).message });
    expect(k.made).toHaveLength(5);
  });

  // Lane 107 (#169): this test said "a Cancel during a rebuild is counted through the fresh
  // worker after it, as before", and checked that the Cancel refused the rebuild's request and
  // gave the kernel up. That was the fault: a Cancel during a rebuild now leaves it alone.
  it("a Cancel during a rebuild leaves the rebuild alone and counts nothing; an earlier Cancel is not counted either (#169)", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    await cancelled(k);
    await died(k);
    await died(k);
    // The third failure (the Cancel before it not counted): a fresh worker rebuilds, and a
    // Cancel comes before that rebuild answers.
    boom(k.w());
    await flush();
    expect(k.restarts).toHaveLength(3);
    expect(k.restarts.every((r) => r.error === undefined)).toBe(true);
    expect(k.made).toHaveLength(5);
    const rebuilding = k.w();
    expect(rebuilding.last().kind).toBe("init");
    void k.c.cancel("cancelled by you");
    await flush();
    // Nothing refused, no fresh worker, nothing counted: the rebuild answers in turn.
    expect(rebuilding.terminated).toBe(false);
    expect(rebuilding.posted).toHaveLength(1);
    expect(k.made).toHaveLength(5);
    expect(k.c.restarts).toBe(4);
    rebuilding.answer({ ok: true, scene });
    await flush();
    expect(k.restarts).toHaveLength(4);
    expect(k.restarts[3]).toEqual({ reason: "the kernel worker failed (boom)", scene });
    await works(k);
    // The three failures are still counted: a fourth gives the kernel up.
    await fourthFailure(k);
    expect(k.c.restarts).toBe(5);
  });

  it("a request past its deadline is counted as before; a Cancel after it is not", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    const p = k.c.importFile("big.obj", new Uint8Array(4)).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(DEADLINES.importFile + 1);
    expect(await p).toBeInstanceOf(KernelRestarted);
    k.w().answer({ ok: true, scene });
    await flush();
    expect(k.restarts).toEqual([{ reason: "importFile ran for more than 180 s", scene }]);
    await cancelled(k);
    await died(k);
    await died(k);
    // The deadline's restart and two failures: the third failure is the fourth counted.
    await fourthFailure(k);
    expect(k.c.restarts).toBe(5);
  });

  it("a Cancel when the kernel is already given up on changes nothing", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    const seen: (number | null)[] = [];
    k.c.onBusy = (since) => seen.push(since);
    await cancelled(k);
    for (let i = 0; i < 3; i++) await died(k);
    const words = await fourthFailure(k);
    expect(k.c.givenUp).toBe(true);
    const last = k.w();
    const posted = last.posted.length;
    const told = [...k.restarts];
    const busy = [...seen];
    await k.c.cancel("cancelled by you");
    await flush();
    expect(k.restarts).toEqual(told);
    expect(k.c.restarts).toBe(5);
    expect(k.made).toHaveLength(5);
    expect(k.w()).toBe(last);
    expect(last.posted).toHaveLength(posted);
    expect(seen).toEqual(busy);
    expect(k.c.busySince()).toBeNull();
    const e = await k.c.version().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(KernelUnavailableError);
    expect((e as Error).message).toBe(words);
  });

  it("says the kernel is given up on only once it is (#163)", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    for (let i = 0; i < 4; i++) await cancelled(k);
    expect(k.c.givenUp).toBe(false);
    for (let i = 0; i < 3; i++) await died(k);
    expect(k.c.givenUp).toBe(false);
    await fourthFailure(k);
    expect(k.c.givenUp).toBe(true);
  });
});

describe("#144: what the kernel is working on", () => {
  /** Answer one request by its id. */
  const answerId = (w: FakeWorker, id: number) => w.onmessage?.({ data: { id, ok: true, outcome: {}, scene } as unknown as WorkerResponse } as MessageEvent<WorkerResponse>);

  it("tells the app only once a request has waited a second, and when that wait ends", async () => {
    vi.useFakeTimers({ now: 1_000 });
    const k = client();
    const seen: (number | null)[] = [];
    k.c.onBusy = (since) => seen.push(since);
    expect(k.c.busySince()).toBeNull();
    const a = k.c.apply({ op: "noop" } as never);
    await flush();
    expect(k.c.busySince()).toBe(1_000);
    // Nothing said before a second, so a short request makes the app draw nothing.
    vi.advanceTimersByTime(BUSY_AFTER_MS - 1);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual([1_000]);
    answerId(k.w(), k.w().last().id);
    await a;
    expect(k.c.busySince()).toBeNull();
    expect(seen).toEqual([1_000, null]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a refused edit ends a told wait as an answer does: the refusal shows, not Working", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    const seen: (number | null)[] = [];
    k.c.onBusy = (since) => seen.push(since);
    const a = k.c.apply({ op: "noop" } as never).catch((e: unknown) => e);
    await flush();
    vi.advanceTimersByTime(1_500);
    expect(seen).toEqual([0]);
    k.w().answer({ ok: false, error: "that shape is too small" } as never);
    expect((await a) as Error).toHaveProperty("message", "that shape is too small");
    expect(seen).toEqual([0, null]);
    expect(k.c.busySince()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a request that answers within the second is never told at all", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    const seen: (number | null)[] = [];
    k.c.onBusy = (since) => seen.push(since);
    for (let i = 0; i < 5; i++) {
      const p = k.c.apply({ op: "noop" } as never);
      await flush();
      vi.advanceTimersByTime(300);
      answerId(k.w(), k.w().last().id);
      await p;
    }
    vi.advanceTimersByTime(5_000);
    expect(seen).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a request sent behind a long one counts from when that one answered, not from when it was sent", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    const seen: (number | null)[] = [];
    k.c.onBusy = (since) => seen.push(since);
    const a = k.c.apply({ op: "noop" } as never);
    await flush();
    vi.advanceTimersByTime(1_000);
    // A hover's pick, sent while the long edit runs.
    const b = k.c.apply({ op: "noop" } as never);
    await flush();
    expect(k.c.busySince()).toBe(0);
    vi.advanceTimersByTime(2_000);
    const [first, second] = k.w().posted.map((r) => r.id);
    answerId(k.w(), first);
    await a;
    // The pick starts now: it has not waited a second, so the mark goes.
    expect(k.c.busySince()).toBe(3_000);
    expect(seen).toEqual([0, null]);
    vi.advanceTimersByTime(100);
    answerId(k.w(), second);
    await b;
    vi.advanceTimersByTime(5_000);
    expect(seen).toEqual([0, null]);
  });

  it("counts from the rebuild after a restart, and nothing is left waiting once it answers", async () => {
    vi.useFakeTimers({ now: 5_000 });
    const k = client();
    const seen: (number | null)[] = [];
    k.c.onBusy = (since) => seen.push(since);
    const a = k.c.apply({ op: "noop" } as never).catch((e: unknown) => e);
    await flush();
    vi.advanceTimersByTime(1_500);
    expect(seen).toEqual([5_000]);
    void k.c.cancel("cancelled by you");
    await flush();
    expect(await a).toBeInstanceOf(KernelRestarted);
    // The refused request is gone; the rebuild in the new worker is what runs now.
    expect(k.c.busySince()).toBe(6_500);
    vi.advanceTimersByTime(1_000);
    expect(seen).toEqual([5_000, null, 6_500]);
    k.w().answer({ ok: true, scene });
    await flush();
    expect(k.c.busySince()).toBeNull();
    expect(seen).toEqual([5_000, null, 6_500, null]);
  });

  it("a kernel given up on ends the wait for good: nothing left showing, no timer left", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    const seen: (number | null)[] = [];
    k.c.onBusy = (since) => seen.push(since);
    void k.c.apply({ op: "noop" } as never).catch(() => undefined);
    await flush();
    vi.advanceTimersByTime(1_500);
    expect(seen).toEqual([0]);
    // Every worker fails, the rebuilds too, until the client gives up (as in the test above).
    for (let i = 0; i < 4; i++) {
      k.w().onerror?.({ message: "will not load", preventDefault() {} } as unknown as ErrorEvent);
      await flush();
      if (i < 3) {
        k.w().onerror?.({ message: "will not load", preventDefault() {} } as unknown as ErrorEvent);
        await flush();
      }
    }
    expect(k.restarts[k.restarts.length - 1].error).toMatch(/failed \d times in half a minute/);
    vi.advanceTimersByTime(5_000);
    expect(seen.at(-1)).toBeNull();
    expect(k.c.busySince()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no wait timed once it is disposed of", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    const seen: (number | null)[] = [];
    k.c.onBusy = (since) => seen.push(since);
    void k.c.apply({ op: "noop" } as never).catch(() => undefined);
    await flush();
    k.c.dispose();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5_000);
    expect(seen).toEqual([]);
  });

  it("tests can make the next edit keep the kernel busy, once, and no other request", async () => {
    const k = client();
    k.c.stallNextEditForTest(2_500);
    void k.c.undo().catch(() => undefined);
    await flush();
    expect(k.w().last()).toMatchObject({ kind: "undo" });
    expect(k.w().last()).not.toHaveProperty("stallForTest");
    void k.c.apply({ op: "noop" } as never).catch(() => undefined);
    await flush();
    expect(k.w().last()).toMatchObject({ kind: "apply", stallForTest: 2_500 });
    void k.c.apply({ op: "noop" } as never).catch(() => undefined);
    await flush();
    expect(k.w().last()).not.toHaveProperty("stallForTest");
  });
});

// Lane 107 (#158, #169): the Cancel on an import or an open belongs to that request
// (CancelHandle). While the worker runs it, the Cancel stops it as before; before that, it is
// dropped and never sent, and nothing else is touched: not an edit it waits behind (#158), not
// the rebuild after an earlier Cancel (#169: a Cancel there refused the rebuild's own request,
// and two of them gave the model up and started a new document); after its answer, nothing.
describe("#158, #169: a Cancel stops only its own import or open", () => {
  type K = ReturnType<typeof client>;
  const answerId = (w: FakeWorker, id: number, r: Partial<WorkerResponse> = {}) =>
    w.onmessage?.({ data: { id, ok: true, outcome: {}, scene, ...r } as unknown as WorkerResponse } as MessageEvent<WorkerResponse>);
  const kinds = (w: FakeWorker) => w.posted.map((p) => p.kind);
  /** An import with its Cancel, and how it ended ("ok", or the error's class). */
  function importing(k: K, name = "a.stl") {
    const cancel = new CancelHandle();
    let end: string | null = null;
    const p = k.c.importFile(name, new Uint8Array(4), {}, cancel).then(
      () => (end = "ok"),
      (e: Error) => (end = e.name),
    );
    return { cancel, p, end: () => end };
  }
  /** An edit sent to the worker and not yet answered. */
  async function longEdit(k: K) {
    let end: string | null = null;
    const p = k.c.apply({ op: "noop" } as never).then(
      () => (end = "ok"),
      (e: Error) => (end = e.name),
    );
    await flush();
    const id = k.w().last().id;
    return { id, p, end: () => end };
  }

  it("Cancel while the worker runs the import stops it as before: refused, rebuilt from the log, not counted", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    await applied(k, '{"op":"a"}');
    for (let i = 0; i < 5; i++) {
      const first = k.w();
      const a = importing(k);
      await flush();
      expect(first.last().kind).toBe("importFile");
      expect(a.cancel.state).toBe("running");
      expect(a.cancel.cancel("cancelled by you")).toBe("stopped");
      await a.p;
      expect(a.end()).toBe("KernelRestarted");
      expect(first.terminated).toBe(true);
      expect(k.w().last()).toMatchObject({ kind: "replay", json: '[{"op":"a"}]' });
      // More clicks on the same Cancel, while the model is rebuilt: nothing more.
      expect(a.cancel.cancel("cancelled by you")).toBe("nothing");
      k.w().answer({ ok: true, scene });
      await flush();
      expect(k.restarts.at(-1)).toEqual({ reason: "cancelled by you", scene });
    }
    expect(k.restarts).toHaveLength(5);
    expect(k.c.restarts).toBe(5);
    expect(k.c.givenUp).toBe(false);
    expect(k.c.logTexts()).toEqual(['{"op":"a"}']);
  });

  it("#158: an import waiting behind a long edit is dropped: never sent, and the edit is not touched", async () => {
    const k = client();
    const edit = await longEdit(k);
    const a = importing(k);
    await flush();
    // It waits for the edit's answer before it is sent.
    expect(kinds(k.w())).toEqual(["apply"]);
    expect(a.cancel.state).toBe("waiting");
    expect(a.cancel.cancel("cancelled by you")).toBe("dropped");
    await a.p;
    expect(a.end()).toBe("RequestDropped");
    // The edit carries on and lands; the import never reaches the kernel.
    expect(k.w().terminated).toBe(false);
    answerId(k.w(), edit.id, { logSync: { from: 0, tail: ['{"op":"edit"}'] } });
    await edit.p;
    expect(edit.end()).toBe("ok");
    await flush();
    expect(kinds(k.w())).toEqual(["apply"]);
    expect(k.made).toHaveLength(1);
    expect(k.restarts).toEqual([]);
    expect(k.c.restarts).toBe(0);
    expect(k.c.logTexts()).toEqual(['{"op":"edit"}']);
    expect(k.c.busySince()).toBeNull();
  });

  it("an open waiting behind an edit is dropped the same way", async () => {
    const k = client();
    const edit = await longEdit(k);
    const cancel = new CancelHandle();
    const p = k.c.openShz(new Uint8Array(4), cancel).catch((e: unknown) => e);
    await flush();
    expect(cancel.cancel("cancelled by you")).toBe("dropped");
    expect(await p).toBeInstanceOf(RequestDropped);
    answerId(k.w(), edit.id);
    await edit.p;
    await flush();
    expect(kinds(k.w())).toEqual(["apply"]);
    expect(k.c.restarts).toBe(0);
  });

  it("without its Cancel, an import waiting behind an edit is sent once that edit is answered, and later requests go behind it", async () => {
    const k = client();
    const edit = await longEdit(k);
    const a = importing(k);
    await flush();
    const v = k.c.version();
    await flush();
    expect(kinds(k.w())).toEqual(["apply"]);
    answerId(k.w(), edit.id);
    await flush();
    expect(kinds(k.w())).toEqual(["apply", "importFile", "version"]);
    expect(a.cancel.state).toBe("running");
    const [, imp, ver] = k.w().posted;
    answerId(k.w(), imp.id);
    answerId(k.w(), ver.id, { version: "1" });
    await a.p;
    expect(a.end()).toBe("ok");
    await expect(v).resolves.toBe("1");
    // Answered: its Cancel, clicked late, does nothing.
    expect(a.cancel.cancel("cancelled by you")).toBe("nothing");
    expect(k.made).toHaveLength(1);
  });

  it("a Cancel arriving just after the answer does nothing, even before anything else has run", async () => {
    const k = client();
    const a = importing(k);
    await flush();
    k.w().answer({ ok: true, outcome: {} as never, scene });
    // The same turn as the answer: the client already has it.
    expect(a.cancel.cancel("cancelled by you")).toBe("nothing");
    await a.p;
    expect(a.end()).toBe("ok");
    expect(k.made).toHaveLength(1);
    expect(k.c.restarts).toBe(0);
  });

  it("a Cancel arriving just before the answer stops the import; the answer that follows is ignored", async () => {
    const k = client();
    const a = importing(k);
    await flush();
    const old = k.w();
    expect(a.cancel.cancel("cancelled by you")).toBe("stopped");
    old.answer({ ok: true, outcome: {} as never, scene, logSync: { from: 0, tail: ['{"op":"import"}'] } });
    await a.p;
    expect(a.end()).toBe("KernelRestarted");
    expect(k.made).toHaveLength(2);
    expect(k.c.logTexts()).toEqual([]);
  });

  for (const n of [1, 2, 5]) {
    it(`#169: ${n} import${n > 1 ? "s" : ""} cancelled while the model is rebuilt after a Cancel: each dropped, the rebuild left alone, the model kept`, async () => {
      vi.useFakeTimers({ now: 0 });
      const k = client();
      await applied(k, '{"op":"sphere"}');
      const hung = importing(k, "hung.stl");
      await flush();
      expect(hung.cancel.cancel("cancelled by you")).toBe("stopped");
      await hung.p;
      const rebuilding = k.w();
      expect(kinds(rebuilding)).toEqual(["replay"]);
      for (let i = 0; i < n; i++) {
        const b = importing(k, `b${i}.stl`);
        await flush();
        expect(b.cancel.state).toBe("waiting");
        expect(b.cancel.cancel("cancelled by you")).toBe("dropped");
        await b.p;
        expect(b.end()).toBe("RequestDropped");
      }
      // The rebuild's request was never refused, and no worker was replaced or counted.
      expect(rebuilding.terminated).toBe(false);
      expect(kinds(rebuilding)).toEqual(["replay"]);
      expect(k.made).toHaveLength(2);
      expect(k.c.restarts).toBe(1);
      rebuilding.answer({ ok: true, scene });
      await flush();
      expect(k.restarts).toEqual([{ reason: "cancelled by you", scene }]);
      expect(k.c.logTexts()).toEqual(['{"op":"sphere"}']);
      expect(kinds(rebuilding)).toEqual(["replay"]);
      const v = k.c.version();
      await flush();
      rebuilding.answer({ ok: true, version: "1" });
      await expect(v).resolves.toBe("1");
      expect(k.c.givenUp).toBe(false);
    });
  }

  it("two imports, the first running: Cancel on the second drops it and leaves the first; Cancel on the first then stops it", async () => {
    const k = client();
    const a = importing(k, "a.stl");
    await flush();
    const b = importing(k, "b.stl");
    await flush();
    expect(kinds(k.w())).toEqual(["importFile"]);
    expect(b.cancel.cancel("cancelled by you")).toBe("dropped");
    await b.p;
    expect(b.end()).toBe("RequestDropped");
    expect(k.made).toHaveLength(1);
    expect(a.cancel.state).toBe("running");
    expect(a.cancel.cancel("cancelled by you")).toBe("stopped");
    await a.p;
    expect(a.end()).toBe("KernelRestarted");
    k.w().answer({ ok: true, scene });
    await flush();
    // b was never sent, to either worker.
    expect(k.made.flatMap(kinds)).toEqual(["importFile", "init"]);
    expect(k.c.restarts).toBe(1);
  });

  it("two imports, the first running: Cancel on the first stops it; the second, waiting, then drops at its own Cancel", async () => {
    const k = client();
    const a = importing(k, "a.stl");
    await flush();
    const b = importing(k, "b.stl");
    await flush();
    expect(a.cancel.cancel("cancelled by you")).toBe("stopped");
    await a.p;
    // b was not sent, so it was not refused with a: it waits for the rebuild.
    expect(b.end()).toBeNull();
    expect(b.cancel.state).toBe("waiting");
    expect(b.cancel.cancel("cancelled by you")).toBe("dropped");
    await b.p;
    expect(b.end()).toBe("RequestDropped");
    const rebuilding = k.w();
    expect(rebuilding.terminated).toBe(false);
    rebuilding.answer({ ok: true, scene });
    await flush();
    expect(k.made.flatMap(kinds)).toEqual(["importFile", "init"]);
    expect(k.restarts).toEqual([{ reason: "cancelled by you", scene }]);
  });

  it("two imports, the first running: Cancel on the first only; the second runs after the rebuild", async () => {
    const k = client();
    const a = importing(k, "a.stl");
    await flush();
    const b = importing(k, "b.stl");
    await flush();
    expect(a.cancel.cancel("cancelled by you")).toBe("stopped");
    await a.p;
    k.w().answer({ ok: true, scene });
    await flush();
    expect(kinds(k.w())).toEqual(["init", "importFile"]);
    expect(b.cancel.state).toBe("running");
    k.w().answer({ ok: true, outcome: {} as never, scene });
    await b.p;
    expect(b.end()).toBe("ok");
  });

  it("a Cancel clicked before its import reached the client: never sent", async () => {
    const k = client();
    const cancel = new CancelHandle();
    expect(cancel.cancel("cancelled by you")).toBe("dropped");
    await expect(k.c.importFile("a.stl", new Uint8Array(4), {}, cancel)).rejects.toBeInstanceOf(RequestDropped);
    await expect(k.c.importSkp("a.skp", new Uint8Array(4), cancel)).rejects.toBeInstanceOf(RequestDropped);
    expect(k.w().posted).toEqual([]);
  });

  it("a worker that dies while an import waits behind an edit: the edit is refused, the import waits for the rebuild and is then sent", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    const edit = await longEdit(k);
    const a = importing(k);
    await flush();
    k.w().onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
    await edit.p;
    expect(edit.end()).toBe("KernelRestarted");
    expect(a.end()).toBeNull();
    expect(kinds(k.w())).toEqual(["init"]);
    k.w().answer({ ok: true, scene });
    await flush();
    expect(kinds(k.w())).toEqual(["init", "importFile"]);
    expect(a.cancel.state).toBe("running");
    expect(k.restarts).toEqual([{ reason: "the kernel worker failed (boom)", scene }]);
  });

  it("an edit that traps while an import waits behind it: the import is not sent to the worker being replaced; it waits for the rebuild", async () => {
    const k = client();
    await applied(k, '{"op":"a"}');
    const edit = await longEdit(k);
    const a = importing(k);
    await flush();
    const old = k.w();
    answerId(old, edit.id, { ok: false, error: "RuntimeError: unreachable", fatal: true } as never);
    await edit.p;
    expect(edit.end()).toBe("KernelRestarted");
    await flush();
    expect(kinds(old)).toEqual(["apply", "apply"]);
    expect(a.end()).toBeNull();
    expect(kinds(k.w())).toEqual(["replay"]);
    k.w().answer({ ok: true, scene });
    await flush();
    expect(kinds(k.w())).toEqual(["replay", "importFile"]);
    expect(a.cancel.state).toBe("running");
  });

  it("a kernel given up on while an import waits refuses it with the words to reload, and leaves no wait", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    const boom = () => k.w().onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
    for (let i = 0; i < 3; i++) {
      boom();
      await flush();
      k.w().answer({ ok: true, scene });
      await flush();
    }
    const edit = await longEdit(k);
    const a = importing(k);
    await flush();
    boom();
    await flush();
    await edit.p;
    await a.p;
    expect(edit.end()).toBe("KernelUnavailableError");
    expect(a.end()).toBe("KernelUnavailableError");
    expect(a.cancel.cancel("cancelled by you")).toBe("nothing");
    expect(k.c.givenUp).toBe(true);
    expect(k.c.busySince()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a request past its deadline while an import waits behind it: the import is sent to the fresh worker after the rebuild, with its own deadline from then", async () => {
    vi.useFakeTimers({ now: 0 });
    const k = client();
    const edit = await longEdit(k);
    const a = importing(k);
    await flush();
    await vi.advanceTimersByTimeAsync(DEADLINES.default + 1);
    await edit.p;
    expect(edit.end()).toBe("KernelRestarted");
    k.w().answer({ ok: true, scene });
    await flush();
    expect(kinds(k.w())).toEqual(["init", "importFile"]);
    // Its deadline runs from when it was sent.
    await vi.advanceTimersByTimeAsync(DEADLINES.importFile - 1);
    expect(a.end()).toBeNull();
    await vi.advanceTimersByTimeAsync(2);
    await a.p;
    expect(a.end()).toBe("KernelRestarted");
  });
});
