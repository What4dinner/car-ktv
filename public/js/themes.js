import { mix, contrast } from "./palette.js";

export const THEMES = [
  { id: "flow", name: "封面流光" }, { id: "glass", name: "毛玻璃" }, { id: "ktv", name: "KTV 描边" },
  { id: "day", name: "白天" }, { id: "night", name: "纯黑夜间" }
];
const WHITE = [255, 255, 255], BLACK = [0, 0, 0], INK = [21, 25, 28], DARK = [16, 20, 22], PANEL = [10, 14, 16];
const css = c => `rgb(${c.map(v => Math.round(v)).join(", ")})`;
export const rgbOf = s => s.match(/[\d.]+/g).slice(0, 3).map(Number);

// 把颜色一步步推向 to，直到满足条件
function push(c, to, ok) {
  for (let t = 0; t < 1; t += .04) { const m = mix(c, to, t); if (ok(m)) return m; }
  return to;
}

export function themeVars(id, p) {
  const day = id === "day", glass = id === "glass", night = id === "night";
  const ink = day ? INK : WHITE, panelA = glass ? .34 : 0;
  const seen = c => mix(c, PANEL, panelA);
  const safe = c => push(c, day ? WHITE : BLACK, m => contrast(ink, seen(m)) >= 7.3);
  let bg;
  if (night) bg = [BLACK, BLACK, BLACK, BLACK];
  else if (day) bg = [mix(p.c1, WHITE, .88), mix(p.c1, WHITE, .74), mix(p.c2, WHITE, .72), mix(p.c3, WHITE, .8)];
  else if (glass) bg = [mix(p.c1, DARK, .28), p.c1, mix(p.c2, BLACK, .1), mix(p.c3, BLACK, .2)];
  else bg = [mix(p.c1, DARK, .7), mix(p.c1, DARK, .36), mix(p.c2, DARK, .54), mix(p.c3, DARK, .62)];
  bg = bg.map(safe);

  const on = id === "ktv" ? [255, 220, 52] : night ? push(p.hi, WHITE, c => contrast(c, BLACK) >= 7.3) : ink;
  let a = .42;
  while (a < 1 && bg.some(b => contrast(mix(seen(b), ink, a), seen(b)) < 3.15)) a += .02;
  const unA = id === "ktv" ? 1 : a;
  const alpha = (c, x) => `rgba(${c.map(Math.round).join(", ")}, ${x})`;
  return {
    "--base": css(bg[0]), "--b1": css(bg[1]), "--b2": css(bg[2]), "--b3": css(bg[3]),
    "--ink": css(ink), "--on": css(on), "--un": css(ink), "--un-a": +unA.toFixed(2), "--unsung": alpha(ink, unA.toFixed(2)),
    "--idle": +(id === "ktv" ? Math.max(.6, a) : a).toFixed(2),
    "--panel": css(PANEL), "--panel-a": panelA,
    "--bar": day ? "rgba(255, 255, 255, .72)" : "rgba(28, 34, 37, .72)", "--edge": day ? "rgba(0, 0, 0, .14)" : "rgba(255, 255, 255, .2)",
    "--glow": day ? "transparent" : css(on)
  };
}
