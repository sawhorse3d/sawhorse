import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { strFromU8, unzipSync } from "fflate";
import { expect, test, type Page } from "@playwright/test";
import { drawRoom, drawRunA, empty, fld, generate, panel, pick, placeAt, start, topNames, type } from "./kitchen";

// File > Export > Review file (.zip)…: a .zip of the review file, the checker and the guide, read back from
// the download; the checker (scripts/review-check.mjs, the very file the app puts in the .zip) run on the
// parsed packet in this spec. A room with two Base cabinets on a run is clean; a cabinet made round the
// corner of a plain base is the checker's `corner-blocked`.

const SCRIPT = path.resolve(process.cwd(), "scripts/review-check.mjs");
const IN = 0.0254;
type Finding = { id: string; level: "error" | "doubt" | "note"; cabinet?: string; cabinets?: string[]; text: string };
const loadCheck = async () => (await import(/* @vite-ignore */ pathToFileURL(SCRIPT).href)) as { reviewCheck(p: unknown): Finding[] };
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function exportReview(page: Page) {
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    (async () => {
      await page.getByRole("button", { name: "File", exact: true }).click();
      await page.getByRole("menuitem", { name: "Export", exact: true }).hover();
      await page.getByRole("menuitem", { name: "Review file (.zip)…", exact: true }).click();
    })(),
  ]);
  const files = unzipSync(new Uint8Array(readFileSync((await d.path())!)));
  const json = Object.keys(files).find((n) => n.endsWith(".json"))!;
  return { zip: d.suggestedFilename(), names: Object.keys(files), files, packet: JSON.parse(strFromU8(files[json])) as Record<string, any> };
}

test("review file: a .zip of the file, the checker and the guide; the file holds the room and both cabinets and checks clean; a blocked corner is reported", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, true);
  await drawRoom(page);
  await drawRunA(page, "36");
  // Two 12 in bases on run A, from its left end (x = 36): A1 from x = 24 to 36, A2 from 12 to 24.
  await fld(page, panel, "preset").selectOption("base");
  await type(page, "width", "12");
  await generate(page, "Base 1");
  await placeAt(page, 30, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1"]);
  await empty(page);
  await pick(page, "place", "apart");
  await generate(page, "Base 2");
  await placeAt(page, 18, 12);
  await expect.poll(async () => await topNames(page)).toEqual(["A1 · Base 1", "A2 · Base 2"]);

  const first = await exportReview(page);
  const stem = `Untitled review ${today()}`;
  expect(first.zip).toBe(`${stem}.zip`);
  expect(first.names).toEqual([`${stem}.json`, "review-check.mjs", "REVIEW.md"]);
  // The checker in the .zip is the repository's script, and the guide is not empty.
  expect(strFromU8(first.files["review-check.mjs"])).toBe(readFileSync(SCRIPT, "utf8"));
  expect(strFromU8(first.files["REVIEW.md"])).toContain("Review file for a chat agent");

  const p = first.packet;
  expect(p.format).toBe("sawhorse-review/1");
  expect(p.title).toBe("Untitled");
  // The room: four walls round a 42 x 30 in room (inside corners), closed, and run A, 36 in from the corner on wall 1.
  const walls = p.room.walls;
  expect(walls.closed).toBe(true);
  expect(walls.points.length).toBe(4);
  [[0, 0], [42, 0], [42, 30], [0, 30]].forEach(([x, y], k) => {
    expect(walls.points[k][0]).toBeCloseTo(x * IN, 6);
    expect(walls.points[k][1]).toBeCloseTo(y * IN, 6);
  });
  expect(p.room.runs.length).toBe(1);
  const run = p.room.runs[0];
  expect([run.id, run.kind, run.wall]).toEqual(["A", "base", 0]);
  expect(run.from).toBeCloseTo(0, 6);
  expect(run.to).toBeCloseTo(36 * IN, 6);
  expect(run.length).toBeCloseTo(36 * IN, 6);
  // Both cabinets, with their labels and their run, and where they stand (A1 from 24 to 36 in along wall 1, A2 from 12 to 24).
  expect(p.cabinets.length).toBe(2);
  const byLabel = Object.fromEntries(p.cabinets.map((c: any) => [c.label, c]));
  expect(Object.keys(byLabel).sort()).toEqual(["A1", "A2"]);
  expect(byLabel.A1.name).toBe("A1 · Base 1");
  expect(byLabel.A2.name).toBe("A2 · Base 2");
  for (const c of p.cabinets) {
    expect(c.run.id).toBe("A");
    expect(c.run.kind).toBe("base");
    expect(c.size.width).toBeCloseTo(12 * IN, 6);
    expect(c.size.depth).toBeCloseTo(23.25 * IN, 6);
    expect(c.stand.upright).toBe(true);
    expect(Math.abs(c.stand.turnDegrees)).toBeCloseTo(180, 6);
  }
  expect(byLabel.A1.run.from).toBeCloseTo(0, 6);
  expect(byLabel.A1.run.to).toBeCloseTo(12 * IN, 6);
  expect(byLabel.A2.run.from).toBeCloseTo(12 * IN, 6);
  expect(byLabel.A2.run.to).toBeCloseTo(24 * IN, 6);
  expect(byLabel.A1.stand.origin[0]).toBeCloseTo(36 * IN, 6);
  expect(byLabel.A2.stand.origin[0]).toBeCloseTo(24 * IN, 6);
  // The app's own check says nothing is wrong: 12 in is left over at the run's far end, and that is all.
  expect(p.fitCheck.room.filter((f: any) => f.tone === "error")).toEqual([]);
  expect(p.fitCheck.room.map((f: any) => f.text)).toEqual([expect.stringMatching(/^Run A: 12( in)? left over at its right end/)]);

  // The checker, on the parsed packet: no errors (a note of the 12 in left over, and nothing worse).
  const { reviewCheck } = await loadCheck();
  const clean = reviewCheck(p);
  expect(clean.filter((f) => f.level === "error"), clean.map((f) => `${f.id}: ${f.text}`).join("\n")).toEqual([]);
  expect(clean.some((f) => f.id === "corner-blocked")).toBe(false);

  // A cabinet made round the corner of plain A2's row: it stands in front of their fronts, and A2 is not blind.
  await empty(page);
  await pick(page, "place", "cornerRight");
  await generate(page, "Base 3");
  const second = await exportReview(page);
  expect(second.packet.cabinets.length).toBe(3);
  const found = reviewCheck(second.packet);
  const blocked = found.filter((f) => f.id === "corner-blocked");
  expect(blocked.length, found.map((f) => `${f.id} ${f.level}: ${f.text}`).join("\n")).toBeGreaterThan(0);
  expect(blocked.every((f) => f.level === "error")).toBe(true);
  expect(blocked.map((f) => f.text).join(" ")).toContain("Base 3");
  // The generator's own check says it too (its Rows panel text, in the file).
  expect(second.packet.fitCheck.rows.map((r: any) => r.text).join(" ")).toContain("Base 3 stands round the corner in front of");
});
