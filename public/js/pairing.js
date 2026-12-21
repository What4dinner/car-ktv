// 车机出二维码，手机登录后把一次性登录码经 /api/pair 交回车机
import { random, isClientId } from "./auth.js";

const ID = /^[\w-]{22}$/, CHALLENGE = /^[\w-]{43}$/;
export const PAIR_TTL_MS = 10 * 60 * 1000;
export const newPairId = () => random(16);
export const pairUrl = (base, id, challenge) => `${base}#pair=${id}.${challenge}`;

export function parsePairHash(hash) {
  const [id, challenge, more] = (hash || "").replace(/^#pair=/, "").split(".");
  return more === undefined && ID.test(id) && CHALLENGE.test(challenge || "") ? { id, challenge } : null;
}
export const makePairState = ({ id, challenge }, clientId) => ["p", id, clientId, challenge].join(".");
export function parsePairState(state) {
  const [p, id, clientId, challenge] = (state || "").split(".");
  return p === "p" && ID.test(id || "") && isClientId(clientId) && CHALLENGE.test(challenge || "") ? { id, challenge, clientId } : null;
}
// 两块屏幕显示同样的 4 位数，防止扫到别人的二维码
export const checkCode = id => String([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 10000).padStart(4, "0");

// 失败时抛出的 message 是 i18n 的键名
export async function sendCode(id, code, clientId) {
  const r = await fetch("/api/pair/" + id, { method: "POST", body: JSON.stringify({ code, clientId }) });
  if (r.status === 409) throw new Error("pairUsed");
  if (!r.ok) throw new Error("pairFailed");
}
// 返回 { code, clientId }；过期返回 null
export async function waitForCode(id, signal) {
  const until = Date.now() + PAIR_TTL_MS;
  while (!signal.aborted && Date.now() < until) {
    try {
      const r = await fetch("/api/pair/" + id, { cache: "no-store", signal });
      const j = r.ok ? await r.json() : null;
      if (j && j.code) return j;
    } catch { /* 网络抖动，继续等 */ }
    await new Promise(done => setTimeout(done, 2000));
  }
  return null;
}
