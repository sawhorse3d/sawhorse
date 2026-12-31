import { expect, test, type Download, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import DxfParser from "dxf-parser";

// Nesting (lane 9), driven like a person would: the user guide's bookshelf built from
// components through the UI, its back panel named 1/4 birch ply, then the Cut list pane's
// Nesting section: oak on 4/4 boards and the back on one 1/4 in sheet; a part clicked in a
// diagram selects it; kerf typed as 3/32; the tightest (maxrects) layout; the carcass as
// 3/4 ply (sheets only); a material's stock from the Stock dialog (sides too long for
// 5 x 5 sheets are reported); then the SVGs, the DXF and the PDF booklet saved and read
// back with every part in them. Every layout is checked for overlaps and kerf gaps.
import { buildBookshelf, hint, ready } from "./bookshelf-build";
import { buildShz, openShz } from "./shz";
import { dragPanelTo } from "./cutlist-fit";
import { at, framePixel, setUnits } from "./helpers";
import { readPdf } from "../src/cutlist/pdf";

const IN = 0.0254;

interface Place {
  tag: string;
  name: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  turned: boolean;
}
interface Piece {
  index: number;
  kind: "sheet" | "board";
  stock: string;
  length: number;
  width: number;
  usable: [number, number, number, number];
  kerf: number;
  placements: Place[];
  cuts: unknown[];
  guillotine: boolean;
}
interface Nest {
  algorithm: string;
  settings: { kerf: number; trim: number; algorithm: string; minStrip?: number };
  pieces: Piece[];
  unplaced: { tag: string; name: string; reason: string }[];
  totals: { sheets: number; boards: number; parts_in: number; placed: number; unplaced: number; efficiency: number };
}

async function nest(page: Page): Promise<Nest> {
  return page.evaluate(async () => (await (window as unknown as { __sawhorse: { nest(): Promise<unknown> } }).__sawhorse.nest()) as never);
}

/** No two parts on a piece overlap or sit closer than the kerf; every part is inside the
 * usable area; nothing turned against the grain unless the part fits only that way. */
function checkLayout(n: Nest) {
  for (const p of n.pieces) {
    const [x0, y0, x1, y1] = p.usable;
    for (const [i, a] of p.placements.entries()) {
      expect(a.x >= x0 - 1e-9 && a.y >= y0 - 1e-9 && a.x + a.dx <= x1 + 1e-9 && a.y + a.dy <= y1 + 1e-9, `${a.tag} inside ${p.stock}`).toBe(true);
      for (const b of p.placements.slice(i + 1)) {
        const apart = a.x + a.dx + p.kerf <= b.x + 1e-9 || b.x + b.dx + p.kerf <= a.x + 1e-9 || a.y + a.dy + p.kerf <= b.y + 1e-9 || b.y + b.dy + p.kerf <= a.y + 1e-9;
        expect(apart, `${a.tag} and ${b.tag} on piece ${p.index}`).toBe(true);
      }
    }
  }
}

const tags = (n: Nest) => n.pieces.flatMap((p) => p.placements.map((q) => q.tag)).sort();

async function downloads(page: Page, count: number, click: () => Promise<void>): Promise<{ name: string; bytes: Buffer }[]> {
  const got: Download[] = [];
  const done = new Promise<void>((resolve) => {
    const on = (d: Download) => {
      got.push(d);
      if (got.length === count) {
        page.off("download", on);
        resolve();
      }
    };
    page.on("download", on);
  });
  await click();
  await done;
  return Promise.all(got.map(async (d) => ({ name: d.suggestedFilename(), bytes: readFileSync((await d.path())!) })));
}

test("nesting the bookshelf: boards and a sheet, kerf, maxrects, ply, stock, and SVG / DXF / PDF with every part", async ({ page }) => {
  test.setTimeout(300_000);
  await ready(page);
  await buildBookshelf(page);
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator(".cutlist table")).toBeVisible();
  const tr = (name: string) => page.locator(".cutlist tbody tr", { hasText: name }).first();
  // The back panel is 1/4 birch ply.
  await tr("Back panel").click({ button: "right" });
  await page.getByRole("menuitem", { name: /Stock/ }).click();
  const back = page.getByRole("dialog", { name: "Stock for Back panel" });
  await back.getByRole("textbox").fill("1/4 birch ply");
  await back.getByRole("button", { name: "Set stock" }).click();
  await expect(hint(page)).toContainText("cut from 1/4 birch ply");

  // Open the Nesting section.
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  await expect(section).toBeVisible();
  // Nine pieces: the carcass, top, shelves and toe kick (3/4 in, no material) on five
  // 4/4 x 12 x 96 boards; the back on one 1/4 in sheet.
  await expect(page.getByTestId("tile-nest-boards")).toContainText("5");
  await expect(page.getByTestId("tile-nest-sheets")).toContainText("1sheet: 4 x 8 sheet, 1/4");
  let n = await nest(page);
  expect([n.totals.sheets, n.totals.boards, n.totals.placed, n.totals.unplaced]).toEqual([1, 5, 9, 0]);
  expect(tags(n)).toEqual(["1a", "1b", "2", "3", "4a", "4b", "4c", "4d", "5"]);
  expect(n.pieces.filter((p) => p.kind === "board").every((p) => p.stock === "4/4 x 12 x 96")).toBe(true);
  checkLayout(n);
  const yieldBoards = n.totals.efficiency;
  expect(yieldBoards).toBeCloseTo(6105 / 10368, 9);
  await expect(page.getByTestId("tile-nest-yield")).toContainText("58.9%");
  // #238: the two sides' boards are cut the same, and so are the shelves' two: one diagram
  // for each pair, then the top's board and the back's sheet. Every part is on one of them.
  await expect(section.locator("figure.nest-piece")).toHaveCount(4);
  await expect(section.locator("g.part")).toHaveCount(6);
  const drawnTags = await section.locator("g.part").evaluateAll((gs) => gs.flatMap((g) => g.getAttribute("data-tags")!.split(" ")));
  expect(drawnTags.sort()).toEqual(tags(n));

  // A part in a diagram: hover lights it, click selects it in the model.
  const backPart = section.locator('g.part[data-tag="5"]');
  await backPart.hover();
  await expect(backPart).toHaveClass(/on/);
  await backPart.click();
  await expect(hint(page)).toContainText("Selected 1 piece of 'Back panel'");

  // Kerf 3/32 in: typed, Enter; the layout follows (a settings op, saved with the model).
  const kerf = section.getByLabel("Kerf");
  await expect(kerf).toHaveValue("1/8 in");
  await kerf.fill("3/32");
  await kerf.press("Enter");
  await expect.poll(async () => (await nest(page)).settings.kerf).toBeCloseTo((3 / 32) * IN, 12);
  await expect(kerf).toHaveValue("3/32 in");
  await expect(page.getByTestId("nest-note")).toContainText("Kerf 3/32 in");
  await expect(hint(page)).toContainText("Nesting: kerf 3/32 in, trim none");
  n = await nest(page);
  checkLayout(n);
  expect(n.pieces[0].kerf).toBeCloseTo((3 / 32) * IN, 12);

  // The tightest layout (maxrects).
  await section.getByLabel("Nesting algorithm").selectOption("maxrects");
  await expect.poll(async () => (await nest(page)).algorithm).toBe("maxrects");
  n = await nest(page);
  checkLayout(n);
  expect(n.totals.placed).toBe(9);
  await expect(page.getByTestId("nest-note")).toContainText("tightest layout (CNC)");

  // The carcass as 3/4 birch ply: sheet goods by its name; two 4 x 8 sheets (grain along:
  // four 11 1/4 strips fit across, but nothing 34 1/2 long fits beside a side), and the
  // back's sheet. Back to the table saw for it.
  await section.getByLabel("Nesting algorithm").selectOption("guillotine");
  await tr("Side").click();
  await tr("Shelf").click({ modifiers: ["Shift"] });
  await tr("Toe kick").click({ button: "right" });
  await page.getByRole("menuitem", { name: /Stock/ }).click();
  const many = page.getByRole("dialog", { name: "Stock for 4 parts" });
  await many.getByRole("textbox").fill("3/4 birch ply");
  await many.getByRole("button", { name: "Set stock" }).click();
  await expect.poll(async () => (await nest(page)).totals.sheets).toBe(3);
  n = await nest(page);
  expect([n.totals.sheets, n.totals.boards, n.totals.placed]).toEqual([3, 0, 9]);
  expect(n.pieces.every((p) => p.guillotine)).toBe(true);
  expect(n.pieces.flatMap((p) => p.placements).every((q) => !q.turned)).toBe(true);
  checkLayout(n);
  await expect(page.getByTestId("tile-nest-sheets")).toContainText("3sheets, 2 kinds");

  // The Stock dialog: the 3/4 ply defaults to 5 x 5 Baltic birch; the 71 1/4 in sides do
  // not fit a 60 in sheet and are reported, not dropped. Then back to automatic.
  await section.getByRole("button", { name: "Stock…" }).click();
  const dlg = page.getByRole("dialog", { name: "Stock" });
  await expect(dlg.getByRole("table", { name: "Stock library" })).toContainText("4/4 x 12 x 96");
  await dlg.getByLabel("Stock for 3/4 birch ply").selectOption("5 x 5 Baltic birch, 3/4");
  await expect(page.getByTestId("nest-unplaced")).toContainText("2 parts on no stock");
  await expect(page.getByTestId("nest-unplaced")).toContainText("larger than 5 x 5 Baltic birch, 3/4");
  n = await nest(page);
  // (All sheet goods now, so the rows are in Outliner order: the back panel first, the sides 2a and 2b.)
  expect(n.unplaced.map((u) => [u.name, u.tag, u.reason])).toEqual([
    ["Side", "2a", "too_large"],
    ["Side", "2b", "too_large"],
  ]);
  expect(n.totals.parts_in).toBe(n.totals.placed + n.totals.unplaced);
  await dlg.getByLabel("Stock for 3/4 birch ply").selectOption("");
  await expect(page.getByTestId("nest-unplaced")).toHaveCount(0);
  await dlg.getByRole("button", { name: "Done" }).click();
  await expect(dlg).toHaveCount(0);
  n = await nest(page);
  expect(n.totals.sheets).toBe(3);

  // SVG: one file per piece, each holding every part of its piece.
  const svgs = await downloads(page, n.pieces.length, () => section.locator("div.btnrow").getByRole("button", { name: "SVG", exact: true }).click());
  expect(svgs.map((s) => s.name).every((x) => x.endsWith(".svg"))).toBe(true);
  for (const p of n.pieces) {
    const f = svgs.find((s) => s.name.includes(` ${String(p.index).padStart(2, "0")} `));
    expect(f, `SVG of piece ${p.index}`).toBeTruthy();
    const text = f!.bytes.toString("utf8");
    expect(text).toContain(`data-piece="${p.index}"`);
    for (const q of p.placements) expect(text).toContain(`data-tag="${q.tag}"`);
  }
  // DXF: a polyline per part on its piece's layer, every tag as a label.
  const [dxf] = await downloads(page, 1, () => section.locator("div.btnrow").getByRole("button", { name: "DXF", exact: true }).click());
  expect(dxf.name).toMatch(/nesting\.dxf$/);
  const parsed = new DxfParser().parseSync(dxf.bytes.toString("utf8")) as unknown as { entities: { type: string; layer: string; text?: string }[] };
  for (const p of n.pieces) {
    const layer = `${p.kind.toUpperCase()}-${String(p.index).padStart(2, "0")}`;
    expect(parsed.entities.filter((e) => e.type === "LWPOLYLINE" && e.layer === layer).length, layer).toBe(p.placements.length);
  }
  const labels = parsed.entities.filter((e) => e.type === "TEXT").map((e) => e.text);
  for (const t of tags(n)) expect(labels).toContain(t);
  // PDF booklet: a summary page, then a page per piece with its parts.
  const [pdf] = await downloads(page, 1, () => section.locator("div.btnrow").getByRole("button", { name: "PDF", exact: true }).click());
  const book = readPdf(new Uint8Array(pdf.bytes));
  expect(book.pages).toBeGreaterThanOrEqual(n.pieces.length + 1);
  expect(book.text[0].join(" ")).toContain("What to buy");
  const pages = book.text.slice(1).map((t) => t.join("\n"));
  for (const t of tags(n)) expect(pages.some((pg) => pg.includes(t))).toBe(true);
  await expect(hint(page)).toContainText("a page per sheet or board");
});

