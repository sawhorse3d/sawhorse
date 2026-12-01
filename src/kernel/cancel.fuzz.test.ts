// Lane 107 (#158, #169): random orders of events against the kernel client, checked step by
// step against a small model of it written from the stated rules, not from the code: requests
// (edits, reads, imports and opens, some with their Cancel), Cancels of requests waiting,
// running and finished, the old cancel(), answers, refusals, traps, workers that die, requests
// past their deadline, and the clock moving on. The seed is fixed, so it cannot fail by chance.
//
// The rules the model holds (W1 to W4 of lane 107, and lanes 16, 106 before it):
// - a request with a Cancel is sent only when nothing sent before it is waiting for its answer
//   and no rebuild is running; while one waits, every other request waits behind it;
// - its Cancel drops it while it waits (never sent, nothing else touched, nothing counted),
//   stops it by a restart while the worker runs it (counted in `restarts`, not toward the
//   limit), and does nothing once it has its answer;
// - the old cancel() restarts as a Cancel does, and does nothing during a rebuild;
// - a trap, a worker that dies and a request past its deadline restart and are counted: past
//   three in half a minute the kernel is given up; during a rebuild they refuse the rebuild's
//   request, and a log lost twice is given up for a new document (lostReplays).
import { afterEach, describe, expect, it, vi } from "vitest";
import { CancelHandle } from "./cancel";
import { DEADLINES, KernelClient } from "./client";
import type { SceneData, WorkerRequest, WorkerResponse } from "./types";

const scene = { state: { log_len: 0 } } as unknown as SceneData;
const SEED = 107_000;
const ORDERS = 3_000;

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
}

/** A small fixed-seed generator (mulberry32). */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Kind = "version" | "apply" | "replay" | "import" | "importC" | "openC";
const WITH_CANCEL: Kind[] = ["importC", "openC"];
const DEADLINE: Record<Kind, number> = { version: DEADLINES.default, apply: DEADLINES.default, replay: DEADLINES.replay, import: DEADLINES.importFile, importC: DEADLINES.importFile, openC: DEADLINES.openShz };
type Phase = "waiting" | "running" | "finished" | "dropped";

// ---- the model ----
type Sent = { tag: number; kind: Kind | "rebuild-replay" | "rebuild-init"; deadline: number; slot: number };
class Model {
  dead = false;
  restarting = false;
  restarts = 0;
  recent: number[] = [];
  mirror = 0;
  slots = 0;
  sent: Sent[] = [];
  /** Not sent yet, in the order made. */
  parked: { tag: number; kind: Kind }[] = [];
  status = new Map<number, string>();
  phase = new Map<number, Phase>();
  /** One entry per time the app is told of a restart: whether it carries an error. */
  told: boolean[] = [];
  useLog = false;
  /** This rebuild gave its log up (and says why when it is done). */
  lostLog = false;
  lost = 0;
  /** Failures that are not a Cancel: traps, deaths, deadlines, a rebuild refused. */
  failures = 0;

