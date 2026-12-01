// #159: the desktop's plugin folders. An install is put together beside <app data>/plugins and
// swapped in; nothing it makes has a name that starts with a dot, which Tauri's fs scope
// refuses on Linux and macOS ("forbidden path"); and what a stopped install left is put back
// or removed at the next start and the next install. Driven with a stand-in for the fs plugin
// that keeps folders in memory and refuses a dot name under the app's data folder as the scope
// does there. A real install is the desktop app's to show (tried by hand, see the changelog).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEFTOVER_MS, pluginPlatform } from "./platform";

const APP = "/home/t/.local/share/app.sawhorse.desktop";
const PLUGINS = `${APP}/plugins`;
const HOLD = `${APP}/plugins-staging`;
const ID = "org.example.hello-box";

const disk = vi.hoisted(() => {
  const APP = "/home/t/.local/share/app.sawhorse.desktop";
  const files = new Map<string, string>();
  const dirs = new Set<string>();
  /** Every path the fs plugin was asked about, in order. */
  const asked: string[] = [];
  const hooks: { rename: ((from: string, to: string) => void) | null; write: ((path: string) => void) | null; remove: ((path: string) => void) | null } = { rename: null, write: null, remove: null };
  /** The scope: only under the app's data folder, and no part below it that starts with a dot. */
  const check = (p: string) => {
    asked.push(p);
    const rest = p === APP ? "" : p.startsWith(`${APP}/`) ? p.slice(APP.length + 1) : null;
    if (rest === null || rest.split("/").some((s) => s.startsWith("."))) throw new Error(`forbidden path: ${p}`);
  };
  const parent = (p: string) => p.slice(0, p.lastIndexOf("/"));
  const has = (p: string) => dirs.has(p) || files.has(p);
  const under = (p: string, base: string) => p === base || p.startsWith(`${base}/`);
  const api = {
    async exists(p: string) {
      check(p);
      return has(p);
    },
    async mkdir(p: string, o?: { recursive?: boolean }) {
      check(p);
      if (!o?.recursive && !dirs.has(parent(p))) throw new Error(`no such folder: ${parent(p)}`);
      for (let d = p; d.length >= APP.length; d = parent(d)) dirs.add(d);
    },
    async writeTextFile(p: string, text: string) {
      check(p);
      hooks.write?.(p);
      if (!dirs.has(parent(p))) throw new Error(`no such folder: ${parent(p)}`);
      files.set(p, text);
    },
    async readDir(p: string) {
      check(p);
      if (!dirs.has(p)) throw new Error(`no such folder: ${p}`);
      const names = new Map<string, boolean>();
      for (const d of dirs) if (parent(d) === p) names.set(d.slice(p.length + 1), true);
      for (const f of files.keys()) if (parent(f) === p) names.set(f.slice(p.length + 1), false);
      return [...names].map(([name, isDirectory]) => ({ name, isDirectory, isFile: !isDirectory, isSymlink: false }));
    },
    async rename(from: string, to: string) {
      check(from);
      check(to);
      hooks.rename?.(from, to);
      if (!has(from)) throw new Error(`no such file or folder: ${from}`);
      if (has(to)) throw new Error(`already there: ${to}`);
      if (!dirs.has(parent(to))) throw new Error(`no such folder: ${parent(to)}`);
      for (const d of [...dirs]) {
        if (!under(d, from)) continue;
        dirs.delete(d);
        dirs.add(to + d.slice(from.length));
      }
      for (const [f, text] of [...files]) {
        if (!under(f, from)) continue;
        files.delete(f);
        files.set(to + f.slice(from.length), text);
      }
    },
    async remove(p: string) {
      check(p);
      hooks.remove?.(p);
      if (!has(p)) throw new Error(`no such file or folder: ${p}`);
      for (const d of [...dirs]) if (under(d, p)) dirs.delete(d);
      for (const f of [...files.keys()]) if (under(f, p)) files.delete(f);
    },
    async stat(p: string) {
      check(p);
      return { size: new TextEncoder().encode(files.get(p) ?? "").length };
    },
    async readFile(p: string) {
      check(p);
      return new TextEncoder().encode(files.get(p) ?? "");
    },
  };
  return { files, dirs, asked, hooks, api };
});
vi.mock("@tauri-apps/plugin-fs", () => disk.api);
vi.mock("@tauri-apps/api/path", () => ({
  appDataDir: async () => "/home/t/.local/share/app.sawhorse.desktop",
  join: async (...parts: string[]) => parts.join("/"),
  dirname: async (p: string) => p.slice(0, p.lastIndexOf("/")),
  sep: () => "/",
}));

const w = window as unknown as Record<string, unknown>;
const v1 = { "plugin.json": '{"id":"org.example.hello-box","version":"1.0.0"}', "main.js": "// one", "lib/util.js": "// util" };
const v2 = { "plugin.json": '{"id":"org.example.hello-box","version":"2.0.0"}', "main.js": "// two" };

