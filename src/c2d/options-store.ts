// The check settings kept on this device (localStorage). Blocked or damaged storage means the
// defaults; a write that fails lasts until the page closes.
import { DEFAULT_OPTIONS, readOptions, type CheckOptions } from "./options";

export const OPTIONS_KEY = "sawhorse.c2d.check";

/** The settings kept on this device, or the defaults. */
export function loadOptions(): CheckOptions {
  try {
    const raw = localStorage.getItem(OPTIONS_KEY);
    return raw ? readOptions(JSON.parse(raw)) : { ...DEFAULT_OPTIONS };
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

/** Keep the settings on this device. */
export function saveOptions(o: CheckOptions): void {
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(o));
  } catch {
    /* storage blocked: the settings last until the page closes */
  }
}
