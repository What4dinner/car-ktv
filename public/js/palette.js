// 从封面取色。颜色用 [r, g, b] 表示。
export const DEFAULT_PALETTE = { c1: [47, 74, 76], c2: [93, 90, 69], c3: [32, 64, 92], hi: [143, 199, 189] };

export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const lum = c => c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const chroma = c => (Math.max(...c) - Math.min(...c)) / 255;
const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

export function extractPalette(rgba) {
  const bins = new Map();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const c = [rgba[i], rgba[i + 1], rgba[i + 2]], k = c.map(v => v >> 5).join();
    const b = bins.get(k) || { n: 0, sum: [0, 0, 0] };
    b.n++; b.sum = b.sum.map((v, j) => v + c[j]); bins.set(k, b);
  }
  if (!bins.size) return DEFAULT_PALETTE;
  let all = [...bins.values()].map(b => ({ n: b.n, c: b.sum.map(v => v / b.n) }));
  // 黑白封面混入一点默认色，不至于一片死灰
  if (all.every(b => chroma(b.c) < .12)) all = all.map(b => ({ n: b.n, c: mix(b.c, DEFAULT_PALETTE.c1, .35) }));
  all.sort((a, b) => b.n * (.2 + chroma(b.c)) - a.n * (.2 + chroma(a.c)));
  const picked = [all[0].c];
  for (const b of all) if (picked.length < 3 && picked.every(p => far(p, b.c) > 60)) picked.push(b.c);
  while (picked.length < 3) picked.push(mix(picked[0], picked.length === 1 ? [255, 255, 255] : [0, 0, 0], .35));
  const hi = all.slice().sort((a, b) => Math.sqrt(b.n) * chroma(b.c) - Math.sqrt(a.n) * chroma(a.c))[0].c;
  return { c1: picked[0], c2: picked[1], c3: picked[2], hi };
}
