// Plan pages to a PDF, through the cut list's own writer. The only place that flips y (shapes run
// down from the top, the PDF up from the bottom) and the only place that knows PdfPage's calls.
import { PdfDoc } from "../cutlist/pdf";
import { dashedBox, type Page, type Shape } from "./shapes";

function draw(p: ReturnType<PdfDoc["page"]>, s: Shape, H: number) {
  if (s.k === "line") p.lineRGB(s.x1, H - s.y1, s.x2, H - s.y2, s.width, s.rgb, s.dash);
  else if (s.k === "text") p.textRGB(s.x, H - s.y, s.s, s.size, { rgb: s.rgb, bold: s.bold, angle: s.angle, align: s.align });
  else if (s.dash && s.stroke && !s.fill) for (const l of dashedBox(s.x, s.y, s.w, s.h, { rgb: s.stroke, width: s.width ?? 0.6, dash: s.dash })) draw(p, l, H);
  else p.rectRGB(s.x, H - s.y - s.h, s.w, s.h, { stroke: s.stroke, fill: s.fill, width: s.width });
}

/** The pages as one PDF's bytes: deterministic, the same pages give the same bytes. */
export function pagesToPdf(title: string, pages: Page[]): Uint8Array {
  const doc = new PdfDoc({ title, creator: "Sawhorse" });
  for (const pg of pages) {
    const p = doc.page([pg.width, pg.height]);
    for (const s of pg.shapes) draw(p, s, pg.height);
  }
  return doc.bytes();
}
