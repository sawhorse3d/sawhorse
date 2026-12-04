import { mkdirSync, writeFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { emptyRoom } from "../../plugins/room-layout/room.js";
import { readPdf } from "../cutlist/pdf";
import { saveJob, type JobHost } from "../io/jobFolder";
import { base, IN, kitchen, run, room12x10 } from "../review/kitchen.testkit";
import { ASSEMBLY_NAME, INSTALL_NAME, planFiles, planPages } from "./planFiles";
import { stretches } from "./installPages";
import { MIN_PT, type Shape } from "./shapes";
import { lKitchen } from "./sample.testkit";
import { installPlan } from "./walls";
import { factsOf } from "./facts";

const head = (b: Uint8Array) => String.fromCharCode(...b.subarray(0, 5));
const texts = (pages: { shapes: Shape[] }[]) => pages.flatMap((p) => p.shapes.filter((s): s is Extract<Shape, { k: "text" }> => s.k === "text").map((s) => s.s));

describe("planFiles", () => {
  const input = lKitchen();
  const files = planFiles(input);

  it("returns the two PDFs, named and kinded for the job folder", () => {
    expect(files.map((f) => [f.kind, f.name])).toEqual([["plan", INSTALL_NAME], ["plan", ASSEMBLY_NAME]]);
    expect(INSTALL_NAME).toBe("Install plan.pdf");
    expect(ASSEMBLY_NAME).toBe("Assembly sheets.pdf");
    for (const f of files) expect(head(f.bytes)).toBe("%PDF-");
  });

  it("makes one install page per wall with cabinets, and one assembly page per cabinet, each with its label", () => {
    const install = readPdf(files[0].bytes);
    const asm = readPdf(files[1].bytes);
    expect(install.pages).toBe(2);
    expect(asm.pages).toBe(6);
    const every = (doc: ReturnType<typeof readPdf>) => doc.text.flat().join(" ");
    for (const label of ["A1", "A2", "A3", "B1", "C1", "C2"]) expect(every(asm)).toContain(label);
    for (const label of ["A1", "A2", "A3", "B1", "C1", "C2"]) expect(every(install)).toContain(label);
    expect(every(install)).toContain("Wall 1");
    expect(every(install)).toContain("Wall 2");
    expect(every(install)).toContain("2026-12-03");
    expect(every(install)).toContain("Kitchen");
  });

  it("is the same bytes twice, and writes no text under 7 pt", () => {
    expect(planFiles(input).map((f) => f.bytes)).toEqual(files.map((f) => f.bytes));
    const p = planPages(input);
    for (const s of [...p.install, ...p.assembly].flatMap((pg) => pg.shapes)) if (s.k === "text") expect(s.size).toBeGreaterThanOrEqual(MIN_PT);
  });

  it("goes into the job's Plans folder through saveJob", async () => {
    let zip: Uint8Array | null = null;
    const host: JobHost = { saveZip: async (_n, bytes) => ((zip = bytes), true), downloads: false };
    const r = await saveJob("Kitchen", new Date(2026, 11, 3), files, host);
    expect(r.ok).toBe(true);
    expect(Object.keys(unzipSync(zip!)).sort()).toEqual(["Kitchen 2026-12-03/Plans/Assembly sheets.pdf", "Kitchen 2026-12-03/Plans/Install plan.pdf"]);
  });

  it("writes the sample PDFs where SAWHORSE_PLANS_OUT says (for looking at them)", () => {
    const dir = process.env.SAWHORSE_PLANS_OUT;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    for (const f of files) writeFileSync(`${dir}/${f.name}`, f.bytes);
  });
});

describe("what is not on a wall", () => {
  it("no room at all: one page that says the Room layout plugin draws the room", () => {
    const f = planFiles(kitchen(null, [{ sizes: base({ name: "Base 1" }), run: undefined as never, t: 0, world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] } }]));
    const doc = readPdf(f[0].bytes);
    expect(doc.pages).toBe(1);
    expect(doc.text.flat().join(" ")).toContain("The Room layout plugin draws the room this plan needs");
    expect(doc.text.flat().join(" ")).toContain("Base 1");
    expect(readPdf(f[1].bytes).pages).toBe(1);
  });

  it("a cabinet on no run is listed on a last page, not dropped", () => {
    const rm = room12x10();
    const A = run("A", 0, 0, 120);
    rm.runs = [A];
    const p = planPages(kitchen(rm, [{ sizes: base({ name: "Base 1" }), run: A, t: 0 }, { sizes: base({ name: "Base 9" }), run: A, t: 0, world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [3, 3, 0] } }]));
    expect(p.install).toHaveLength(2);
    const last = texts([p.install[1]]).join(" ");
    expect(last).toContain("Not on a run");
    expect(last).toContain("Base 9");
    expect(texts([p.install[0]]).join(" ")).not.toContain("Base 9");
    expect(p.assembly).toHaveLength(2);
  });

  it("a room with no walls lists every cabinet", () => {
    const rm = emptyRoom(false);
    const input = kitchen(rm, [{ sizes: base({ name: "Base 1" }), run: undefined as never, t: 0, world: { linear: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [0, 0, 0] } }]);
    const plan = installPlan(input, factsOf(input));
    expect(plan.walls).toEqual([]);
    expect(plan.loose.map((f) => f.name)).toEqual(["Base 1"]);
    expect(texts(planPages(input).install).join(" ")).toContain("Base 1");
  });

  it("a document with no cabinets still makes two valid PDFs", () => {
    const f = planFiles(kitchen(room12x10(), []));
    for (const x of f) expect(readPdf(x.bytes).pages).toBeGreaterThanOrEqual(1);
  });
});