// Lane 36 (#50, #51): four 1 1/2 x 3/4 x 40 in rails on a 4 in board. End to end, two to a
// board, they took two 4/4 x 4 x 96 boards; crosscut into two 40 in sections and ripped two
// from each, they come off one. The panel draws one board with the rails side by side, a
// kerf apart each way, every tag on it, and lists the cuts in an order a person can make
// them: a section crosscut off, its rips, then the next section.
test("narrow rails share a board's width: one board in the panel, two sections of two", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await buildShz((apply) => {
    for (let k = 0; k < 4; k++) {
      const y = k * 4;
      const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, y * IN, 0], [40 * IN, y * IN, 0], [40 * IN, (y + 1.5) * IN, 0], [0, (y + 1.5) * IN, 0]], closed: true });
      const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
      apply({ op: "make_component", items: [{ object: made.object }], name: `Rail ${k + 1}` });
    }
  });
  await openShz(page, shz, 4, "rails.shz");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator(".cutlist table")).toBeVisible();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  await expect(section).toBeVisible();
  await expect(page.getByTestId("tile-nest-boards")).toHaveText("1board: 1 × 4/4, 2.7 bd ft");
  const n = await nest(page);
  expect([n.totals.boards, n.totals.sheets, n.totals.placed, n.totals.unplaced]).toEqual([1, 0, 4, 0]);
  const [p] = n.pieces;
  expect(p.stock).toBe("4/4 x 4 x 96");
  expect(p.guillotine).toBe(true);
  checkLayout(n);
  // Two sections along the board (x), two rails across each (y), a kerf apart both ways.
  const uniq = (v: number[]) => [...new Set(v.map((x) => Math.round(x / IN * 1e6) / 1e6))].sort((a, b) => a - b);
  expect(uniq(p.placements.map((q) => q.x))).toEqual([0, 40.125]);
  expect(uniq(p.placements.map((q) => q.y))).toEqual([0, 1.625]);
  expect(p.placements.every((q) => !q.turned && Math.abs(q.dx - 40 * IN) < 1e-9 && Math.abs(q.dy - 1.5 * IN) < 1e-9)).toBe(true);
  // The panel: one board drawn, its four rails where the layout puts them, each tagged.
  await expect(section.locator("figure.nest-piece")).toHaveCount(1);
  const parts = section.locator("figure.nest-piece svg.nest-diagram g.part");
  await expect(parts).toHaveCount(4);
  const drawn = await parts.evaluateAll((gs) =>
    gs.map((g) => {
      const r = g.querySelector("rect")!;
      return { tag: g.getAttribute("data-tag"), text: g.querySelector('tspan[data-text="label"]')?.textContent ?? null, x: Number(r.getAttribute("x")), y: Number(r.getAttribute("y")), w: Number(r.getAttribute("width")), h: Number(r.getAttribute("height")) };
    }),
  );
  for (const q of p.placements) {
    const d = drawn.find((g) => g.tag === q.tag)!;
    expect(d, q.tag).toBeTruthy();
    expect(d.text).toBe(q.tag);
    expect(d.x).toBeCloseTo(q.x * 1000, 6);
    expect(d.y).toBeCloseTo(q.y * 1000, 6);
    expect(d.w).toBeCloseTo(q.dx * 1000, 6);
    expect(d.h).toBeCloseTo(q.dy * 1000, 6);
  }
  // The cut sequence, numbered: the first section crosscut off and ripped (the second rip
  // leaves the waste strip), then the second section the same way.
  await section.locator("figure.nest-piece details summary").first().click({ position: { x: 4, y: 4 } });
  await expect(section.locator("figure.nest-piece details").first()).toHaveAttribute("open", "");
  const cuts = section.locator("figure.nest-piece ol.nest-cuts li");
  await expect(cuts).toHaveText([
    "Crosscut to 40 in (cut 4 across)",
    "Rip to 1 1/2 in (cut 40 long)",
    "Rip to 1 1/2 in (cut 40 long)",
    "Crosscut to 40 in (cut 4 across)",
    "Rip to 1 1/2 in (cut 40 long)",
    "Rip to 1 1/2 in (cut 40 long)",
  ]);
  expect(await cuts.evaluateAll((li) => li.map((x) => (x as HTMLLIElement).value))).toEqual([1, 2, 3, 4, 5, 6]);
  // Each cut drawn on the diagram where it runs (the kerf's centre line), across the piece it
  // splits: the crosscuts the board's whole 4 in, the rips their section's 40 in.
  const lines = await section.locator("figure.nest-piece svg.nest-diagram line.cut").evaluateAll((ls) => ls.map((l) => ["x1", "y1", "x2", "y2"].map((a) => Number(l.getAttribute(a)) / 1000 / 0.0254)));
  const k = 1 / 16;
  expect(lines.map((v) => v.map((x) => Math.round(x * 1e6) / 1e6))).toEqual([
    [40 + k, 0, 40 + k, 4],
    [0, 1.5 + k, 40, 1.5 + k],
    [0, 3.125 + k, 40, 3.125 + k],
    [80.125 + k, 0, 80.125 + k, 4],
    [40.125, 1.5 + k, 80.125, 1.5 + k],
    [40.125, 3.125 + k, 80.125, 3.125 + k],
  ]);
  // The parts listed in the order the cuts free them: section by section, Rail 1 and Rail 2
  // ripped from the first, Rail 3 and Rail 4 from the second.
  await expect(section.locator("figure.nest-piece ul.nest-parts li")).toHaveText([/^1 Rail 1 /, /^2 Rail 2 /, /^3 Rail 3 /, /^4 Rail 4 /]);
});

