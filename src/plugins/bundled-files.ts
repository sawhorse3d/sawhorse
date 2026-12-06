// The sample plugins' files as text, for bundled.ts (which loads this module when a sample is
// first needed, so the text is its own download). Type declarations are for the checker only:
// they never run, and are not downloaded.
const raw = import.meta.glob<string>(["../../plugins/*/**/*", "!**/*.d.ts"], { query: "?raw", import: "default", eager: true });

/** Each bundled plugin's files, keyed by the plugin folder's name. */
export function bundledFiles(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const [key, text] of Object.entries(raw)) {
    const m = /\/plugins\/([^/]+)\/(.+)$/.exec(key);
    if (!m) continue;
    (out[m[1]] ??= {})[m[2]] = text;
  }
  return out;
}
