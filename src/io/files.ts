// Opening and saving files, the same way in every host:
//
// - Tauri (desktop): the dialog plugin picks a path, the fs plugin reads or writes it.
// - Browsers with the File System Access API (Chromium, Edge): native open/save pickers,
//   and Save writes back to the file that was opened or last saved.
// - Everything else, or `?io=basic` on the URL: a file input to open, a download to save.
//
// Every function returns null when the user cancels.
//
// Lane 16: a file is measured before it is read: one over its limit (MAX_READ_BYTES) is
// refused with FileTooLarge and never read into memory.

export interface FileType {
  description: string;
  mime: string;
  /** With the dot: ".stl". */
  extensions: string[];
}

/**
 * Where a picked or saved file lives, so Save can write it again. On the desktop, `chosen`
 * is the path the Save dialog returned when the type's extension was added here (`path` is
 * it plus the extension); every later save sends it along, so the shell can see the file is
 * the person's own.
 */
export type FileHandle = { kind: "fsa"; handle: FsaFileHandle } | { kind: "tauri"; path: string; chosen?: string };

export interface PickedFile {
  name: string;
  bytes: Uint8Array;
  handle?: FileHandle;
}

/** Largest file read whole (lane 16): a .shz (the kernel reads at most 1 GB from inside
 * one), an import (the kernel's readers take 256 MB), a plugin package (.zip). */
import { zipSync } from "fflate";
export const MAX_READ_BYTES = { shz: 512 * 1024 * 1024, import: 256 * 1024 * 1024, zip: 64 * 1024 * 1024 };

/** A file over the size Sawhorse reads. */
export class FileTooLarge extends Error {
  constructor(name: string, size: number, limit: number) {
    super(`${name} is ${Math.round(size / 1024 / 1024)} MB; Sawhorse reads ${extensionOf(name) === ".shz" ? "documents" : extensionOf(name) === ".zip" ? "plugin packages" : "imports"} of at most ${Math.round(limit / 1024 / 1024)} MB`);
    this.name = "FileTooLarge";
  }
}

/** The most bytes Sawhorse reads for a file of this name. */
export function readLimit(name: string): number {
  const ext = extensionOf(name);
  return ext === ".shz" ? MAX_READ_BYTES.shz : ext === ".zip" ? MAX_READ_BYTES.zip : MAX_READ_BYTES.import;
}

/** Throw FileTooLarge when `size` is over the limit for `name`. */
export function checkSize(name: string, size: number): void {
  const limit = readLimit(name);
  if (size > limit) throw new FileTooLarge(baseName(name), size, limit);
}

/** Desktop: a file's size (stat), checked before it is read, then its bytes. */
async function readTauriFile(path: string): Promise<Uint8Array> {
  const { readFile, stat } = await import("@tauri-apps/plugin-fs");
  checkSize(path, (await stat(path)).size);
  return readFile(path);
}

export const SHZ: FileType = { description: "Sawhorse document", mime: "application/vnd.sawhorse.shz", extensions: [".shz"] };

export const IMPORT_TYPES: FileType[] = [
  { description: "SketchUp", mime: "application/vnd.sketchup.skp", extensions: [".skp"] },
  { description: "STL", mime: "model/stl", extensions: [".stl"] },
  { description: "3MF", mime: "model/3mf", extensions: [".3mf"] },
  { description: "glTF", mime: "model/gltf-binary", extensions: [".glb", ".gltf"] },
  { description: "Wavefront OBJ", mime: "model/obj", extensions: [".obj"] },
  { description: "DXF", mime: "image/vnd.dxf", extensions: [".dxf"] },
  { description: "SVG", mime: "image/svg+xml", extensions: [".svg"] },
];

/** Every extension Sawhorse opens or imports (for `accept` and drag-and-drop). */
export const ALL_EXTENSIONS = [...SHZ.extensions, ...IMPORT_TYPES.flatMap((t) => t.extensions)];

export function extensionOf(name: string): string {
  const m = /\.([^./\\]+)$/.exec(name);
  return m ? `.${m[1].toLowerCase()}` : "";
}

export function baseName(path: string): string {
  return path.replace(/^.*[\\/]/, "");
}

