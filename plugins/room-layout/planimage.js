// @ts-check
// Draws a plan (plan.js) as a PNG data URL for the panel: three times the size it shows, for a sharp picture, and
// smaller when that is over the panel's 256 KB or 2048 px. Null where there is no OffscreenCanvas or it fails.

/** The plan's strokes: walls solid, half walls dotted, invisible walls dashed, a window thin and blue, a gap red. */
const STROKE = {
  wall: { color: "#1c1c1c", width: 3, dash: [] },
  window: { color: "#3a7bd5", width: 2, dash: [] },
  half: { color: "#1c1c1c", width: 2.5, dash: [0.1, 4.5], cap: "round" },
  invisible: { color: "#6a6a6a", width: 2, dash: [9, 5] },
  gap: { color: "#d03030", width: 1.5, dash: [4, 3] },
};
const FILL = { base: "#ecd3a5", wall: "#cfdcee", tall: "#d9c8e6" };

/** @param {import("./plan.js").Plan} plan @returns {Promise<string | null>} */
export async function drawPlan(plan) {
  if (typeof OffscreenCanvas === "undefined") return null;
  for (const scale of [3, 2, 1]) {
    try {
      const k = Math.min(scale, 2040 / Math.max(plan.width, plan.height));
      const canvas = new OffscreenCanvas(Math.ceil(plan.width * k), Math.ceil(plan.height * k));
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.scale(k, k);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, plan.width, plan.height);
      for (const f of plan.fills) {
        ctx.beginPath();
        f.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.closePath();
        ctx.fillStyle = FILL[f.kind];
        ctx.fill();
        ctx.strokeStyle = "#8a7a60";
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      for (const l of plan.lines) {
        const s = STROKE[l.style];
        ctx.setLineDash(s.dash);
        ctx.lineCap = "cap" in s ? "round" : "butt";
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width;
        ctx.beginPath();
        ctx.moveTo(l.a[0], l.a[1]);
        ctx.lineTo(l.b[0], l.b[1]);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.textAlign = "center";
      ctx.fillStyle = "#1a1a1a";
      for (const t of plan.texts) {
        ctx.font = `${t.bold ? "bold " : ""}${t.size}px sans-serif`;
        ctx.fillText(t.text, t.x, t.y);
      }
      const blob = await canvas.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const src = `data:image/png;base64,${btoa(bin)}`;
      if (src.length > 250_000 && scale > 1) continue;
      return src;
    } catch {
      return null;
    }
  }
  return null;
}
