// Where installed plugins live, per host:
//
// - Desktop (Tauri): folders under <app data>/plugins/<id>/, read on start. Install from
//   .zip writes one; Uninstall removes it; "Load unpacked folder" reads a folder the person
//   picks (read again on Reload, never copied); "Open folder" shows it in the file manager.
//   The fs plugin's scope allows only $APPDATA (src-tauri/capabilities/default.json) and the
//   folders picked in a dialog. An install is put together in <app data>/plugins-staging/,
//   beside the plugins and not among them, in folders whose names do not start with a dot
//   (#159): on Linux and macOS the scope does not reach a name that does.
// - Browser: installed packages in IndexedDB (store.ts); a .zip can also be loaded for this
//   session only.
import { isTauri } from "../io/files";
import { startFolder } from "../io/folder";
import { browserPackages } from "./store";
import { BAD_SEGMENT, filesFromEntries, PACKAGE_LIMITS, PackageError } from "./zip";

export interface InstalledFolder {
  files: Record<string, string>;
  /** The folder (desktop). */
  location?: string;
}

export interface PluginPlatform {
  kind: "desktop" | "browser";
  /** Every installed plugin's files. */
  list(): Promise<InstalledFolder[]>;
  /** Keep a plugin's files; returns its folder on desktop. */
  install(id: string, files: Record<string, string>): Promise<string | undefined>;
  uninstall(id: string, location?: string): Promise<void>;
  /** Desktop: pick a plugin folder and read it. */
  pickFolder?(): Promise<InstalledFolder | null>;
  /** Desktop: read a folder again (Reload of an unpacked plugin). */
  readFolder?(location: string): Promise<Record<string, string>>;
  /** Desktop: show the folder in the file manager. */
  openFolder?(location: string): Promise<void>;
}

const TEXT = /\.(m?js|json|md|txt)$|(^|\/)(LICEN[CS]E|NOTICE|COPYING)$/i;

async function tauriFs() {
  return import("@tauri-apps/plugin-fs");
}

async function pluginsRoot(): Promise<string> {
  const { appDataDir, join } = await import("@tauri-apps/api/path");
  return join(await appDataDir(), "plugins");
}

/** #159: where an install is put together (`new-<id>-<stamp>`) and where the version it
 * replaces waits until the new one is in place (`old-<id>-<stamp>`). */
async function holdRoot(): Promise<string> {
  const { appDataDir, join } = await import("@tauri-apps/api/path");
  return join(await appDataDir(), "plugins-staging");
}

/** A folder an install made there: which kind, whose, and when (the stamp's Date.now()). */
const HELD = /^(new|old)-(.+)-(\d+)-\d+$/;

/** A folder left there is not removed until it is this old (ms): a younger one may belong to
 * an install that is running in another copy of the app. */
export const LEFTOVER_MS = 10 * 60_000;

/** One at a time, in this window: an install, an uninstall, and the clearing up before a listing. */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = turn.then(run, run);
  turn = next.catch(() => undefined);
  return next;
}

/** Whether the staging folder is there as a real folder. A link in its place could lead
 * anywhere (to the plugins themselves, say): nothing is written or cleared through one. */
async function holdIsFolder(hold: string): Promise<boolean> {
  const fs = await tauriFs();
  if (!(await fs.exists(hold))) return false;
  const info = await fs.lstat(hold);
  return info.isDirectory && !info.isSymlink;
}

/** What is in the staging folder; nothing when it is not there or is not a real folder. Only
 * ever the names directly in it: every path cleared is that folder joined with one of them. */
async function heldEntries(hold: string): Promise<{ name: string; isDirectory: boolean; isSymlink: boolean }[]> {
  if (!(await holdIsFolder(hold))) return [];
  const fs = await tauriFs();
  return (await fs.readDir(hold)).map((e) => ({ name: e.name, isDirectory: e.isDirectory, isSymlink: e.isSymlink }));
}

/** Whether a folder holds a `plugin.json` that is a file and not a link, as every installed
 * plugin's folder does. Read from the names in the folder, so that "it is not there" and "the
 * look could not be made" are told apart: the second throws, and the folder is then left for
 * the next time, not taken for one without a plugin in it and removed. */
async function holdsPlugin(dir: string): Promise<boolean> {
  const fs = await tauriFs();
  const entry = (await fs.readDir(dir)).find((e) => e.name === "plugin.json");
  return !!entry && entry.isFile && !entry.isSymlink;
}

