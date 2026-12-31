// Interface size and high contrast (#205): settings for older users and for people who do
// not see sharply.
//
// Both are per-viewer conveniences kept in localStorage and written as attributes on <html>,
// where src/styles/tokens.css reads them:
//   data-ui-scale="125"   scales every icon, label and the tool rail through --ui-scale
//   data-contrast="high"  swaps the palette for one with 6:1 rules and 10:1 ink
// Nothing here touches the model, the file format or the document.
//
// Defaults are the approved mock: no attribute, the same pixels as before.

export const UI_SCALE_KEY = "sawhorse.uiScale";
export const CONTRAST_KEY = "sawhorse.contrast";

export const UI_SCALES = ["100", "125", "150"] as const;
export type UiScale = (typeof UI_SCALES)[number];

export const CONTRASTS = ["normal", "high"] as const;
export type Contrast = (typeof CONTRASTS)[number];

export function loadUiScale(): UiScale {
  try {
    const v = localStorage.getItem(UI_SCALE_KEY);
    if (v && (UI_SCALES as readonly string[]).includes(v)) return v as UiScale;
  } catch {
    /* storage blocked: the default */
  }
  return "100";
}

export function loadContrast(): Contrast {
  try {
    const v = localStorage.getItem(CONTRAST_KEY);
    if (v && (CONTRASTS as readonly string[]).includes(v)) return v as Contrast;
  } catch {
    /* storage blocked: the default */
  }
  return "normal";
}

/** How many times larger than the mock the interface is drawn now (1, 1.25 or 1.5), for the
 * few sizes worked out in script; the stylesheets have it as --ui-scale. */
export function uiScale(): number {
  return typeof document === "undefined" ? 1 : Number(document.documentElement.dataset.uiScale ?? 100) / 100;
}

/** Write both settings on <html>; the stylesheets do the rest. */
export function applyA11y(scale: UiScale, contrast: Contrast): void {
  const root = document.documentElement;
  if (scale === "100") delete root.dataset.uiScale;
  else root.dataset.uiScale = scale;
  if (contrast === "normal") delete root.dataset.contrast;
  else root.dataset.contrast = contrast;
}

export function saveUiScale(scale: UiScale): void {
  try {
    localStorage.setItem(UI_SCALE_KEY, scale);
  } catch {
    /* per-viewer convenience only */
  }
}

export function saveContrast(contrast: Contrast): void {
  try {
    localStorage.setItem(CONTRAST_KEY, contrast);
  } catch {
    /* per-viewer convenience only */
  }
}
