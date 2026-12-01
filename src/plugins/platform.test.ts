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
  /** Symbolic links: where each one is, and where it points. */
  const links = new Map<string, string>();
  /** Every path the fs plugin was asked about, in order. */
  const asked: string[] = [];
  const hooks: { rename: ((from: string, to: string) => void) | null; write: ((path: string) => void) | null; remove: ((path: string) => void) | null; hold: ((path: string) => Promise<void> | null) | null; look: ((path: string) => void) | null } = { rename: null, write: null, remove: null, hold: null, look: null };
  const parent = (p: string) => p.slice(0, p.lastIndexOf("/"));
  const under = (p: string, base: string) => p === base || p.startsWith(`${base}/`);
  /** The path the system works on, every link in it followed. */
  const real = (p: string, depth = 0): string => {
    if (depth > 40) throw new Error(`too many links: ${p}`);
    for (const [link, target] of links) if (under(p, link)) return real(target + p.slice(link.length), depth + 1);
    return p;
  };
  /** The same with the last part left as it is: what a remove, a rename and an lstat act on. */
  const at = (p: string) => `${real(parent(p))}/${p.slice(p.lastIndexOf("/") + 1)}`;
  /** The scope, asked of the real path as the fs plugin asks it: only under the app's data
   * folder, and no part below it that starts with a dot. */
  const check = (p: string) => {
    asked.push(p);
    const r = real(p);
    const rest = r === APP ? "" : r.startsWith(`${APP}/`) ? r.slice(APP.length + 1) : null;
    if (rest === null || rest.split("/").some((x) => x.startsWith("."))) throw new Error(`forbidden path: ${p}`);
  };
  const has = (p: string) => dirs.has(p) || files.has(p);
  const api = {
    async exists(p: string) {
      check(p);
      return has(real(p));
    },
    async lstat(p: string) {
      check(p);
      hooks.look?.(p);
      const q = at(p);
      if (links.has(q)) return { isSymlink: true, isDirectory: false, isFile: false };
      if (!has(q)) throw new Error(`no such file or folder: ${p}`);
      return { isSymlink: false, isDirectory: dirs.has(q), isFile: files.has(q) };
    },
    async mkdir(p: string, o?: { recursive?: boolean }) {
      check(p);
      const q = real(p);
      if (!o?.recursive && !dirs.has(parent(q))) throw new Error(`no such folder: ${parent(q)}`);
      for (let d = q; d.length >= APP.length; d = parent(d)) dirs.add(d);
    },
    async writeTextFile(p: string, text: string) {
      check(p);
      hooks.write?.(p);
      // A test can keep a write waiting, to look at the disk while an install is in the middle.
      await hooks.hold?.(p);
      const q = real(p);
      if (!dirs.has(parent(q))) throw new Error(`no such folder: ${parent(q)}`);
      files.set(q, text);
    },
    async readDir(p: string) {
      check(p);
      hooks.look?.(p);
      const q = real(p);
      if (!dirs.has(q)) throw new Error(`no such folder: ${p}`);
      const names = new Map<string, "dir" | "file" | "link">();
      for (const d of dirs) if (parent(d) === q) names.set(d.slice(q.length + 1), "dir");
      for (const f of files.keys()) if (parent(f) === q) names.set(f.slice(q.length + 1), "file");
      for (const l of links.keys()) if (parent(l) === q) names.set(l.slice(q.length + 1), "link");
      return [...names].map(([name, kind]) => ({ name, isDirectory: kind === "dir", isFile: kind === "file", isSymlink: kind === "link" }));
    },
    async rename(from: string, to: string) {
      check(from);
      check(to);
      hooks.rename?.(from, to);
      const a = at(from);
      const b = at(to);
      if (!has(a) && !links.has(a)) throw new Error(`no such file or folder: ${from}`);
      if (has(b) || links.has(b)) throw new Error(`already there: ${to}`);
      if (!dirs.has(parent(b))) throw new Error(`no such folder: ${parent(b)}`);
      for (const d of [...dirs]) {
        if (!under(d, a)) continue;
        dirs.delete(d);
        dirs.add(b + d.slice(a.length));
      }
      for (const [f, text] of [...files]) {
        if (!under(f, a)) continue;
        files.delete(f);
        files.set(b + f.slice(a.length), text);
      }
      for (const [l, target] of [...links]) {
        if (!under(l, a)) continue;
        links.delete(l);
        links.set(b + l.slice(a.length), target);
      }
    },
    /** As the fs plugin's: a link is removed as a link, and a folder removed whole takes the
     * links inside it and not what they point to (std::fs::remove_dir_all). */
    async remove(p: string, o?: { recursive?: boolean }) {
      check(p);
      hooks.remove?.(p);
      const q = at(p);
      if (links.delete(q)) return;
      if (!has(q)) throw new Error(`no such file or folder: ${p}`);
      const inside = [...dirs, ...files.keys(), ...links.keys()].some((x) => x !== q && under(x, q));
      if (inside && !o?.recursive) throw new Error(`not empty: ${p}`);
      for (const d of [...dirs]) if (under(d, q)) dirs.delete(d);
      for (const f of [...files.keys()]) if (under(f, q)) files.delete(f);
      for (const l of [...links.keys()]) if (under(l, q)) links.delete(l);
    },
    async stat(p: string) {
      check(p);
      return { size: new TextEncoder().encode(files.get(real(p)) ?? "").length };
    },
    async readFile(p: string) {
      check(p);
      return new TextEncoder().encode(files.get(real(p)) ?? "");
    },
  };
  return { files, dirs, links, asked, hooks, api };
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
/** Put a link on the stand-in's disk. */
function link(at: string, target: string) {
  for (let d = at.slice(0, at.lastIndexOf("/")); d.length >= APP.length; d = d.slice(0, d.lastIndexOf("/"))) disk.dirs.add(d);
  disk.links.set(at, target);
}
/** The names in a folder, sorted, links among them; [] when it is not there. */
const names = (dir: string) => [...new Set([...disk.dirs, ...disk.files.keys(), ...disk.links.keys()].filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1).split("/")[0]))].sort();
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
  disk.links.clear();
  disk.asked.length = 0;
  disk.hooks.rename = null;
  disk.hooks.write = null;
  disk.hooks.remove = null;
  disk.hooks.hold = null;
  disk.hooks.look = null;
  vi.useRealTimers();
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

  it("a link in the staging folder is never put back and never followed: only the link is removed", async () => {
    put(`${PLUGINS}/org.example.other`, v2);
    put(`${APP}/elsewhere`, v1);
    // Named as an old version with no plugin in place, which a folder would be put back for.
    link(`${HOLD}/old-${ID}-${stamp(1_000)}`, `${APP}/elsewhere`);
    // Named as a new version old enough to remove, and pointing at an installed plugin.
    link(`${HOLD}/new-org.example.x-${stamp(LEFTOVER_MS + 1_000)}`, `${PLUGINS}/org.example.other`);
    link(`${HOLD}/stray`, PLUGINS);
    const p = pluginPlatform();
    expect(await p.list()).toEqual([{ files: v2, location: `${PLUGINS}/org.example.other` }]);
    expect(names(HOLD)).toEqual([]);
    expect(names(PLUGINS)).toEqual(["org.example.other"]);
    expect(read(`${APP}/elsewhere/main.js`)).toBe("// one");
    expect(read(`${APP}/elsewhere/lib/util.js`)).toBe("// util");
  });

  it("a link that leads out of the app's folder is left where it is, and nothing outside is touched", async () => {
    disk.dirs.add("/home/t/Documents");
    disk.files.set("/home/t/Documents/model.shz", "mine");
    disk.dirs.add(PLUGINS);
    link(`${HOLD}/old-${ID}-${stamp(1_000)}`, "/home/t/Documents");
    link(`${HOLD}/new-org.example.x-${stamp(LEFTOVER_MS + 1_000)}`, "/home/t/Documents");
    const p = pluginPlatform();
    // The scope refuses every path through such a link, so the app cannot even remove it.
    expect(await p.list()).toEqual([]);
    expect(names(HOLD)).toHaveLength(2);
    expect(names(PLUGINS)).toEqual([]);
    // An install and an uninstall go through with the links there, and leave them alone.
    await p.install(ID, v1);
    await p.uninstall(ID, `${PLUGINS}/${ID}`);
    expect(names(HOLD)).toHaveLength(2);
    expect(names("/home/t/Documents")).toEqual(["model.shz"]);
    expect(read("/home/t/Documents/model.shz")).toBe("mine");
  });

  it("a leftover folder is removed whole, and a link inside it goes as a link", async () => {
    put(`${PLUGINS}/org.example.other`, v2);
    const left = `${HOLD}/new-org.example.x-${stamp(LEFTOVER_MS + 1_000)}`;
    put(left, { "main.js": "// half" });
    link(`${left}/inner`, `${PLUGINS}/org.example.other`);
    expect(await pluginPlatform().list()).toEqual([{ files: v2, location: `${PLUGINS}/org.example.other` }]);
    expect(names(HOLD)).toEqual([]);
    expect(read(`${PLUGINS}/org.example.other/main.js`)).toBe("// two");
  });

  it("a file named as an old version is not put back as a plugin: it is removed", async () => {
    disk.dirs.add(PLUGINS);
    disk.dirs.add(HOLD);
    disk.files.set(`${HOLD}/old-${ID}-${stamp(1_000)}`, "not a folder");
    expect(await pluginPlatform().list()).toEqual([]);
    expect(names(HOLD)).toEqual([]);
    expect(names(PLUGINS)).toEqual([]);
  });

  it("a staging folder that is itself a link is not cleared through, and an install is refused", async () => {
    put(`${PLUGINS}/${ID}`, v1);
    // The link leads to the plugins themselves: cleared through, every plugin would be
    // "a folder with a name the app does not make", and removed.
    link(HOLD, PLUGINS);
    const p = pluginPlatform();
    expect(await p.list()).toEqual([{ files: v1, location: `${PLUGINS}/${ID}` }]);
    await expect(p.install("org.example.other", v2)).rejects.toThrow("the plugin staging folder is not a folder");
    expect(names(PLUGINS)).toEqual([ID]);
    expect(read(`${PLUGINS}/${ID}/main.js`)).toBe("// one");
    // Uninstall still removes the plugin, and nothing through the link.
    put(`${PLUGINS}/old-${ID}-${stamp(1_000)}`, v2);
    await p.uninstall(ID, `${PLUGINS}/${ID}`);
    expect(names(PLUGINS)).toEqual([expect.stringMatching(/^old-/)]);
    expect(disk.links.has(HOLD)).toBe(true);
  });

  it("an install whose swap fails and whose old version cannot be moved back says what the swap said; the old version waits and is put back at the next start", async () => {
    const p = pluginPlatform();
    await p.install(ID, v1);
    disk.hooks.rename = (from, to) => {
      if (from.startsWith(`${HOLD}/new-`) && to === `${PLUGINS}/${ID}`) throw new Error("the swap failed");
      if (from.startsWith(`${HOLD}/old-`) && to === `${PLUGINS}/${ID}`) throw new Error("the move back failed");
    };
    await expect(p.install(ID, v2)).rejects.toThrow("the swap failed");
    // The plugin is not in place; its old version is beside `plugins`, and the new one is gone.
    expect(names(PLUGINS)).toEqual([]);
    expect(names(HOLD)).toEqual([expect.stringMatching(/^old-/)]);
    disk.hooks.rename = null;
    expect(await p.list()).toEqual([{ files: v1, location: `${PLUGINS}/${ID}` }]);
    expect(names(HOLD)).toEqual([]);
  });

  it("Uninstall leaves a new version of the plugin where it is: it may be one another copy of the app is writing", async () => {
    const p = pluginPlatform();
    await p.install(ID, v1);
    // Another copy of the app is installing over it and has written two of three files; and a
    // new version from an install stopped long ago is there too.
    const writing = `${HOLD}/new-${ID}-${stamp(1_000)}`;
    put(writing, { "plugin.json": v2["plugin.json"], "main.js": v2["main.js"] });
    put(`${HOLD}/new-${ID}-${stamp(LEFTOVER_MS + 1_000)}`, { "main.js": "// half" });
    await p.uninstall(ID, `${PLUGINS}/${ID}`);
    expect(names(PLUGINS)).toEqual([]);
    expect(names(HOLD)).toHaveLength(2);
    expect(read(`${writing}/plugin.json`)).toBe(v2["plugin.json"]);
    expect(read(`${writing}/main.js`)).toBe("// two");
    // The old one goes at the next clearing up, by its age; the one being written stays.
    expect(await p.list()).toEqual([]);
    expect(names(HOLD)).toEqual([writing.slice(HOLD.length + 1)]);
  });

  it("an old version is put back only if it holds a plugin.json that is a file", async () => {
    disk.dirs.add(PLUGINS);
    // No plugin in place for any of these.
    put(`${HOLD}/old-org.example.notes-${stamp(1_000)}`, { "notes.txt": "not a plugin" });
    put(`${HOLD}/old-org.example.aged-${stamp(LEFTOVER_MS + 1_000)}`, { "notes.txt": "not a plugin" });
    const linked = `${HOLD}/old-org.example.linked-${stamp(1_000)}`;
    put(linked, { "main.js": "// one" });
    put(`${APP}/elsewhere`, { "plugin.json": "{}" });
    link(`${linked}/plugin.json`, `${APP}/elsewhere/plugin.json`);
    const p = pluginPlatform();
    expect(await p.list()).toEqual([]);
    expect(names(PLUGINS)).toEqual([]);
    // They go the way of the other leftovers: the one ten minutes old is removed, the young ones wait.
    expect(names(HOLD)).toEqual([expect.stringMatching(/^old-org\.example\.linked-/), expect.stringMatching(/^old-org\.example\.notes-/)]);
    expect(read(`${APP}/elsewhere/plugin.json`)).toBe("{}");
  });

  it("a leftover goes at ten minutes exactly, and a millisecond before that it stays", async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ["Date"] });
    put(`${PLUGINS}/${ID}`, v1);
    put(`${HOLD}/new-org.example.at-${Date.now() - LEFTOVER_MS}-1`, v2);
    put(`${HOLD}/new-org.example.before-${Date.now() - LEFTOVER_MS + 1}-1`, v2);
    put(`${HOLD}/old-${ID}-${Date.now() - LEFTOVER_MS}-2`, v2);
    put(`${HOLD}/old-${ID}-${Date.now() - LEFTOVER_MS + 1}-2`, v2);
    await pluginPlatform().list();
    expect(names(HOLD)).toEqual([`new-org.example.before-${Date.now() - LEFTOVER_MS + 1}-1`, `old-${ID}-${Date.now() - LEFTOVER_MS + 1}-2`]);
    // A millisecond later the two that stayed go too.
    vi.setSystemTime(Date.now() + 1);
    await pluginPlatform().list();
    expect(names(HOLD)).toEqual([]);
    expect(read(`${PLUGINS}/${ID}/main.js`)).toBe("// one");
  });

  it("an id that ends in a dash and digits keeps its whole name through the swap, the putting back and Uninstall", async () => {
    const A = "org.example.box";
    const B = "org.example.box-2";
    const C = "org.example.box-2-3";
    const p = pluginPlatform();
    for (const id of [A, B, C]) {
      await p.install(id, { ...v1, "main.js": `// ${id} one` });
      await p.install(id, { ...v2, "main.js": `// ${id} two` });
      expect(read(`${PLUGINS}/${id}/main.js`)).toBe(`// ${id} two`);
    }
    expect(names(PLUGINS)).toEqual([A, B, C]);
    expect(names(HOLD)).toEqual([]);
    // An old version of each left by a stopped install, with no plugin in place: each is put
    // back under its own whole id, not under a shorter one.
    for (const id of [A, B, C]) await p.uninstall(id, `${PLUGINS}/${id}`);
    for (const id of [A, B, C]) put(`${HOLD}/old-${id}-${stamp(1_000)}`, { ...v1, "main.js": `// ${id} back` });
    expect((await p.list()).map((f) => f.location).sort()).toEqual([A, B, C].map((id) => `${PLUGINS}/${id}`));
    for (const id of [A, B, C]) expect(read(`${PLUGINS}/${id}/main.js`)).toBe(`// ${id} back`);
    expect(names(HOLD)).toEqual([]);
    // Uninstall of one takes its own waiting old version and not that of an id it is the start of.
    for (const id of [A, B, C]) put(`${HOLD}/old-${id}-${stamp(1_000)}`, v2);
    await p.uninstall(B, `${PLUGINS}/${B}`);
    expect(names(PLUGINS)).toEqual([A, C]);
    expect(names(HOLD)).toEqual([expect.stringMatching(/^old-org\.example\.box-\d{13}-/), expect.stringMatching(/^old-org\.example\.box-2-3-\d{13}-/)]);
  });

  it("an install, an uninstall and the clearing up before a listing run one at a time in a window", async () => {
    const settle = () => new Promise((r) => setTimeout(r, 25));
    const p = pluginPlatform();
    await p.install(ID, v1);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    disk.hooks.hold = (path) => (path.endsWith("/main.js") ? held : null);
    // An install over it is kept waiting in the middle of its files.
    const first = p.install(ID, v2);
    await settle();
    expect(names(HOLD)).toEqual([expect.stringMatching(/^new-/)]);
    const asked = disk.asked.length;
    const order: string[] = [];
    const second = p.uninstall(ID, `${PLUGINS}/${ID}`).then(() => order.push("uninstall"));
    put(`${HOLD}/stray`, { "x.txt": "x" });
    const third = p.list().then(() => order.push("list"));
    const fourth = p.install("org.example.other", v2).then(() => order.push("install"));
    await settle();
    // None of the three has asked the disk for anything, and nothing has moved.
    expect(disk.asked.length).toBe(asked);
    expect(order).toEqual([]);
    expect(read(`${PLUGINS}/${ID}/main.js`)).toBe("// one");
    expect(names(HOLD)).toEqual([expect.stringMatching(/^new-/), "stray"]);
    release();
    await first;
    await Promise.all([second, third, fourth]);
    // The uninstall ran after the whole of the first install (it removed version 2), and the
    // clearing up and the last install after that (the stray folder is gone, the plugin is in).
    expect(order[0]).toBe("uninstall");
    expect([...order].sort()).toEqual(["install", "list", "uninstall"]);
    expect(names(PLUGINS)).toEqual(["org.example.other"]);
    expect(names(HOLD)).toEqual([]);
  });

  it("an old version is left for the next time, and not removed, when the look for its plugin.json cannot be made", async () => {
    disk.dirs.add(PLUGINS);
    // More than ten minutes old, no plugin in place: the only copy of the plugin.
    const old = `${HOLD}/old-${ID}-${stamp(LEFTOVER_MS + 1_000)}`;
    put(old, v1);
    // Every look into that folder fails, as a disk error would make it: not "there is no file".
    disk.hooks.look = (path) => {
      if (path.startsWith(old)) throw new Error("input/output error");
    };
    const p = pluginPlatform();
    expect(await p.list()).toEqual([]);
    expect(names(HOLD)).toEqual([old.slice(HOLD.length + 1)]);
    expect(read(`${old}/main.js`)).toBe("// one");
    // The next time the look can be made, and the plugin is put back.
    disk.hooks.look = null;
    expect(await p.list()).toEqual([{ files: v1, location: `${PLUGINS}/${ID}` }]);
    expect(names(HOLD)).toEqual([]);
  });
});
