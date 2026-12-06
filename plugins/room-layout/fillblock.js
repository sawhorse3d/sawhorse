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
/** What was asked and came back: `offers` null when the Cabinet generator did not answer, and then `at`: when (the host's clock). @typedef {{ offers: import("./fillrun.js").Offer[] | null, why: string, at?: number }} Answer */

/** How long a "did not answer" is kept before the next redraw asks again (the Cabinet generator may have been enabled or started since). Timing only: nothing is cut from it. */
export const ASK_AGAIN_MS = 2000;

/**
 * `after`: what the room does once a run's cabinets are made (the run made as deep as they are), and the sentence that says it, or "".
 * @param {{ ask: (plugin: string, request: string, data: unknown) => Promise<unknown>, notify: (text: string, kind?: "warning") => unknown, fmt: (m: number) => string, redraw: () => unknown, now?: () => number, after?: (run: string) => Promise<string> }} host
 */
export function createFill(host) {
  const now = host.now ?? Date.now;
  /** The run the Run tool drew last. @type {string | null} */
  let just = null;
  /** Runs the person left empty. @type {Set<string>} */
  const left = new Set();
  /** What each run and length was asked and answered: by "B|1447000|base" (run, length, kind). @type {Map<string, Answer>} */
  const asked = new Map();
  /** The keys being asked now. @type {Set<string>} */
  const asking = new Set();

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
      if (!r) return;
      const key = keyOf(r);
      const was = asked.get(key);
      // An answer is kept; no answer (the Cabinet generator off, starting or refusing) is asked again, but not on every redraw.
      if (asking.has(key) || (was && (was.offers !== null || now() - (was.at ?? 0) < ASK_AGAIN_MS))) return;
      // While it is asked again the line that is up stays up.
      asking.add(key);
      void host.ask(CABINETS, OFFERS, offersAsk(r)).then(
        (a) => {
          const read = readOffers(a, r.to - r.from);
          asked.set(key, read.offers === null ? { ...read, at: now() } : read);
        },
        () => asked.set(key, { offers: null, why: "", at: now() }),
      ).then(() => {
        asking.delete(key);
        return host.redraw();
      });
    },

    /** The fields for the top of the panel: a note and a button for each offer and for leaving it empty; none when there is nothing to say. @param {Room} room @param {Cab[]} cabs @param {string} picked */
    fields(room, cabs, picked) {
      const r = target(room, cabs, picked);
      const a = r ? asked.get(keyOf(r)) : null;
      if (!r || !a) return [];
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
      const offer = a ? a.offers?.find((o) => `fillRun_${o.count}` === id) : null;
      if (!r || !offer) return host.redraw();
      const plan = fillPlan(room, r, offer, cabs);
      if (plan.error !== undefined) return void host.notify(plan.error, "warning");
      try {
        const made = await host.ask(CABINETS, MAKE, plan.data);
        // The cabinets stand: what the room does next cannot undo that, so its failing is not the fill's.
        const more = host.after ? await host.after(r.id).catch(() => "") : "";
        host.notify(`${doneLine(r.id, offer.count, host.fmt(offer.width), ladderOf(made))}${more ? ` ${more}` : ""}`);
      } catch (e) {
        host.notify(`Run ${r.id}: ${e instanceof Error ? e.message : "the cabinets could not be made."}`, "warning");
      }
      return host.redraw();
    },
  };
}