/**
 * `path` with one of `type`'s extensions: as it is when it already ends in one (any case),
 * else with the first appended. The desktop's Save dialog hands the name back as typed on
 * Linux (GTK's chooser adds no extension; Windows and macOS add the filter's), and a file
 * saved without one is then hidden by the Open dialog's filter.
 */
export function withExtension(path: string, type: FileType): string {
  return type.extensions.includes(extensionOf(path)) ? path : `${path}${type.extensions[0]}`;
}

/** The name without its extension. */
export function stem(name: string): string {
  return baseName(name).replace(/\.[^.]*$/, "") || "Untitled";
}

// ---- host detection -------------------------------------------------------------------

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Ask a yes/no question and wait for the answer. In the browser that is `window.confirm`. In
 * the desktop app the dialog plugin replaces `window.confirm` with an asynchronous one that
 * hands back a Promise (truthy whatever the answer, to code that does not wait), so there the
 * question goes through the plugin's own dialog, with the app's name on it, and is awaited.
 */
export async function askYesNo(message: string): Promise<boolean> {
  if (isTauri()) {
    const { confirm } = await import("@tauri-apps/plugin-dialog");
    return confirm(message, { title: "Sawhorse", kind: "warning" });
  }
  return window.confirm(message);
}

interface FsaWritable {
  write(data: BufferSource | Blob): Promise<void>;
  close(): Promise<void>;
}
export interface FsaFileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FsaWritable>;
}
interface FsaWindow {
  showOpenFilePicker(o: { multiple?: boolean; types?: { description: string; accept: Record<string, string[]> }[] }): Promise<FsaFileHandle[]>;
  showSaveFilePicker(o: { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }): Promise<FsaFileHandle>;
}

/** The File System Access API, unless `?io=basic` asks for the input-and-download path. */
function fsa(): FsaWindow | null {
  if (typeof window === "undefined") return null;
  try {
    if (new URLSearchParams(window.location.search).get("io") === "basic") return null;
  } catch {
    /* no URL: fine */
  }
  const w = window as unknown as Partial<FsaWindow>;
  return typeof w.showOpenFilePicker === "function" && typeof w.showSaveFilePicker === "function" ? (w as FsaWindow) : null;
}

const fsaTypes = (types: FileType[]) => types.map((t) => ({ description: t.description, accept: { [t.mime]: t.extensions } }));
const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

// ---- open -----------------------------------------------------------------------------

/** A browser picker asked for without the person's click (lane 17): the browser would not
 * open it, and the file input's promise would never settle. */
export class NeedsUserActivation extends Error {
  constructor() {
    super("the browser opens a file picker only right after the person clicks or presses a key: ask from a command, a panel button or a tool click");
    this.name = "NeedsUserActivation";
  }
}

/** Whether the page may open a picker now (no API to ask: assume so). */
export function hasUserActivation(): boolean {
  if (typeof navigator === "undefined") return true;
  const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  return !ua || ua.isActive;
}

export interface PickOptions {
  /** Refuse (NeedsUserActivation) in the browser when the page has no transient activation. */
  requireActivation?: boolean;
  /** Aborted: the picker's answer is dropped (null), the file input taken away. */
  signal?: AbortSignal;
}

/** Ask for one file of `types`. */
export async function pickFile(types: FileType[], opts: PickOptions = {}): Promise<PickedFile | null> {
  const { signal } = opts;
  if (signal?.aborted) return null;
  if (!isTauri() && opts.requireActivation && !hasUserActivation()) throw new NeedsUserActivation();
  if (isTauri()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "Supported files", extensions: types.flatMap((t) => t.extensions.map((e) => e.slice(1))) }],
    });
    if (typeof path !== "string" || signal?.aborted) return null;
    return { name: baseName(path), bytes: await readTauriFile(path), handle: { kind: "tauri", path } };
  }
  const api = fsa();
  if (api) {
    try {
      const [h] = await api.showOpenFilePicker({ multiple: false, types: [{ description: "Supported files", accept: { "application/octet-stream": types.flatMap((t) => t.extensions) } }] });
      if (signal?.aborted) return null;
      const f = await h.getFile();
      checkSize(f.name, f.size);
      return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), handle: { kind: "fsa", handle: h } };
    } catch (e) {
      if (isAbort(e)) return null;
      if (e instanceof FileTooLarge) throw e;
      // A picker that will not open here (an iframe, a policy) falls back to the input.
    }
  }
  return pickWithInput(types, signal);
}

