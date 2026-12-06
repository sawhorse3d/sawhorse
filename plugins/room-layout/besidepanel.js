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

/** The block's fields, in this order: the kind (select), one button per side for the shown kind (left then right: `ok` puts out the
 * add button; a side that does not take it but has a `fit` puts out the button sized to the gap; a side with neither puts out none),
 * then one note with why. Nothing at all when no kind in the block can go on either side (there is nothing to say). The note: the
 * last press's refusal while a side cannot; else the reasons of the sides that cannot, when no button was put out; else the reasons
 * of the sides that have a fit button (it says why the width is odd). None when none of these applies. `b` null: none.
 * @param {Beside | null} b @returns {any[]} */
export function besideSection(b) {
  if (!b || !b.kinds.length) return [];
  /** @param {any} x */
  const can = (x) => !!x && (x.ok || !!x.fit);
  const any = b.kinds.some((k) => can(b.offers[k]?.left) || can(b.offers[k]?.right));
  if (!any) return [];
  const kind = shownKind(b);
  const o = b.offers[kind];
  const word = KINDS[kind].label.toLowerCase();
  const name = bareName(b.name);
  /** @type {any[]} */
  const out = [{ type: "select", id: "besideKind", label: "Appliance", value: kind, options: b.kinds.map((k) => ({ value: k, label: KINDS[k].label })) }];
  const sides = /** @type {const} */ (["left", "right"]);
  for (const side of sides) {
    const x = o?.[side];
    if (x?.ok) out.push({ type: "button", id: side === "left" ? "besideLeft" : "besideRight", label: `Add ${word} ${side} of ${name}` });
    else if (x?.fit) out.push({ type: "button", id: `besideFit_${side}`, label: `Add a ${x.fit.label} ${word} ${side} of ${name}` });
  }
  const bad = sides.flatMap((side) => (o?.[side] && !o[side].ok ? [o[side]] : []));
  const fitted = sides.flatMap((side) => (o?.[side] && !o[side].ok && o[side].fit ? [o[side]] : []));
  const buttons = out.length > 1;
  /** @param {any[]} xs */
  const reasons = (xs) => [...new Set(xs.map((x) => x.error))];
  const said = besideState.why && bad.length ? [besideState.why] : !buttons ? reasons(bad) : fitted.length ? reasons(fitted) : [];
  const more = said.length === 1 ? bad.find((x) => x.error === said[0])?.more : undefined;
  if (said.length) out.push({ type: "note", id: "besideWhy", text: said.join(" "), ...(more ? { more } : {}), tone: "info" });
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
