import test from "node:test";
import assert from "node:assert/strict";
import { createHandler, startServer } from "../server/node-server.js";

const ID = "A".repeat(22), good = { code: "c".repeat(300), clientId: "0123456789abcdef0123456789abcdef" };
const at = path => "http://x.test" + path;

test("首页、脚本和安全响应头", async () => {
  const { handle } = createHandler();
  const r = await handle(new Request(at("/")));
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/html/);
  assert.match(r.headers.get("content-security-policy"), /script-src 'self'/);
  assert.equal(r.headers.get("referrer-policy"), "no-referrer");
  assert.match(await r.text(), /<main id="home"/);
  assert.match((await handle(new Request(at("/js/main.js")))).headers.get("content-type"), /javascript/);
});
test("不能读出 public 以外的文件", async () => {
  const { handle } = createHandler();
  for (const p of ["/../package.json", "/%2e%2e/package.json", "/..%5cpackage.json", "/_headers", "/nope.js"]) assert.equal((await handle(new Request(at(p)))).status, 404, p);
});
test("配对接口和 Cloudflare 版行为一致", async () => {
  const { handle } = createHandler();
  const pair = (method, body) => handle(new Request(at("/api/pair/" + ID), { method, body: body && JSON.stringify(body) }));
  assert.deepEqual(await (await pair("GET")).json(), { pending: true });
  assert.equal((await pair("POST", good)).status, 204);
  assert.equal((await pair("POST", good)).status, 409);
  assert.deepEqual(await (await pair("GET")).json(), good);
  assert.deepEqual(await (await pair("GET")).json(), { pending: true });
});
test("只查询不提交的配对号不占内存，过期后全部清除", async () => {
  const { handle, rooms, expire } = createHandler();
  await handle(new Request(at("/api/pair/" + "B".repeat(22))));
  assert.equal(rooms.size, 0);
  await handle(new Request(at("/api/pair/" + ID), { method: "POST", body: JSON.stringify(good) }));
  assert.equal(rooms.size, 1);
  await expire();
  assert.equal(rooms.size, 0);
});
test("通过真实 HTTP 访问", async () => {
  const server = await startServer({ port: 0, host: "127.0.0.1" });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(base + "/")).status, 200);
    const r = await fetch(base + "/api/pair/" + ID, { method: "POST", body: JSON.stringify(good) });
    assert.equal(r.status, 204);
    assert.equal((await (await fetch(base + "/api/pair/" + ID)).json()).code, good.code);
  } finally { server.close(); }
});