// #49: a 15 x 3/4 x 40 in panel is wider than the widest built-in board (4/4 x 12 x 96).
// Before, it was on no stock ("larger than"); now it is glued up, both strips on one board,
// tagged 1.1 and 1.2, and listed as a glue-up. #56: 4/4 x 8 and 4/4 x 12 both make it from
// two strips, and with nothing else of that wood library order decides: an 8 in strip and a
// 7 1/8 in filler (15 + 1/8 in joint loss - 8) on 4/4 x 8 (#53: 12 + 3 1/8 in). Typing a
// joint loss of 1/16 in re-plans the filler to 7 1/16.
// #237: the number a label starts with is the number at the left of its part's row, and each
// part says its length and its name too where they fit whole.
test("a label read off a diagram leads to its part's row in the cut list, and its text stays inside the part", async ({ page }) => {
  test.setTimeout(90_000);
  const parts: [name: string, copies: number, t: number, w: number, l: number][] = [
    ["Leg", 4, 0.75, 3.5, 34.5],
    ["Left out", 2, 0.75, 3.5, 30],
    ["Rail with a name too long to go on it", 2, 0.75, 3.5, 40],
    ["Back", 1, 0.25, 24, 48],
    ["Drawer bottom", 2, 0.25, 14.5, 19.5],
    ["Cleat", 1, 0.75, 3.5, 3],
  ];
  const shz = await buildShz((apply) => {
    let x = 0;
    for (const [name, copies, t, w, l] of parts) {
      const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[x * IN, 0, 0], [(x + w) * IN, 0, 0], [(x + w) * IN, l * IN, 0], [x * IN, l * IN, 0]], closed: true });
      const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: t * IN });
      const c = apply({ op: "make_component", items: [{ object: made.object }], name });
      if (copies > 1) apply({ op: "array", objects: [], nodes: [c.instance], xform: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 4 * IN] }, count: copies - 1 });
      x += w + 2;
    }
  });
  await openShz(page, shz, 12, "labels.shz");
  await page.getByRole("tab", { name: "Cut list" }).click();
  // (The box follows the model, so it is unticked once the kernel has answered.)
  const box = page.getByRole("checkbox", { name: "Include Left out" });
  await box.click();
  await expect(box).not.toBeChecked();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const drawn = page.locator("figure.nest-piece svg.nest-diagram g.part");
  // Ten pieces of wood in eight places: the legs' two boards are cut the same (#238).
  await expect(drawn).toHaveCount(8);
  expect((await drawn.evaluateAll((gs) => gs.flatMap((g) => g.getAttribute("data-tags")!.split(" ")))).sort()).toEqual(["1a", "1b", "1c", "1d", "3a", "3b", "4", "5", "6a", "6b"]);
  const rows = page.locator(".cutlist tbody tr[data-part]");
  await expect(rows).toHaveCount(6);
  await expect(rows.locator(".no")).toHaveText(["1", "2", "3", "4", "5", "6"]);

  const read = () =>
    drawn.evaluateAll((gs) =>
      gs.map((g) => {
        const said = (role: string) => g.querySelector(`tspan[data-text="${role}"]`)?.textContent ?? "";
        const r = g.querySelector("rect")!.getBoundingClientRect();
        const outside = Array.from(g.querySelectorAll("text")).filter((t) => {
          const b = t.getBoundingClientRect();
          return b.left < r.left || b.right > r.right;
        });
        return { tags: g.getAttribute("data-tags")!.split(" "), label: said("label"), size: said("size"), name: said("name"), title: g.querySelector("title")!.textContent!, outside: outside.map((t) => t.textContent) };
      }),
    );
  const check = async () => {
    const all = await read();
    for (const d of all) {
      const row = page.locator(".cutlist tbody tr[data-part]", { has: page.locator(".no", { hasText: new RegExp(`^${parseInt(d.label, 10)}$`) }) });
      await expect(row).toHaveCount(1);
      const name = await row.getAttribute("data-part");
      expect(d.title).toContain(`${d.tags.join(", ")} ${name}: `);
      expect(d.label).toBe(d.tags.length > 1 ? `1${d.tags.map((t) => t.slice(1)).join(",")}` : d.tags[0]);
      if (d.name) expect(d.name).toBe(name);
      // The length is the row's own.
      if (d.size) expect(d.size.split(" × ").at(-1)).toBe((await row.locator("td").nth(4).innerText()).trim());
      expect(d.outside, d.title).toEqual([]);
    }
    return all;
  };
  const at360 = await check();
  const of = (all: Awaited<ReturnType<typeof read>>, name: string) => all.filter((d) => d.title.includes(` ${name}: `));
  // A row left out keeps its number, and nothing with it is drawn.
  expect(of(at360, "Left out")).toEqual([]);
  expect(of(at360, "Back")).toMatchObject([{ size: "24 × 48", name: "Back" }]);
  // Too long a name is left out whole, the length stays; the small cleat has its label.
  expect(of(at360, "Rail with a name too long to go on it").map((d) => [d.size, d.name])).toEqual([["40", ""], ["40", ""]]);
  expect(of(at360, "Cleat")).toMatchObject([{ size: "", name: "" }]);
  // A wide panel says more; the narrowest one keeps every label.
  await dragPanelTo(page, 600);
  await expect.poll(async () => of(await read(), "Leg").map((d) => [d.size, d.name])).toEqual(Array(2).fill(["34 1/2", "Leg"]));
  await check();
  await dragPanelTo(page, 300);
  await expect.poll(async () => of(await read(), "Rail with a name too long to go on it").map((d) => d.name)).toEqual(["", ""]);
  expect((await check()).every((d) => /^\d+([a-z](,[a-z])?)?$/.test(d.label))).toBe(true);
});

