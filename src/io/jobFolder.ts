// A job's files in one place: a folder named for the job and the day, the run sheet or job
// sheets at its top and the sheet files in CNC/. Where the browser can write to a folder it
// asks once and writes there; everywhere else the same layout is one .zip.
//
// - Chrome, Edge (`showDirectoryPicker`): pick where, the job folder is made there (a name in
//   use gets " (2)", " (3)": nothing is ever overwritten), every file is written into it.
// - The desktop app: one .zip through its save dialog. Writing into a new folder needs
//   `fs:allow-mkdir` in src-tauri/capabilities/default.json (nothing else: a folder the person
//   picks is in the fs scope, and `save_file_atomic` writes inside it), so it waits for that.
// - Any other browser, or `?io=basic`: the .zip is a download.
import { safeName } from "../nesting/cnc";
import { download, ioBasic, isTauri, saveFile, zipFiles, type FileType } from "./files";

export const ZIP_TYPE: FileType = { description: "Zip", mime: "application/zip", extensions: [".zip"] };

export type JobKind = "sheet" | "runSheet" | "jobSheets" | "handWork" | "plan";
export interface JobFile {
  kind: JobKind;
  /** The file's own name (a sheet's file name); the other kinds have a fixed one. */
  name: string;
  bytes: Uint8Array;
}

/** Where a file goes inside the job's folder, one name per level. The one place that knows the
 * layout: install plans and assembly sheets are the `plan` kind, in "Plans" (src/plans/planFiles.ts). */
export function jobPath(f: Pick<JobFile, "kind" | "name">): string[] {
  switch (f.kind) {
    case "sheet":
      return ["CNC", f.name];
    case "runSheet":
      return ["Run sheet.txt"];
    case "jobSheets":
      return ["Job sheets.txt"];
    case "handWork":
      return ["Track saw hand work.txt"];
    case "plan":
      return ["Plans", f.name];
  }
}

/** "Kitchen 2026-12-03": the title (cut short, never the date) and the day. */
export function jobFolderName(title: string, day: Date): string {
  const d = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  return `${safeName(title, 100)} ${d}`;
}

interface Writable {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
}
export interface DirHandle {
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<{ createWritable(): Promise<Writable> }>;
}

export type JobResult =
  | { ok: true; how: "folder" | "zip"; where: string; count: number; downloaded: boolean }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled: false; failed: string; reason: string; written: string[]; where: string };

/** What the host offers: a folder picker (none: a zip), and a way to save the zip (null: cancelled). */
export interface JobHost {
  pickDirectory?: () => Promise<DirHandle>;
  saveZip: (name: string, bytes: Uint8Array) => Promise<boolean>;
  /** The zip is a download (no dialog): said to be in the downloads. */
  downloads: boolean;
}

const named = (e: unknown, ...names: string[]) => e instanceof DOMException && names.includes(e.name);

/** The host here: the folder picker where the browser has one, the save dialog or a download for a zip. */
export function realHost(): JobHost {
  const w = typeof window === "undefined" ? null : (window as unknown as { showDirectoryPicker?: (o: object) => Promise<DirHandle> });
  const picker = !isTauri() && !ioBasic() && typeof w?.showDirectoryPicker === "function" ? w.showDirectoryPicker.bind(w) : null;
  return {
    pickDirectory: picker ? () => picker({ id: "sawhorse-job", mode: "readwrite", startIn: "documents" }) : undefined,
    saveZip: async (name, bytes) => (isTauri() ? !!(await saveFile(name, bytes, ZIP_TYPE)) : (download(name, bytes, ZIP_TYPE.mime), true)),
    downloads: !isTauri(),
  };
}

/** A new folder in `parent` named `base`, or `base (2)`, `base (3)` when that is taken (by a
 * folder or a file). */
async function newFolder(parent: DirHandle, base: string): Promise<{ name: string; dir: DirHandle }> {
  for (let k = 1; k < 1000; k++) {
    const name = k === 1 ? base : `${base} (${k})`;
    try {
      await parent.getDirectoryHandle(name);
    } catch (e) {
      if (named(e, "NotFoundError")) return { name, dir: await parent.getDirectoryHandle(name, { create: true }) };
      if (!named(e, "TypeMismatchError")) throw e;
    }
  }
  throw new Error(`there are 999 folders named ${base}`);
}

async function writeFolder(parent: DirHandle, folder: string, files: readonly JobFile[]): Promise<JobResult> {
  const { name, dir } = await newFolder(parent, folder);
  const written: string[] = [];
  for (const f of files) {
    const path = jobPath(f);
    try {
      let at = dir;
      for (const part of path.slice(0, -1)) at = await at.getDirectoryHandle(part, { create: true });
      const w = await (await at.getFileHandle(path[path.length - 1], { create: true })).createWritable();
      await w.write(f.bytes);
      await w.close();
    } catch (e) {
      return { ok: false, cancelled: false, failed: path.join("/"), reason: e instanceof Error ? e.message : String(e), written, where: name };
    }
    written.push(path.join("/"));
  }
  return { ok: true, how: "folder", where: name, count: written.length, downloaded: false };
}

/**
 * Save a job's files in one folder (or one .zip with the same layout). The files are made and
 * checked before this is called: nothing here decides whether they may be saved. A cancelled
 * pick writes nothing; a failed write stops there and says what was already written.
 */
export async function saveJob(title: string, day: Date, files: readonly JobFile[], host: JobHost = realHost()): Promise<JobResult> {
  const folder = jobFolderName(title, day);
  if (host.pickDirectory) {
    let parent: DirHandle | null = null;
    try {
      parent = await host.pickDirectory();
    } catch (e) {
      if (named(e, "AbortError")) return { ok: false, cancelled: true };
      // A picker that will not open here (an iframe, a policy, a folder the browser refuses): a zip.
    }
    if (parent) return writeFolder(parent, folder, files);
  }
  const bytes = zipFiles(files.map((f) => ({ name: `${folder}/${jobPath(f).join("/")}`, bytes: f.bytes })));
  if (!(await host.saveZip(`${folder}.zip`, bytes))) return { ok: false, cancelled: true };
  return { ok: true, how: "zip", where: `${folder}.zip`, count: files.length, downloaded: host.downloads };
}

const plural = (k: number) => `${k} ${k === 1 ? "file" : "files"}`;

/** One or two short sentences on how a save went. */
export function jobSaySaved(r: JobResult): string {
  if (r.ok) return `${r.how === "folder" ? `Saved in the folder ${r.where}` : `Saved in ${r.where}${r.downloaded ? ", in your downloads" : ""}`}: ${plural(r.count)}.`;
  if (r.cancelled) return "Nothing saved: cancelled.";
  const done = r.written.length ? `Already written to ${r.where}: ${r.written.length <= 3 ? r.written.join(", ") : plural(r.written.length)}.` : `Nothing was written to ${r.where}.`;
  return `Stopped at ${r.failed}: ${r.reason}. ${done}`;
}
