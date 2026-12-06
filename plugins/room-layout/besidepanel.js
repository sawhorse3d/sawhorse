// @ts-check
// The Room panel's block for an appliance beside the selected cabinet: its fields, what it keeps between redraws, and what a press
// does. Pure: main.js reads the selection, makes the change as one undo step and says the line. The geometry is beside.js.
import { bareName } from "./room.js";
import { KINDS } from "./appliancekinds.js";
import { applianceState } from "./appliances.js";

/** @typedef {import("./room.js").Room} Room */
/** @typedef {import("./room.js").Cab} Cab */
/** @typedef {import("./appliancekinds.js").ApplianceKind} ApplianceKind */
/** What the block needs for the selected cabinet, as `beside.js` works it out once for a redraw: its name, whether it is tall, the kinds
 * offered and, for each, what each side can do. @typedef {{ id: number, name: string, tall: boolean, kinds: ApplianceKind[], offers: ReturnType<typeof import("./beside.js").besideOffers> }} Beside */

/** What the block keeps: the cabinet it is for, the kind picked in it (none: the start), and the line of the last refused press. */
export const besideState = { cab: 0, picked: /** @type {ApplianceKind | null} */ (null), why: "" };

/** The block is for cabinet `id` now: a new one starts again at the kind it would start at, with no old refusal.
 * @param {number} id */
export function besideSelect(id) {
  if (id === besideState.cab) return;
  besideState.cab = id;
  besideState.picked = null;
  besideState.why = "";
}

/** The kind picked in the select (one the block offers; anything else is ignored). @param {Beside | null} b @param {unknown} v */
export function besidePick(b, v) {
  const kind = b?.kinds.find((k) => k === v);
  if (kind) besideState.picked = kind;
}

/** The kind the select shows: the one picked, else a refrigerator for a tall cabinet, else the kind last used in the Appliances group,
 * else the first offered. @param {Beside} b @returns {ApplianceKind} */
export function shownKind(b) {
  const has = (/** @type {ApplianceKind | null} */ k) => (k && b.kinds.includes(k) ? k : null);
  return has(besideState.picked) ?? has(b.tall ? "refrigerator" : null) ?? has(applianceState.kind) ?? b.kinds[0];
}

/** The block's fields: the kind, the two buttons (a side that cannot take it is disabled) and the note that says why when both are
 * or the last press was refused. None without a cabinet (`b` null). @param {Beside | null} b @returns {any[]} */
export function besideSection(b) {
  if (!b || !b.kinds.length) return [];
  const kind = shownKind(b);
  const o = b.offers[kind];
  const word = KINDS[kind].label.toLowerCase();
  const name = bareName(b.name);
  /** @type {any[]} */
  const out = [{ type: "select", id: "besideKind", label: "Appliance", value: kind, options: b.kinds.map((k) => ({ value: k, label: KINDS[k].label })) }];
  for (const side of /** @type {const} */ (["left", "right"])) out.push({ type: "button", id: side === "left" ? "besideLeft" : "besideRight", label: `Add ${word} ${side} of ${name}`, disabled: !o?.[side].ok });
  // The reasons of the sides that cannot, said when both cannot, or when a press was refused (a side still cannot).
  const bad = [o?.left, o?.right].flatMap((x) => (x && !x.ok ? [x] : []));
  const said = besideState.why && bad.length ? [besideState.why] : bad.length === 2 ? [...new Set(bad.map((x) => x.error))] : [];
  const more = said.length === 1 ? bad.find((x) => x.error === said[0])?.more : undefined;
  if (said.length) out.push({ type: "note", id: "besideWhy", text: said.join(" "), ...(more ? { more } : {}), tone: "info" });
  // A gap that holds the appliance but not its sides: one button for it sized to the gap.
  for (const side of /** @type {const} */ (["left", "right"])) {
    const x = o?.[side];
    if (x && !x.ok && x.fit) out.push({ type: "button", id: `besideFit_${side}`, label: `Add a ${x.fit.label} ${word} instead` });
  }
  return out;
}

/** A press: the room with the appliance added, its undo step's title and the line to say, or the refusal (kept to show under the
 * buttons). `fit`: the appliance sized to the gap beside the cabinet (the offer's `fit`), not the kind's own width.
 * @param {Room} room @param {Cab[]} cabs @param {Beside | null} b @param {"left" | "right"} side
 * @param {(room: Room, cabs: Cab[], id: number, side: "left" | "right", kind: ApplianceKind, width?: number) => ReturnType<typeof import("./beside.js").beside>} make
 * @param {boolean} [fit]
 * @returns {{ room: Room, title: string, said: string, edit: number } | { error: string }} */
export function besidePress(room, cabs, b, side, make, fit = false) {
  if (!b) return { error: "Select a cabinet first." };
  const kind = shownKind(b);
  const offer = b.offers[kind]?.[side];
  const f = fit && offer && !offer.ok ? offer.fit : undefined;
  if (fit && !f) return { error: "That gap does not take it." };
  const x = f ? make(room, cabs, b.id, side, kind, f.width) : make(room, cabs, b.id, side, kind);
  if ("error" in x) {
    besideState.why = x.error;
    return { error: x.error };
  }
  besideState.why = "";
  const label = KINDS[kind].label;
  const name = bareName(b.name);
  const title = `Add ${f ? `${f.label} ` : ""}${label.toLowerCase()} ${side} of ${name}`;
  const said = f ? `${label} added ${side} of ${name}, ${f.label} wide: set its real width in Appliances.` : `${label} added ${side} of ${name}, on run ${x.run.id}.`;
  return { room: x.room, title, said, edit: x.appliance.id };
}
