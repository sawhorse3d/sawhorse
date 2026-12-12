// @ts-check
// A cabinet in sections, stacked bottom to top: each holds shelves, pull-out trays (drawer boxes with no faces) or
// drawers, and has a door of its own, shares the door of the section under it, or has none. A fixed shelf (a divider)
// stands between two sections. The top section takes the height that is left. Only layout: "sections" uses this.
//
// Stacked (stack: "boxes"): each section is a box of its own. Where a divider stood there is a seam: the lower box's top
// and the upper box's bottom, two thicknesses in all, and the fronts' line is the seam itself.
//
// Heights are the cabinet's (cabinet.js): z up from the floor.
const IN = 0.0254;
const MM = 0.001;

/** @typedef {import("./cabinet.js").Sizes} Sizes */
/** @typedef {import("./sections.js").SectionSizes} SectionSizes */
/** @typedef {import("./sections.js").Section} Section */
/** @typedef {import("./sections.js").Band} Band */

export const MOST_SECTIONS = 4;
/** @type {("trays" | "shelves" | "drawers")[]} */
const INSIDE = ["trays", "shelves", "drawers"];
/** @type {("door" | "shared" | "open")[]} */
const FRONT = ["door", "shared", "open"];
/** @type {("one" | "boxes")[]} */
const STACK = ["one", "boxes"];

/** Whether each section is a box of its own, stacked on the one under it. @param {Sizes} s */
export const stacked = (s) => s.layout === "sections" && s.stack === "boxes";
/** What stands between two sections: a fixed shelf, or a stacked box's top and the next one's bottom. @param {Sizes} s */
const between = (s) => (stacked(s) ? 2 : 1) * s.thickness;

/** Two sections to start: pull-outs with shelves over them. The tray's 4 in is a 2015 dealer spec book's roll-out tray
 * (docs/research/pullout-pantry-sources.md); the heights and counts are starting values. @param {boolean} metric @returns {SectionSizes} */
export const sectionDefaults = (metric) => ({
  sections: 2,
  sec1In: "trays", sec1Count: 4, sec1High: metric ? 1120 * MM : 44 * IN, sec1Front: "door",
  sec2In: "shelves", sec2Count: 2, sec2High: metric ? 400 * MM : 16 * IN, sec2Front: "door",
  sec3In: "shelves", sec3Count: 1, sec3High: metric ? 400 * MM : 16 * IN, sec3Front: "door",
  sec4In: "shelves", sec4Count: 1, sec4High: metric ? 400 * MM : 16 * IN, sec4Front: "door",
  trayHigh: metric ? 100 * MM : 4 * IN,
  stack: "one",
});

/** Saved settings, checked. @param {Record<string, unknown>} s @param {boolean} metric @returns {SectionSizes} */
export function normalizeSections(s, metric) {
  const d = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (sectionDefaults(metric)));
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [k, v] of Object.entries(d)) {
    const x = s[k];
    if (typeof v === "number") out[k] = typeof x === "number" && Number.isFinite(x) ? (/Count$|^sections$/.test(k) ? Math.round(x) : x) : v;
    else out[k] = /** @type {string[]} */ (k === "stack" ? STACK : /In$/.test(k) ? INSIDE : FRONT).includes(/** @type {string} */ (x)) ? x : v;
  }
  return /** @type {SectionSizes} */ (/** @type {unknown} */ (out));
}

/** The sections as set, bottom to top. @param {Sizes} s @returns {Section[]} */
export function sectionsOf(s) {
  if (s.layout !== "sections") return [];
  const v = /** @type {Record<string, any>} */ (/** @type {unknown} */ (s));
  return Array.from({ length: Math.max(0, Math.min(MOST_SECTIONS, s.sections)) }, (_, i) => ({ inside: v[`sec${i + 1}In`], count: v[`sec${i + 1}Count`], high: v[`sec${i + 1}High`], front: v[`sec${i + 1}Front`] }));
}

/** Whether a cabinet of any style has doors. @param {Sizes} s */
export const hasDoors = (s) => s.layout === "doors" || s.layout === "mixed" || sectionsOf(s).some((x) => x.inside !== "drawers" && x.front === "door");
/** Whether it has drawers with faces (or a trash pull-out's). @param {Sizes} s */
export const hasFaces = (s) => s.layout === "drawers" || s.layout === "mixed" || s.layout === "trash" || sectionsOf(s).some((x) => x.inside === "drawers");
/** Whether it has boxes on runners: drawers, a trash pull-out, or trays. @param {Sizes} s */
export const hasBoxes = (s) => hasFaces(s) || sectionsOf(s).some((x) => x.inside === "trays" && x.count > 0);
/** Whether it can have shelves, and whether it has. @param {Sizes} s */
export const takesShelves = (s) => s.layout === "shelves" || s.layout === "doors" || s.layout === "mixed" || sectionsOf(s).some((x) => x.inside === "shelves");
/** @param {Sizes} s */
export const hasShelves = (s) => (s.layout === "sections" ? sectionsOf(s).some((x) => x.inside === "shelves" && x.count > 0) : takesShelves(s) && s.shelves > 0);

