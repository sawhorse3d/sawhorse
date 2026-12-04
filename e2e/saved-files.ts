// The files a click saves, for the specs that run with ?io=basic (saves are downloads). A job's
// files are one .zip there (src/io/jobFolder.ts: a row of downloads is dropped by a real
// browser), laid out as the job's folder ("Kitchen 2026-12-03/CNC/05 ....c2d"), so a .zip counts
// as the files in it, in its order, each by its own name (the folders are not part of it).
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import type { Download, Page } from "@playwright/test";

export interface SavedFile {
  name: string;
  /** Where it was in the .zip ("Kitchen 2026-12-03/CNC/05 ....c2d"); its name when it was a download of its own. */
  path: string;
  bytes: Buffer;
}

/** The first `count` files the page saves while `click` runs, in order. */
export async function savedFiles(page: Page, count: number, click: () => Promise<void>): Promise<SavedFile[]> {
  const out: SavedFile[] = [];
  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  let chain = Promise.resolve();
  const on = (d: Download) => {
    chain = chain.then(async () => {
      const bytes = readFileSync((await d.path())!);
      const name = d.suggestedFilename();
      if (name.endsWith(".zip")) for (const [inner, b] of Object.entries(unzipSync(new Uint8Array(bytes)))) out.push({ name: inner.replace(/^.*\//, ""), path: inner, bytes: Buffer.from(b) });
      else out.push({ name, path: name, bytes });
      if (out.length >= count) {
        page.off("download", on);
        finish();
      }
    });
  };
  page.on("download", on);
  await click();
  await done;
  return out;
}
