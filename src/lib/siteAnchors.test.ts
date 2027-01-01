// @vitest-environment node
// The site's pages made from docs/USER-GUIDE.md and CHANGELOG.md (scripts/build-site.mjs): every
// link to a section of the same page has one. scripts/check-site.mjs asks the same of the whole
// site, but only when it is about to be published.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

it("every section link in the guide and the changelog leads to a section", () => {
  const out = mkdtempSync(path.join(tmpdir(), "sawhorse-site-"));
  try {
    const r = spawnSync(process.execPath, ["scripts/build-site.mjs", "--skip-app", "--out", out], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    for (const page of ["guide", "changelog"]) {
      const html = readFileSync(path.join(out, page, "index.html"), "utf8");
      const all = (re: RegExp) => [...html.matchAll(re)].map((m) => m[1]);
      const ids = new Set(all(/\sid="([^"]+)"/g));
      const links = all(/\shref="#([^"]+)"/g);
      expect(links.length).toBeGreaterThan(0);
      expect(links.filter((l) => !ids.has(l)), page).toEqual([]);
    }
    // An apostrophe is left out, as GitHub does, so one link works in both places.
    expect(readFileSync(path.join(out, "guide", "index.html"), "utf8")).toContain('id="typing-a-boards-size"');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
