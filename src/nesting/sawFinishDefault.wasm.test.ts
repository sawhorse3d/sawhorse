// @vitest-environment node
// "Finish on the saw" is off by default, and off it must change nothing: the DXF of every router
// sheet, its job sheet and the nesting's hash, for four starting cabinets in inch and metric,
// are compared with a snapshot (sawFinishDefault.snapshot.json) taken before the setting
// existed. Set UPDATE_SNAPSHOT=1 to write it. Needs `npm run wasm`.
// The job sheet's text is not frozen by this test any more: its "Bit" line now says why the small
// bit takes a layer (jobsheet.ts `smallPocketWhy`), so its hash moved when that was added. The
// DXF, the R12 and the nesting are still compared byte for byte.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultShop } from "../cam/store";
import { cabinetNest, pkg } from "./cabinetNest.testkit";
import { cncFileName } from "./cnc";
import { nestingDxf } from "./dxf";
import { jobSheet, jobSheetText } from "./jobsheet";

const built = existsSync(path.join(pkg, "sawhorse_wasm_bg.wasm"));
const run = built || process.env.REQUIRE_KERNEL ? describe : describe.skip;
const file = path.resolve(__dirname, "sawFinishDefault.snapshot.json");
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

run("finish on the saw, off", () => {
  it("every starting cabinet's files are exactly what they were", async () => {
    const shop = defaultShop();
    shop.profileTool = "seed-compression";
    const got: Record<string, string> = {};
    for (const metric of [false, true]) {
      for (const id of ["base", "drawers", "trash", "tall"]) {
        const { all, n, measured } = await cabinetNest(id, metric);
        const key = `${id}-${metric ? "mm" : "in"}`;
        got[`${key}-nesting`] = all.hash;
        n.pieces.forEach((_, i) => {
          const name = cncFileName(n, i);
          got[`${key}-${i}-dxf`] = sha(nestingDxf(n, "lwpolyline", measured.features, { piece: i, overcut: true }));
          got[`${key}-${i}-r12`] = sha(nestingDxf(n, "r12", measured.features, { piece: i, overcut: true }));
          got[`${key}-${i}-job`] = sha(jobSheetText(jobSheet({ n, index: i, measured, shop, units: metric ? "half_mm" : "sixteenth", file: name, ownerOf: () => "Base 1", all }), "Kitchen"));
        });
      }
    }
    if (process.env.UPDATE_SNAPSHOT) writeFileSync(file, JSON.stringify(got, null, 1) + "\n");
    expect(got).toEqual(JSON.parse(readFileSync(file, "utf8")));
  }, 300_000);
});