  private settle(tag: number, how: string) {
    this.status.set(tag, how);
    if (this.phase.has(tag) && this.phase.get(tag) !== "dropped") this.phase.set(tag, "finished");
  }
  private count(t: number): boolean {
    this.recent = this.recent.filter((x) => t - x < 30_000);
    this.recent.push(t);
    if (this.recent.length <= 3) return true;
    this.dead = true;
    this.refuseAll("KernelUnavailableError");
    this.told.push(true);
    return false;
  }
  private refuseAll(how: string) {
    for (const s of this.sent) if (s.tag >= 0) this.settle(s.tag, how);
    this.sent = [];
  }
  private post(tag: number, kind: Kind, t: number) {
    this.sent.push({ tag, kind, deadline: t + DEADLINE[kind], slot: this.slots++ });
    this.status.set(tag, "sent");
    if (this.phase.has(tag)) this.phase.set(tag, "running");
  }
  /** Send what may be sent now. */
  pump(t: number) {
    if (this.dead) {
      for (const p of this.parked) this.settle(p.tag, "KernelUnavailableError");
      this.parked = [];
      return;
    }
    if (this.restarting) return;
    for (;;) {
      const first = this.parked.find((p) => WITH_CANCEL.includes(p.kind));
      if (first) {
        if (this.sent.length > 0) return;
        this.parked = this.parked.filter((p) => p !== first);
        this.post(first.tag, first.kind, t);
        continue;
      }
      for (const p of this.parked) this.post(p.tag, p.kind, t);
      this.parked = [];
      return;
    }
  }
  request(tag: number, kind: Kind, t: number) {
    if (WITH_CANCEL.includes(kind)) this.phase.set(tag, "waiting");
    this.status.set(tag, "parked");
    this.parked.push({ tag, kind });
    this.pump(t);
  }
  private rebuildSend(t: number) {
    this.sent.push({ tag: -1, kind: this.useLog ? "rebuild-replay" : "rebuild-init", deadline: t + (this.useLog ? DEADLINES.replay : DEADLINES.default), slot: this.slots++ });
  }
  /** A restart: asked (a Cancel) or a failure. */
  failure(t: number, asked: boolean) {
    if (this.dead) return;
    if (!asked) this.failures++;
    if (this.restarting) {
      // Only a failure reaches here: no Cancel touches a rebuild.
      expect(asked).toBe(false);
      this.refuseAll("KernelRestarted");
      this.rebuildLost(t);
      return;
    }
    this.restarts++;
    if (!asked && !this.count(t)) {
      this.pump(t);
      return;
    }
    this.refuseAll("KernelRestarted");
    this.restarting = true;
    this.useLog = this.mirror > 0;
    this.lostLog = false;
    this.lost = 0;
    this.slots = 0;
    this.rebuildSend(t);
  }
  private rebuildLost(t: number) {
    if (this.useLog && !(++this.lost < 2)) {
      this.useLog = false;
      this.lostLog = true;
    }
    this.restarts++;
    if (!this.count(t)) {
      this.restarting = false;
      this.pump(t);
      return;
    }
    this.slots = 0;
    this.rebuildSend(t);
  }
  /** The person's Cancel on request `tag`. */
  cancel(tag: number, t: number): string {
    const ph = this.phase.get(tag);
    if (ph === "waiting") {
      this.parked = this.parked.filter((p) => p.tag !== tag);
      this.phase.set(tag, "dropped");
      this.status.set(tag, "RequestDropped");
      this.pump(t);
      return "dropped";
    }
    if (ph === "running" && this.sent.some((s) => s.tag === tag) && !this.restarting && !this.dead) {
      this.failure(t, true);
      return "stopped";
    }
    return "nothing";
  }
  oldCancel(t: number) {
    if (this.dead || this.restarting) return;
    this.failure(t, true);
  }
  answer(s: Sent, how: "ok" | "refuse" | "trap", t: number) {
    this.sent = this.sent.filter((x) => x !== s);
    if (s.tag >= 0) {
      if (how === "ok") {
        this.settle(s.tag, "ok");
        if (s.kind === "apply") this.mirror++;
      } else if (how === "refuse") this.settle(s.tag, "KernelRefusal");
      else {
        this.failure(t, false);
        this.settle(s.tag, this.dead ? "KernelUnavailableError" : "KernelRestarted");
      }
      this.pump(t);
      return;
    }
    // The rebuild's own request: refused or trapped, it is the kernel's own failure.
    if (how !== "ok") this.failures++;
    if (how === "ok") {
      this.told.push(this.lostLog);
      this.restarting = false;
      this.pump(t);
    } else if (how === "refuse") {
      if (this.useLog) {
        this.useLog = false;
        this.lostLog = true;
        this.rebuildSend(t);
      } else {
        this.told.push(true);
        this.restarting = false;
        this.pump(t);
      }
    } else this.rebuildLost(t);
  }
}

/** Bytes that carry the request's number, to find it among what was sent. */
const tagged = (t: number) => new Uint8Array(new Uint32Array([t]).buffer);
function tagOf(p: WorkerRequest): number | null {
  const b = (p as { bytes?: Uint8Array }).bytes;
  return b && b.byteLength === 4 ? new Uint32Array(b.slice().buffer)[0] : null;
}

