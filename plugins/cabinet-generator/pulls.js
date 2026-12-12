// @ts-check
// The project's pulls (docs/PROJECT-DEFAULTS.md) applied to a cabinet, and the check that a cabinet's
// pulls are the project's. Pure: settings in, settings out. A cabinet with no doors and no drawers
// (a shelf unit) has no pulls and is never listed. A bought trash pull-out's front is the maker's.
import { hasDoors, hasFaces } from "./sections.js";
import { heightKind } from "./project.js";

/** @typedef {import("./project.js").ProjectPulls} ProjectPulls */
/** @typedef {import("./cabinet.js").Sizes} Sizes */

/** The fields of a cabinet a pull sets. */
const DOOR_KEYS = ["doorPull", "doorPullFrom", "doorPullEnd", "doorPullEdge", "doorPullSpacing"];
const DRAWER_KEYS = ["drawerPull", "drawerPullFromTop", "pullSpacing", "drawerTwoAt"];

/** Whether a cabinet has drawer pulls to set: drawers that are not bought. @param {Sizes} s */
const hasDrawerPulls = (s) => hasFaces(s) && !(s.layout === "trash" && s.trashUnit !== "built");

/**
 * The cabinet's pull settings the project gives it: a door takes its kind's rule (base doors are
 * pulled at their tops, wall and tall doors at their bottoms, as the presets do), a drawer takes the
 * drawer rule. Only the fields of what the cabinet has. Nothing for a cabinet with neither, or when
 * the project sets no pulls.
 * @param {Sizes} s
 * @param {ProjectPulls | null} pulls
 * @returns {Record<string, string | number>}
 */
export function pullPatch(s, pulls) {
  if (!pulls) return {};
  /** @type {Record<string, string | number>} */
  const out = {};
  const doors = hasDoors(s) && s.hingeClose !== "push";
  const drawers = hasDrawerPulls(s);
  if (!doors && !drawers) return out;
  out.pullHole = pulls.hole;
  if (doors) {
    const kind = heightKind(s);
    const r = pulls[kind];
    Object.assign(out, { doorPull: r.type, doorPullFrom: kind === "base" ? "top" : "bottom", doorPullEnd: r.end, doorPullEdge: r.edge, doorPullSpacing: r.spacing });
  }
  if (drawers) Object.assign(out, { drawerPull: pulls.drawer.type, drawerPullFromTop: pulls.drawer.fromTop, pullSpacing: pulls.drawer.spacing, drawerTwoAt: pulls.drawer.twoAt });
  return out;
}

/** Whether two numbers are the same length: within a tenth of a millimetre. @param {unknown} a @param {unknown} b */
const same = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-4 : a === b);
/** A cabinet's setting by name, as the comparison reads it. @param {Sizes} s @param {string} k */
const at = (s, k) => /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (s))[k];

/**
 * What about a cabinet's pulls is not the project's, as the words the differ says: "door pulls",
 * "drawer pulls", or both; null when they are the project's or it has none. Only the fields the
 * project sets are compared, and a pull hole only where the cabinet has a pull.
 * @param {Sizes} s @param {ProjectPulls | null} pulls @returns {string | null}
 */
export function pullsDiffer(s, pulls) {
  const want = pullPatch(s, pulls);
  const keys = Object.keys(want);
  if (!keys.length) return null;
  /** @type {string[]} */
  const what = [];
  if (DOOR_KEYS.some((k) => k in want && !same(want[k], at(s, k)))) what.push("door pulls");
  if (DRAWER_KEYS.some((k) => k in want && !same(want[k], at(s, k)))) what.push("drawer pulls");
  if (!same(want.pullHole, at(s, "pullHole"))) what.push("the pull hole");
  return what.length ? `${what.join(" and ")} not the project's` : null;
}
