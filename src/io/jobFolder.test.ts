import { describe, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";
import { jobFolderName, jobPath, jobSaySaved, saveJob, type DirHandle, type JobFile, type JobHost } from "./jobFolder";

const enc = (t: string) => new TextEncoder().encode(t);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const DAY = new Date(2026, 11, 3);

/** A folder in memory with the File System Access API's errors; `failOn` is a file name whose write throws. */
class Fake implements DirHandle {
  dirs = new Map<string, Fake>();
  files = new Map<string, Uint8Array>();
  constructor(private failOn = "") {}
  async getDirectoryHandle(name: string, o: { create?: boolean } = {}): Promise<DirHandle> {
    if (this.files.has(name)) throw new DOMException("a file", "TypeMismatchError");
    let d = this.dirs.get(name);
    if (!d) {
      if (!o.create) throw new DOMException("none", "NotFoundError");
      d = new Fake(this.failOn);
      this.dirs.set(name, d);
    }
    return d;
  }
  async getFileHandle(name: string) {
    return {
      createWritable: async () => ({
        write: async (data: Uint8Array) => {
          if (name === this.failOn) throw new Error("disk full");
          this.files.set(name, data);
        },
        close: async () => {},
      }),
    };
  }
  /** Every file below, "a/b.txt": text. */
  tree(prefix = ""): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [n, b] of this.files) out[prefix + n] = dec(b);
    for (const [n, d] of this.dirs) Object.assign(out, d.tree(`${prefix}${n}/`));
    return out;
  }
}

const FILES: JobFile[] = [
  { kind: "sheet", name: "01 Oak - 4-4 x 12 x 96 - board 1 of 1.dxf", bytes: enc("one") },
  { kind: "sheet", name: "02 4 x 8 sheet, 1-4 - 1 of 1.dxf", bytes: enc("two") },
  { kind: "handWork", name: "", bytes: enc("hand") },
  { kind: "jobSheets", name: "", bytes: enc("jobs") },
];
const host = (parent: Fake | null, extra: Partial<JobHost> = {}): JobHost => ({ pickDirectory: parent ? async () => parent : undefined, saveZip: async () => true, downloads: false, ...extra });

describe("the job's layout", () => {
  it("maps each kind of file to its path in one place", () => {
    expect(jobPath({ kind: "sheet", name: "05 Cabinet plywood - 4 x 4 sheet, 3-4 - 1 of 2.c2d" })).toEqual(["CNC", "05 Cabinet plywood - 4 x 4 sheet, 3-4 - 1 of 2.c2d"]);
    expect(jobPath({ kind: "runSheet", name: "ignored" })).toEqual(["Run sheet.txt"]);
    expect(jobPath({ kind: "jobSheets", name: "" })).toEqual(["Job sheets.txt"]);
    expect(jobPath({ kind: "handWork", name: "" })).toEqual(["Track saw hand work.txt"]);
    expect(jobPath({ kind: "plan", name: "Install plan.pdf" })).toEqual(["Plans", "Install plan.pdf"]);
  });

  it("names the folder for the title and the day, and keeps the day when the title is long", () => {
    expect(jobFolderName("Kitchen", DAY)).toBe("Kitchen 2026-12-03");
    expect(jobFolderName("A/B: \"Pantry\"?", new Date(2026, 0, 9))).toBe("A-B inPantryin 2026-01-09");
    const long = jobFolderName("台所".repeat(200), DAY);
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(120);
    expect(long.endsWith(" 2026-12-03")).toBe(true);
    expect(jobFolderName("", DAY)).toBe("untitled 2026-12-03");
    expect(jobFolderName("x".repeat(500), DAY).endsWith("... 2026-12-03")).toBe(true);
  });
});