test("a panel wider than every board is glued up from strips, and the joint loss re-plans it", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [40 * IN, 0, 0], [40 * IN, 15 * IN, 0], [0, 15 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    apply({ op: "make_component", items: [{ object: made.object }], name: "Panel" });
  });
  await openShz(page, shz, 1, "panel.shz");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator(".cutlist table")).toBeVisible();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  await expect(section).toBeVisible();
  await expect(section.getByTestId("nest-unplaced")).toHaveCount(0);
  await expect(section.getByTestId("nest-glued")).toContainText("1 Panel: glued up from 2 strips of 4/4 x 8 x 96, 8 + 7 1/8 in");
  const n = await nest(page);
  expect([n.totals.boards, n.totals.placed, n.totals.unplaced]).toEqual([1, 1, 0]);
  checkLayout(n);
  const [p] = n.pieces;
  expect(p.stock).toBe("4/4 x 8 x 96");
  expect(p.placements.map((q) => [q.tag, Math.round((q.dy / IN) * 1e6) / 1e6, Math.round((q.dx / IN) * 1e6) / 1e6]).sort()).toEqual([
    ["1.1", 8, 40],
    ["1.2", 7.125, 40],
  ]);
  // Both strips drawn and tagged on the board, and listed at their own widths.
  const tagsDrawn = await section.locator("figure.nest-piece svg.nest-diagram g.part").evaluateAll((gs) => gs.map((g) => g.getAttribute("data-tag")).sort());
  expect(tagsDrawn).toEqual(["1.1", "1.2"]);
  await section.locator("figure.nest-piece details summary").first().click({ position: { x: 4, y: 4 } });
  const listed = section.locator("figure.nest-piece ul.nest-parts li");
  await expect(listed).toHaveCount(2);
  await expect(listed.filter({ hasText: "1.1 Panel, strip 1 of 2 8 × 40" })).toHaveCount(1);
  await expect(listed.filter({ hasText: "1.2 Panel, strip 2 of 2 7 1/8 × 40" })).toHaveCount(1);
  await expect(section.getByTestId("nest-note")).toContainText("joint loss 1/8 in");
  // A thinner joint: the filler narrows to 7 1/16 in.
  const joint = section.getByLabel("Joint loss");
  await expect(joint).toHaveValue("1/8 in");
  await joint.fill("1/16");
  await joint.press("Enter");
  await expect(section.getByTestId("nest-glued")).toContainText("8 + 7 1/16 in");
  await expect(joint).toHaveValue("1/16 in");
});

// #56 point 4: the same 15 in panel. While the Nesting section is open the cut list row says
// what it is glued from, and the board's caption counts the panel once, in its two strips.
// Closed, the row reads as before.
test("a glued part's cut list row says what it is glued from, and its board counts it once", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [40 * IN, 0, 0], [40 * IN, 15 * IN, 0], [0, 15 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    apply({ op: "make_component", items: [{ object: made.object }], name: "Panel" });
  });
  await openShz(page, shz, 1, "panel.shz");
  await page.getByRole("tab", { name: "Cut list" }).click();
  const row = page.locator('.cutlist tr[data-part="Panel"]');
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("glued");
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  await expect(section.getByTestId("nest-glued")).toContainText("1 Panel: glued up from 2 strips of 4/4 x 8 x 96");
  await expect(row.locator("td.part")).toContainText("glued from 2 (4/4 x 8 x 96)");
  const piece = section.locator("figure.nest-piece").first();
  await expect(piece.locator("details summary")).toContainText("1 part in 2 strips");
  await expect(piece.locator("svg.nest-diagram")).toHaveAttribute("aria-label", /: 1 part in 2 strips, /);
  // The SVG file's title says the same.
  const [svg] = await downloads(page, 1, () => piece.getByRole("button", { name: /SVG/ }).click());
  expect(svg.bytes.toString("utf8")).toContain("1 part in 2 strips");
  // Closed, the row reads as before.
  await page.getByRole("button", { name: "Nesting ‹" }).click();
  await expect(section).toHaveCount(0);
  await expect(row).not.toContainText("glued");
});

// #56 point 4: the note is never one worked out before the last change. Three 15 in panels,
// one hidden. Every change to the row is recorded as it is made, with the status line beside
// it: Visible only (the list then counts two copies, a nesting from before still three, which
// would read "3 glued from 2"), the panel's stock set to 4/4 x 12 (the nesting from before
// says 4/4 x 8), and Undo (the nesting from before says 4/4 x 12). The nesting is asked again
// 200 ms after each, so a note kept from before would be there for that long.
test("a glued row's note is never one from before the last change", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [40 * IN, 0, 0], [40 * IN, 15 * IN, 0], [0, 15 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    const comp = apply({ op: "make_component", items: [{ object: made.object }], name: "Panel" }) as { instance: number };
    const copies = apply({ op: "array", objects: [], nodes: [comp.instance], xform: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 2 * IN] }, count: 2 }) as { nodes: number[] };
    apply({ op: "set_hidden", items: [{ node: copies.nodes[1] }], hidden: true });
  });
  await openShz(page, shz, 3, "panels.shz");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const note = page.locator('.cutlist tr[data-part="Panel"] td.part');
  await expect(note).toContainText("glued from 2 (4/4 x 8 x 96)");
  await page.evaluate(() => {
    const w = window as unknown as { __seen: string[] };
    w.__seen = [];
    const record = () => {
      const td = document.querySelector('.cutlist tr[data-part="Panel"] td.part');
      const m = /(\d+ )?glued from \d+ \([^)]*\)/.exec(td?.textContent ?? "");
      const s = `${m ? m[0] : "-"} | ${document.getElementById("hint")?.textContent ?? ""}`;
      if (w.__seen[w.__seen.length - 1] !== s) w.__seen.push(s);
    };
    new MutationObserver(record).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const seen = () => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen.splice(0));
  await page.getByLabel("Visible only").check();
  await expect(page.locator(".cutlist tr[data-part='Panel'] td.n").first()).toHaveText("2");
  await expect(note).toContainText("glued from 2 (4/4 x 8 x 96)");
  const vo = await seen();
  expect(vo.filter((s) => /^\d+ glued/.test(s))).toEqual([]);
  await page.locator('.cutlist tr[data-part="Panel"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: /Stock/ }).click();
  const dialog = page.getByRole("dialog", { name: "Stock for Panel" });
  await dialog.getByRole("textbox").fill("4/4 x 12 x 96");
  await dialog.getByRole("button", { name: "Set stock" }).click();
  await expect(note).toContainText("glued from 2 (4/4 x 12 x 96)");
  const set = await seen();
  expect(set.some((s) => /cut from 4\/4 x 12 x 96/.test(s))).toBe(true);
  expect(set.filter((s) => /4\/4 x 8 x 96\) \|.*cut from 4\/4 x 12 x 96/.test(s))).toEqual([]);
  await page.getByLabel("Round sizes to").focus();
  await page.keyboard.press("Control+z");
  await expect(note).toContainText("glued from 2 (4/4 x 8 x 96)");
  const undone = await seen();
  expect(undone.some((s) => /Undone/.test(s))).toBe(true);
  expect(undone.filter((s) => /4\/4 x 12 x 96\) \|.*Undone/.test(s))).toEqual([]);
});

// #56 point 4: the note is the pane's only. The 15 in panel's cut list CSV, PDF and labels
// are saved, and its printed report drawn, with the Nesting section closed, then again with
// it open and the note showing in the row: the same bytes each time (the cut list PDFs carry
// no date), and no note in the CSV.
test("a glued row's note stays out of the cut list's CSV, PDF, labels and print", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [40 * IN, 0, 0], [40 * IN, 15 * IN, 0], [0, 15 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    apply({ op: "make_component", items: [{ object: made.object }], name: "Panel" });
  });
  await openShz(page, shz, 1, "panel.shz");
  await page.getByRole("tab", { name: "Cut list" }).click();
  const note = page.locator('.cutlist tr[data-part="Panel"] td.part');
  await expect(note).toBeVisible();
  // The cut list's own buttons (the Nesting section has a row of its own below them).
  const buttons = page.locator(".cutlist .btnrow").first();
  const saved = async (name: string) => (await downloads(page, 1, () => buttons.getByRole("button", { name, exact: true }).click()))[0].bytes;
  const printed = async () => {
    await page.evaluate(() => {
      (window as unknown as { print: () => void }).print = () => {};
    });
    await buttons.getByRole("button", { name: "Print", exact: true }).click();
    await page.emulateMedia({ media: "print" });
    const report = page.getByTestId("print-report");
    await expect(report).toBeVisible();
    const html = await report.evaluate((e) => e.outerHTML);
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => document.body.classList.remove("print-cutlist"));
    return html;
  };
  const all = async () => ({ csv: await saved("CSV"), pdf: await saved("PDF"), labels: await saved("Labels"), print: await printed() });
  await expect(note).not.toContainText("glued");
  const closed = await all();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  await expect(note).toContainText("glued from 2 (4/4 x 8 x 96)");
  const open = await all();
  // Still noted after the saves, so every file above was made with the note on screen.
  await expect(note).toContainText("glued from 2 (4/4 x 8 x 96)");
  expect(open.csv.equals(closed.csv), "CSV").toBe(true);
  expect(open.pdf.equals(closed.pdf), "PDF").toBe(true);
  expect(open.labels.equals(closed.labels), "labels").toBe(true);
  expect(open.print).toBe(closed.print);
  expect(open.csv.toString("utf8")).not.toContain("glued from");
  expect(open.print).not.toContain("glued from");
});