function pickWithInput(types: FileType[], signal?: AbortSignal): Promise<PickedFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = types.flatMap((t) => t.extensions).join(",");
    input.style.display = "none";
    let settled = false;
    const done = (v: PickedFile | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      signal?.removeEventListener("abort", gone);
      resolve(v);
    };
    // Given up (the plugin stopped, its request timed out): the input goes, the answer is null.
    const gone = () => done(null);
    signal?.addEventListener("abort", gone, { once: true });
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      try {
        done(f && !signal?.aborted ? await readBrowserFile(f) : null);
      } catch (e) {
        settled = true;
        input.remove();
        reject(e);
      }
    });
    input.addEventListener("cancel", () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}

/** A browser File's bytes, refused before reading when it is over its limit. */
export async function readBrowserFile(f: File): Promise<PickedFile> {
  checkSize(f.name, f.size);
  return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
}

// ---- save -----------------------------------------------------------------------------

export interface SaveOptions {
  /**
   * Lane 17: asked before the browser fallback hands the file to the browser's downloads
   * (no save dialog of the system's here, so nobody would see the file go otherwise);
   * false cancels the save. Plugins' saves always pass one.
   */
  confirmDownload?: () => Promise<boolean>;
  /** Aborted before the file is written: nothing is written (null). */
  signal?: AbortSignal;
}

/**
 * Save `bytes` as `name`. With `handle` (Save, not Save As) writes back to that file
 * without asking. Returns where it went, or null when cancelled.
 */
export async function saveFile(name: string, bytes: Uint8Array, type: FileType, handle?: FileHandle, opts: SaveOptions = {}): Promise<{ name: string; handle?: FileHandle } | null> {
  const { signal } = opts;
  if (signal?.aborted) return null;
  if (isTauri()) {
    let path: string;
    let chosen: string | undefined;
    const again = handle?.kind === "tauri";
    if (handle?.kind === "tauri") {
      path = handle.path;
      chosen = handle.chosen;
    } else {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const picked = await save({ defaultPath: name, filters: [{ name: type.description, extensions: type.extensions.map((e) => e.slice(1)) }] });
      if (!picked || signal?.aborted) return null;
      // GTK's chooser hands the name back as typed (Windows and macOS add the filter's
      // extension): a name without one of the type's gets the type's first, and the dialog's
      // own path travels with the save so the shell can see the file is the person's
      // (src-tauri/src/lib.rs, save_file_atomic; sawhorse-safe-save, decide).
      path = withExtension(picked, type);
      if (path !== picked) chosen = picked;
    }
    // Lane 16: written beside, synced, read back, then renamed over the file (the previous
    // one kept as .bak), never truncated in place (src-tauri/safe-save).
    const { invoke } = await import("@tauri-apps/api/core");
    const headers: Record<string, string> = { "x-path": encodeURIComponent(path) };
    if (chosen) {
      headers["x-chosen"] = encodeURIComponent(chosen);
      // Saving again to the file this handle made: the person's own, no question.
      if (again) headers["x-replace"] = "yes";
    }
    try {
      await invoke("save_file_atomic", bytes, { headers });
    } catch (e) {
      // The extension was added here and a file of that name exists: the dialog asked
      // about the typed name, not this one, so the shell refuses until the person agrees.
      const message = e instanceof Error ? e.message : String(e);
      if (!message.startsWith("exists:")) throw e;
      if (!(await askYesNo(`${baseName(path)} already exists. Replace it?`))) return null;
      if (signal?.aborted) return null;
      await invoke("save_file_atomic", bytes, { headers: { ...headers, "x-replace": "yes" } });
    }
    return { name: baseName(path), handle: chosen ? { kind: "tauri", path, chosen } : { kind: "tauri", path } };
  }
  const api = fsa();
  if (api) {
    try {
      const h = handle?.kind === "fsa" ? handle.handle : await api.showSaveFilePicker({ suggestedName: name, types: fsaTypes([type]) });
      if (signal?.aborted) return null;
      const w = await h.createWritable();
      await w.write(bytes as BufferSource);
      await w.close();
      return { name: h.name, handle: { kind: "fsa", handle: h } };
    } catch (e) {
      if (isAbort(e)) return null;
      // Not allowed here: fall back to a download.
    }
  }
  if (opts.confirmDownload && !(await opts.confirmDownload())) return null;
  if (signal?.aborted) return null;
  download(name, bytes, type.mime);
  return { name };
}

