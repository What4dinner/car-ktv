import test from "node:test";
import assert from "node:assert/strict";
import { Clock } from "../public/js/clock.js";

test("播放时前进，暂停时停住", () => {
  const c = new Clock(); c.sync(1000, true, { now: 0, force: true });
  assert.equal(c.position(500), 1500);
  c.sync(1500, false, { now: 500 }); assert.equal(c.position(9000), 1500);
});
test("补偿半个往返时间", () => {
  const c = new Clock(); c.sync(1000, true, { now: 0, rtt: 200, force: true }); assert.equal(c.position(0), 1100);
});
for (const err of [800, -800]) test(`误差 ${err}ms 平滑追上且不倒退`, () => {
  const c = new Clock(); c.sync(0, true, { now: 0, force: true });
  c.sync(10000 + err, true, { now: 10000 });
  assert.ok(Math.abs(c.position(10000) - 10000) < 1);
  let p = c.position(10000);
  for (let t = 10016; t < 13000; t += 16) { const n = c.position(t); assert.ok(n > p); p = n; }
  assert.ok(Math.abs(c.position(13000) - (13000 + err)) < 1);
});
test("超过 1 秒直接跳转", () => {
  const c = new Clock(); c.sync(0, true, { now: 0, force: true });
  c.sync(60000, true, { now: 3000 }); assert.equal(c.position(3000), 60000);
});
test("往返太慢时不微调，但仍能识别跳转", () => {
  const c = new Clock(); c.sync(0, true, { now: 0, force: true });
  c.sync(2500, true, { now: 3000, rtt: 2000 }); assert.equal(c.position(3000), 3000);
  c.sync(90000, true, { now: 3000, rtt: 2000 }); assert.equal(c.position(3000), 91000);
});
test("微调途中再次微调不跳变", () => {
  const c = new Clock(); c.sync(0, true, { now: 0, force: true });
  c.sync(3600, true, { now: 3000 }); const p = c.position(3500);
  c.sync(4100, true, { now: 3500 }); assert.ok(Math.abs(c.position(3500) - p) < 1);
});
