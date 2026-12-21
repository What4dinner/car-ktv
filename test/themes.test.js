import test from "node:test";
import assert from "node:assert/strict";
import { extractPalette, contrast, mix, DEFAULT_PALETTE } from "../public/js/palette.js";
import { THEMES, themeVars, rgbOf } from "../public/js/themes.js";

const solid = (...cs) => new Uint8ClampedArray(Array.from({ length: 400 }, (_, i) => [...cs[i % cs.length], 255]).flat());
test("从封面取出主要颜色", () => {
  const p = extractPalette(solid([200, 30, 40], [200, 30, 40], [20, 60, 180]));
  assert.ok(p.c1[0] > p.c1[2]); assert.ok(p.c2[2] > p.c2[0]);
});
test("没有像素时用默认色", () => assert.deepEqual(extractPalette(new Uint8ClampedArray(0)), DEFAULT_PALETTE));
const covers = { black: [[0, 0, 0]], white: [[255, 255, 255]], gray: [[128, 128, 128]], yellow: [[255, 235, 0]], blue: [[0, 0, 255]], mixed: [[255, 90, 0], [0, 255, 180], [250, 250, 250]] };
for (const [name, cs] of Object.entries(covers)) for (const { id } of THEMES) test(`${id} / ${name} 封面文字清楚`, () => {
  const v = themeVars(id, extractPalette(solid(...cs)));
  for (const k of ["--base", "--b1", "--b2", "--b3"]) {
    const bg = v["--panel-a"] > 0 ? mix(rgbOf(v[k]), rgbOf(v["--panel"]), v["--panel-a"]) : rgbOf(v[k]);
    const ground = id === "ktv" ? [16, 16, 16] : bg;
    assert.ok(contrast(rgbOf(v["--on"]), ground) >= 7, `${k} sung ${contrast(rgbOf(v["--on"]), ground)}`);
    assert.ok(contrast(mix(bg, rgbOf(v["--un"]), v["--un-a"]), id === "ktv" ? ground : bg) >= 3, `${k} unsung`);
  }
});
