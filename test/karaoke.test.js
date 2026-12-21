import test from "node:test";
import assert from "node:assert/strict";
import { groups } from "../public/js/karaoke.js";
const units = l => groups(l).flatMap(g => g.units);

test("没有逐字时间：中文按字、英文按词估算，且不超出句长", () => {
  const u = units({ start: 0, end: 4000, text: "海风 has melody", words: null });
  assert.deepEqual(u.map(x => x.text), ["海", "风", "has", "melody"]);
  assert.equal(u[0].start, 0);
  assert.ok(u.at(-1).end <= 4000);
  for (let i = 1; i < u.length; i++) assert.ok(u[i].start >= u[i - 1].end - 1e-6);
});
test("空格决定分组，英文音节不会在词中断开", () => {
  const g = groups({ start: 0, end: 900, text: "", words: [
    { text: "mel", start: 0, end: 200 }, { text: "ody ", start: 200, end: 400 }, { text: "now", start: 400, end: 600 }] });
  assert.deepEqual(g.map(x => [x.units.map(u => u.text).join("|"), x.space]), [["mel|ody", true], ["now", false]]);
});
test("单独的空格 token", () => {
  const g = groups({ start: 0, end: 900, text: "", words: [
    { text: "a", start: 0, end: 1 }, { text: " ", start: 1, end: 2 }, { text: "b", start: 2, end: 3 }] });
  assert.deepEqual(g.map(x => x.space), [true, false]);
});
test("多个汉字的 token 拆成单字", () => {
  const u = units({ start: 0, end: 900, text: "", words: [{ text: "在你的", start: 0, end: 900 }] });
  assert.deepEqual(u.map(x => [x.text, x.start, x.end]), [["在", 0, 300], ["你", 300, 600], ["的", 600, 900]]);
  assert.ok(u.every(x => !x.long));
});
test("满 1 秒是长音，英文拆成字母但仍在同一组", () => {
  const g = groups({ start: 0, end: 1000, text: "", words: [{ text: "sing", start: 0, end: 1000 }] });
  assert.equal(g.length, 1); assert.equal(g[0].units.length, 4); assert.ok(g[0].units.every(u => u.long));
});
test("标点跟着前一个字", () => {
  const g = groups({ start: 0, end: 900, text: "你好，再见", words: null });
  assert.deepEqual(g.map(x => x.units.map(u => u.text).join("")), ["你", "好，", "再", "见"]);
});

import { fillAt } from "../public/js/karaoke.js";
test("没有逐字时间：整行一起亮", () => {
  const line = { start: 1000, end: 4000, text: "海风吹", words: null }, u = groups(line).flatMap(g => g.units);
  assert.deepEqual(u.map(x => fillAt(line, x, 999)), [0, 0, 0]);
  assert.deepEqual(u.map(x => fillAt(line, x, 1000)), [1, 1, 1]);
});
test("有逐字时间：逐字推进", () => {
  const line = { start: 0, end: 200, text: "", words: [{ text: "a", start: 0, end: 100 }, { text: "b", start: 100, end: 200 }] };
  assert.deepEqual(groups(line)[0].units.map(x => fillAt(line, x, 50)), [.5, 0]);
});
