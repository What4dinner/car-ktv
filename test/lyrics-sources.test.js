import test from "node:test";
import assert from "node:assert/strict";
import { loadLyrics, cleanTitle } from "../public/js/lyrics-sources.js";

const track = { title: "海边公路 (Live)", artists: ["周某"], album: "路", ms: 60000 };
const lrc = "[00:05.00]海风从车窗吹进来\n[00:09.00]前面的路慢慢亮起来\n[00:13.00]再来一遍";
const lib = (o = {}) => ({ id: 1, trackName: "海边公路", artistName: "周某", duration: 60, syncedLyrics: lrc, ...o });
const plus = (texts = ["海风从车窗吹进来", "前面的路慢慢亮起来"], meta = { source: "X" }) => ({ type: "Word", metadata: meta,
  lyrics: texts.map((t, i) => ({ time: 5000 + i * 4000, duration: 3000, text: t, syllabus: [...t].map((c, k) => ({ time: 5000 + i * 4000 + k * 100, duration: 100, text: c })) })) });
const wait = ms => new Promise(r => setTimeout(r, ms));
function net({ get = null, search = [], kpoe = null, kpoeDelay = 0, netease = null }) {
  const urls = [];
  const f = async url => {
    urls.push(String(url));
    let j = String(url).includes("/api/netease") ? netease : String(url).includes("lrclib.net/api/get") ? get : String(url).includes("lrclib") ? search : kpoe;
    if (j === kpoe && kpoeDelay) await wait(kpoeDelay);
    if (j instanceof Error) throw j;
    return { ok: j !== null, status: j === null ? 404 : 200, json: async () => j };
  };
  f.urls = urls; return f;
}
async function run(cfg, t = track) {
  const seen = []; const fetch = net(cfg);
  await loadLyrics(t, { fetch, signal: new AbortController().signal, onUpdate: u => seen.push(u) });
  return { seen, last: seen.at(-1), fetch };
}
test("歌名后缀清理", () => { assert.equal(cleanTitle("晚风 - Remastered 2011"), "晚风"); assert.equal(cleanTitle("(序)"), "(序)"); });
test("LRCLIB 先到先给，逐字到了排最前", async () => {
  const { seen, last } = await run({ get: lib(), kpoe: plus(), kpoeDelay: 40 });
  assert.equal(seen[0].cands[0].level, "line"); assert.equal(seen[0].done, false);
  assert.equal(last.cands[0].level, "word"); assert.equal(last.cands[1].level, "line"); assert.equal(last.done, true);
});
test("歌名不符的逐字歌词丢弃", async () => {
  const { last } = await run({ get: lib(), kpoe: plus(undefined, { title: "完全无关", artist: "周某" }) });
  assert.deepEqual(last.cands.map(c => c.level), ["line"]);
});
test("末尾超出歌曲时长 5 秒以上则丢弃", async () => {
  const k = plus(); k.lyrics[1].time = 66000; k.lyrics[1].syllabus = undefined;
  const { last } = await run({ get: lib(), kpoe: k });
  assert.deepEqual(last.cands.map(c => c.level), ["line"]);
});
test("文本对不上时，逐字版本排在后面", async () => {
  const { last } = await run({ get: lib(), kpoe: plus(["今天天气真好呀", "我们去吃饭喝茶"]) });
  assert.deepEqual(last.cands.map(c => c.level), ["line", "word"]);
});
test("英文歌也能识别文本对不上", async () => {
  const t = { ...track, title: "Road" };
  const { last } = await run({ get: lib({ trackName: "Road", syncedLyrics: "[00:05.00]every mile has a melody\n[00:09.00]roll the windows down" }), kpoe: plus(["nothing here belongs together", "purple elephants dancing"]) }, t);
  assert.equal(last.cands[0].level, "line");
});
test("一边失败用另一边；失败标记只在两边都没有时重要", async () => {
  assert.equal((await run({ get: lib(), kpoe: new Error("x") })).last.cands[0].level, "line");
  assert.equal((await run({ get: new Error("x"), search: new Error("x"), kpoe: plus() })).last.cands[0].level, "word");
  const none = (await run({ get: new Error("x"), search: new Error("x"), kpoe: new Error("x") })).last;
  assert.deepEqual([none.cands.length, none.failed, none.done], [0, true, true]);
  assert.equal((await run({})).last.failed, false);
});
test("歌手名语言不同时，用 LRCLIB 的歌手名再查一次逐字", async () => {
  const { fetch } = await run({ search: [lib({ artistName: "某某" })] }, { ...track, artists: ["Zhou"] });
  assert.ok(fetch.urls.some(u => u.includes("lyricsplus") && u.includes(encodeURIComponent("某某"))));
});
test("歌手不同且时长不同的 LRCLIB 结果不采用", async () => {
  assert.equal((await run({ search: [lib({ artistName: "别人", duration: 200 })] })).last.cands.length, 0);
});
test("只有纯文本时标为 plain", async () => {
  assert.equal((await run({ search: [lib({ syncedLyrics: null, plainLyrics: "a\nb" })] })).last.cands[0].level, "plain");
});
test("切歌中止后不再回调", async () => {
  const ac = new AbortController(), seen = [];
  const p = loadLyrics(track, { fetch: net({ get: lib(), kpoe: plus(), kpoeDelay: 40 }), signal: ac.signal, onUpdate: u => seen.push(u) });
  await wait(10); const n = seen.length; ac.abort(); await p; assert.equal(seen.length, n);
});
test("没有标签的人名片头：对照 LRCLIB 去掉", async () => {
  const k = plus(["某录音师", "某公司", "海风从车窗吹进来", "前面的路慢慢亮起来"]);
  k.lyrics.forEach((l, i) => { l.time = [1000, 2000, 5000, 9000][i]; l.syllabus.forEach((s, n) => { s.time = l.time + n * 100; }); });
  const { last } = await run({ get: lib(), kpoe: k });
  assert.equal(last.cands[0].level, "word"); assert.equal(last.cands[0].lines[0].text, "海风从车窗吹进来");
});
test("同一首歌但时间差很多（另一个录音版本）时排在后面", async () => {
  const k = plus(); k.lyrics.forEach(l => { l.time += 9000; l.syllabus.forEach(s => { s.time += 9000; }); });
  const { last } = await run({ get: lib(), kpoe: k });
  assert.deepEqual(last.cands.map(c => c.level), ["line", "word"]);
});
test("中文歌名配英文歌手名：按歌名反查中文歌手，再查逐字", async () => {
  const urls = [], ok = j => ({ ok: j !== null, status: j === null ? 404 : 200, json: async () => j });
  const fetch = async u => { u = decodeURIComponent(String(u)); urls.push(u);
    if (u.includes("lyricsplus")) return ok(u.includes("artist=周某") ? plus() : null);
    if (u.includes("/get")) return ok(lib({ artistName: "Zhou" }));
    return ok(u.includes("artist_name") ? [] : [lib({ id: 2, artistName: "周某" })]); };
  let last; await loadLyrics({ ...track, artists: ["Zhou"] }, { fetch, signal: new AbortController().signal, onUpdate: u => { last = u; } });
  assert.equal(last.cands[0].level, "word");
});
test("内容相同的版本只保留一个", async () => {
  const { last } = await run({ get: lib(), search: [lib({ id: 2 }), lib({ id: 3, syncedLyrics: lrc + "\n[00:20.00]多一句" })] });
  assert.equal(last.cands.length, 2);
});