describe("a job saved in a folder", () => {
  it("makes the job folder where the person picked, the sheets in CNC and the rest at its top", async () => {
    const parent = new Fake();
    const r = await saveJob("Kitchen", DAY, FILES, host(parent));
    expect(r).toEqual({ ok: true, how: "folder", where: "Kitchen 2026-12-03", count: 4, downloaded: false });
    expect(parent.tree()).toEqual({
      "Kitchen 2026-12-03/CNC/01 Oak - 4-4 x 12 x 96 - board 1 of 1.dxf": "one",
      "Kitchen 2026-12-03/CNC/02 4 x 8 sheet, 1-4 - 1 of 1.dxf": "two",
      "Kitchen 2026-12-03/Track saw hand work.txt": "hand",
      "Kitchen 2026-12-03/Job sheets.txt": "jobs",
    });
    expect(jobSaySaved(r)).toBe("Saved in the folder Kitchen 2026-12-03: 4 files.");
  });

  it("never writes into a folder that is there: the name gets (2), then (3), and what was there is left alone", async () => {
    const parent = new Fake();
    await saveJob("Kitchen", DAY, FILES, host(parent));
    const second = await saveJob("Kitchen", DAY, FILES.slice(0, 1), host(parent));
    expect(second).toMatchObject({ ok: true, where: "Kitchen 2026-12-03 (2)", count: 1 });
    parent.files.set("Kitchen 2026-12-03 (3)", enc("a file of that name"));
    const third = await saveJob("Kitchen", DAY, FILES.slice(1, 2), host(parent));
    expect(third).toMatchObject({ ok: true, where: "Kitchen 2026-12-03 (4)" });
    const tree = parent.tree();
    expect(Object.keys(tree).filter((k) => k.startsWith("Kitchen 2026-12-03/"))).toHaveLength(4);
    expect(tree["Kitchen 2026-12-03 (2)/CNC/01 Oak - 4-4 x 12 x 96 - board 1 of 1.dxf"]).toBe("one");
    expect(tree["Kitchen 2026-12-03 (3)"]).toBe("a file of that name");
  });

  it("a cancelled pick saves nothing, and says so in one short line", async () => {
    const saveZip = vi.fn(async () => true);
    const r = await saveJob("Kitchen", DAY, FILES, { pickDirectory: async () => Promise.reject(new DOMException("x", "AbortError")), saveZip, downloads: true });
    expect(r).toEqual({ ok: false, cancelled: true });
    expect(saveZip).not.toHaveBeenCalled();
    expect(jobSaySaved(r)).toBe("Nothing saved: cancelled.");
  });

  it("a failed write stops there, names the file and says what was written", async () => {
    const parent = new Fake("02 4 x 8 sheet, 1-4 - 1 of 1.dxf");
    const r = await saveJob("Kitchen", DAY, FILES, host(parent));
    expect(r).toEqual({ ok: false, cancelled: false, failed: "CNC/02 4 x 8 sheet, 1-4 - 1 of 1.dxf", reason: "disk full", written: ["CNC/01 Oak - 4-4 x 12 x 96 - board 1 of 1.dxf"], where: "Kitchen 2026-12-03" });
    expect(Object.keys(parent.tree())).toEqual(["Kitchen 2026-12-03/CNC/01 Oak - 4-4 x 12 x 96 - board 1 of 1.dxf"]);
    expect(jobSaySaved(r)).toBe("Stopped at CNC/02 4 x 8 sheet, 1-4 - 1 of 1.dxf: disk full. Already written to Kitchen 2026-12-03: CNC/01 Oak - 4-4 x 12 x 96 - board 1 of 1.dxf.");
    // The first file failing: nothing written, and it says that; many written: counted, not listed.
    const none = await saveJob("Kitchen", DAY, FILES, host(new Fake("01 Oak - 4-4 x 12 x 96 - board 1 of 1.dxf")));
    expect(jobSaySaved(none)).toContain("Nothing was written to Kitchen 2026-12-03.");
    const many = Array.from({ length: 6 }, (_, i): JobFile => ({ kind: "sheet", name: `${i}.dxf`, bytes: enc("x") }));
    const late = await saveJob("Kitchen", DAY, [...many, { kind: "jobSheets", name: "", bytes: enc("x") }], host(new Fake("Job sheets.txt")));
    expect(jobSaySaved(late)).toContain("Already written to Kitchen 2026-12-03: 6 files.");
  });
});

describe("a job saved as one .zip", () => {
  it("has the folder's layout inside, in the order the files were given", async () => {
    let saved: { name: string; bytes: Uint8Array } | null = null;
    const r = await saveJob("Kitchen", DAY, FILES, host(null, { downloads: true, saveZip: async (name, bytes) => ((saved = { name, bytes }), true) }));
    expect(r).toEqual({ ok: true, how: "zip", where: "Kitchen 2026-12-03.zip", count: 4, downloaded: true });
    expect(saved!.name).toBe("Kitchen 2026-12-03.zip");
    const zip = unzipSync(saved!.bytes);
    expect(Object.keys(zip)).toEqual(["Kitchen 2026-12-03/CNC/01 Oak - 4-4 x 12 x 96 - board 1 of 1.dxf", "Kitchen 2026-12-03/CNC/02 4 x 8 sheet, 1-4 - 1 of 1.dxf", "Kitchen 2026-12-03/Track saw hand work.txt", "Kitchen 2026-12-03/Job sheets.txt"]);
    expect(dec(zip["Kitchen 2026-12-03/Job sheets.txt"])).toBe("jobs");
    expect(jobSaySaved(r)).toBe("Saved in Kitchen 2026-12-03.zip, in your downloads: 4 files.");
  });

  it("is what a folder picker that will not open falls back to, and a cancelled save saves nothing", async () => {
    const saveZip = vi.fn(async () => true);
    const r = await saveJob("Kitchen", DAY, FILES.slice(0, 1), { pickDirectory: async () => Promise.reject(new DOMException("no", "SecurityError")), saveZip, downloads: false });
    expect(r).toMatchObject({ ok: true, how: "zip", count: 1, downloaded: false });
    expect(jobSaySaved(r)).toBe("Saved in Kitchen 2026-12-03.zip: 1 file.");
    const cancelled = await saveJob("Kitchen", DAY, FILES, host(null, { saveZip: async () => false }));
    expect(cancelled).toEqual({ ok: false, cancelled: true });
  });
});
