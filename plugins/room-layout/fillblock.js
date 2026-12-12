// @ts-check
// The block at the top of the Room panel that asks what to fill an empty run with (docs/ONE-FLOW.md, F2): which run it is for, the
// offers asked of the Cabinet generator once for each run and length (never again on a redraw, and never waited for), the fields,
// and what a press does. Nothing is saved: the run stays as drawn, and a fill is the Cabinet generator's own undo steps. The room's
// panel calls `drawn` when the Run tool has drawn a run, `gap` when the person asks to fill free space on a run that has cabinets
// (the check's "left over" line has the button), `sync` as it redraws, `fields` for the body and `press` for a button; the
// words and the place of each cabinet are fillrun.js. Unit-tested in src/plugins/room-fillblock.test.ts.
import { CABINETS, doneLine, fillButtons, fillNote, fillPlan, fillStart, ladderOf, LEAVE_ID, MAKE, offersAsk, OFFERS, packDoneLine, packId, packLabel, readOffers, roundOffers, scribeRoom, scribeSpan, scribeWords, spanFree, widthStep } from "./fillrun.js";
import { above, matches, stillThere, suggested, wallPlan } from "./runbuilder.js";
import { applianceRunSpans, membership } from "./room.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Run} Run */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./fillrun.js").Offer} Offer */
/** What was asked and came back: `offers` null when the Cabinet generator did not answer, and then `at`: when (the host's clock). `packs`: the run in the shop's standard widths, when it has any. @typedef {{ offers: import("./fillrun.js").Offer[] | null, packs?: import("./fillrun.js").Offer[], why: string, at?: number }} Answer */

/** The buttons of the question after a base run is filled (handled by `press`, as the fill's are). */
export const UPPERS_ID = "fillRun_uppers";
export const NO_UPPERS_ID = "fillRun_nouppers";

/** How long a "did not answer" is kept before the next redraw asks again (the Cabinet generator may have been enabled or started since). Timing only: nothing is cut from it. */
export const ASK_AGAIN_MS = 2000;

/**
 * `after`: what the room does once a run's cabinets are made (the run made as deep as they are), and the sentence that says it, or "".
 * `uppers`: whether an uppers run can go over a base run (`can`), and making it (`add`): once a base run is filled the block asks
 * "Uppers over it?" in the same place, so a wall of base and wall cabinets is one flow (docs/ONE-FLOW.md, F2 "Both").
 * `metric`: whether the document is metric, for the room kept at a wall and the step of the widths (fillrun.js scribeRoom, widthStep).
 * @param {{ ask: (plugin: string, request: string, data: unknown) => Promise<unknown>, notify: (text: string, kind?: "warning") => unknown, fmt: (m: number) => string, redraw: () => unknown, now?: () => number, metric?: () => boolean, wall?: () => { depth: number, height: number, bottom: number }, after?: (run: string, next?: Room) => Promise<string>, uppers?: { can: (room: Room, run: string) => boolean, add: (run: string) => unknown } }} host
 */
