// @ts-check
// Lengths in a sentence, with the document's unit (docs/ONE-FLOW.md: units on every number).
// `units.format` writes a number with no unit (the panel's fields carry it): inch documents read
// "24 in", metric "600 mm". Feet and inches carry their own marks, so they get nothing added.
// Pure; the plugin passes its `units` in.

/** A length as the document shows it (units.format has no unit: the fields carry it), with the document's unit after it, for a sentence that stands alone. Feet and inches carry their own marks. @param {string} shown units.format's text @param {string} system units.system() @param {string} short units.short() */
export const withUnit = (shown, system, short) => (system === "ft-in" || !short ? shown : `${shown} ${short}`);

/**
 * The two writers a panel needs: `said(m)` one length with its unit ("24 in"), and `unit(text)` text
 * of lengths written by units.format ("24 × 34 1/2 × 23 1/4") with the unit once after it.
 * @param {{ system(): string, short?: () => string, format(m: number): string }} units
 */
export function writers(units) {
  const short = () => (typeof units.short === "function" ? units.short() : "");
  return {
    said: (/** @type {number} */ m) => withUnit(units.format(m), units.system(), short()),
    unit: (/** @type {string} */ text) => withUnit(text, units.system(), short()),
  };
}