const yrc = texts => texts.map((t, i) => `[${5000 + i * 4000},3000]` + [...t].map((c, k) => `(${5000 + i * 4000 + k * 100},100,0)${c}`).join("")).join("\n");
const ne = (o = {}) => ({ id: 7, name: "海边公路", artist: "周某", ms: 60000, yrc: yrc(["海风从车窗吹进来", "前面的路慢慢亮起来"]), lrc: "", ...o });
test("网易云逐字歌词", async () => {
  const { last, fetch } = await run({ get: lib(), netease: ne() });
  assert.equal(last.cands[0].source, "网易云音乐 NetEase"); assert.equal(last.cands[0].level, "word");
  const u = new URL(fetch.urls.find(x => x.includes("/api/netease")), "http://x");
  assert.equal(u.searchParams.get("title"), "海边公路"); assert.equal(u.searchParams.get("artist"), "周某"); assert.equal(u.searchParams.get("ms"), "60000");
});
test("LyricsPlus 和网易云都有逐字时，LyricsPlus 在前", async () => {
  const shifted = ne({ yrc: yrc(["海风从车窗吹进来", "前面的路慢慢亮起来"]).replace(/(\d+),/g, (m, n) => (+n + 50) + ",") });
  const { last } = await run({ get: lib(), kpoe: plus(), netease: shifted });
  assert.deepEqual(last.cands.slice(0, 2).map(c => c.source), ["LyricsPlus / X", "网易云音乐 NetEase"]);
});
test("网易云只有逐行时也能用", async () => {
  const { last } = await run({ netease: ne({ yrc: "", lrc: lrc }) });
  assert.equal(last.cands[0].level, "line"); assert.equal(last.cands[0].source, "网易云音乐 NetEase");
});
test("网易云文本对不上 LRCLIB 时排在后面", async () => {
  const { last } = await run({ get: lib(), netease: ne({ yrc: yrc(["今天天气真好呀", "我们去吃饭喝茶"]) }) });
  assert.deepEqual(last.cands.map(c => c.level), ["line", "word"]);
});
test("英文歌手名查不到时，用中文歌手名再查网易云", async () => {
  const urls = [], ok = j => ({ ok: j !== null, status: j === null ? 404 : 200, json: async () => j });
  const fetch = async u => { u = decodeURIComponent(String(u)); urls.push(u);
    if (u.includes("/api/netease")) return ok(u.includes("artist=周某") ? ne() : null);
    if (u.includes("lyricsplus")) return ok(null);
    if (u.includes("/get")) return ok(null);
    return ok(u.includes("artist_name") ? [] : [lib({ id: 2, artistName: "周某" })]); };
  let last; await loadLyrics({ ...track, artists: ["Zhou"] }, { fetch, signal: new AbortController().signal, onUpdate: u => { last = u; } });
  assert.equal(last.cands[0].source, "网易云音乐 NetEase");
});