// #56: a 24 1/4 x 3/4 x 40 in panel takes three strips of 4/4 x 12 (four of 4/4 x 8). Two
// full strips would leave a 1/2 in filler (24 1/4 + 2 x 1/8 - 24), under the minimum (the
// smaller of 1 1/2 in and a quarter of the board), so the last two strips are made equal:
// 12 + 6 1/4 + 6 1/4 in, drawn and listed at those widths.
test("a glue-up's last strip under the minimum is made equal with the one before it", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [40 * IN, 0, 0], [40 * IN, 24.25 * IN, 0], [0, 24.25 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    apply({ op: "make_component", items: [{ object: made.object }], name: "Top" });
  });
  await openShz(page, shz, 1, "top.shz");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator(".cutlist table")).toBeVisible();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  await expect(section).toBeVisible();
  await expect(section.getByTestId("nest-unplaced")).toHaveCount(0);
  await expect(section.getByTestId("nest-glued")).toContainText("1 Top: glued up from 3 strips of 4/4 x 12 x 96, 12 + 6 1/4 + 6 1/4 in");
  const n = await nest(page);
  expect(n.totals.unplaced).toBe(0);
  checkLayout(n);
  const widths = n.pieces
    .flatMap((p) => p.placements.map((q) => [p.stock, q.tag, Math.round((q.dy / IN) * 1e6) / 1e6]))
    .sort();
  expect(widths).toEqual([
    ["4/4 x 12 x 96", "1.1", 12],
    ["4/4 x 12 x 96", "1.2", 6.25],
    ["4/4 x 12 x 96", "1.3", 6.25],
  ]);
});

// #57: the same 24 1/4 in top. The Minimum strip field is empty (auto, the #56 rule) until
// set. Set to 1/4 in, the 1/2 in last strip is wide enough and stays: 12 + 12 + 1/2 in, the
// footer naming it. Undo takes it back to auto, Redo sets it again, and clearing the field
// goes back to auto and 12 + 6 1/4 + 6 1/4 in.
test("the minimum strip re-plans a glue-up's last strip, undoes, and clears back to auto", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [40 * IN, 0, 0], [40 * IN, 24.25 * IN, 0], [0, 24.25 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    apply({ op: "make_component", items: [{ object: made.object }], name: "Top" });
  });
  await openShz(page, shz, 1, "top.shz");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator(".cutlist table")).toBeVisible();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  const glued = section.getByTestId("nest-glued");
  const min = section.getByLabel("Minimum strip");
  await expect(glued).toContainText("12 + 6 1/4 + 6 1/4 in");
  await expect(min).toHaveValue("");
  await expect(min).toHaveAttribute("placeholder", "auto");
  await expect(section.getByTestId("nest-note")).not.toContainText("min strip");
  await min.fill("1/4");
  await min.press("Enter");
  await expect(glued).toContainText("1 Top: glued up from 3 strips of 4/4 x 12 x 96, 12 + 12 + 1/2 in");
  await expect(min).toHaveValue("1/4 in");
  await expect(section.getByTestId("nest-note")).toContainText("joint loss 1/8 in · min strip 1/4 in");
  await expect(page.locator("#hint")).toContainText("minimum strip 1/4 in");
  const n = await nest(page);
  expect(n.settings.minStrip).toBeCloseTo(0.25 * IN, 12);
  checkLayout(n);
  // Undo: back to auto. Redo: set again.
  await page.getByLabel("Round sizes to").focus();
  await page.keyboard.press("Control+z");
  await expect(glued).toContainText("12 + 6 1/4 + 6 1/4 in");
  await expect(min).toHaveValue("");
  await page.keyboard.press("Control+y");
  await expect(glued).toContainText("12 + 12 + 1/2 in");
  await expect(min).toHaveValue("1/4 in");
  // Cleared: auto again, and the document's settings say nothing of it.
  await min.fill("");
  await min.press("Enter");
  await expect(glued).toContainText("12 + 6 1/4 + 6 1/4 in");
  await expect(min).toHaveValue("");
  expect("minStrip" in (await nest(page)).settings).toBe(false);
});

// #58: Built-in stock says what it puts back in the document's units. In millimetres a kerf
// of 2 mm and a minimum strip of 30 mm are set, then Built-in stock: its tooltip and the
// status line read the kerf and joint loss as the Kerf field writes them (in millimetres
// it puts back the metric set, ADR-0014: 3 mm), the minimum strip back to auto, and the
// fields agree. In inches the tooltip reads 1/8 in.
test("Built-in stock says what it puts back in the document's units", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [40 * IN, 0, 0], [40 * IN, 10 * IN, 0], [0, 10 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    apply({ op: "make_component", items: [{ object: made.object }], name: "Shelf" });
  });
  await openShz(page, shz, 1, "shelf.shz");
  await setUnits(page, "mm");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator(".cutlist table")).toBeVisible();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  const kerf = section.getByLabel("Kerf", { exact: true });
  const joint = section.getByLabel("Joint loss");
  const min = section.getByLabel("Minimum strip");
  await kerf.fill("2");
  await kerf.press("Enter");
  await expect(kerf).toHaveValue("2 mm");
  await min.fill("30");
  await min.press("Enter");
  await expect(min).toHaveValue("30 mm");
  await section.getByRole("button", { name: "Stock…" }).click();
  const dlg = page.getByRole("dialog", { name: "Stock" });
  const reset = dlg.getByRole("button", { name: "Built-in stock" });
  await expect(reset).toHaveAttribute("title", "Back to the built-in sheets and boards: kerf 3 mm, no trim, joint loss 3 mm, minimum strip auto, table saw");
  await reset.click();
  await expect(page.locator("#hint")).toContainText("Stock back to the built-in sheets and boards: kerf 3 mm, no trim, joint loss 3 mm, minimum strip auto, table saw.");
  await dlg.getByRole("button", { name: "Done" }).click();
  await expect(kerf).toHaveValue("3 mm");
  await expect(joint).toHaveValue("3 mm");
  await expect(min).toHaveValue("");
  const n = await nest(page);
  expect(n.settings.kerf).toBe(0.003);
  expect("minStrip" in n.settings).toBe(false);
  // In inches the same button reads 1/8 in.
  await setUnits(page, "frac-in");
  await section.getByRole("button", { name: "Stock…" }).click();
  await expect(dlg.getByRole("button", { name: "Built-in stock" })).toHaveAttribute("title", "Back to the built-in sheets and boards: kerf 1/8 in, no trim, joint loss 1/8 in, minimum strip auto, table saw");
  // Decimal inches chosen with the dialog open: the tooltip follows, and after a 0.1 in kerf
  // the status line reads as the Kerf field then does, 0.125 in.
  await setUnits(page, "in");
  await expect(reset).toHaveAttribute("title", "Back to the built-in sheets and boards: kerf 0.125 in, no trim, joint loss 0.125 in, minimum strip auto, table saw");
  await dlg.getByRole("button", { name: "Done" }).click();
  await kerf.fill("0.1");
  await kerf.press("Enter");
  await expect(kerf).toHaveValue("0.1 in");
  await section.getByRole("button", { name: "Stock…" }).click();
  await reset.click();
  await expect(page.locator("#hint")).toContainText("Stock back to the built-in sheets and boards: kerf 0.125 in, no trim, joint loss 0.125 in, minimum strip auto, table saw.");
  await dlg.getByRole("button", { name: "Done" }).click();
  await expect(kerf).toHaveValue("0.125 in");
});