/**
 * #159: what an install that was stopped left behind (the app closed or killed while it ran).
 * An old version whose plugin is not there is put back, if it holds a `plugin.json`: the
 * install was stopped between moving it away and moving the new one in. (If the look for that
 * file cannot be made, the folder is left as it is: it may be the only copy of the plugin.)
 * What else an install
 * made is removed once it is LEFTOVER_MS old: a new version half written, an old one whose
 * plugin is in place, an old one with no `plugin.json` in it. What an install did not make (a
 * name that is not one of its names, or something that is not a folder) is removed at once.
 * Only what is directly in the staging folder is touched, and no link is followed out of it:
 * a link there is not something an install makes, so it is never put back, and only the link
 * itself is removed; a folder is removed whole by the fs plugin, which removes a link inside
 * it and not what the link points to.
 * Nothing here stops a listing or an install: what cannot be cleared is left for next time.
 */
async function clearLeftovers(): Promise<void> {
  try {
    const fs = await tauriFs();
    const { join } = await import("@tauri-apps/api/path");
    const root = await pluginsRoot();
    const hold = await holdRoot();
    const now = Date.now();
    // The latest first: of two old versions of one plugin, the later one is put back.
    const entries = (await heldEntries(hold)).sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
    for (const e of entries) {
      const full = await join(hold, e.name);
      const m = HELD.exec(e.name);
      try {
        if (e.isSymlink) await fs.remove(full);
        else if (m && m[1] === "old" && e.isDirectory && !(await fs.exists(await join(root, m[2]))) && (await holdsPlugin(full))) await fs.rename(full, await join(root, m[2]));
        else if (!m || !e.isDirectory || now - Number(m[3]) >= LEFTOVER_MS) await fs.remove(full, { recursive: true });
      } catch {
        // Left for the next start or the next install.
      }
    }
  } catch {
    // The folder could not be read: nothing is cleared this time.
  }
}

/** Every text file under a folder (skipping dotfiles and node_modules), keyed by relative path. */
async function readTree(dir: string): Promise<Record<string, string>> {
  const fs = await tauriFs();
  const { join } = await import("@tauri-apps/api/path");
  const entries: Record<string, Uint8Array> = {};
  let count = 0;
  let total = 0;
  const walk = async (d: string, prefix: string, depth: number) => {
    if (depth > 32) throw new PackageError("the plugin folder nests more than 32 folders deep");
    for (const e of await fs.readDir(d)) {
      if (e.name.startsWith(".") || e.name === "node_modules") continue;
      if (++count > PACKAGE_LIMITS.files) throw new PackageError(`the plugin folder holds more than ${PACKAGE_LIMITS.files} files`);
      const full = await join(d, e.name);
      if (e.isDirectory) await walk(full, `${prefix}${e.name}/`, depth + 1);
      else if (e.isFile && TEXT.test(e.name)) {
        // Measured before it is read (lane 16).
        const size = (await fs.stat(full)).size;
        total += size;
        if (size > PACKAGE_LIMITS.fileBytes) throw new PackageError(`${prefix}${e.name} is larger than ${PACKAGE_LIMITS.fileBytes / 1024 / 1024} MB`);
        if (total > PACKAGE_LIMITS.bytes) throw new PackageError(`the plugin folder is larger than ${PACKAGE_LIMITS.bytes / 1024 / 1024} MB`);
        entries[`${prefix}${e.name}`] = await fs.readFile(full);
      }
    }
  };
  await walk(dir, "", 0);
  return filesFromEntries(entries).files;
}

