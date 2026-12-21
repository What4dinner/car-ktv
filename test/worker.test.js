import test from "node:test";
import assert from "node:assert/strict";
import worker, { PairRoom } from "../src/worker.js";

const ID = "A".repeat(22), good = { code: "c".repeat(300), clientId: "0123456789abcdef0123456789abcdef" };
function setup() {
  const rooms = new Map();
  const make = () => { const m = new Map(); const storage = { alarm: null, get: async k => m.get(k), put: async (k, v) => { m.set(k, v); }, delete: async k => m.delete(k), deleteAll: async () => m.clear(), setAlarm: async t => { storage.alarm = t; } }; return { room: new PairRoom({ storage }), storage, m }; };
  const env = { PAIR: { idFromName: n => n, get: n => { if (!rooms.has(n)) rooms.set(n, make()); return { fetch: r => rooms.get(n).room.fetch(r) }; } }, ASSETS: { fetch: async () => new Response("asset") } };
  const call = (method, id = ID, body) => worker.fetch(new Request("https://x.test/api/pair/" + id, { method, body: body && (typeof body === "string" ? body : JSON.stringify(body)) }), env);
  return { call, rooms, env };
}
test("写一次、读一次", async () => {
  const { call } = setup();
  assert.deepEqual(await (await call("GET")).json(), { pending: true });
  assert.equal((await call("POST", ID, good)).status, 204);
  const r = await call("GET");
  assert.equal(r.headers.get("cache-control"), "no-store"); assert.deepEqual(await r.json(), good);
  assert.deepEqual(await (await call("GET")).json(), { pending: true });
  assert.equal((await call("POST", ID, good)).status, 409);
});
test("重复提交不能覆盖", async () => {
  const { call } = setup(); await call("POST", ID, good);
  assert.equal((await call("POST", ID, { ...good, code: "d".repeat(40) })).status, 409);
  assert.equal((await (await call("GET")).json()).code, good.code);
});
test("不同配对号互不影响", async () => {
  const { call } = setup(); await call("POST", ID, good);
  assert.deepEqual(await (await call("GET", "B".repeat(22))).json(), { pending: true });
});
test("拒绝非法输入，且不占用配对号", async () => {
  const { call } = setup();
  assert.equal((await call("GET", "short")).status, 400);
  for (const b of ["{", {}, { ...good, clientId: "x" }, { ...good, code: "a b" }, { ...good, code: 5 }, "null"]) assert.equal((await call("POST", ID, b)).status, 400);
  assert.equal((await call("POST", ID, "x".repeat(5000))).status, 413);
  assert.equal((await call("PUT", ID, good)).status, 405);
  assert.equal((await call("POST", ID, good)).status, 204);
});
test("10 分钟后清除", async () => {
  const { call, rooms } = setup(); await call("POST", ID, good);
  const { room, storage, m } = rooms.get(ID);
  assert.ok(Math.abs(storage.alarm - Date.now() - 600000) < 2000);
  await room.alarm(); assert.equal(m.size, 0);
});
test("其他路径交给静态文件，未知接口 404", async () => {
  const { env } = setup();
  assert.equal(await (await worker.fetch(new Request("https://x.test/"), env)).text(), "asset");
  assert.equal((await worker.fetch(new Request("https://x.test/api/nope"), env)).status, 404);
});

const song = (id, name, ar, dt) => ({ id, name, ar: ar.map(n => ({ name: n })), dt });
function neteaseEnv(songs, lyric = { lrc: { lyric: "[00:01.00]海风" }, yrc: { lyric: "[1000,500](1000,500,0)海风" } }) {
  const seen = [];
  const fetch = async url => {
    url = String(url); seen.push(url);
    if (url.includes("cloudsearch")) return new Response(JSON.stringify({ code: 200, result: { songs } }));
    if (url.includes("song/lyric")) return new Response(JSON.stringify({ code: 200, ...lyric }));
    return new Response("", { status: 500 });
  };
  return { seen, fetch };
}
const ask = (q, fetch) => worker.fetch(new Request("https://x.test/api/netease?" + new URLSearchParams(q)), { ...setupEnv(), FETCH: fetch });
const setupEnv = () => ({ PAIR: null, ASSETS: { fetch: async () => new Response("asset") } });
test("网易云：挑歌名、歌手、时长都对得上的那首", async () => {
  const { fetch, seen } = neteaseEnv([song(1, "海边公路 (翻唱)", ["路人"], 60000), song(2, "海边公路", ["周某", "别人"], 61500), song(3, "海边公路", ["周某"], 90000)]);
  const r = await ask({ title: "海边公路", artist: "周某", ms: 60000 }, fetch);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { id: 2, name: "海边公路", artist: "周某、别人", ms: 61500, lrc: "[00:01.00]海风", yrc: "[1000,500](1000,500,0)海风" });
  assert.ok(seen[1].includes("id=2"));
  assert.equal(r.headers.get("cache-control"), "public, max-age=86400");
});
test("网易云：只有翻唱或时长不符时返回 404", async () => {
  const { fetch, seen } = neteaseEnv([song(1, "海边公路", ["路人"], 60000), song(3, "海边公路", ["周某"], 90000)]);
  assert.equal((await ask({ title: "海边公路", artist: "周某", ms: 60000 }, fetch)).status, 404);
  assert.equal(seen.length, 1);
});
test("网易云：参数不对返回 400，上游出错返回 502", async () => {
  const { fetch } = neteaseEnv([]);
  assert.equal((await ask({ title: "", artist: "a", ms: 1 }, fetch)).status, 400);
  assert.equal((await ask({ title: "x".repeat(300), artist: "a", ms: 1 }, fetch)).status, 400);
  assert.equal((await ask({ title: "a", artist: "b", ms: "x" }, fetch)).status, 400);
  assert.equal((await ask({ title: "a", artist: "b", ms: 1000 }, async () => { throw new Error("down"); })).status, 502);
});