// An edit sets the Nesting pane busy until its nesting is worked out again, 200 ms later.
// `nestEdit` starts counting the times the pane stops being busy; `nestSettled` waits for one
// and for the pane to be idle, so the fields then show the document as it is.
function nestEdit(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __nestDone: number; __nestWatch?: MutationObserver };
    const el = document.querySelector('[data-testid="nesting"] .nest-body')!;
    w.__nestWatch?.disconnect();
    w.__nestDone = 0;
    w.__nestWatch = new MutationObserver(() => {
      if (el.getAttribute("aria-busy") === "false") w.__nestDone++;
    });
    w.__nestWatch.observe(el, { attributes: true, attributeFilter: ["aria-busy"] });
  });
}
async function nestSettled(page: Page) {
  await expect.poll(() => page.evaluate(() => (window as unknown as { __nestDone: number }).__nestDone)).toBeGreaterThan(0);
  await expect(page.getByTestId("nesting").locator(".nest-body")).toHaveAttribute("aria-busy", "false");
}

// #93: a length typed into a Nesting field that reads the same as the old one (3.18 in a
// millimetre document, where the built-in 1/8 in kerf reads 3.18 mm) is stored as typed and
// the field shows it with its unit again, after Enter or leaving the field, and through
// Undo and Redo. The pause stores it too and leaves the typed text until the field is left.
// A length that reads differently is never shown as the old reading while it is worked out.
// The pane works the nesting out again 200 ms after an edit (the fields show the settings
// stored now since #100): every step that changes the document waits for that before it
// reads or types again.
test("a Nesting length that reads the same as before is shown with its unit (#93)", async ({ page }) => {
  test.setTimeout(90_000);
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [40 * IN, 0, 0], [40 * IN, 10 * IN, 0], [0, 10 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    apply({ op: "make_component", items: [{ object: made.object }], name: "Shelf" });
  });
  await openShz(page, shz, 1, "shelf.shz");
  await setUnits(page, "mm");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator(".cutlist table")).toBeVisible();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  const body = section.locator(".nest-body");
  const kerf = section.getByLabel("Kerf", { exact: true });
  const away = page.getByLabel("Round sizes to");
  await expect(kerf).toHaveValue("3.18 mm");
  await expect(body).toHaveAttribute("aria-busy", "false");
  const edit = () => nestEdit(page);
  const settled = () => nestSettled(page);
  const stored = async () => (await nest(page)).settings as Nest["settings"] & { jointLoss?: number };
  expect((await stored()).kerf).toBe(IN / 8);
  // Enter.
  await edit();
  await kerf.fill("3.18");
  await kerf.press("Enter");
  await settled();
  expect((await stored()).kerf).toBeCloseTo(0.00318, 12);
  await expect(page.locator("#hint")).toContainText("Nesting: kerf 3.18 mm");
  await expect(kerf).toHaveValue("3.18 mm");
  // Undo and Redo: the stored kerf changes, the reading does not.
  await away.focus();
  for (const [key, m] of [["Control+z", IN / 8], ["Control+y", 0.00318], ["Control+z", IN / 8]] as const) {
    await edit();
    await page.keyboard.press(key);
    await settled();
    expect((await stored()).kerf).toBeCloseTo(m, 12);
    await expect(kerf).toHaveValue("3.18 mm");
  }
  // Leaving the field.
  await edit();
  await kerf.fill("3.18");
  await away.focus();
  await settled();
  expect((await stored()).kerf).toBeCloseTo(0.00318, 12);
  await expect(kerf).toHaveValue("3.18 mm");
  await edit();
  await page.keyboard.press("Control+z");
  await settled();
  expect((await stored()).kerf).toBeCloseTo(IN / 8, 12);
  // The pause: stored, and what was typed stays until the field is left.
  await edit();
  await kerf.fill("3.18");
  await settled();
  expect((await stored()).kerf).toBeCloseTo(0.00318, 12);
  await expect(kerf).toHaveValue("3.18");
  await away.focus();
  await expect(kerf).toHaveValue("3.18 mm");
  // Enter on Trim, Joint loss and Minimum strip. A trim of 0 typed over 0 and a minimum
  // strip typed over the same length change nothing, so there is no nesting to wait for.
  const trim = section.getByLabel("Trim");
  await trim.fill("0");
  await trim.press("Enter");
  await expect(trim).toHaveValue("0 mm");
  const joint = section.getByLabel("Joint loss");
  await edit();
  await joint.fill("3.18");
  await joint.press("Enter");
  await settled();
  expect((await stored()).jointLoss).toBeCloseTo(0.00318, 12);
  await expect(joint).toHaveValue("3.18 mm");
  const min = section.getByLabel("Minimum strip");
  await edit();
  await min.fill("38.1");
  await min.press("Enter");
  await settled();
  await expect(min).toHaveValue("38.1 mm");
  await min.fill("38.1");
  await min.press("Enter");
  await expect(min).toHaveValue("38.1 mm");
  // A length that is refused stays as typed, with its reason, after Enter and after leaving
  // the field; Escape puts the reading back.
  await kerf.fill("abc");
  await kerf.press("Enter");
  await expect(kerf).toHaveValue("abc");
  await expect(section.locator("label.err")).toHaveCount(1);
  await away.focus();
  await expect(kerf).toHaveValue("abc");
  await kerf.press("Escape");
  await expect(kerf).toHaveValue("3.18 mm");
  await expect(section.locator("label.err")).toHaveCount(0);
  expect((await stored()).kerf).toBeCloseTo(0.00318, 12);
  // A length that reads differently: the field goes from what was typed to its new reading,
  // never back to the old reading in between, by Enter or by the pause. Every frame's text
  // is recorded, each change once.
  const record = async () => {
    await page.evaluate(() => {
      const w = window as unknown as { __kerfSeen: string[]; __kerfStop?: () => void };
      w.__kerfStop?.();
      let on = true;
      w.__kerfStop = () => (on = false);
      w.__kerfSeen = [];
      const tick = () => {
        const v = document.querySelector<HTMLInputElement>('[aria-label="Kerf"]')?.value ?? "(none)";
        if (w.__kerfSeen[w.__kerfSeen.length - 1] !== v) w.__kerfSeen.push(v);
        if (on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __kerfSeen: string[] }).__kerfSeen.length)).toBeGreaterThan(0);
  };
  const recorded = () => page.evaluate(() => (window as unknown as { __kerfSeen: string[] }).__kerfSeen);
  await record();
  await edit();
  await kerf.fill("5");
  await kerf.press("Enter");
  await settled();
  expect((await stored()).kerf).toBeCloseTo(0.005, 12);
  await expect(kerf).toHaveValue("5 mm");
  await expect.poll(async () => (await recorded()).at(-1)).toBe("5 mm");
  let seen = await recorded();
  expect(seen[0]).toBe("3.18 mm");
  expect(seen.slice(1)).not.toContain("3.18 mm");
  await record();
  await edit();
  await kerf.fill("4");
  await settled();
  expect((await stored()).kerf).toBeCloseTo(0.004, 12);
  // #98: the field is still being typed in, so the new reading waits until it is left.
  await expect(kerf).toHaveValue("4");
  await away.focus();
  await expect(kerf).toHaveValue("4 mm");
  await expect.poll(async () => (await recorded()).at(-1)).toBe("4 mm");
  seen = await recorded();
  expect(seen).toEqual(["5 mm", "4", "4 mm"]);
  await page.evaluate(() => (window as unknown as { __kerfStop: () => void }).__kerfStop());
  // Fractional and decimal inches: a typed length that rounds to the reading shown. A change
  // of units changes no setting, so it works out no nesting.
  await away.focus();
  await setUnits(page, "frac-in");
  await edit();
  await kerf.fill("1/8");
  await kerf.press("Enter");
  await settled();
  await expect(kerf).toHaveValue("1/8 in");
  await edit();
  await kerf.fill("0.13");
  await kerf.press("Enter");
  await settled();
  expect((await stored()).kerf).toBeCloseTo(0.13 * IN, 12);
  await expect(kerf).toHaveValue("1/8 in");
  // In decimal inches the 0.13 in it holds reads 0.13 in; 0.1301 reads the same.
  await setUnits(page, "in");
  await expect(kerf).toHaveValue("0.13 in");
  await edit();
  await kerf.fill("0.1301");
  await kerf.press("Enter");
  await settled();
  expect((await stored()).kerf).toBeCloseTo(0.1301 * IN, 12);
  await expect(kerf).toHaveValue("0.13 in");
});

