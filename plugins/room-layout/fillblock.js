// @ts-check
// The block at the top of the Room panel that asks what to fill an empty run with (docs/ONE-FLOW.md, F2): which run it is for, the
// offers asked of the Cabinet generator once for each run and length (never again on a redraw, and never waited for), the fields,
// and what a press does. Nothing is saved: the run stays as drawn, and a fill is the Cabinet generator's own undo steps. The room's
// panel calls `drawn` when the Run tool has drawn a run, `sync` as it redraws, `fields` for the body and `press` for a button; the
// words and the place of each cabinet are fillrun.js. Unit-tested in src/plugins/room-fillblock.test.ts.
import { CABINETS, doneLine, fillButtons, fillNote, fillPlan, ladderOf, LEAVE_ID, MAKE, offersAsk, OFFERS, readOffers } from "./fillrun.js";
import { membership } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** What was asked and came back: `offers` null when the Cabinet generator did not answer. @typedef {{ offers: import("./fillrun.js").Offer[] | null, why: string }} Answer */

/**
 * @param {{ ask: (plugin: string, request: string, data: unknown) => Promise<unknown>, notify: (text: string, kind?: "warning") => unknown, fmt: (m: number) => string, redraw: () => unknown }} host
 */
export function createFill(host) {
  /** The run the Run tool drew last. @type {string | null} */
  let just = null;
  /** Runs the person left empty. @type {Set<string>} */
  const left = new Set();
  /** What each run and length was asked and answered, and what is still being asked: by "B|1.447" (run, length in mm). @type {Map<string, Answer | "asking">} */
  const asked = new Map();

  /** The run the block is for: the one picked in the Runs group, else the one just drawn; only an empty run not left. @param {Room} room @param {Cab[]} cabs @param {string} picked */
  function target(room, cabs, picked) {
    const { byRun } = membership(room, cabs);
    for (const id of [picked, just]) {
      const r = room.runs.find((x) => x.id === id);
      if (r && !left.has(r.id) && !(byRun.get(r.id) ?? []).length) return r;
    }
    return null;
  }
  const keyOf = (/** @type {Run} */ r) => `${r.id}|${Math.round((r.to - r.from) * 1e6)}|${r.kind}`;

  return {
    /** The Run tool drew this run. @param {string} id */
    drawn(id) {
      just = id;
      left.delete(id);
    },

    /** Ask for the offers the block needs now, once; the redraw comes when they land. Never waits: the Cabinet generator may be busy. @param {Room} room @param {Cab[]} cabs @param {string} picked */
    sync(room, cabs, picked) {
      const r = target(room, cabs, picked);
      if (!r || asked.has(keyOf(r))) return;
      const key = keyOf(r);
      asked.set(key, "asking");
      void host.ask(CABINETS, OFFERS, offersAsk(r)).then(
        (a) => asked.set(key, readOffers(a, r.to - r.from)),
        () => asked.set(key, { offers: null, why: "" }),
      ).then(() => host.redraw());
    },

    /** The fields for the top of the panel: a note and a button for each offer and for leaving it empty; none when there is nothing to say. @param {Room} room @param {Cab[]} cabs @param {string} picked */
    fields(room, cabs, picked) {
      const r = target(room, cabs, picked);
      const a = r ? asked.get(keyOf(r)) : null;
      if (!r || !a || a === "asking") return [];
      const note = fillNote(r.id, host.fmt(r.to - r.from), a.offers, a.why);
      return [{ type: /** @type {const} */ ("note"), id: "fillRun", ...note, tone: /** @type {const} */ ("info") }, ...fillButtons(a.offers ?? [], host.fmt).map((b) => ({ type: /** @type {const} */ ("button"), ...b }))];
    },

    /** A button of the block: leave it empty, or make the fill of that count (the room's checks, then the Cabinet generator). @param {string} id @param {Room} room @param {Cab[]} cabs @param {string} picked */
    async press(id, room, cabs, picked) {
      const r = target(room, cabs, picked);
      if (id === LEAVE_ID) {
        if (r) left.add(r.id);
        return host.redraw();
      }
      const a = r ? asked.get(keyOf(r)) : null;
      const offer = a && a !== "asking" ? a.offers?.find((o) => `fillRun_${o.count}` === id) : null;
      if (!r || !offer) return host.redraw();
      const plan = fillPlan(room, r, offer, cabs);
      if (plan.error !== undefined) return void host.notify(plan.error, "warning");
      try {
        const made = await host.ask(CABINETS, MAKE, plan.data);
        host.notify(doneLine(r.id, offer.count, host.fmt(offer.width), ladderOf(made)));
      } catch (e) {
        host.notify(`Run ${r.id}: ${e instanceof Error ? e.message : "the cabinets could not be made."}`, "warning");
      }
      return host.redraw();
    },
  };
}
