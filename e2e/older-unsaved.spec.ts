import { expect, test, type Page } from "@playwright/test";
import { box } from "./helpers";

// #149: unsaved work set aside by a build before the change, whose steps went through the
// case it changed (a line drawn in a group of one copy of a component, the group then
// deleted in another copy). That build removed the line, so the later steps name sketches
// by ids that differ here; replayed as it is, the push would land on another rectangle.
// Such a record has no mark (AutosaveMeta.rules), so Restore replays it guarded: refused,
// kept set aside, offered until it is discarded. The logs below are the ones that build
// wrote (its WASM kernel, d1dbe4e), steps and ids as it gave them.
//
// #123 moved the mark to 2: a group or instance left holding only a section plane now stays,
// where a build before it (mark 1) removed it. A record marked 1 whose log went through that
// case is refused the same way; one marked 1 that did not restores.
const requireKernel = !!process.env.REQUIRE_KERNEL;

const I = [
  [1.0, 0.0, 0.0],
  [0.0, 1.0, 0.0],
  [0.0, 0.0, 1.0],
];
const plane = (z: number) => ({ on: "plane", origin: [0.0, 0.0, z], normal: [0.0, 0.0, 1.0] });
const rect = (z: number, x: number) => ({ op: "draw", target: plane(z), points: [[x, 0, z], [x + 1, 0, z], [x + 1, 1, z], [x, 1, z]], closed: true });
/** The #149 list (with a line in the copy's group when `line`), two rectangles at z 2 and
 * z 4 and the second pushed, as the older build logged it. */
const olderLog = (line: boolean) =>
  JSON.stringify([
    { op: "new_sketch", origin: [0.0, 0.0, 0.0], normal: [0.0, 0.0, 1.0] },
    { op: "draw", target: plane(0), points: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], closed: true },
    { op: "extrude", sketch: 1, region: 1, distance: 0.5 },
    { op: "copy", objects: [1], xform: { linear: I, translation: [2.0, 0.0, 0.0] } },
    { op: "make_group", items: [{ object: 1 }] },
    { op: "make_component", items: [{ node: 1 }, { object: 2 }], name: "C" },
    { op: "copy", objects: [], xform: { linear: I, translation: [0.0, 3.0, 0.0] }, nodes: [2] },
    { op: "set_context", node: 4 },
    ...(line ? [{ op: "draw", target: plane(0), points: [[5, 5, 0], [6, 5, 0]], closed: false }] : []),
    { op: "set_context", node: 2 },
    { op: "delete_node", node: 1 },
    { op: "leave_context" },
    rect(2, 10),
    rect(4, 12),
    { op: "extrude", sketch: 3, region: 1, distance: 0.25 },
  ]);
/** #123: two boards, the first grouped; in the group a section plane is placed and the board
 * deleted, then the group left. A build before #123 removed the group there. The log as this
 * build's kernel writes it (both builds log these steps alike). */
const planeLog = JSON.stringify([
  { op: "new_sketch", origin: [0.0, 0.0, 0.0], normal: [0.0, 0.0, 1.0] },
  { op: "draw", target: plane(0), points: [[0.0, 0.0, 0.0], [0.254, 0.0, 0.0], [0.254, 0.254, 0.0], [0.0, 0.254, 0.0]], closed: true },
  { op: "extrude", sketch: 1, region: 1, distance: 0.254 },
  { op: "draw", target: plane(0), points: [[0.508, 0.0, 0.0], [0.762, 0.0, 0.0], [0.762, 0.254, 0.0], [0.508, 0.254, 0.0]], closed: true },
  { op: "extrude", sketch: 1, region: 4294967297, distance: 0.254 },
  { op: "make_group", items: [{ object: 1 }], name: "Box" },
  { op: "set_context", node: 1 },
  { op: "add_section", origin: [0.127, 0.0, 0.0], normal: [-1.0, 0.0, 0.0] },
  { op: "delete_object", object: 1 },
  { op: "leave_context" },
]);
/** #123: two copies of a component "Unit" (a group "Shelf" holding a board, and a board);
 * in the first copy's group a section plane is placed and the board deleted, then the model
 * opened. This build's log (`two_copies_with_a_plane` in `crates/kernel/tests/sections.rs`):
 * copies 2 and 3, their groups 1 and 4, the plane 1. */
const unitLog = '[{"op":"new_sketch","origin":[0.0,0.0,0.0],"normal":[0.0,0.0,1.0]},{"op":"draw","target":{"on":"plane","origin":[0.0,0.0,0.0],"normal":[0.0,0.0,1.0]},"points":[[0.0,0.0,0.0],[0.254,0.0,0.0],[0.254,0.254,0.0],[0.0,0.254,0.0]],"closed":true},{"op":"extrude","sketch":1,"region":1,"distance":0.254},{"op":"draw","target":{"on":"plane","origin":[0.0,0.0,0.0],"normal":[0.0,0.0,1.0]},"points":[[0.0,0.508,0.0],[0.254,0.508,0.0],[0.254,0.762,0.0],[0.0,0.762,0.0]],"closed":true},{"op":"extrude","sketch":1,"region":4294967297,"distance":0.254},{"op":"make_group","items":[{"object":1}],"name":"Shelf"},{"op":"make_component","items":[{"node":1},{"object":2}],"name":"Unit"},{"op":"copy","objects":[],"xform":{"linear":[[1.0,0.0,0.0],[0.0,1.0,0.0],[0.0,0.0,1.0]],"translation":[1.016,0.0,0.0]},"nodes":[2]},{"op":"set_context","node":1},{"op":"add_section","origin":[0.127,0.0,0.0],"normal":[-1.0,0.0,0.0]},{"op":"delete_object","object":1},{"op":"set_context","node":null}]';
const REFUSED = "Could not restore the unsaved work: an older version set it aside, and one of its steps gives a different result in this version";