// #98: text being typed in a Nesting length field stays while the reading of the stored value
// changes. The pause: 3.1 typed in millimetres is stored after the pause and stays as typed,
// so a 5 typed next makes 3.15, not 3.1 mm5; the same in fractional and decimal inches. A
// late refresh: Undo sets the pane working the nesting out again, a length is typed before
// that lands, and it stays; Enter stores it, and Escape gives it up for the reading that
// arrived. The page's clock holds the refresh until the text is in the field, so the two never
// race.
test("a Nesting length field keeps the text being typed when its reading changes (#98)", async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install();
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [40 * IN, 0, 0], [40 * IN, 10 * IN, 0], [0, 10 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    apply({ op: "make_component", items: [{ object: made.object }], name: "Shelf" });
  });
  await openShz(page, shz, 1, "shelf.shz");
  await setUnits(page, "mm");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator(".cutlist table")).toBeVisible();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  const body = section.locator(".nest-body");
  const kerf = section.getByLabel("Kerf", { exact: true });
  const away = page.getByLabel("Round sizes to");
  const stored = async () => (await nest(page)).settings as Nest["settings"] & { jointLoss?: number };
  await expect(kerf).toHaveValue("3.18 mm");
  await expect(body).toHaveAttribute("aria-busy", "false");
  // A late refresh. A 2 mm kerf is set; then timers stop, Undo (from outside the field) puts
  // the 1/8 in kerf back and sets the pane busy, and its refresh, due 200 ms later, waits for
  // the clock.
  await nestEdit(page);
  await kerf.fill("2");
  await kerf.press("Enter");
  await nestSettled(page);
  await expect(kerf).toHaveValue("2 mm");
  const late = async (typed: string) => {
    await away.focus();
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    await nestEdit(page);
    await page.keyboard.press("Control+z");
    await expect(body).toHaveAttribute("aria-busy", "true");
    await kerf.fill(typed);
    await page.clock.runFor(250);
    await nestSettled(page);
    // The refresh has landed: the field still holds what was typed.
    await expect(kerf).toHaveValue(typed);
  };
  await late("5");
  expect((await stored()).kerf).toBeCloseTo(IN / 8, 12);
  await nestEdit(page);
  await kerf.press("Enter");
  await page.clock.resume();
  await nestSettled(page);
  expect((await stored()).kerf).toBeCloseTo(0.005, 12);
  await expect(kerf).toHaveValue("5 mm");
  // Undo again takes the 5 mm kerf back. Escape gives the typed length up for the reading
  // that arrived; nothing is stored.
  await late("7");
  expect((await stored()).kerf).toBeCloseTo(IN / 8, 12);
  await kerf.press("Escape");
  await expect(kerf).toHaveValue("3.18 mm");
  // Past the pause: nothing left to store.
  await page.clock.runFor(1000);
  await page.clock.resume();
  expect((await stored()).kerf).toBeCloseTo(IN / 8, 12);
  await expect(kerf).toHaveValue("3.18 mm");
  // The pause, in each kind of units: stored, the typed text left as it is, the next keys
  // added to it, and Enter storing the whole and showing it with its unit.
  const pause = async (label: string, first: string, more: string, metres: number, reads: string) => {
    const field = section.getByLabel(label, { exact: true });
    await nestEdit(page);
    await field.fill(first);
    await nestSettled(page);
    await expect(field).toHaveValue(first);
    await field.press("End");
    await field.pressSequentially(more);
    await expect(field).toHaveValue(first + more);
    await nestEdit(page);
    await field.press("Enter");
    await nestSettled(page);
    const key = { Kerf: "kerf", Trim: "trim", "Joint loss": "jointLoss", "Minimum strip": "minStrip" }[label] as "kerf";
    expect((await stored())[key], label).toBeCloseTo(metres, 12);
    await expect(field).toHaveValue(reads);
    await expect(section.locator("label.err")).toHaveCount(0);
  };
  await pause("Kerf", "3.1", "5", 0.00315, "3.15 mm");
  await setUnits(page, "frac-in");
  await pause("Minimum strip", "1", " 1/2", 1.5 * IN, "1 1/2 in");
  await setUnits(page, "in");
  await pause("Trim", "0.5", "5", 0.55 * IN, "0.55 in");
});

// #100: a Nesting setting changed right after Undo or Redo, before the pane has worked the
// nesting out again, is laid over the settings stored now, and a typed length is compared with
// the stored one, not the pane's last nesting. The page's clock holds the refresh (as for #98),
// so each step lands inside the 200 ms the pane takes, every time.
test("a Nesting setting changed right after Undo or Redo keeps what Undo or Redo did (#100)", async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install();
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [40 * IN, 0, 0], [40 * IN, 10 * IN, 0], [0, 10 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    apply({ op: "make_component", items: [{ object: made.object }], name: "Shelf" });
  });
  await openShz(page, shz, 1, "shelf.shz");
  await setUnits(page, "mm");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await expect(page.locator(".cutlist table")).toBeVisible();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  const body = section.locator(".nest-body");
  const kerf = section.getByLabel("Kerf", { exact: true });
  const trim = section.getByLabel("Trim", { exact: true });
  const away = page.getByLabel("Round sizes to");
  const stored = async () => (await nest(page)).settings;
  await expect(kerf).toHaveValue("3.18 mm");
  await expect(body).toHaveAttribute("aria-busy", "false");
  const enter = async (field: typeof kerf, text: string) => {
    await nestEdit(page);
    await field.fill(text);
    await field.press("Enter");
    await nestSettled(page);
  };
  // Undo or Redo from outside the fields, the pane's refresh held by the clock; then `then`
  // runs before the refresh, and the clock lets it go.
  const beforeRefresh = async (key: string, then: () => Promise<void>) => {
    await away.focus();
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    await nestEdit(page);
    await page.keyboard.press(key);
    await expect(body).toHaveAttribute("aria-busy", "true");
    await then();
    await page.clock.resume();
    await nestSettled(page);
  };
  // 1. Another field's Undo is kept. Kerf and trim 3.1 mm; Undo puts trim back to 0; kerf
  // 3.15 typed before the refresh stores kerf 3.15 mm and leaves trim at 0.
  const near = async (want: { kerf: number; trim: number; algorithm?: string }) => {
    const s = await stored();
    expect(s.kerf, "kerf").toBeCloseTo(want.kerf, 12);
    expect(s.trim, "trim").toBeCloseTo(want.trim, 12);
    if (want.algorithm) expect(s.algorithm).toBe(want.algorithm);
  };
  await enter(kerf, "3.1");
  await enter(trim, "3.1");
  await near({ kerf: 0.0031, trim: 0.0031 });
  await beforeRefresh("Control+z", async () => {
    await kerf.fill("3.15");
    await kerf.press("Enter");
  });
  await near({ kerf: 0.00315, trim: 0 });
  await expect(kerf).toHaveValue("3.15 mm");
  await expect(trim).toHaveValue("0 mm");
  // 2. Enter after Undo stores the length typed. Undo takes the 3.15 back to 3.1 mm, and Undo
  // again takes kerf back to 1/8 in; 3.1 typed and Enter, before the refresh, stores 3.1 mm.
  await nestEdit(page);
  await away.focus();
  await page.keyboard.press("Control+z");
  await nestSettled(page);
  await expect(kerf).toHaveValue("3.1 mm");
  await beforeRefresh("Control+z", async () => {
    await kerf.fill("3.1");
    await kerf.press("Enter");
  });
  await near({ kerf: 0.0031, trim: 0 });
  await expect(kerf).toHaveValue("3.1 mm");
  // 3. After Redo too. Trim 3.1 mm, then Undo; Redo puts it back, and the saw switched before
  // the refresh keeps it.
  await enter(trim, "3.1");
  await nestEdit(page);
  await away.focus();
  await page.keyboard.press("Control+z");
  await nestSettled(page);
  await expect(trim).toHaveValue("0 mm");
  await beforeRefresh("Control+y", async () => {
    await section.getByLabel("Nesting algorithm").selectOption("maxrects");
  });
  await near({ kerf: 0.0031, trim: 0.0031, algorithm: "maxrects" });
});