/** Put a folder with these files on the stand-in's disk, as an earlier run of the app left it. */
function put(dir: string, files: Record<string, string>) {
  for (const [rel, text] of Object.entries(files)) {
    const full = `${dir}/${rel}`;
    for (let d = full.slice(0, full.lastIndexOf("/")); d.length >= APP.length; d = d.slice(0, d.lastIndexOf("/"))) disk.dirs.add(d);
    disk.files.set(full, text);
  }
}
/** The names in a folder, sorted; [] when it is not there. */
const names = (dir: string) => [...new Set([...disk.dirs, ...disk.files.keys()].filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1).split("/")[0]))].sort();
const read = (path: string) => disk.files.get(path);
/** A stamp as an install writes it, `ago` ms in the past. */
const stamp = (ago: number) => `${Date.now() - ago}-123456789`;

beforeEach(() => {
  w.__TAURI_INTERNALS__ = {};
});
afterEach(() => {
  delete w.__TAURI_INTERNALS__;
  disk.files.clear();
  disk.dirs.clear();
  disk.asked.length = 0;
  disk.hooks.rename = null;
  disk.hooks.write = null;
  disk.hooks.remove = null;
});

describe("the desktop's plugin folders (#159)", () => {
  it("a first install writes the plugin's folder, and asks the fs for no name that starts with a dot", async () => {
    const p = pluginPlatform();
    expect(p.kind).toBe("desktop");
    expect(await p.install(ID, v1)).toBe(`${PLUGINS}/${ID}`);
    expect(read(`${PLUGINS}/${ID}/main.js`)).toBe("// one");
    expect(read(`${PLUGINS}/${ID}/lib/util.js`)).toBe("// util");
    // Nothing is left beside the plugins, and nothing but the plugin among them.
    expect(names(HOLD)).toEqual([]);
    expect(names(PLUGINS)).toEqual([ID]);
    // The stand-in refuses a dot name as the scope does on Linux; none was asked for at all.
    const below = disk.asked.map((a) => a.slice(APP.length));
    expect(below.length).toBeGreaterThan(5);
    expect(below.filter((a) => a.split("/").some((s) => s.startsWith(".")))).toEqual([]);
    // It was put together beside `plugins`, not in it.
    expect(disk.asked.some((a) => a.startsWith(`${HOLD}/new-${ID}-`))).toBe(true);
    expect(await p.list()).toEqual([{ files: v1, location: `${PLUGINS}/${ID}` }]);
  });

  it("an install over an installed plugin replaces it whole, and the old version is removed", async () => {
    const p = pluginPlatform();
    await p.install(ID, v1);
    await p.install(ID, v2);
    expect(read(`${PLUGINS}/${ID}/main.js`)).toBe("// two");
    // A file only the old version had is gone: the folder is swapped, not written over.
    expect(read(`${PLUGINS}/${ID}/lib/util.js`)).toBeUndefined();
    expect(names(HOLD)).toEqual([]);
    expect(await p.list()).toEqual([{ files: v2, location: `${PLUGINS}/${ID}` }]);
  });

  it("an install that fails while it writes leaves the installed version as it was, and nothing behind", async () => {
    const p = pluginPlatform();
    await p.install(ID, v1);
    disk.hooks.write = (path) => {
      if (path.endsWith("/main.js")) throw new Error("disk full");
    };
    await expect(p.install(ID, v2)).rejects.toThrow("disk full");
    expect(read(`${PLUGINS}/${ID}/main.js`)).toBe("// one");
    expect(names(HOLD)).toEqual([]);
    // A name that is not a plain file name is refused the same way.
    disk.hooks.write = null;
    await expect(p.install(ID, { ...v2, "a/../b.js": "x" })).rejects.toThrow("not a plain file name");
    expect(read(`${PLUGINS}/${ID}/main.js`)).toBe("// one");
    expect(names(HOLD)).toEqual([]);
  });

  it("an install whose swap fails puts the old version back", async () => {
    const p = pluginPlatform();
    await p.install(ID, v1);
    disk.hooks.rename = (from, to) => {
      if (from.startsWith(`${HOLD}/new-`) && to === `${PLUGINS}/${ID}`) throw new Error("busy");
    };
    await expect(p.install(ID, v2)).rejects.toThrow("busy");
    expect(read(`${PLUGINS}/${ID}/main.js`)).toBe("// one");
    expect(read(`${PLUGINS}/${ID}/lib/util.js`)).toBe("// util");
    expect(names(HOLD)).toEqual([]);
  });

  it("an old version left by an install stopped in the swap is put back at the next start, whatever its age", async () => {
    // Stopped between moving the installed version away and moving the new one in: no plugin
    // folder, the old version and the new one both beside `plugins`. A moment ago.
    put(`${HOLD}/old-${ID}-${stamp(1_000)}`, v1);
    put(`${HOLD}/new-${ID}-${stamp(1_000)}`, v2);
    disk.dirs.add(PLUGINS);
    const p = pluginPlatform();
    expect(await p.list()).toEqual([{ files: v1, location: `${PLUGINS}/${ID}` }]);
    // The half-made new version is not removed yet: it is younger than LEFTOVER_MS, and may
    // belong to an install running in another copy of the app.
    expect(names(HOLD)).toEqual([expect.stringMatching(/^new-/)]);
  });

  it("of two old versions of one plugin the later one is put back, and the other is removed once it is old", async () => {
    put(`${HOLD}/old-${ID}-${stamp(LEFTOVER_MS * 3)}`, v1);
    put(`${HOLD}/old-${ID}-${stamp(LEFTOVER_MS * 2)}`, v2);
    disk.dirs.add(PLUGINS);
    expect(await pluginPlatform().list()).toEqual([{ files: v2, location: `${PLUGINS}/${ID}` }]);
    expect(names(HOLD)).toEqual([]);
  });

  it("what a stopped install left is removed at the next start once it is LEFTOVER_MS old, and not before", async () => {
    put(`${PLUGINS}/${ID}`, v1);
    // A new version half written, an old version whose plugin is in place, and a folder the
    // app did not name: each once old and once young.
    put(`${HOLD}/new-${ID}-${stamp(LEFTOVER_MS + 1_000)}`, v2);
    put(`${HOLD}/old-${ID}-${stamp(LEFTOVER_MS + 2_000)}`, v2);
    put(`${HOLD}/new-org.example.other-${stamp(LEFTOVER_MS - 60_000)}`, v2);
    put(`${HOLD}/old-${ID}-${stamp(LEFTOVER_MS - 61_000)}`, v2);
    put(`${HOLD}/stray`, { "x.txt": "x" });
    const p = pluginPlatform();
    expect(await p.list()).toEqual([{ files: v1, location: `${PLUGINS}/${ID}` }]);
    expect(names(HOLD)).toEqual([expect.stringMatching(/^new-org\.example\.other-/), expect.stringMatching(new RegExp(`^old-${ID.replace(/\./g, "\\.")}-`))]);
    // The staging folder is not among the plugins: it is beside them and never listed.
    expect(names(PLUGINS)).toEqual([ID]);
  });

  it("the next install clears up too, before it writes", async () => {
    put(`${HOLD}/old-${ID}-${stamp(1_000)}`, v1);
    put(`${HOLD}/new-${ID}-${stamp(LEFTOVER_MS + 1_000)}`, { "main.js": "// half" });
    disk.dirs.add(PLUGINS);
    const p = pluginPlatform();
    // Another plugin is installed: the stopped one's old version is put back first.
    await p.install("org.example.other", v2);
    expect(read(`${PLUGINS}/${ID}/main.js`)).toBe("// one");
    expect(read(`${PLUGINS}/org.example.other/main.js`)).toBe("// two");
    expect(names(HOLD)).toEqual([]);
  });

  it("a staging folder that cannot be read or cleared stops neither a listing nor an install", async () => {
    put(`${PLUGINS}/${ID}`, v1);
    put(`${HOLD}/new-${ID}-${stamp(LEFTOVER_MS + 1_000)}`, v2);
    put(`${HOLD}/old-org.example.gone-${stamp(1_000)}`, v2);
    disk.hooks.rename = (from) => {
      if (from.startsWith(`${HOLD}/old-org.example.gone-`)) throw new Error("busy");
    };
    disk.hooks.remove = (path) => {
      if (path.startsWith(`${HOLD}/new-${ID}-`)) throw new Error("busy");
    };
    const p = pluginPlatform();
    expect(await p.list()).toEqual([{ files: v1, location: `${PLUGINS}/${ID}` }]);
    expect(names(HOLD)).toHaveLength(2);
    // And an install goes through with both still there.
    await p.install("org.example.other", v2);
    expect(read(`${PLUGINS}/org.example.other/main.js`)).toBe("// two");
    expect(names(HOLD)).toHaveLength(2);
  });

  it("Uninstall removes the plugin and any version of it left waiting, so it is not put back", async () => {
    const p = pluginPlatform();
    await p.install(ID, v2);
    // An install of it was stopped after the swap: the old version is still beside `plugins`.
    put(`${HOLD}/old-${ID}-${stamp(1_000)}`, v1);
    put(`${HOLD}/old-org.example.other-${stamp(1_000)}`, v1);
    put(`${PLUGINS}/org.example.other`, v2);
    await p.uninstall(ID, `${PLUGINS}/${ID}`);
    expect(names(HOLD)).toEqual([expect.stringMatching(/^old-org\.example\.other-/)]);
    expect((await p.list()).map((f) => f.location)).toEqual([`${PLUGINS}/org.example.other`]);
    expect(names(PLUGINS)).toEqual(["org.example.other"]);
  });

  it("Uninstall takes only a folder inside the plugins folder: not the folder itself, and not one beside it", async () => {
    const p = pluginPlatform();
    await p.install(ID, v1);
    put(`${HOLD}/old-org.example.other-${stamp(1_000)}`, v1);
    for (const location of [PLUGINS, `${HOLD}/old-org.example.other-1-2`, HOLD, `${APP}/plugins-other/x`, APP]) {
      await expect(p.uninstall("x", location)).rejects.toThrow("not in the app's plugin folder");
    }
    expect(read(`${PLUGINS}/${ID}/main.js`)).toBe("// one");
    expect(names(HOLD)).toHaveLength(1);
  });
});
