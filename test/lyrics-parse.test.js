import test from "node:test";
import assert from "node:assert/strict";
import { parseLrc, parseLyricsPlus, parsePlain, stripCredits } from "../public/js/lyrics-parse.js";

test("LRC: 逐行时间，下一行开始即上一行结束", () => {
  const l = parseLrc("[00:01.00]第一句\n[00:03.50]第二句");
  assert.deepEqual(l.map(x => [x.start, x.end, x.text]), [[1000, 3500, "第一句"], [3500, 8500, "第二句"]]);
  assert.equal(l[0].words, null);
});
test("LRC: 空行结束上一句，自己不成为一句", () => {
  const l = parseLrc("[00:01.00]第一句\n[00:03.00]\n[00:20.00]第二句");
  assert.equal(l.length, 2);
  assert.equal(l[0].end, 3000);
});
test("LRC: 同一时间的第二行是翻译", () => {
  const [a] = parseLrc("[00:01.00]Every mile\n[00:01.00]每一公里");
  assert.equal(a.text, "Every mile"); assert.equal(a.sub, "每一公里");
});
test("LRC: 一行多个时间、offset、无小数", () => {
  const l = parseLrc("[offset:500]\n[00:02][00:10.5]副歌");
  assert.deepEqual(l.map(x => x.start), [1500, 10000]);
});
test("LRC: 解析逐字标记", () => {
  const [a] = parseLrc("[00:01.00]<00:01.00>Come <00:01.50>away<00:02.20>\n[00:05.00]完");
  assert.equal(a.text, "Come away");
  assert.deepEqual(a.words, [{ text: "Come ", start: 1000, end: 1500 }, { text: "away", start: 1500, end: 2200 }]);
  assert.equal(a.end, 2200);
});
test("LRC: 最后一个字没有结束标记时用到句末", () => {
  const [a] = parseLrc("[00:01.00]<00:01.00>海 <00:01.50>风\n[00:03.00]完");
  assert.equal(a.words[1].end, 3000);
});
test("LyricsPlus: 逐字和逐行", () => {
  const l = parseLyricsPlus({ type: "Word", lyrics: [
    { time: 1000, duration: 900, text: "海风", syllabus: [{ time: 1000, duration: 400, text: "海" }, { time: 1400, duration: 500, text: "风" }] },
    { time: 3000, duration: 1000, text: "没有逐字" }] });
  assert.deepEqual(l[0].words, [{ text: "海", start: 1000, end: 1400 }, { text: "风", start: 1400, end: 1900 }]);
  assert.equal(l[1].words, null); assert.equal(l[1].end, 4000);
});
test("LyricsPlus: 和声放到小字行，不打乱主唱", () => {
  const [a] = parseLyricsPlus({ lyrics: [{ time: 0, duration: 900, text: "go (oh)", syllabus: [
    { time: 0, duration: 400, text: "go " }, { time: 200, duration: 600, text: "(oh)", isBackground: true }] }] });
  assert.equal(a.text, "go"); assert.equal(a.sub, "(oh)"); assert.equal(a.words.length, 1);
});
test("LyricsPlus: 坏数据返回空数组", () => {
  for (const x of [null, {}, { lyrics: "x" }, { lyrics: [null, { text: "a" }] }]) assert.deepEqual(parseLyricsPlus(x), []);
});
test("纯文本", () => assert.deepEqual(parsePlain("a\n\nb").map(l => l.text), ["a", "b"]));

const L = (...t) => t.map((text, i) => ({ start: i * 1000, end: i * 1000 + 900, text, sub: "", words: null }));
const track = { title: "海边公路 - Live", artists: ["周某"] };
test("去掉片头的歌名和制作人名单", () => {
  const out = stripCredits(L("海边公路 (主题曲) - 某周", "词：某人", "Composed by: X", "他说：走吧", "海风吹"), track);
  assert.deepEqual(out.map(l => l.text), ["他说：走吧", "海风吹"]);
});
test("去掉单独的歌手名", () => {
  assert.deepEqual(stripCredits(L("周某/别人", "海风吹"), track).map(l => l.text), ["海风吹"]);
});
test("正文不动：歌名本身是歌词、后面出现冒号", () => {
  const src = L("海边公路", "她说：你好", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三", "词：不该删");
  assert.equal(stripCredits(src, track).length, src.length);
});
test("全是名单时不会删光", () => assert.equal(stripCredits(L("词：甲", "曲：乙"), track).length, 2));

import { parseYrc } from "../public/js/lyrics-parse.js";
test("网易云逐字格式 yrc", () => {
  const l = parseYrc('{"t":0,"c":[{"tx":"作词: "},{"tx":"某人"}]}\n[1000,900](1000,400,0)海(1400,500,0)风\n[3000,800](3000,300,0)Come (3300,500,0)away');
  assert.deepEqual(l.map(x => [x.start, x.end, x.text]), [[1000, 1900, "海风"], [3000, 3800, "Come away"]]);
  assert.deepEqual(l[0].words, [{ text: "海", start: 1000, end: 1400 }, { text: "风", start: 1400, end: 1900 }]);
});
test("yrc 坏数据不出错", () => assert.deepEqual(parseYrc("[abc]\n[1,2]\nnull"), []));