// #238: boards that come out the same are one diagram. Nine 3 1/2 x 40 in legs take five
// boards: two on each of four cut alike, one on the fifth. A part of the first diagram stands
// for four legs: the pointer on it lights them all in the view and no other, a click selects
// them all, and the pointer on any of them in the view lights its place. The SVG link saves
// four drawings, and the booklet has a page for the four.
test("boards cut the same are one diagram, and a part of it is the part on each of them", async ({ page }) => {
  test.setTimeout(90_000);
  // Side by side 6 in apart, so each leg's top face is in view from the start.
  const shz = await buildShz((apply) => {
    const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [3.5 * IN, 0, 0], [3.5 * IN, 40 * IN, 0], [0, 40 * IN, 0]], closed: true });
    const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
    const c = apply({ op: "make_component", items: [{ object: made.object }], name: "Leg" });
    apply({ op: "array", objects: [], nodes: [c.instance], xform: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [6 * IN, 0, 0] }, count: 8 });
  });
  await openShz(page, shz, 9, "legs.shz");
  await page.getByRole("tab", { name: "Cut list" }).click();
  await page.getByRole("button", { name: "Nesting ›" }).click();
  const section = page.getByTestId("nesting");
  const figures = section.locator("figure.nest-piece");
  await expect(figures).toHaveCount(2);
  await expect(page.getByTestId("tile-nest-boards")).toContainText("5boards: 5 × 4/4");
  await expect(figures.nth(0).locator("figcaption b")).toHaveText("Boards 1 to 4 of 5 · 4 the same");
  await expect(figures.nth(0).locator("figcaption small")).toHaveText("72.9% used · 0.72 sq ft waste each");
  await expect(figures.nth(1).locator("figcaption b")).toHaveText("Board 5 of 5");
  const parts = figures.nth(0).locator("g.part");
  await expect(parts.locator('tspan[data-text="label"]')).toHaveText(["1a,c..g", "1b,d..h"]);

  // Which leg stands where, and which node it is: from the kernel, not from the pane.
  const n = await nest(page);
  const tagged = new Map(n.pieces.flatMap((p) => p.placements).map((q) => [(q as unknown as { item: { node: number } }).item.node, q.tag]));
  const legs = await page.evaluate(async () => {
    const w = window as unknown as { __sawhorse: { cutList(): Promise<{ rows: { occurrences: { item: { node: number }; center: number[] }[] }[] }> } };
    return (await w.__sawhorse.cutList()).rows[0].occurrences.map((o) => ({ node: o.item.node, x: o.center[0] / 0.0254 }));
  });
  expect(legs).toHaveLength(9);
  const every = legs.map((l) => ({ ...l, tag: tagged.get(l.node)! }));
  const colours = async () => {
    const out: Record<string, string> = {};
    for (const l of every) out[l.tag] = (await framePixel(page, [l.x, 12, 0.75])).join();
    return out;
  };
  const changed = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).filter((t) => a[t] !== b[t]).sort();
  await page.locator("#hint").hover();
  const plain = await colours();
  // Hover: the first place is on legs a, c, e and g, one on each board.
  await parts.nth(0).hover();
  await expect(parts.nth(0)).toHaveClass(/on/);
  await expect.poll(async () => changed(plain, await colours())).toEqual(["1a", "1c", "1e", "1g"]);
  await expect(parts.nth(0).locator("title")).toHaveText("1a, 1c, 1e, 1g Leg: 3 1/2 × 40. Click to select them in the model.");
  // Click: all four are selected.
  await parts.nth(1).click();
  await expect(hint(page)).toContainText("Selected 4 pieces of 'Leg'");
  const selected = await page.evaluate(() => (window as unknown as { __sawhorse: { selected(): { entities: { kind: string; node: number }[] } } }).__sawhorse.selected().entities);
  expect(selected.map((e) => [e.kind, tagged.get(e.node)]).sort()).toEqual([["node", "1b"], ["node", "1d"], ["node", "1f"], ["node", "1h"]]);
  await page.keyboard.press("Escape");

  // The pointer on a leg in the view lights its place, whichever board it is on.
  for (const [tag, place] of [["1g", "1a"], ["1d", "1b"], ["1i", "1i"], ["1a", "1a"]]) {
    const [x, y] = await at(page, [every.find((l) => l.tag === tag)!.x, 12, 0.75]);
    await page.mouse.move(x, y, { steps: 3 });
    await expect.poll(() => section.locator("g.part.on").evaluateAll((gs) => gs.map((g) => g.getAttribute("data-tag"))), tag).toEqual([place]);
  }

  // Under the diagram: the cuts once, and every label.
  await figures.nth(0).locator("details summary").click({ position: { x: 4, y: 4 } });
  await expect(figures.nth(0).locator("details summary")).toContainText(`${n.pieces[0].cuts.length} cuts, 2 parts on each`);
  await expect(figures.nth(0).locator("ol.nest-cuts li")).toHaveCount(n.pieces[0].cuts.length);
  await expect(figures.nth(0).locator("ul.nest-parts li")).toHaveText(["1a, 1c, 1e, 1g Leg 3 1/2 × 40", "1b, 1d, 1f, 1h Leg 3 1/2 × 40"]);
  // Its SVG link saves a drawing of each of its boards; the booklet has one page for them.
  const svgs = await downloads(page, 4, () => figures.nth(0).getByRole("button", { name: "SVG" }).click());
  expect(svgs.map((s) => /data-piece="(\d+)"/.exec(s.bytes.toString("utf8"))![1]).sort()).toEqual(["1", "2", "3", "4"]);
  await expect(hint(page)).toContainText("Saved 4 cutting diagrams");
  const [pdf] = await downloads(page, 1, () => section.locator("div.btnrow").getByRole("button", { name: "PDF", exact: true }).click());
  const book = readPdf(new Uint8Array(pdf.bytes));
  expect(book.pages).toBe(3);
  expect(book.text.slice(1).map((t) => t.slice(0, 2))).toEqual([
    ["legs: Boards 1 to 4 of 5 · 4 the same · 4/4 x 4 x 96", "1 / 2"],
    ["legs: Board 5 of 5 · 4/4 x 4 x 96", "2 / 2"],
  ]);
});

// Found with #238: at an interface size of 150 % the tenth cut read "0.", its 1 off the panel.
for (const scale of ["100", "150"])
  test(`the numbers of a long list of cuts have room at an interface size of ${scale} %`, async ({ page }) => {
    const shz = await buildShz((apply) => {
      const drawn = apply({ op: "draw", target: { on: "plane", origin: [0, 0, 0], normal: [0, 0, 1] }, points: [[0, 0, 0], [3.5 * IN, 0, 0], [3.5 * IN, 7 * IN, 0], [0, 7 * IN, 0]], closed: true });
      const made = apply({ op: "extrude", sketch: drawn.sketch, region: drawn.inside, distance: 0.75 * IN });
      const c = apply({ op: "make_component", items: [{ object: made.object }], name: "Block" });
      apply({ op: "array", objects: [], nodes: [c.instance], xform: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [6 * IN, 0, 0] }, count: 11 });
    });
    await page.addInitScript((s) => localStorage.setItem("sawhorse.uiScale", s), scale);
    await openShz(page, shz, 12, "blocks.shz");
    await page.getByRole("tab", { name: "Cut list" }).click();
    await page.getByRole("button", { name: "Nesting ›" }).click();
    const figure = page.locator("figure.nest-piece").first();
    await figure.locator("details summary").click({ position: { x: 4, y: 4 } });
    const cuts = figure.locator("ol.nest-cuts");
    await expect(cuts.locator("li").nth(9)).toBeVisible();
    const room = await cuts.evaluate((ol) => {
      const s = getComputedStyle(ol);
      const pen = document.createElement("canvas").getContext("2d")!;
      pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      return parseFloat(s.paddingLeft) - pen.measureText(`${ol.children.length}. `).width;
    });
    expect(room, `at ${scale} %`).toBeGreaterThanOrEqual(0);
    await figure.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/nest-cuts-${scale}.png` });
  });