export function createFill(host) {
  const now = host.now ?? Date.now;
  const metric = host.metric ?? (() => false);
  /** The run the Run tool drew last. @type {string | null} */
  let just = null;
  let mode = "base";
  /** @type {{ t: NonNullable<ReturnType<typeof target>>, offer: Offer } | null} */
  let mirror = null;
  /** Runs the person left empty. @type {Set<string>} */
  const left = new Set();
  /** What each run and length was asked and answered: by "B|1447000|base" (run, length, kind). @type {Map<string, Answer>} */
  const asked = new Map();
  /** The keys being asked now. @type {Set<string>} */
  const asking = new Set();

  /** The base run filled last, while the block asks whether uppers go over it. @type {string | null} */
  let next = null;
  /** The free space the person asked to fill, on a run with cabinets on it: `a` to `b` from the run's left end, and where that is in words. @type {{ run: string, a: number, b: number, where: string } | null} */
  let gap = null;

  /**
   * What the block is for: the free space asked for last, while it is still free; else the run picked in the Runs group, else the
   * one just drawn, only an empty run not left (`where` is then ""). `a` to `b` is the space, from the run's left end, less the room
   * kept at an end that meets a wall (`left`, `right`); `length` the space as it is.
   * @param {Room} room @param {Cab[]} cabs @param {string} picked @returns {{ r: Run, a: number, b: number, where: string, left: boolean, right: boolean, length: number } | null}
   */
  function target(room, cabs, picked) {
    const t = space(room, cabs, picked);
    return t && { ...t, ...scribeSpan(room, t.r, t.a, t.b, metric()), length: t.b - t.a };
  }
  /** The space the block is for, as it is. @param {Room} room @param {Cab[]} cabs @param {string} picked @returns {{ r: Run, a: number, b: number, where: string } | null} */
  function space(room, cabs, picked) {
    const g = gap;
    const on = g ? room.runs.find((x) => x.id === g.run) : null;
    if (g && on && spanFree(room, on, cabs, g.a, g.b)) return { r: on, a: g.a, b: g.b, where: g.where };
    const { byRun } = membership(room, cabs);
    for (const id of [picked, just]) {
      const r = room.runs.find((x) => x.id === id);
      // With an appliance on it the whole run is not what is free: its spaces are asked for one by one (the room's lines have the button).
      if (r && !left.has(r.id) && !(byRun.get(r.id) ?? []).length && !applianceRunSpans(room, r).length) return { r, a: 0, b: r.to - r.from, where: "" };
    }
    return null;
  }
  const keyOf = (/** @type {{ r: Run, a: number, b: number, left: boolean, right: boolean }} */ t) => `${t.r.id}|${Math.round((t.b - t.a) * 1e6)}|${t.r.kind}|${+t.left}${+t.right}`;

  /** @param {NonNullable<ReturnType<typeof target>>} t */
  const wallKey = (t) => keyOf({ ...t, r: { ...t.r, kind: "wall" } });
  /** @param {NonNullable<ReturnType<typeof target>>} t */
  const walls = (t) => {
    const a = asked.get(wallKey(t));
    return [...(a?.offers ?? []), ...(a?.packs ?? [])];
  };
  /** @param {Room} room @param {NonNullable<ReturnType<typeof target>>} t */
  const overhead = (room, t) => host.wall && t.r.kind === "base" ? above(room, t, host.wall(), scribeRoom(metric())) : null;
  /** @param {Room} room @param {Cab[]} cabs */
  function copy(room, cabs) {
    if (!mirror || !stillThere(room, cabs, mirror.t, mirror.offer)) return null;
    const upper = overhead(room, mirror.t);
    return upper && { ...mirror, upper };
  }
  /** @param {NonNullable<ReturnType<typeof target>>} t */
  function request(t) {
    const key = keyOf(t);
    const was = asked.get(key);
    if (asking.has(key) || (was && (was.offers !== null || now() - (was.at ?? 0) < ASK_AGAIN_MS))) return;
    asking.add(key);
    void host.ask(CABINETS, OFFERS, offersAsk(t.r, t.b - t.a)).then(
      (a) => {
        const read = roundOffers(readOffers(a, t.b - t.a), widthStep(metric()), t.left || t.right);
        asked.set(key, read.offers === null ? { ...read, at: now() } : read);
      },
      () => asked.set(key, { offers: null, packs: [], why: "", at: now() }),
    ).then(() => {
      asking.delete(key);
      return host.redraw();
    });
  }

  return {
    reset() {
      just = next = gap = mirror = null;
      mode = "base";
      left.clear();
      asked.clear();
    },
    /** The Run tool drew this run. @param {string} id */
    drawn(id) {
      mode = "base";
      mirror = null;
      just = id;
      gap = null;
      next = null;
      left.delete(id);
    },

    /** The person asked to fill free space on a run (the "left over" line's button). @param {string} run @param {number} a @param {number} b from the run's left end @param {string} where in words, "at its right end" */
    gap(run, a, b, where) {
      mode = "base";
      mirror = null;
      gap = { run, a, b, where };
      next = null;
    },

    /** The run the block asks about now, or null: the room does not say that run is empty a second time. @param {Room} room @param {Cab[]} cabs @param {string} picked */
    shown(room, cabs, picked) {
      return target(room, cabs, picked)?.r.id ?? null;
    },

    /** Ask for the offers the block needs now, once; the redraw comes when they land. Never waits: the Cabinet generator may be busy. @param {Room} room @param {Cab[]} cabs @param {string} picked */
    sync(room, cabs, picked) {
      const t = target(room, cabs, picked);
      if (!t) return;
      request(t);
      if (overhead(room, t)) request({ ...t, r: { ...t.r, kind: "wall" } });
    },

    /** The fields for the top of the panel: a note and a button for each offer and for leaving it empty; none when there is nothing to say. @param {Room} room @param {Cab[]} cabs @param {string} picked */
    fields(room, cabs, picked) {
      const t = target(room, cabs, picked);
      // Nothing to fill: a base run just filled asks whether uppers go over it, while they can.
      if (!t && next && room.runs.some((r) => r.id === next) && host.uppers?.can(room, next)) {
        const match = copy(room, cabs);
        return [
          { type: /** @type {const} */ ("note"), id: "fillNext", text: `Run ${next} is filled. Uppers over it?`, tone: /** @type {const} */ ("info") },
          ...(match ? [{ type: /** @type {const} */ ("button"), id: "fillRun_match", primary: true, label: `Mirror ${match.offer.count} above · ${host.fmt(match.offer.depth)} deep` }] : []),
          { type: /** @type {const} */ ("button"), id: UPPERS_ID, label: match ? "Choose different widths" : `Add uppers over run ${next}` },
          { type: /** @type {const} */ ("button"), id: NO_UPPERS_ID, label: "No uppers" },
        ];
      }
      if (!t) return [];
      const upper = overhead(room, t);
      if (upper && !asked.has(wallKey(t))) return [];
      const a = asked.get(mode === "wall" && upper ? wallKey(t) : keyOf(t));
      if (!a) return [];
      const packs = a.packs ?? [];
      // A pack is something that fits, so "no cabinet fits" is said only with neither.
      const note = fillNote(t.r.id, host.fmt(t.length), a.offers && [...packs, ...a.offers], a.why, t.where, scribeWords(t, host.fmt(scribeRoom(metric()))));
      const heading = { type: /** @type {const} */ ("note"), id: "fillRun", ...note, tone: /** @type {const} */ ("info") };
      const buttons = fillButtons(a.offers ?? [], host.fmt, packs).map((b) => ({ type: /** @type {const} */ ("button"), ...b }));
      if (!host.wall) return [heading, ...buttons];
      if (!a.offers) return [{ ...heading, text: `Run ${t.r.id} · ${host.fmt(t.length)}. Enable Cabinet generator for width suggestions.` },
        { type: /** @type {const} */ ("button"), id: "fillRun_retry", label: "Check again" }, ...buttons];
      const options = walls(t);
      const allowed = (/** @type {Offer} */ o) => mode !== "both" || !upper || options.some((u) => matches(u, o));
      const best = suggested(a.offers.filter(allowed)) ?? packs.find(allowed);
      const choose = upper && options.length ? ["base", "wall", "both"].map((value, i) => ({
        type: /** @type {const} */ ("button"), id: "fillRun_mode_" + value, label: ["Lowers", "Uppers", "Both"][i], primary: mode === value,
      })) : [];
      const wall = best && options.find((u) => matches(u, best));
      const depth = best ? (upper && mode === "both" && wall ? `Lowers ${host.fmt(best.depth)} deep · Uppers ${host.fmt(wall.depth)} deep` :
        `${t.r.kind === "tall" ? "Tall" : t.r.kind === "wall" || (upper && mode === "wall") ? "Upper" : "Lower"} cabinets · ${host.fmt(best.depth)} deep`) : "";
      const all = [...packs, ...a.offers];
      const choices = buttons.map((b, i) => {
        const o = all[i];
        return o ? { ...b, primary: o === best, disabled: !allowed(o) } : b;
      });
      return [heading, ...choose, { type: /** @type {const} */ ("note"), id: "fillDepth", tone: /** @type {const} */ ("info"),
        text: depth || (choose.length ? "No matching widths. Choose one row." : "") }, ...choices];
    },

    /** A button of the block: leave it empty, or make the fill of that count (the room's checks, then the Cabinet generator). @param {string} id @param {Room} room @param {Cab[]} cabs @param {string} picked
     * @param {{ frames: import("./room.js").FrameBox[], ladder: boolean }} [floor] the base frames standing in the model, and whether the project stands cabinets on one */
    async press(id, room, cabs, picked, floor) {
      if (id === "fillRun_retry") {
        asked.clear();
        return host.redraw();
      }
      if (id === "fillRun_match") {
        const match = copy(room, cabs);
        if (!match) return host.redraw();
        const p = wallPlan(room, match.t, match.upper, match.offer, cabs, scribeRoom(metric()), false);
        if (p.error !== undefined) return host.notify(p.error, "warning");
        try {
          await host.ask(CABINETS, MAKE, p.data);
          next = mirror = null;
          await host.after?.(p.run.id, p.next);
          host.notify(`Added ${match.offer.count} matching uppers.`);
        } catch (e) {
          host.notify(e instanceof Error ? e.message : "Check the space above the row.", "warning");
        }
        return host.redraw();
      }
      if (id === UPPERS_ID || id === NO_UPPERS_ID) {
        const run = next;
        next = null;
        if (id === UPPERS_ID && run) await host.uppers?.add(run);
        return host.redraw();
      }
      const t = target(room, cabs, picked);
      if (id === LEAVE_ID) {
        // Free space is left by putting the question away; an empty run is remembered as left.
        if (t?.where) gap = null;
        else if (t) left.add(t.r.id);
        return host.redraw();
      }
      const upper = t && overhead(room, t);
      const choice = /^fillRun_mode_(base|wall|both)$/.exec(id);
      if (choice && upper) {
        mode = choice[1];
        return host.redraw();
      }
      if (!upper && mode !== "base") {
        mode = "base";
        host.notify("The upper space changed. Check the run before building.", "warning");
        return host.redraw();
      }
      const a = t ? asked.get(upper && mode === "wall" ? wallKey(t) : keyOf(t)) : null;
      const offer = a ? (a.packs?.find((_, k) => packId(k) === id) ?? a.offers?.find((o) => `fillRun_${o.count}` === id)) : null;
      if (!t || !offer) return host.redraw();
      const r = t.r;
      // Side by side from where what is left over goes to the walls (all of the space when no wall is at an end, as before).
      const total = (offer.widths ?? Array(offer.count).fill(offer.width)).reduce((s, w) => s + w, 0);
      const span = t.where || t.left || t.right ? { a: fillStart(t, total), b: t.b } : undefined;
      const wall = upper && walls(t).find((u) => matches(u, offer));
      const paired = upper && mode !== "base";
      if (paired && !wall) return host.notify("Choose a width that fits both rows.", "warning");
      const up = paired && upper && wall ? wallPlan(room, t, upper, wall, cabs, scribeRoom(metric()), mode === "wall" && !t.where) : null;
      if (up && up.error !== undefined) return host.notify(up.error, "warning");
      const plan = up && mode === "wall" ? up : fillPlan(room, r, offer, cabs, span, floor);
      if (plan.error !== undefined) return void host.notify(plan.error, "warning");
      try {
        const made = await host.ask(CABINETS, MAKE, up && mode === "both" ? { ...plan.data, uppers: up.data } : plan.data);
        if (up) {
          gap = next = mirror = null;
          if (mode === "wall" && t.where) left.add(r.id);
          await host.after?.(r.id, up.next);
          host.notify(mode === "both" ? `Built ${offer.count} lowers and ${offer.count} matching uppers.` : `Built ${offer.count} uppers.`);
          mode = "base";
          return host.redraw();
        }
        mirror = wall ? { t, offer: wall } : null;
        // The cabinets stand: what the room does next cannot undo that, so its failing is not the fill's.
        const more = host.after ? await host.after(r.id).catch(() => "") : "";
        next = r.kind === "base" ? r.id : null;
        const done = offer.widths ? packDoneLine(r.id, offer.count, packLabel(offer.widths, host.fmt), ladderOf(made)) : doneLine(r.id, offer.count, host.fmt(offer.width), ladderOf(made));
        host.notify(`${done}${more ? ` ${more}` : ""}`);
      } catch (e) {
        host.notify(`Run ${r.id}: ${e instanceof Error ? e.message : "the cabinets could not be made."}`, "warning");
      }
      return host.redraw();
    },
  };
}
