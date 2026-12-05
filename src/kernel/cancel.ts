// #158, #169: the Cancel of one import or open, and nothing else.
//
// The app makes a CancelHandle when it puts "Importing NAME…" or "Opening NAME…" and its
// Cancel on the status line, and hands it to the kernel client with the request. The Cancel
// then acts on that request alone, by where the request is when it is clicked:
// - waiting (in the app's edit queue behind another edit, or in the client behind a rebuild or
//   behind a request the worker has not answered yet): it is dropped. It is never sent to the
//   kernel, it fails with RequestDropped (which the app shows nowhere), and whatever is running
//   carries on untouched;
// - running (the client has handed it to the worker, which runs it before anything sent after
//   it): it is stopped as before lane 107, the worker replaced and the model rebuilt from its log;
// - finished (answered or refused) or dropped already: nothing.
// Before, the Cancel called KernelClient.cancel(), which restarted the worker whatever it was
// running: the edit an import waited behind (#158), or the rebuild after an earlier Cancel,
// which took the refusal for a worker lost and, the second time, gave the model up (#169).

/** What a Cancel did. */
export type CancelOutcome = "dropped" | "stopped" | "nothing";

/** A request dropped by its Cancel before it reached the kernel: it changed nothing, and the
 * app says nothing about it (the status line goes back to what it shows with no message). */
export class RequestDropped extends Error {
  constructor() {
    super("dropped before it reached the kernel");
    this.name = "RequestDropped";
  }
}

export class CancelHandle {
  private phase: "waiting" | "running" | "finished" | "dropped" = "waiting";
  private stopRunning: ((reason: string) => boolean) | null = null;
  private markDropped: () => void = () => undefined;
  /** Settles (never fails) when the request is dropped: a wait for its turn ends at once. */
  readonly dropped: Promise<void> = new Promise<void>((resolve) => {
    this.markDropped = resolve;
  });

  /** `onStart` (lane 107): told once, when the request is handed to the worker; the
   * app then shows the request's own line and Cancel if they are not showing. */
  private readonly onStart: (() => void) | null;
  constructor(onStart: (() => void) | null = null) {
    this.onStart = onStart;
  }

  /** Where the request is: not sent yet, with the kernel, answered or refused, or dropped. */
  get state(): "waiting" | "running" | "finished" | "dropped" {
    return this.phase;
  }

  /** The client: the request was handed to the worker; `stop` stops it, and says whether it did. */
  started(stop: (reason: string) => boolean): void {
    if (this.phase !== "waiting") return;
    this.phase = "running";
    this.stopRunning = stop;
    this.onStart?.();
  }

  /** The client: the request was answered or refused. */
  finished(): void {
    if (this.phase === "dropped") return;
    this.phase = "finished";
    this.stopRunning = null;
  }

  /** The person's Cancel. Any number of clicks, in any order, act once. */
  cancel(reason = "cancelled"): CancelOutcome {
    if (this.phase === "waiting") {
      this.phase = "dropped";
      this.markDropped();
      return "dropped";
    }
    if (this.phase === "running" && this.stopRunning) {
      const stop = this.stopRunning;
      this.stopRunning = null;
      return stop(reason) ? "stopped" : "nothing";
    }
    return "nothing";
  }
}