function desktop(): PluginPlatform {
  return {
    kind: "desktop",
    async list() {
      // #159: first what a stopped install left, so a plugin it moved away is listed again.
      await inTurn(clearLeftovers);
      const fs = await tauriFs();
      const root = await pluginsRoot();
      if (!(await fs.exists(root))) return [];
      const { join } = await import("@tauri-apps/api/path");
      const out: InstalledFolder[] = [];
      for (const e of await fs.readDir(root)) {
        if (!e.isDirectory || e.name.startsWith(".")) continue;
        const location = await join(root, e.name);
        try {
          out.push({ files: await readTree(location), location });
        } catch {
          out.push({ files: {}, location });
        }
      }
      return out;
    },
    install(id, files) {
      return inTurn(async () => {
        await clearLeftovers();
        const fs = await tauriFs();
        const { join, dirname, sep } = await import("@tauri-apps/api/path");
        const root = await pluginsRoot();
        const hold = await holdRoot();
        const dir = await join(root, id);
        // Lane 16: written into a staging folder first, then swapped in, so a failure halfway
        // leaves the installed version as it was; every target is checked to be inside it.
        // #159: that folder, and the one the installed version waits in during the swap, are
        // beside `plugins` and have plain names. They were `.staging-…` and `.old-…` inside
        // it, which the fs scope refuses on Linux and macOS ("forbidden path").
        const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
        const staging = await join(hold, `new-${id}-${stamp}`);
        const s = sep();
        const inside = (base: string, p: string) => p.startsWith(base.endsWith(s) ? base : `${base}${s}`);
        // Written through a link, the new version would be put together somewhere else.
        if ((await fs.exists(hold)) && !(await holdIsFolder(hold))) throw new Error(`the plugin staging folder is not a folder (${hold}): remove it and install again`);
        try {
          await fs.mkdir(root, { recursive: true });
          await fs.mkdir(staging, { recursive: true });
          for (const [rel, text] of Object.entries(files)) {
            const segs = rel.split("/");
            if (segs.some((x) => !x || x === "." || x === ".." || BAD_SEGMENT.test(x))) throw new PackageError(`not a plain file name: ${rel.slice(0, 120)}`);
            const target = await join(staging, ...segs);
            if (!inside(staging, target)) throw new PackageError(`${rel.slice(0, 120)} would be written outside the plugin's folder`);
            await fs.mkdir(await dirname(target), { recursive: true });
            await fs.writeTextFile(target, text);
          }
          const old = (await fs.exists(dir)) ? await join(hold, `old-${id}-${stamp}`) : null;
          if (old) await fs.rename(dir, old);
          try {
            await fs.rename(staging, dir);
          } catch (e) {
            // The error shown is the swap's, also when the old version cannot be moved back:
            // it then waits where it is and is put back at the next start or install.
            if (old) await fs.rename(old, dir).catch(() => undefined);
            throw e;
          }
          if (old) await fs.remove(old, { recursive: true }).catch(() => undefined);
          return dir;
        } catch (e) {
          await fs.remove(staging, { recursive: true }).catch(() => undefined);
          throw e;
        }
      });
    },
    uninstall(id, location) {
      return inTurn(async () => {
        const fs = await tauriFs();
        const { join, sep } = await import("@tauri-apps/api/path");
        const root = await pluginsRoot();
        const dir = location ?? (await join(root, id));
        // Only ever a folder inside <app data>/plugins (#159: not one beside it whose name
        // starts with "plugins", as the staging folder's does).
        if (!dir.startsWith(`${root}${sep()}`)) throw new Error("that plugin is not in the app's plugin folder");
        if (await fs.exists(dir)) await fs.remove(dir, { recursive: true });
        // #159: and any old version of it a stopped install left waiting, whatever its age,
        // so that the plugin is not put back at the next start. Never a new version: it may be
        // one another copy of the app is writing at this moment, and its install would then go
        // on into a folder made again without the files already written. A new version left
        // by a stopped install goes with the other leftovers, by its age.
        const hold = await holdRoot();
        for (const e of await heldEntries(hold).catch(() => [])) {
          const m = HELD.exec(e.name);
          if (!m || m[1] !== "old" || m[2] !== id) continue;
          // A link is removed as a link, never as the folder it points to.
          await fs.remove(await join(hold, e.name), e.isSymlink ? undefined : { recursive: true }).catch(() => undefined);
        }
      });
    },
    async pickFolder() {
      const { open } = await import("@tauri-apps/plugin-dialog");
      // #71, #80: on Linux this dialog starts where Open and Save start (src/io/folder.ts),
      // not in the working directory. The folder picked is not kept as that folder: a
      // plugin's folder is not where the models are.
      const folder = await startFolder();
      // recursive: the dialog adds the folder and everything under it to the fs scope.
      const dir = await open({ directory: true, multiple: false, recursive: true, title: "Load an unpacked plugin folder", ...(folder ? { defaultPath: folder } : {}) });
      if (typeof dir !== "string") return null;
      return { files: await readTree(dir), location: dir };
    },
    readFolder: (location) => readTree(location),
    async openFolder(location) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_plugin_folder", { path: location });
    },
  };
}

function browser(): PluginPlatform {
  return {
    kind: "browser",
    async list() {
      return (await browserPackages.list()).map((files) => ({ files }));
    },
    async install(id, files) {
      if (!(await browserPackages.put(id, files))) throw new Error("this browser is not keeping data for the app (private window or storage blocked): load the plugin for this session instead");
      return undefined;
    },
    async uninstall(id) {
      await browserPackages.remove(id);
    },
  };
}

export function pluginPlatform(): PluginPlatform {
  return isTauri() ? desktop() : browser();
}
