// Promise wrapper around the kernel worker, which holds the persistent document.
//
// Lane 16, containment: the client keeps the document's op log (each answer brings the
// entries it does not have, `logSync`), so when the worker fails it can start a fresh one
// and rebuild the document from that log, undo history included. It does so when the kernel
// itself fails (a trap: a Rust panic or out of memory, answered as `fatal`), when the worker
// dies (a JavaScript error escaping it), when a request runs past its deadline (a hung
// import), and when the person cancels a long request. The request that failed is refused
// (KernelRestarted: it changed nothing), requests waiting behind it run on the new worker,
// and `onRestart` tells the app (which says so). A log that does not rebuild gives way to a new
// document (`RestartInfo.instead`, #204). A kernel that keeps failing is given up on:
// the request that met that (#155) and every later one are refused with KernelUnavailableError,
// whose words say to reload the page.
//
// Lane 107 (#158, #169): the Cancel on an import or an open is that request's own
// (CancelHandle, src/kernel/cancel.ts). Such a request is handed to the worker only when
// nothing sent before it is still waiting for its answer, and every other request waits behind
// it meanwhile, so once sent it is the one the worker runs: its Cancel stops it by a restart.
// Before that it is dropped, and nothing else is touched; a rebuild is never refused by a Cancel.
import { RequestDropped, type CancelHandle } from "./cancel";
import type { FaceInfo, CutList, CutOptions, Nesting, NestOptions, ExportFormat, ExportOptions, ImportOptions, Inference, InferQuery, InsideOf, KernelOp, LibraryEntry, OffsetPreview, OffsetSource, OpOutcome, Picked, PickQuery, RegionRange, RequestBody, SceneData, SceneGraph, StockSet, UvXform, V3, WorkerRequest, WorkerResponse } from "./types";

export class KernelUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KernelUnavailableError";
  }
}

/** A typed kernel refusal: the document is unchanged. */
export class KernelRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KernelRefusal";
  }
}

/** The kernel was restarted while a request was running: the request changed nothing. Its
 * words say that the model was rebuilt, which is not known yet when the request is refused. */
export class KernelRestarted extends Error {
  /** #203: settles once the rebuild has ended, after `onRestart` was told, with what it was
   * told. Never rejects. */
  readonly ended: Promise<RestartInfo | null>;
  constructor(message: string, ended: Promise<RestartInfo | null>) {
    super(message);
    this.name = "KernelRestarted";
    this.ended = ended;
  }
}

/** A request waiting for its answer; `at`: when it was sent (Date.now(), #144). */
type Pending = { resolve: (r: WorkerResponse) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> | null; kind: string; at: number };

/** #144: how long a request waits for its answer before the app says something is running (ms). */
export const BUSY_AFTER_MS = 1_000;

/** How long a request may run before the worker is taken for hung and replaced (ms). */
export const DEADLINES: Record<string, number> = { importFile: 180_000, importSkp: 180_000, openShz: 180_000, replay: 300_000, default: 120_000 };

/** Why the kernel was restarted, for the app. */
export interface RestartInfo {
  /** What happened, in plain words. */
  reason: string;
  /** The rebuilt document's scene, or null when it could not be rebuilt (a fresh one is shown). */
  scene: SceneData | null;
  /** The rebuild's own error, when it failed. */
  error?: string;
  /** #204: set when `scene` is a new document's, in place of one that could not be rebuilt:
   * the stock set it was made in, and the log that did not rebuild. */
  instead?: { set: StockSet; lost: readonly string[] };
}

export interface EditResult {
  outcome: OpOutcome;
  scene: SceneData;
  /** #201: the regions of every sketch have new ids, the outcome's own are of before. */
  renumbered?: boolean;
}

