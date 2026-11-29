// The files a click saves, for the specs that run with ?io=basic (saves are downloads). A set of
// sheet files and its job or run sheet is one .zip there (src/io/files.ts `fileSet`: a row of
// downloads is dropped by a real browser), so a .zip counts as the files in it, in its order.
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import type { Download, Page } from "@playwright/test";

export interface SavedFile {
  name: string;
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
      if (name.endsWith(".zip")) for (const [inner, b] of Object.entries(unzipSync(new Uint8Array(bytes)))) out.push({ name: inner, bytes: Buffer.from(b) });
      else out.push({ name, bytes });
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
