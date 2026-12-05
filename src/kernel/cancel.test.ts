// Lane 107 (#158, #169): the Cancel of one import or open, on its own. How the kernel client
// uses it is in client.test.ts; the randomized orders are in cancel.fuzz.test.ts.
import { describe, expect, it } from "vitest";
import { CancelHandle, RequestDropped } from "./cancel";

const settled = async (p: Promise<unknown>) => {
  let done = false;
  void p.then(() => (done = true));
  for (let i = 0; i < 5; i++) await Promise.resolve();
  return done;
};

describe("a request's Cancel", () => {
  it("drops a request not yet sent, once, and says so to whoever waits for its turn", async () => {
    const h = new CancelHandle();
    expect(h.state).toBe("waiting");
    expect(await settled(h.dropped)).toBe(false);
    expect(h.cancel("cancelled by you")).toBe("dropped");
    expect(h.state).toBe("dropped");
    expect(await settled(h.dropped)).toBe(true);
    // More clicks, and a late word from the client, change nothing.
    expect(h.cancel("cancelled by you")).toBe("nothing");
    let asked = 0;
    h.started(() => {
      asked++;
      return true;
    });
    h.finished();
    expect(h.state).toBe("dropped");
    expect(h.cancel("cancelled by you")).toBe("nothing");
    expect(asked).toBe(0);
  });

  it("stops a request the kernel is running, asking the client once, with the reason", () => {
    const h = new CancelHandle();
    const asked: string[] = [];
    h.started((reason) => {
      asked.push(reason);
      return true;
    });
    expect(h.state).toBe("running");
    expect(h.cancel("cancelled by you")).toBe("stopped");
    expect(h.cancel("cancelled by you")).toBe("nothing");
    expect(asked).toEqual(["cancelled by you"]);
  });

  it("does nothing when the client finds the request no longer running (its answer came first)", () => {
    const h = new CancelHandle();
    h.started(() => false);
    expect(h.cancel()).toBe("nothing");
  });

  it("does nothing once the request is answered or refused", async () => {
    const h = new CancelHandle();
    let asked = 0;
    h.started(() => {
      asked++;
      return true;
    });
    h.finished();
    expect(h.state).toBe("finished");
    expect(h.cancel()).toBe("nothing");
    expect(asked).toBe(0);
    expect(await settled(h.dropped)).toBe(false);
  });

  it("is started once: a second start does not replace the first", () => {
    const h = new CancelHandle();
    const asked: string[] = [];
    h.started(() => {
      asked.push("first");
      return true;
    });
    h.started(() => {
      asked.push("second");
      return true;
    });
    expect(h.cancel()).toBe("stopped");
    expect(asked).toEqual(["first"]);
  });

  it("tells whoever made it, once, when its request is handed to the worker (lane 107)", () => {
    let told = 0;
    const h = new CancelHandle(() => told++);
    expect(told).toBe(0);
    h.started(() => true);
    expect(told).toBe(1);
    h.started(() => true);
    h.finished();
    h.cancel();
    expect(told).toBe(1);
  });

  it("never tells of a start for a request dropped, or answered, before it was sent", () => {
    let told = 0;
    const dropped = new CancelHandle(() => told++);
    dropped.cancel();
    dropped.started(() => true);
    const refused = new CancelHandle(() => told++);
    refused.finished();
    refused.started(() => true);
    expect(told).toBe(0);
    expect(dropped.state).toBe("dropped");
    expect(refused.state).toBe("finished");
  });

  it("is told of the start after its Cancel can stop the request", () => {
    let outcome = "";
    const h: CancelHandle = new CancelHandle(() => (outcome = h.state));
    h.started(() => true);
    expect(outcome).toBe("running");
  });

  it("a dropped request's error says nothing to the person and is told apart by its class", () => {
    const e = new RequestDropped();
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("RequestDropped");
  });
});
