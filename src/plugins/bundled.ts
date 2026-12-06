// The sample plugins shipped with the app (plugins/ in the repository). They are bundled as
// text and listed once they are needed, disabled until the person enables them (the permissions
// are shown first), the same way in the browser and on the desktop.
//
// The text is about a third of the app's start-up script, so it is a module of its own
// (bundled-files.ts), loaded by PluginManager.loadSamples: when the Plugins pane opens, when a
// plugin is enabled or installed, or at start only if a plugin was enabled before (its grant
// is kept). A start that uses none of them does not download it.

export type BundledFiles = Record<string, Record<string, string>>;

let all: Promise<BundledFiles> | null = null;

/** Each bundled plugin's files, keyed by the plugin folder's name. A failed load is retried on the next call. */
export function bundledPlugins(): Promise<BundledFiles> {
  all ??= import("./bundled-files").then(
    (m) => m.bundledFiles(),
    (err: unknown) => {
      all = null;
      throw err;
    },
  );
  return all;
}