const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};

const ADVANCE = [0, 100, 1_000, 15_000, 29_999, 30_000, 31_000, 60_000, 121_000, 181_000, 301_000];

async function order(seed: number, log: string[]) {
  const rnd = random(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const made: FakeWorker[] = [];
  const c = new KernelClient(() => {
    const w = new FakeWorker();
    made.push(w);
    return w as unknown as Worker;
  });
  const told: boolean[] = [];
  c.onRestart = (i) => told.push(i.error !== undefined);
  const busy: (number | null)[] = [];
  c.onBusy = (b) => busy.push(b);
  const results = new Map<number, string>();
  const handles = new Map<number, CancelHandle>();
  const m = new Model();
  let now = Date.now();
  let tag = 0;
  const fail = (what: string) => `seed ${seed}, after ${what}:\n${log.join("\n")}`;

  const check = (what: string) => {
    expect(c.givenUp, fail(what)).toBe(m.dead);
    expect(c.restarts, fail(what)).toBe(m.restarts);
    expect(told, fail(what)).toEqual(m.told);
    for (const [t, st] of m.status) {
      const got = results.get(t);
      if (st === "parked" || st === "sent") expect(got, fail(`${what}: request ${t} should still wait (${st})`)).toBeUndefined();
      else expect(got, fail(`${what}: request ${t}`)).toBe(st);
    }
    for (const [t, ph] of m.phase) expect(handles.get(t)!.state, fail(`${what}: request ${t}'s Cancel`)).toBe(ph);
    // W2: a request dropped by its Cancel was never sent, to any worker.
    for (const [t, ph] of m.phase)
      if (ph === "dropped") expect(made.some((w) => w.posted.some((p) => tagOf(p) === t)), fail(`${what}: dropped ${t} was sent`)).toBe(false);
    // W4: with no failure of its own, nothing is ever given up: no history, no kernel.
    if (m.failures === 0) {
      expect(c.givenUp, fail(what)).toBe(false);
      expect(told.every((e) => !e), fail(what)).toBe(true);
    }
  };

  const deliver = (s: Sent, how: "ok" | "refuse" | "trap") => {
    const w = made[made.length - 1];
    const id = w.posted[s.slot].id;
    let r: Record<string, unknown>;
    if (how === "ok") {
      r = { ok: true, outcome: {}, scene, version: "1" };
      if (s.kind === "apply") r.logSync = { from: m.mirror, tail: ['{"op":"x"}'] };
    } else if (how === "refuse") r = { ok: false, error: "refused" };
    else r = { ok: false, error: "RuntimeError: unreachable", fatal: true };
    w.onmessage?.({ data: { id, ...r } } as unknown as MessageEvent<WorkerResponse>);
  };

  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      let next: Sent | null = null;
      for (const s of m.sent) if (!next || s.deadline < next.deadline) next = s;
      if (next && next.deadline <= end) {
        await vi.advanceTimersByTimeAsync(next.deadline - now);
        now = next.deadline;
        m.failure(now, false);
        await flush();
        log.push(`  deadline of ${next.tag} @${now}`);
        check(`the deadline @${now}`);
        continue;
      }
      await vi.advanceTimersByTimeAsync(end - now);
      now = end;
      await flush();
      return;
    }
  };

  const n = 5 + Math.floor(rnd() * 40);
  for (let i = 0; i < n; i++) {
    const r = rnd();
    let what: string;
    if (r < 0.28) {
      const kind = pick<Kind>(["version", "apply", "replay", "import", "importC", "importC", "openC", "openC"]);
      const t = ++tag;
      what = `request ${t} ${kind}`;
      const h = WITH_CANCEL.includes(kind) ? new CancelHandle() : undefined;
      if (h) handles.set(t, h);
      const p: Promise<unknown> =
        kind === "version" ? c.version() : kind === "apply" ? c.apply({ op: "noop" } as never) : kind === "replay" ? c.replay("[]") : kind === "openC" ? c.openShz(tagged(t), h) : c.importFile(`t${t}`, tagged(t), {}, h);
      p.then(
        () => results.set(t, "ok"),
        (e: Error) => results.set(t, e.name),
      );
      m.request(t, kind, now);
    } else if (r < 0.44) {
      const ts = [...handles.keys()];
      if (!ts.length) {
        what = "cancel (none)";
      } else {
        const t = pick(ts);
        const expected = m.cancel(t, now);
        const got = handles.get(t)!.cancel("cancelled by you");
        what = `cancel ${t} (${m.phase.get(t)}): ${got}`;
        expect(got, fail(what)).toBe(expected);
      }
    } else if (r < 0.48) {
      what = "old cancel()";
      m.oldCancel(now);
      void c.cancel("cancelled by you");
    } else if (r < 0.56) {
      what = "the worker dies";
      m.failure(now, false);
      made[made.length - 1].onerror?.({ message: "boom", preventDefault() {} } as unknown as ErrorEvent);
    } else if (r < 0.84) {
      if (!m.sent.length) what = "answer (none)";
      else {
        const s = pick(m.sent);
        const how = pick<"ok" | "refuse" | "trap">(["ok", "ok", "ok", "ok", "refuse", "trap"]);
        what = `answer ${s.tag} ${s.kind}: ${how}`;
        deliver(s, how);
        m.answer(s, how, now);
      }
    } else if (r < 0.97) {
      const ms = pick(ADVANCE);
      log.push(`advance ${ms}`);
      await advance(ms);
      check(`advance ${ms}`);
      continue;
    } else {
      what = "an old worker's late error";
      if (made.length > 1) made[0].onerror?.({ message: "old", preventDefault() {} } as unknown as ErrorEvent);
    }
    log.push(what);
    await flush();
    check(what);
  }

  // Quiet: answer everything in turn, then let the clock run past every deadline.
  for (let k = 0; k < 500 && (m.sent.length || m.parked.length || m.restarting); k++) {
    const s = m.sent[0];
    if (!s) break;
    deliver(s, "ok");
    m.answer(s, "ok", now);
    await flush();
  }
  log.push("quiet");
  check("quiet");
  expect(m.sent).toEqual([]);
  expect(m.parked).toEqual([]);
  expect(m.restarting).toBe(false);
  await advance(10 * 60_000);
  check("the end");
  // Every promise settled, no wait left showing, no timer left.
  for (let t = 1; t <= tag; t++) expect(results.has(t), fail(`request ${t} never settled`)).toBe(true);
  expect(busy.at(-1) ?? null, fail("a wait left showing")).toBeNull();
  expect(busy.reduce((a: number, b) => a + (b === null ? -1 : 1), 0), fail("waits told and ended")).toBe(0);
  expect(vi.getTimerCount(), fail("timers left")).toBe(0);
  return { tag, failures: m.failures, restarts: m.restarts, dead: m.dead, dropped: [...m.phase.values()].filter((p) => p === "dropped").length, stopped: told.length };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("#158, #169: random orders of requests, Cancels and failures", () => {
  it(`${ORDERS} orders from seed ${SEED} keep to the model, and every promise settles`, { timeout: 120_000 }, async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const seen = { dropped: 0, withRestart: 0, dead: 0, cancelOnly: 0 };
    for (let i = 0; i < ORDERS; i++) {
      const log: string[] = [];
      const r = await order(SEED + i, log);
      seen.dropped += r.dropped;
      if (r.restarts > 0) seen.withRestart++;
      if (r.dead) seen.dead++;
      if (r.failures === 0 && r.restarts > 0) seen.cancelOnly++;
    }
    // The orders reach what they are for (counts from this seed; they change only with the code).
    expect(seen.dropped).toBeGreaterThan(500);
    expect(seen.withRestart).toBeGreaterThan(500);
    expect(seen.dead).toBeGreaterThan(50);
    expect(seen.cancelOnly).toBeGreaterThan(50);
  });
});
