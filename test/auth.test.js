import test from "node:test";
import assert from "node:assert/strict";
import { newPairId, pairUrl, parsePairHash, makePairState, parsePairState, checkCode } from "../public/js/pairing.js";
import { b64url, challengeOf, authorizeUrl } from "../public/js/auth.js";

const id = "abcdefghijklmnopqrst-_", ch = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", cid = "0123456789abcdef0123456789abcdef";
test("PKCE 符合 RFC 7636 示例", async () => assert.equal(await challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), ch));
test("配对号 128 位", () => { assert.match(newPairId(), /^[\w-]{22}$/); assert.notEqual(newPairId(), newPairId()); });
test("二维码链接往返", () => {
  const u = new URL(pairUrl("https://x.test/", id, ch)); assert.equal(u.search, "");
  assert.deepEqual(parsePairHash(u.hash), { id, challenge: ch });
});
test("state 往返", () => assert.deepEqual(parsePairState(makePairState({ id, challenge: ch }, cid)), { id, challenge: ch, clientId: cid }));
test("格式不对返回 null", () => {
  for (const h of ["", "#pair=", "#pair=a.b", `#pair=${id}.${ch}x`, `#pair=${id}.<b>`]) assert.equal(parsePairHash(h), null);
  for (const s of [null, "", "random", `p.${id}.${cid}`, `p.${id}.zz.${ch}`]) assert.equal(parsePairState(s), null);
});
test("核对码是 4 位数字且稳定", () => { assert.match(checkCode(id), /^\d{4}$/); assert.equal(checkCode(id), checkCode(id)); assert.notEqual(checkCode(id), checkCode("b" + id.slice(1))); });
test("授权地址", () => {
  const q = new URL(authorizeUrl({ clientId: cid, redirectUri: "https://x.test/", challenge: ch, state: "s" })).searchParams;
  assert.equal(q.get("code_challenge_method"), "S256"); assert.equal(q.get("redirect_uri"), "https://x.test/"); assert.equal(q.get("scope"), "user-read-currently-playing");
});