describe("a long wall and a long table", () => {
  /** A 30 ft wall with 16 base cabinets of 18 in along it (24 ft). */
  function long() {
    const rm = emptyRoom(false);
    rm.walls.pts = [[0, 0], [360 * IN, 0], [360 * IN, 120 * IN], [0, 120 * IN]];
    rm.walls.closed = true;
    const A = run("A", 0, 0, 360);
    rm.runs = [A];
    return kitchen(rm, Array.from({ length: 16 }, (_, i) => ({ sizes: base({ name: `Base ${i + 1}`, width: 18 * IN }), run: A, t: i * 18 * IN })));
  }

  it("is drawn in stretches at a readable scale, each cut at a cabinet's edge, the table after the last", () => {
    const input = long();
    const plan = installPlan(input, factsOf(input));
    const parts = stretches(plan.walls[0], 720);
    expect(parts).toHaveLength(2);
    expect(parts[0][0]).toBe(0);
    expect(parts[1][1]).toBeCloseTo(360 * IN, 12);
    expect(parts[0][1]).toBe(parts[1][0]);
    // Cut at an edge (a multiple of 18 in from the wall's left end).
    expect(((parts[0][1] / IN) % 18) < 1e-6 || 18 - ((parts[0][1] / IN) % 18) < 1e-6).toBe(true);
    const pages = planPages(input).install;
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(texts([pages[0]]).join(" ")).toContain("Stretch 1 of 2");
    expect(texts(pages).join(" ")).toContain("A16");
    expect(texts([pages[0]]).join(" ")).not.toContain("Left edge");
  });

  it("carries the table to a second page when its rows do not fit", () => {
    const rm = emptyRoom(false);
    rm.walls.pts = [[0, 0], [250 * IN, 0], [250 * IN, 120 * IN], [0, 120 * IN]];
    rm.walls.closed = true;
    const A = run("A", 0, 0, 250);
    rm.runs = [A];
    const input = kitchen(rm, Array.from({ length: 26 }, (_, i) => ({ sizes: base({ name: `Base ${i + 1}`, width: 9 * IN }), run: A, t: i * 9 * IN })));
    const pages = planPages(input).install;
    expect(pages.length).toBe(2);
    expect(texts([pages[1]]).join(" ")).toContain("(continued)");
    expect(texts(pages).join(" ")).toContain("A26");
    expect(texts(pages).join(" ")).toContain("A1 ");
  });
});
