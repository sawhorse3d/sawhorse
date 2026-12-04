// Draws the countertop's marbled texture (a stand-in for a white quartz with grey veins, not a
// photograph of any slab) and writes it as src/finishes/marble.ts. Run: node scripts/make-marble.mjs
import { writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const b = await chromium.launch();
const page = await b.newPage();
const data = await page.evaluate(() => {
  const N = 768;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d");
  const img = g.createImageData(N, N);
  // Seeded value noise that repeats every `p` cells, so the texture tiles.
  const hash = (x, y, s) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const noise = (u, v, p, s) => {
    const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y);
    const f = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    const a = f(x - i), d = f(y - j), m = (k) => ((k % p) + p) % p;
    const q = (dx, dy) => hash(m(i + dx), m(j + dy), s);
    return (q(0, 0) * (1 - a) + q(1, 0) * a) * (1 - d) + (q(0, 1) * (1 - a) + q(1, 1) * a) * d;
  };
  const fbm = (u, v, p, s) => { let t = 0, w = 0.5; for (let o = 0; o < 5; o++, p *= 2, w /= 2) t += w * noise(u, v, p, s + o); return t; };
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      const wx = u + 0.22 * (fbm(u, v, 3, 1) - 0.5), wy = v + 0.22 * (fbm(u, v, 3, 9) - 0.5);
      // A vein is where the warped noise crosses its middle; a second field fades it in and out.
      const vein = (p, s, sharp) => Math.pow(Math.max(0, 1 - Math.abs(fbm(wx, wy, p, s) - 0.485) * sharp), 2.5) * Math.max(0, Math.min(1, (fbm(u, v, 2, s + 50) - 0.36) * 4));
      const k = Math.min(1, 0.62 * vein(2, 20, 26) + 0.28 * vein(4, 31, 34));
      const cloud = (fbm(u, v, 3, 70) - 0.5) * 9;
      const i = 4 * (y * N + x);
      img.data[i] = 244 + cloud - k * 98;
      img.data[i + 1] = 243 + cloud - k * 99;
      img.data[i + 2] = 240 + cloud - k * 94;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return c.toDataURL("image/jpeg", 0.8).split(",")[1];
});
await b.close();
writeFileSync(new URL("../src/finishes/marble.ts", import.meta.url), `// Made by scripts/make-marble.mjs: a tiling white marbled texture (JPEG, base64).\nexport const MARBLE_JPEG = "${data}";\n`);
if (process.argv[2]) writeFileSync(process.argv[2], Buffer.from(data, "base64"));
console.log(`${Math.round(data.length / 1024)} KB`);