async function loaded(page: Page) {
  const vp = page.locator("main.vp");
  await expect(vp).not.toHaveAttribute("data-kernel", "loading", { timeout: 15_000 });
  if (!requireKernel && (await vp.getAttribute("data-kernel")) === "missing") test.skip(true, "kernel WASM not built");
  await expect(vp).toHaveAttribute("data-kernel", "ready");
  return vp;
}

type Records = Record<string, unknown>;
/** Every record of the autosave store, by key. */
async function stored(page: Page): Promise<Records> {
  return page.evaluate(
    () =>
      new Promise<Records>((resolve) => {
        const req = indexedDB.open("sawhorse", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("autosave");
        req.onsuccess = () => {
          const db = req.result;
          const out: Records = {};
          const cur = db.transaction("autosave", "readonly").objectStore("autosave").openCursor();
          cur.onsuccess = () => {
            const c = cur.result;
            if (!c) {
              db.close();
              return resolve(out);
            }
            out[String(c.key)] = c.value;
            c.continue();
          };
        };
      }),
  );
}
async function plant(page: Page, records: Records) {
  await page.evaluate(
    (recs) =>
      new Promise<void>((resolve) => {
        const req = indexedDB.open("sawhorse", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("autosave");
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("autosave", "readwrite");
          tx.objectStore("autosave").clear();
          for (const [k, v] of Object.entries(recs)) tx.objectStore("autosave").put(v, k);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
    records,
  );
}
/** An autosave record; `rules` is its mark, left off when undefined (a build before #149). */
const record = (log: string, savedAt: number, rules?: number) => ({ savedAt, solids: 4, steps: JSON.parse(log).length, bytes: log.length, worth: true, ...(rules !== undefined ? { rules } : {}) });
type G = { sketches: [number, number | null][]; nodes: { id: number; kind: string; parent: number | null }[]; sections?: { id: number; parent: number | null }[] };
const graph = (page: Page) => page.evaluate(() => (window as unknown as { __sawhorse: { graph(): G } }).__sawhorse.graph());
const pushed = async (page: Page) => {
  const s = await page.evaluate(() => (window as unknown as { __sawhorse: { solids(): { min: number[]; max: number[] }[] } }).__sawhorse.solids());
  return s.map((x) => x.min[2]).sort();
};

async function start(page: Page, records: Records) {
  await page.goto("/?io=basic");
  await loaded(page);
  await plant(page, records);
  await page.reload();
  return loaded(page);
}

test("unmarked work from an older build that the change would restore differently is refused, kept and offered until discarded", async ({ page }) => {
  const hint = page.locator("#hint");
  const log = olderLog(true);
  // An hour ahead, so it is offered before the model this test sets aside.
  const vp = await start(page, { offered: log, "offered-meta": record(log, Date.now() + 3_600_000) });
  await expect(hint).toContainText("Restore unsaved work? 4 solids, 15 steps");
  // A model of this session's own, open when Restore is asked for.
  await box(page);
  await expect(vp).toHaveAttribute("data-objects", "1");
  const before = await vp.getAttribute("data-hash");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: "Restore Unsaved Work" }).click();
  await expect(hint).toContainText(REFUSED);
  await expect(hint.getByRole("button", { name: "Discard" })).toBeVisible();
  await expect(vp).toHaveAttribute("data-objects", "1");
  await expect(vp).toHaveAttribute("data-hash", before!);
  // Still set aside after a reload, and offered first.
  await page.reload();
  await loaded(page);
  await expect(hint).toContainText("Restore unsaved work? 4 solids, 15 steps");
  await expect(hint).toContainText("1 older set of unsaved work is set aside too.");
  expect((await stored(page)).offered).toBe(log);
  // Discard removes that offer alone: the box drawn here is still set aside.
  await hint.getByRole("button", { name: "Discard" }).click();
  await expect(hint).toContainText("Unsaved work discarded. Restore unsaved work? 1 solid");
  const left = await stored(page);
  expect(Object.values(left)).not.toContain(log);
  expect(Object.keys(left).filter((k) => k.endsWith("-meta"))).toHaveLength(1);
});

test("the same log with the mark restores, the line kept in the copy", async ({ page }) => {
  const hint = page.locator("#hint");
  const log = olderLog(true);
  // Marked 1 (a build after #149, before #123): it went through nothing #123 changed.
  const vp = await start(page, { offered: log, "offered-meta": record(log, Date.now() - 60_000, 1) });
  await hint.getByRole("button", { name: "Restore" }).click();
  await expect(hint).toContainText("Restored your unsaved work: 3 solids, 15 steps");
  await expect(vp).toHaveAttribute("data-objects", "3");
  expect((await graph(page)).sketches).toContainEqual([2, 3]);
});

test("a mark that is not a whole number reads as none: the #149 log marked \"1\" or true is refused (#123)", async ({ page }) => {
  const hint = page.locator("#hint");
  const log = olderLog(true);
  for (const rules of ["1", true]) {
    const vp = await start(page, { offered: log, "offered-meta": { ...record(log, Date.now() - 60_000), rules } });
    await hint.getByRole("button", { name: "Restore" }).click();
    await expect(hint).toContainText(REFUSED);
    await expect(vp).toHaveAttribute("data-objects", "0");
  }
});

test("unmarked work from an older build that went through nothing changed restores as before", async ({ page }) => {
  const hint = page.locator("#hint");
  const log = olderLog(false);
  const vp = await start(page, { offered: log, "offered-meta": record(log, Date.now() - 60_000) });
  await hint.getByRole("button", { name: "Restore" }).click();
  await expect(hint).toContainText("Restored your unsaved work: 3 solids, 14 steps");
  await expect(vp).toHaveAttribute("data-objects", "3");
  // The push is on the rectangle at z 4, where the older build put it.
  expect(await pushed(page)).toContain(4);
});

test("work made in this build is set aside with the mark and restores", async ({ page }) => {
  const hint = page.locator("#hint");
  await page.goto("/?io=basic");
  const vp = await loaded(page);
  await plant(page, {});
  await box(page);
  await expect.poll(async () => (await stored(page))["current-meta"]).toMatchObject({ steps: 3, rules: 2 });
  await page.reload();
  await loaded(page);
  await expect(hint).toContainText("Restore unsaved work? 1 solid, 3 steps");
  expect((await stored(page))["offered-meta"]).toMatchObject({ rules: 2 });
  await hint.getByRole("button", { name: "Restore" }).click();
  await expect(hint).toContainText("Restored your unsaved work: 1 solid, 3 steps");
  await expect(vp).toHaveAttribute("data-objects", "1");
});

test("work marked before #123 whose group was left holding only a section plane is refused and kept (#123)", async ({ page }) => {
  const hint = page.locator("#hint");
  const vp = await start(page, { offered: planeLog, "offered-meta": record(planeLog, Date.now() - 60_000, 1) });
  await hint.getByRole("button", { name: "Restore" }).click();
  await expect(hint).toContainText(REFUSED);
  await expect(hint.getByRole("button", { name: "Discard" })).toBeVisible();
  await expect(vp).toHaveAttribute("data-objects", "0");
  expect((await stored(page)).offered).toBe(planeLog);
});

test("the same log marked by this build restores, the group kept with its plane (#123)", async ({ page }) => {
  const hint = page.locator("#hint");
  const vp = await start(page, { offered: planeLog, "offered-meta": record(planeLog, Date.now() - 60_000, 2) });
  await hint.getByRole("button", { name: "Restore" }).click();
  await expect(hint).toContainText("Restored your unsaved work: 1 solid, 10 steps");
  await expect(vp).toHaveAttribute("data-objects", "1");
  const g = await graph(page);
  expect(g.nodes.map((n) => [n.id, n.kind])).toEqual([[1, "group"]]);
  expect(g.sections?.map((s) => s.parent)).toEqual([1]);
});

test("a member group holding a plane in one copy shows as an empty group row in the other copy (#123)", async ({ page }) => {
  const hint = page.locator("#hint");
  const row = (key: string) => page.locator(`.outline li[data-row="${key}"]`);
  const vp = await start(page, { offered: unitLog, "offered-meta": record(unitLog, Date.now() - 60_000, 2) });
  await hint.getByRole("button", { name: "Restore" }).click();
  await expect(hint).toContainText("Restored your unsaved work: 2 solids, 12 steps");
  await expect(vp).toHaveAttribute("data-objects", "2");
  const g = await graph(page);
  expect(g.nodes.map((n) => [n.id, n.kind, n.parent])).toEqual([[1, "group", 2], [2, "instance", null], [3, "instance", null], [4, "group", 3]]);
  expect(g.sections?.map((s) => [s.id, s.parent])).toEqual([[1, 1]]);
  await page.getByRole("tab", { name: "Outliner" }).click();
  for (const copy of ["n:2", "n:3"]) await row(copy).getByRole("button", { name: /Unfold/ }).first().click();
  // The copy with the plane: its group, holding the plane. The other copy: the same group, empty.
  await expect(row("n:1")).toBeVisible();
  await row("n:1").getByRole("button", { name: /Unfold/ }).first().click();
  await expect(row("s:1")).toBeVisible();
  await expect(row("n:4")).toBeVisible();
  await expect(row("n:4").getByRole("button", { name: /Unfold/ })).toHaveCount(0);
});
