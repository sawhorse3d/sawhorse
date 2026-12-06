// Tests for the fit report (src/fit/report.ts): `mixed` inch has no error, 13 joints and every expected
// number of its cheeks, floors, depths, reveals, shelves and runner spaces as set; its text and CSV are
// right; a refused cabinet says so; a part moved 0.3 mm is caught; and every preset, inch and metric, has
// no error and no locked part.
import { describe, expect, it } from "vitest";
import { applyPreset, defaults, normalize, PRESETS, type Part, type Sizes } from "../../plugins/cabinet-generator/cabinet.js";
import { planCabinet } from "../../plugins/cabinet-generator/trim.js";
import { type V3 } from "../plugins/solid";
import { piecesOf } from "./pieces";
import { fitReport, reportCsv, reportText } from "./report";

const say = (m: number) => (m * 1000).toFixed(3) + " mm";

const sizesOf = (id: string, metric: boolean, band = false): Sizes => normalize({ ...applyPreset(defaults(metric), id, metric), band }, metric) as Sizes;

/** One CSV line's cells, honouring double quotes (a quote is doubled inside a quoted cell). */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const SAME_KINDS = ["cheek", "floor", "depth", "reveal", "shelf-side", "runner-space"];

describe("mixed, inch", () => {
  const s = sizesOf("mixed", false);
  const planned = planCabinet(s, false);
  const r = fitReport("mixed", planned, s);

  it("is built with no error row, 13 joints and 16 parts", () => {
    expect(r.error).toBeNull();
    expect(r.rows.filter((x) => x.level === "error")).toEqual([]);
    expect(r.joints).toBe(13);
    expect(r.pieces).toBe(16);
  }, 30000);

  it("has a row of each kind the report makes", () => {
    for (const id of ["cheek", "floor", "depth", "end", "reveal", "shelf-side", "runner-space", "gap"]) {
      expect(r.rows.some((x) => x.id === id), `a ${id} row`).toBe(true);
    }
  });

  it("has every expected number of its kinds as set, and at least 40 of them", () => {
    const checked = r.rows.filter((x) => SAME_KINDS.includes(x.id) && x.expected !== null);
    expect(checked.length).toBeGreaterThanOrEqual(40);
    for (const x of checked) expect(x.level, `${x.id}: ${x.text}`).toBe("ok");
  });

  it("has no locked part and takes apart in 3 rounds", () => {
    expect(r.order.locked).toEqual([]);
    expect(r.order.rounds.length).toBe(3);
  });

  it("reads as the report: name, count, no rows to look at, the drawer's dado line", () => {
    const lines = reportText(r, say).split("\n");
    expect(lines[0]).toBe("mixed");
    expect(lines[1]).toBe("16 parts, 13 joints, 0 to look at");
    expect(lines).not.toContain("To look at");
    expect(lines).toContain("  Left side's dado for Bottom is 6.350 mm deep and Bottom is in it by 5.850 mm, as the settings give.");
  });

  it("writes one CSV line per row, after the header, each with ten cells", () => {
    const lines = reportCsv([r]).split("\r\n");
    lines.pop();
    expect(lines).toHaveLength(r.rows.length + 1);
    expect(cells(lines[0])).toEqual(["cabinet", "group", "id", "level", "a", "b", "measured_mm", "expected_mm", "source", "text"]);
    for (const line of lines) expect(cells(line)).toHaveLength(10);
  });
});

describe("a refused cabinet", () => {
  const r = fitReport("x", { error: "Too narrow.", parts: [] }, sizesOf("mixed", false));

  it("has its error, no rows, and says so in text and CSV", () => {
    expect(r.error).toBe("Too narrow.");
    expect(r.rows).toEqual([]);
    expect(reportText(r, say)).toBe("x\nNot built: Too narrow.");
    const lines = reportCsv([r]).split("\r\n");
    expect(lines[0]).toBe("cabinet,group,id,level,a,b,measured_mm,expected_mm,source,text");
    expect(lines[1]).toContain(",not-built,");
    expect(lines).toHaveLength(3);
  });
});

describe("a part moved 0.3 mm", () => {
  it("is caught: an in-each-other row and a cheek row for Bottom and Left side", () => {
    const s = sizesOf("mixed", false);
    const planned = planCabinet(s, false);
    const moved = piecesOf(planned.parts as Part[]).map((p) =>
      p.name === "Bottom" ? { ...p, solids: p.solids.map((sol) => ({ ...sol, at: [sol.at[0], sol.at[1], sol.at[2] + 0.0003] as V3 })) } : p,
    );
    const r = fitReport("mixed", planned, s, moved);
    const pair = (x: { a: string; b: string }) => [x.a, x.b].sort().join("|") === ["Bottom", "Left side"].sort().join("|");
    expect(r.rows.some((x) => x.id === "in-each-other" && pair(x))).toBe(true);
    expect(r.rows.some((x) => x.id === "cheek" && x.level === "error" && x.a === "Bottom" && x.b === "Left side")).toBe(true);
    const text = reportText(r, say);
    const lines = text.split("\n");
    expect(lines[1].endsWith("to look at")).toBe(true);
    expect(lines[1]).not.toContain("0 to look at");
    expect(lines).toContain("To look at");
  });
});

describe("every preset, inch and metric, with no band", () => {
  for (const p of PRESETS) {
    for (const metric of [false, true]) {
      it(`${p.id} ${metric ? "metric" : "inch"}: no error row, nothing locked in`, () => {
        const s = sizesOf(p.id, metric);
        const r = fitReport(p.id, planCabinet(s, metric), s);
        expect(r.error).toBeNull();
        expect(r.rows.filter((x) => x.level === "error")).toEqual([]);
        expect(r.order.locked).toEqual([]);
      }, 60000);
    }
  }
});