/** What cannot be built, with what to change, or null. @param {Sizes} s @returns {string | null} */
export function sectionsIssue(s) {
  if (s.layout !== "sections") return null;
  if (!(s.sections >= 2 && s.sections <= MOST_SECTIONS)) return `Sections: 2 to ${MOST_SECTIONS}. For one, pick another style.`;
  if (s.front !== "overlay" || (s.blind ?? "none") !== "none") return "A cabinet in sections has full overlay fronts and no blind corner: set Mounting to Full overlay and Blind corner to None.";
  if (stacked(s) && s.top === "stretchers") return "Stacked boxes each have a full top: set Top to Full panel.";
  const all = sectionsOf(s);
  for (const [i, x] of all.entries()) {
    const who = `Section ${i + 1}`;
    const least = x.inside === "shelves" ? 0 : 1;
    if (!(x.count >= least && x.count <= 12)) return `${who}: ${least} to 12 ${x.inside}.`;
    if (i < all.length - 1 && !(x.high > 0)) return `${who}: its height must be more than 0.`;
    const under = all[i - 1];
    if (x.front === "shared" && x.inside !== "drawers" && (!under || under.inside === "drawers" || under.front === "open")) return `${who}: there is no door under it to share. Give it its own door, or none.`;
  }
  return null;
}

/**
 * Where everything goes between the bottom (`floor`) and the top (`ceiling`): the sections' spaces, the dividers'
 * undersides, and the fronts as cabinet.js's bands (`f0`, `f1`: where a front's line is, when not the opening's).
 * Two closed fronts meet at the middle of the divider between them; beside an open section, the front covers it.
 * Stacked: `dividers` are the undersides of the lower boxes' tops, `seams` the planes the boxes meet at (a thickness
 * higher), and every front's line is its box's seam.
 * @param {Sizes} s @param {number} kick @param {number} floor @param {number} ceiling
 * @returns {string | { zones: { z0: number, z1: number, inside: string, count: number, door: boolean }[], dividers: number[], seams: number[], bands: Band[] }}
 */
export function sectionLayout(s, kick, floor, ceiling) {
  const t = s.thickness;
  const boxes = stacked(s);
  const d = between(s);
  const all = sectionsOf(s);
  /** @type {{ z0: number, z1: number, inside: string, count: number, door: boolean }[]} */
  const zones = [];
  /** @type {number[]} */
  const dividers = [];
  let z = floor;
  let door = false;
  for (const [i, x] of all.entries()) {
    const top = i === all.length - 1 ? ceiling : z + x.high;
    door = x.inside !== "drawers" && (x.front === "door" || (x.front === "shared" && door));
    if (top > ceiling + 1e-9 || !(top - z > 2 * t)) return "The sections do not fit in the cabinet's height: make them shorter, or the cabinet taller.";
    zones.push({ z0: z, z1: top, inside: x.inside, count: x.count, door });
    if (i < all.length - 1) dividers.push(top);
    z = top + d;
  }
  /** One front can stand before several sections: the first and the last of them. @type {{ a: number, b: number }[]} */
  const groups = [];
  all.forEach((x, i) => (x.front === "shared" && x.inside !== "drawers" ? (groups[groups.length - 1].b = i) : groups.push({ a: i, b: i })));
  const closed = (/** @type {number} */ i) => zones[i].inside === "drawers" || zones[i].door;
  /** The line between section i and the next one's fronts. @param {number} i */
  const line = (i) => dividers[i] + (boxes ? t : closed(i) && closed(i + 1) ? t / 2 : closed(i) ? t : 0);
  /** @type {Band[]} */
  const bands = [];
  for (const { a, b } of groups) {
    const f0 = a === 0 ? kick : line(a - 1);
    const f1 = b === all.length - 1 ? s.height : line(b);
    const [z0, z1, n] = [zones[a].z0, zones[b].z1, zones[a].count];
    if (zones[a].inside !== "drawers") bands.push({ z0, z1, f0, f1, kind: zones[a].door ? "door" : "open" });
    // Drawers: faces of one height, each opening as tall as its face but at the section's ends.
    else for (let k = 0; k < n; k++) {
      const at = (/** @type {number} */ j) => f0 + ((f1 - f0) * j) / n;
      bands.push({ z0: k ? at(k) : z0, z1: k < n - 1 ? at(k + 1) : z1, f0: at(k), f1: at(k + 1), kind: "drawer" });
    }
  }
  return { zones, dividers, seams: boxes ? dividers.map((z) => z + t) : [], bands };
}

/** Room for one tray or drawer, to start: 8 in, a starting value. */
const ROOM = 8 * IN;
/** The sections shared out evenly over the cabinet's height, with no more in each than fit, when they do not fit
 * as they are (another style, or a section more): unchanged when they do. @param {Sizes} s @returns {Sizes} */
export function fitSections(s) {
  const kick = s.base === "toekick" ? s.toeKick : 0;
  const inside = s.height - kick - 2 * s.thickness;
  const all = sectionsOf(s);
  const n = all.length;
  const used = all.slice(0, -1).reduce((z, x) => z + x.high + between(s), 0);
  if (n < 2 || inside - used >= ROOM) return s;
  const high = Math.floor((inside - (n - 1) * between(s)) / n / (5 * MM)) * 5 * MM;
  /** @type {Record<string, number>} */
  const out = {};
  all.forEach((x, i) => {
    if (i < n - 1) out[`sec${i + 1}High`] = high;
    out[`sec${i + 1}Count`] = Math.min(x.count, Math.max(x.inside === "shelves" ? 0 : 1, Math.floor(high / ROOM) - (x.inside === "shelves" ? 1 : 0)));
  });
  return { ...s, ...out };
}

const WORDS = { trays: ["pull-out tray", "pull-out trays"], shelves: ["shelf", "shelves"], drawers: ["drawer", "drawers"] };
/** "4 pull-out trays, then 2 shelves", bottom to top. @param {Sizes} s */
export const sectionsText = (s) => sectionsOf(s).map((x) => (x.count ? `${x.count} ${WORDS[x.inside][x.count === 1 ? 0 : 1]}` : "open space")).join(", then ") + (stacked(s) ? `, as ${sectionsOf(s).length} stacked boxes` : "");