/** Downloads go one after another, a moment apart: a browser handed several at once keeps one
 * (Safari the last) or blocks the rest. */
let downloads: Promise<void> = Promise.resolve();
const DOWNLOAD_GAP_MS = 400;

/** Hand the browser a file to save (its downloads folder, or its own Save dialog). */
export function download(name: string, bytes: Uint8Array, mime: string): void {
  // Made now, so a browser that cannot make it says so to the caller, as it always did.
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  downloads = downloads
    .catch(() => undefined)
    .then(
      () =>
        new Promise<void>((next) => {
          const a = document.createElement("a");
          a.href = url;
          a.download = name;
          a.style.display = "none";
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 30_000);
          setTimeout(next, DOWNLOAD_GAP_MS);
        }),
    );
}

/** Whether a save here opens the system's save dialog (the desktop app, or a browser with the
 * File System Access API). Without one a save is a download. */
export function savesWithDialog(): boolean {
  return isTauri() || fsa() !== null;
}

/** Files as one .zip, each under its own name (a second of the same name gets " (2)"). */
export function zipFiles(files: readonly { name: string; bytes: Uint8Array }[]): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const f of files) {
    let name = f.name;
    for (let k = 2; name in entries; k++) name = f.name.replace(/(\.[^.]*)?$/, ` (${k})$1`);
    entries[name] = f.bytes;
  }
  return zipSync(entries, { level: 6 });
}

/**
 * Several files saved together (a sheet set and its run sheet). Where a save opens the system's
 * dialog, each file gets its own, as `saveFile` does. Where a save is a download, a row of them
 * is dropped by the browser, so they are kept until `finish` and handed over as one .zip (one
 * file alone is downloaded as it is). `finish` returns the name of what was downloaded, or null
 * when the dialogs did the saving or nothing was saved.
 */
export function fileSet(zipName: string): { save: (name: string, bytes: Uint8Array, type: FileType) => Promise<{ name: string } | null>; finish: () => string | null } {
  if (savesWithDialog()) return { save: (name, bytes, type) => saveFile(name, bytes, type), finish: () => null };
  const kept: { name: string; bytes: Uint8Array; mime: string }[] = [];
  return {
    save: async (name, bytes, type) => {
      kept.push({ name, bytes, mime: type.mime });
      return { name };
    },
    finish: () => {
      if (!kept.length) return null;
      if (kept.length === 1) {
        download(kept[0].name, kept[0].bytes, kept[0].mime);
        return kept[0].name;
      }
      download(zipName, zipFiles(kept), "application/zip");
      return zipName;
    },
  };
}

// ---- drag and drop in Tauri -------------------------------------------------------------

/**
 * In the desktop app the OS drag-and-drop reaches the Rust side, which allows the dropped
 * paths in the fs scope and emits `sawhorse://dropped`; read them here. Browser builds
 * use HTML drag-and-drop instead (the app root handles `drop`).
 */
export async function onTauriDrop(cb: (files: PickedFile[]) => Promise<void> | void, refused?: (message: string) => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen<string[]>("sawhorse://dropped", (e) => takeTauriPaths(e.payload, cb, refused));
}

/**
 * Desktop: read files the shell allowed in the fs scope (dropped on the window, or the file
 * the app was started with, src/io/startup.ts) and hand each to `cb`, the same way for both:
 * a name File > Open does not take is skipped, a file over its limit is refused before it is
 * read, and a file that cannot be read goes to `refused` with the reason.
 */
export async function takeTauriPaths(paths: readonly string[], cb: (files: PickedFile[]) => Promise<void> | void, refused?: (message: string) => void): Promise<void> {
  // One at a time (lane 16): each file is measured, read and taken in before the next is
  // read, so dropping several large files never holds them all at once.
  for (const path of paths) {
    if (!ALL_EXTENSIONS.includes(extensionOf(path))) continue;
    try {
      await cb([{ name: baseName(path), bytes: await readTauriFile(path), handle: { kind: "tauri", path } }]);
    } catch (err) {
      refused?.(err instanceof Error ? err.message : String(err));
    }
  }
}