export class KernelClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  /** The document's op log, one JSON text per op, kept in step with the worker's. */
  private mirror: string[] = [];
  /** Set while a fresh worker is being started and the document rebuilt in it. */
  private restarting: Promise<void> | null = null;
  /** #203: the end of the last restart (KernelRestarted.ended). */
  private ended: Promise<RestartInfo | null> = Promise.resolve(null);
  /** #201: where the ids of sketch regions stood with the last of those entries, for the
   * document rebuilt from them to go on from there. */
  private regions: RegionRange | undefined;
  /** #58: the stock set the last new document was started in, for a new document a rebuild
   * falls back to when the log cannot be replayed. */
  private set: StockSet = "inch";
  /** Restarts so far, a Cancel's included (tests read it). */
  restarts = 0;
  /** What the app was last told of the restart going on. */
  private lastTold: RestartInfo | null = null;
  /** Told after every restart (the app shows the rebuilt scene and says what happened). */
  onRestart: ((info: RestartInfo) => void) | null = null;
  /** Restart times in the last half minute, and why the kernel was given up on. */
  private recent: number[] = [];
  private dead: string | null = null;
  /** Tests: the next import fails inside the kernel the way a panic would. */
  private failNext: string | null = null;
  /** Tests (lane 28): the next save is refused by its read-back check. */
  private failSave = false;
  /** Tests (#144): the next edit keeps the worker busy this long first (ms). */
  private stallNext = 0;
  /** Tests (#201): the kernel starts its op log over with the next edit. */
  private startLogOver = false;
  /** Tests (#204): the log of the next rebuild ends in a step the kernel refuses. */
  private failRebuild = false;
  /** #144: told when a request has waited BUSY_AFTER_MS for its answer (when its wait began,
   * Date.now()), and told null when that wait ends. A request answered sooner is never told,
   * so the app draws nothing for the many short ones (a hover's pick). */
  onBusy: ((since: number | null) => void) | null = null;
  /** When the worker last answered: a request sent before that and
   * still waiting began its own turn then, the worker answering in turn. */
  private freedAt = 0;
  /** The wait being timed, and whether the app has been told of it. */
  private watched: number | null = null;
  private told = false;
  private busyTimer: ReturnType<typeof setTimeout> | null = null;
  /** #158, #169: the imports and opens (sent with their Cancel) not yet handed to the worker. */
  private held = new Set<CancelHandle>();
  /** Calls waiting for their turn, told whenever it may have come (an answer, a refusal). */
  private wakers: (() => void)[] = [];
  private makeWorker: () => Worker;

  constructor(makeWorker: () => Worker = () => new Worker(new URL("./kernel.worker.ts", import.meta.url), { type: "module", name: "sawhorse-kernel" })) {
    this.makeWorker = makeWorker;
    this.worker = this.spawn();
  }

  private spawn(): Worker {
    const w = this.makeWorker();
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      if (w !== this.worker) return;
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (p.timer !== null) clearTimeout(p.timer);
      this.freedAt = Date.now();
      // A trap: the worker is replaced now, before an import or open waiting for this answer
      // (#158) can be sent to it.
      if (!e.data.ok && e.data.fatal) void this.restart(e.data.error);
      this.busyChanged();
      p.resolve(e.data);
    };
    // A JavaScript error escaping the worker (or the worker failing to load): it is replaced.
    w.onerror = (e) => {
      e.preventDefault?.();
      if (w === this.worker) void this.restart(`the kernel worker failed (${e.message || "no message"})`);
    };
    return w;
  }

  /** #163: the kernel was given up on: every request is refused at once with the words that
   * say to reload the page. */
  get givenUp(): boolean {
    return this.dead !== null;
  }

  /** The op log the client holds (JSON texts), for autosave and restarts. */
  logTexts(): readonly string[] {
    return this.mirror;
  }

  /** The op log as one JSON array text. */
  logJson(): string {
    return `[${this.mirror.join(",")}]`;
  }

  /** #144: since when the request the worker is on has been waiting (Date.now()), or null when
   * none is. The worker answers in turn, so that is the oldest one still waiting, and its turn
   * began when it was sent or when the one before it was answered, whichever came later: a
   * hover's pick sent behind a long edit neither restarts the count nor carries it on. */
  busySince(): number | null {
    let at: number | null = null;
    for (const p of this.pending.values()) if (at === null || p.at < at) at = p.at;
    return at === null ? null : Math.max(at, this.freedAt);
  }

  /** A wait began or ended: time the new one, and tell the app the old one ended if it was told. */
  private busyChanged(): void {
    this.nudge();
    const at = this.busySince();
    if (at === this.watched) return;
    if (this.busyTimer !== null) clearTimeout(this.busyTimer);
    this.busyTimer = null;
    if (this.told) this.onBusy?.(null);
    this.told = false;
    this.watched = at;
    if (at === null) return;
    this.busyTimer = setTimeout(() => {
      this.busyTimer = null;
      this.told = true;
      this.onBusy?.(at);
    }, Math.max(0, at + BUSY_AFTER_MS - Date.now()));
  }

  /** Tests (#144): the next edit (`apply`) keeps the worker busy for `ms` before it runs. */
  stallNextEditForTest(ms: number): void {
    this.stallNext = ms;
  }

  /** Tests (#201): the next edit (`apply`) is the one the kernel starts its op log over with,
   * as when the log has grown past its byte budget. */
  startLogOverAtNextEditForTest(): void {
    this.startLogOver = true;
  }

  /** Tests (#204): the next rebuild fails: its log is the document's and one step more, which
   * names no region, so the kernel replays the document and then refuses the log. */
  failNextRebuildForTest(): void {
    this.failRebuild = true;
  }

  /** Tests: make the next import fail inside the kernel ("panic"), or (#162) keep the worker
   * busy until it is replaced ("hang": any importFile request, whatever the
   * format; an importSkp passes it to the kernel, which refuses it as an unknown failure). */
  failNextImport(how = "panic"): void {
    this.failNext = how;
  }

  /** Tests (lane 28): make the next save refuse as it does when its file would not open as
   * the same model (the kernel's read-back check, run against a wrong hash). */
  failNextSave(): void {
    this.failSave = true;
  }

  /** Stop what the kernel is doing: the worker is replaced and the document rebuilt from its
   * log; the running request is refused. #162: the person asked for it, so it is not counted
   * toward the limit; a fresh worker that then fails is. #169: while the document is being
   * rebuilt this does nothing (it used to refuse the rebuild's own request, which the rebuild
   * took for a worker lost). The app's Cancel stops only its own request (CancelHandle). */
  cancel(reason = "cancelled"): Promise<void> {
    if (this.restarting) return this.restarting;
    return this.restart(reason, true);
  }

  /** #158: stop request `id`, sent with a CancelHandle, if the worker is still running it.
   * Such a request was sent with nothing before it left waiting, so it is the one running.
   * (A restart or a give-up refuses it, which takes it out of `pending`.) */
  private stop(id: number, reason: string): boolean {
    if (!this.pending.has(id)) return false;
    void this.restart(reason, true);
    return true;
  }

  /** A wait for a turn: over when `p` settles, or at once when `cancel` drops its request. */
  private until(p: Promise<void>, cancel?: CancelHandle): Promise<void> {
    return cancel ? Promise.race([p, cancel.dropped]) : p;
  }

  /** Settles at the next answer, refusal or request sent (busyChanged). */
  private wake(): Promise<void> {
    return new Promise<void>((resolve) => this.wakers.push(resolve));
  }

  private nudge(): void {
    const all = this.wakers;
    this.wakers = [];
    for (const w of all) w();
  }

  /**
   * Replace the worker: refuse what was running, start a fresh worker, rebuild the document
   * from the log (or start a new one when there is no log), and tell the app. A fresh worker
   * that fails while rebuilding (it traps, dies or hangs too) is replaced in turn, within the
   * same limit of restarts; it never leaves the rebuild, or the requests behind it, waiting.
   */
  private restart(reason: string, asked = false): Promise<void> {
    if (this.dead) return Promise.resolve();
    // Whatever was running is refused: it changed nothing. During a rebuild that is the
    // rebuild's own request, and the rebuild moves on to a fresh worker (and counts it).
    if (this.restarting) {
      this.rejectAll(this.refusal(reason));
      return this.restarting;
    }
    // #155: the restart is counted before what was running is refused. On the one too many
    // nothing is restarted, so the request is refused with the words that say to reload
    // (mayRestart does it), not with "was restarted": its refusal reaches the status line
    // after the app was told, and would be the last thing said.
    if (!this.mayRestart(reason, asked)) return Promise.resolve();
    let over: (info: RestartInfo | null) => void = () => undefined;
    this.ended = new Promise((resolve) => (over = resolve));
    this.rejectAll(this.refusal(reason));
    this.lastTold = null;
    this.restarting = this.rebuild(reason).finally(() => {
      this.restarting = null;
      over(this.lastTold);
    });
    return this.restarting;
  }

  /** The refusal of what was running when the kernel stopped. */
  private refusal(reason: string): KernelRestarted {
    return new KernelRestarted(`The kernel stopped (${reason}) and was restarted from your last step; this did not change the model.`, this.ended);
  }

  /** Tell the app how a restart ended. */
  private tell(info: RestartInfo): void {
    this.lastTold = info;
    this.onRestart?.(info);
  }

  private rejectAll(err: Error): void {
    for (const p of this.pending.values()) {
      if (p.timer !== null) clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
    this.busyChanged();
  }

  /** Count a restart. A worker that keeps failing (its script will not load, every rebuild
   * traps) is not restarted forever: past three restarts in half a minute the kernel is
   * unavailable, every call is refused at once, and the app is told. A restart the person
   * asked for (`asked`: Cancel, #162) is counted in `restarts` but not toward that limit. */
  private mayRestart(reason: string, asked = false): boolean {
    this.restarts++;
    if (asked) return true;
    const now = Date.now();
    this.recent = this.recent.filter((t) => now - t < 30_000);
    this.recent.push(now);
    if (this.recent.length <= 3) return true;
    this.dead = `The kernel failed ${this.recent.length} times in half a minute (${reason}); reload the page.`;
    this.rejectAll(new KernelUnavailableError(this.dead));
    this.worker.terminate();
    this.tell({ reason, scene: null, error: this.dead });
    return false;
  }

  /** The log a rebuild replays. */
  private rebuildJson(): string {
    if (!this.failRebuild) return this.logJson();
    this.failRebuild = false;
    return `[${[...this.mirror, '{"op":"extrude","sketch":1,"region":0,"distance":1}'].join(",")}]`;
  }

  private async rebuild(reason: string): Promise<void> {
    // The log first; when it does not rebuild (it should: every entry was applied before),
    // a new document, and the app is told why.
    let useLog = this.mirror.length > 0;
    let error: string | undefined;
    let lost: readonly string[] = [];
    let lostReplays = 0;
    // The first worker of this rebuild was counted by restart(); each one after it is counted here.
    for (let counted = true; ; counted = false) {
      if (!counted && !this.mayRestart(reason)) return;
      this.worker.terminate();
      this.worker = this.spawn();
      for (;;) {
        try {
          // #201: rebuilt from its log it is the same document, so every region id the app
          // holds still names what it did; a new document has none of those regions.
          const at = this.regions && { regions: useLog ? this.regions : { base: this.regions.top, top: this.regions.top } };
          const r = await this.send({ ...(useLog ? { kind: "replay", json: this.rebuildJson() } : this.initRequest(this.set)), ...at });
          this.tell({ reason, scene: r.scene ?? null, ...(error !== undefined ? { error, instead: { set: this.set, lost } } : {}) });
          return;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          const workerGone = e instanceof KernelRestarted;
          if (useLog) {
            // A worker lost while replaying gets one more try (it may have been the
            // machine); a log that fails twice, or that the kernel refuses, is given up.
            if (!(workerGone && ++lostReplays < 2)) {
              error = msg;
              useLog = false;
              // The new document's log takes its place in `mirror`.
              lost = [...this.mirror];
            }
          } else if (!workerGone) {
            this.tell({ reason, scene: null, error: error ?? msg });
            return;
          }
          // The worker refused but lives: a new document in it. It failed: another worker.
          if (workerGone) break;
        }
      }
    }
  }

  /** Post one request to the current worker, with its deadline; no waiting on a restart. */
  private send(req: RequestBody, cancel?: CancelHandle): Promise<WorkerResponse & { ok: true }> {
    const id = this.nextId++;
    const answered = new Promise<WorkerResponse>((resolve, reject) => {
      const ms = DEADLINES[req.kind] ?? DEADLINES.default;
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        void this.restart(`${req.kind} ran for more than ${Math.round(ms / 1000)} s`);
      }, ms);
      this.pending.set(id, { resolve, reject, timer, kind: req.kind, at: Date.now() });
      this.busyChanged();
      const msg: WorkerRequest = { ...req, id, known: this.mirror.length };
      // Bytes handed to the kernel are transferred, not copied (lane 16); the caller's
      // array is detached afterwards.
      const transfer: Transferable[] = [];
      if ((req.kind === "importFile" || req.kind === "importSkp" || req.kind === "openShz") && req.bytes.byteOffset === 0 && req.bytes.byteLength === req.bytes.buffer.byteLength && req.bytes.buffer instanceof ArrayBuffer) transfer.push(req.bytes.buffer);
      this.worker.postMessage(msg, transfer);
      cancel?.started((reason) => this.stop(id, reason));
    });
    if (cancel) answered.then(() => cancel.finished(), () => cancel.finished());
    return answered.then((r) => {
      if (r.ok && r.logSync) {
        this.mirror.length = Math.min(this.mirror.length, r.logSync.from);
        for (const t of r.logSync.tail) this.mirror.push(t);
        this.regions = r.logSync.regions;
      }
      if (!r.ok) {
        if (r.fatal) {
          // Restarted when the answer came (onmessage). #155: that restart was one too many,
          // and this request says so too.
          if (this.dead) throw new KernelUnavailableError(this.dead);
          throw this.refusal(r.error);
        }
        throw r.missing ? new KernelUnavailableError(r.error) : new KernelRefusal(r.error);
      }
      return r;
    });
  }

  private async call(req: RequestBody, cancel?: CancelHandle): Promise<WorkerResponse & { ok: true }> {
    // A request made while the worker is being replaced waits for the rebuilt document. #158,
    // #169: one with a Cancel (an import or an open) also waits until nothing sent before it is
    // left waiting for its answer, and every other request waits behind it; it is dropped,
    // never sent, when its Cancel comes first.
    if (cancel) this.held.add(cancel);
    try {
      for (;;) {
        if (cancel?.state === "dropped") throw new RequestDropped();
        if (this.restarting) {
          await this.until(this.restarting, cancel);
          continue;
        }
        if (this.dead) throw new KernelUnavailableError(this.dead);
        if (cancel ? this.pending.size === 0 : this.held.size === 0) break;
        await this.until(this.wake(), cancel);
      }
    } catch (e) {
      // Refused before it was sent (the kernel given up on): its Cancel has nothing left to do.
      cancel?.finished();
      throw e;
    } finally {
      // Those waiting behind it go on (once it is sent, below, before any of them runs).
      if (cancel && this.held.delete(cancel)) this.nudge();
    }
    if ((req.kind === "importFile" || req.kind === "importSkp") && this.failNext) {
      req = { ...req, failForTest: this.failNext };
      this.failNext = null;
    }
    if (req.kind === "apply" && this.stallNext > 0) {
      req = { ...req, stallForTest: this.stallNext };
      this.stallNext = 0;
    }
    if (req.kind === "apply" && this.startLogOver) {
      req = { ...req, startLogOverForTest: true };
      this.startLogOver = false;
    }
    if (req.kind === "saveShz" && this.failSave) {
      req = { ...req, failForTest: "save-differs" };
      this.failSave = false;
    }
    return this.send(req, cancel);
  }

  /** Lane 16b: the kernel's WebAssembly memory in bytes (tests: it only grows). */
  async wasmBytes(): Promise<number> {
    return (await this.call({ kind: "memory" })).wasmBytes ?? 0;
  }

  async version(): Promise<string> {
    return (await this.call({ kind: "version" })).version ?? "unknown";
  }

  /** The request for a new document in `set` (#58): the inch set's is the plain one. */
  private initRequest(set: StockSet): RequestBody {
    return set === "metric" ? { kind: "init", set } : { kind: "init" };
  }

  /** Start a fresh document (ground sketch only), in the built-in stock set `set` (#58: the
   * metric set is stored in it from the start; left out, the inch set). */
  async init(set: StockSet = "inch"): Promise<SceneData> {
    const r = await this.call(this.initRequest(set));
    if (!r.scene) throw new Error("kernel returned no scene");
    this.set = set;
    return r.scene;
  }

  /** Replace the document with one rebuilt from an op log (autosave restore, undo history
   * included): the ops, or their JSON as one text (lane 16: the app never parses it).
   * `rules` (#149, #123): the log was written by an older build, its record marked so (0:
   * no mark); it is refused at the first step whose result differs in this one. */
  async replay(ops: KernelOp[] | string, opts: { rules?: number } = {}): Promise<SceneData> {
    const g = opts.rules !== undefined ? { rules: opts.rules } : {};
    const r = await this.call(typeof ops === "string" ? { kind: "replay", json: ops, ...g } : { kind: "replay", ops, ...g });
    if (!r.scene) throw new Error("kernel returned no scene");
    return r.scene;
  }

  /** Apply one op to the persistent document. Throws KernelRefusal when refused. `inside`
   * (#78): with that group or component open for it, closed again in the same request. */
  async apply(op: KernelOp, inside?: InsideOf): Promise<EditResult> {
    return this.edit(await this.call({ kind: "apply", op, ...(inside ? { inside } : {}) }));
  }

  /** `back`, here and in `redo` (#78): for a step made inside something closed, what was open
   * when it was made (null: the model), opened again in the same request. */
  async undo(back?: number | null): Promise<EditResult> {
    return this.edit(await this.call({ kind: "undo", ...(back !== undefined ? { back } : {}) }));
  }

  async redo(back?: number | null): Promise<EditResult> {
    return this.edit(await this.call({ kind: "redo", ...(back !== undefined ? { back } : {}) }));
  }

  /** What is under the cursor (read-only; never changes the document). */
  async pick(query: PickQuery): Promise<Picked | null> {
    return (await this.call({ kind: "pick", query })).picked ?? null;
  }

  /** World rings (outer first) of a face or region: what Push/Pull previews. */
  async outline(part: "face" | "region" | "curve" | "rim", owner: number, index: number): Promise<V3[][]> {
    return (await this.call({ kind: "outline", part, owner, index })).rings ?? [];
  }

  /** What an offset would draw (read-only). Throws KernelRefusal when it would be refused. */
  async offsetPreview(source: OffsetSource, distance: number): Promise<OffsetPreview> {
    const r = await this.call({ kind: "offsetPreview", source, distance });
    return r.preview ?? { loops: [], closed: true };
  }

  /** Where the cursor snaps for a drawing tool (read-only). */
  async infer(query: InferQuery): Promise<Inference | null> {
    return (await this.call({ kind: "infer", query })).inference ?? null;
  }

  async log(): Promise<KernelOp[]> {
    return (await this.call({ kind: "log" })).log ?? [];
  }

  /** The model's tree on its own (read-only): groups, instances, definitions, the context. */
  async graph(): Promise<SceneGraph> {
    const g = (await this.call({ kind: "graph" })).graph;
    if (!g) throw new Error("kernel returned no scene graph");
    return g;
  }

  async export(format: "stl" | "obj", object: number): Promise<Uint8Array | string> {
    const r = await this.call({ kind: "export", format, object });
    if (r.file === undefined) throw new Error("kernel returned no file");
    return r.file;
  }

  /** The document (or a scope of it) as a file in `format`. Throws KernelRefusal with a plain message when refused. */
  async exportFile(format: ExportFormat, options: ExportOptions = {}): Promise<Uint8Array> {
    const r = await this.call({ kind: "exportFile", format, options });
    if (!(r.file instanceof Uint8Array)) throw new Error("kernel returned no file");
    return r.file;
  }

  /** Import a file (format from its name, else its bytes) as one undoable step. `cancel`
   * (#158): its Cancel, which stops this import alone. */
  async importFile(name: string, bytes: Uint8Array, options: ImportOptions = {}, cancel?: CancelHandle): Promise<EditResult & { notes: string[] }> {
    const r = await this.call({ kind: "importFile", name, bytes, options }, cancel);
    return { ...this.edit(r), notes: r.notes ?? [] };
  }

  /** Import a SketchUp file (parsed by openskp in the worker) as one undoable step. An
   * empty file (lane 15) changes nothing and comes back as `{ empty, notes }` instead. */
  async importSkp(name: string, bytes: Uint8Array, cancel?: CancelHandle): Promise<(EditResult & { notes: string[]; empty?: undefined }) | { empty: EmptySkp; notes: string[] }> {
    const r = await this.call({ kind: "importSkp", name, bytes }, cancel);
    if (r.emptySkp) return { empty: r.emptySkp, notes: r.notes ?? [] };
    return { ...this.edit(r), notes: r.notes ?? [] };
  }

  /** The document as a .shz (zip: scene.json, geometry.glb, thumbnail.png; and the plugins'
   * document stores as plugin-data.json when `pluginData` is given, lane 16). */
  async saveShz(displayUnits: string, thumbnail: Uint8Array, pluginData = ""): Promise<Uint8Array> {
    const r = await this.call({ kind: "saveShz", displayUnits, thumbnail, pluginData });
    if (!(r.file instanceof Uint8Array)) throw new Error("kernel returned no file");
    return r.file;
  }

  /** Replace the document with an opened .shz. A refused file changes nothing. `cancel`: as
   * for importFile. */
  async openShz(bytes: Uint8Array, cancel?: CancelHandle): Promise<EditResult & { notes: string[]; opened: { display_units: string | null; generator: string; plugin_data?: string | null } }> {
    const r = await this.call({ kind: "openShz", bytes }, cancel);
    return { ...this.edit(r), notes: r.notes ?? [], opened: r.opened ?? { display_units: null, generator: "" } };
  }

  /** The cut list (read-only): parts, quantities, finished sizes, board feet and sheets. */
  async cutList(options: CutOptions): Promise<CutList> {
    const c = (await this.call({ kind: "cutList", options })).cutList;
    if (!c) throw new Error("kernel returned no cut list");
    return c;
  }

  /** The nesting (read-only): the cut list's parts laid out on the document's stock. */
  async nest(options: NestOptions): Promise<Nesting> {
    const n = (await this.call({ kind: "nest", options })).nesting;
    if (!n) throw new Error("kernel returned no nesting");
    return n;
  }

  /** The material face `face` of `object` shows (the Paint tool's Alt+click sample). */
  async sample(object: number, face: number): Promise<string | null> {
    return (await this.call({ kind: "sample", object, face })).material ?? null;
  }

  /** Texture coordinates the face would get with positioning `uv` (live preview; empty: no texture). */
  async faceUvs(object: number, face: number, uv: UvXform): Promise<Float32Array> {
    return (await this.call({ kind: "faceUvs", object, face, uv })).uvs ?? new Float32Array();
  }

  /** The built-in material library (read-only). */
  async library(): Promise<LibraryEntry[]> {
    return (await this.call({ kind: "library" })).library ?? [];
  }

  /** The ops that put library material `name` into the model (its texture and definition), named `asName`. */
  async libraryOps(name: string, asName = ""): Promise<KernelOp[]> {
    return (await this.call({ kind: "libraryOps", name, asName })).ops ?? [];
  }

  /** A library material's swatch (a small PNG of its texture), for the Materials pane. */
  async libraryTexture(name: string): Promise<Uint8Array> {
    const r = await this.call({ kind: "libraryTexture", name });
    if (!(r.file instanceof Uint8Array)) throw new Error("kernel returned no image");
    return r.file;
  }

  /** The bytes of a texture image the model holds. */
  async texture(path: string): Promise<Uint8Array> {
    const r = await this.call({ kind: "texture", path });
    if (!(r.file instanceof Uint8Array)) throw new Error("kernel returned no image");
    return r.file;
  }

  /** A solid's faces by persistent id (read-only; plugins). */
  async faces(object: number): Promise<FaceInfo[]> {
    return (await this.call({ kind: "faces", object })).faces ?? [];
  }

  /** A plugin's named batch: ops with placeholders, applied as ONE op (one undo step). Throws KernelRefusal when any op is refused (nothing changes). */
  async namedBatch(name: string, ops: unknown[]): Promise<EditResult> {
    return this.edit(await this.call({ kind: "namedBatch", name, ops }));
  }

  /** Sheet `sheet` laid out on paper (lane 12, read-only): what the canvas and every sheet
   * export draw. */
  async sheetRender(sheet: number): Promise<import("../sheets/render").SheetRender> {
    const r = (await this.call({ kind: "sheetRender", sheet })).sheetRender;
    if (!r) throw new Error("kernel returned no sheet");
    return r;
  }

  /** Where a cursor at paper (x, y) snaps on viewport `item` of sheet `sheet` (lane 12). */
  async sheetSnap(sheet: number, item: number, x: number, y: number, radius: number): Promise<import("../sheets/render").SheetSnap | null> {
    return (await this.call({ kind: "sheetSnap", sheet, item, x, y, radius })).sheetSnap ?? null;
  }

  /** How viewport `item` (not yet placed) would draw: the factor that fits its drawing in its
   * rectangle and the drawing's size (lane 12). */
  async viewportFit(item: import("./sheetTypes").ItemKind): Promise<import("../sheets/render").ViewportFit> {
    const r = (await this.call({ kind: "viewportFit", item })).viewportFit;
    if (!r) throw new Error("kernel returned no fit");
    return r;
  }

  /** Sheet `sheet` as DXF text, at paper size in the sheet's units (lane 12). */
  async sheetDxf(sheet: number): Promise<string> {
    const r = (await this.call({ kind: "sheetDxf", sheet })).sheetDxf;
    if (r === undefined) throw new Error("kernel returned no DXF");
    return r;
  }

  /** A fresh document (ground sketch only) in the stock set `set` (#58), as an edit result. */
  async newDocument(set: StockSet = "inch"): Promise<EditResult> {
    const scene = await this.init(set);
    return { outcome: { kind: "restored", objects: 0, meshes: 0, sketches: scene.state.sketches.length }, scene };
  }

  private edit(r: WorkerResponse & { ok: true }): EditResult {
    if (!r.outcome || !r.scene) throw new Error("kernel returned no result");
    return { outcome: r.outcome, scene: r.scene, ...(r.renumbered ? { renumbered: true } : {}) };
  }

  dispose(): void {
    this.worker.terminate();
    for (const p of this.pending.values()) if (p.timer !== null) clearTimeout(p.timer);
    this.pending.clear();
    // #144: no wait left timed for an app that has gone.
    if (this.busyTimer !== null) clearTimeout(this.busyTimer);
    this.busyTimer = null;
  }
}

/** What an empty .skp still says (lane 15): its units and its style. */
export type EmptySkp = NonNullable<Extract<WorkerResponse, { ok: true }>["emptySkp"]>;

export function createKernel(): KernelClient | null {
  if (typeof Worker === "undefined") return null;
  return new KernelClient();
}
