// 静态网页之外，只做一件事：把手机拿到的一次性登录码转给车机。
// 登录码没有车机里的 PKCE verifier 就换不到凭证。这里不记录任何内容。

const TTL_MS = 10 * 60 * 1000, MAX_BODY = 4096;
const reply = (status, body) => new Response(body ? JSON.stringify(body) : null, {
  status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});

function valid(b) {
  return !!b && typeof b.code === "string" && /^[\w.~-]{10,2048}$/.test(b.code)
    && typeof b.clientId === "string" && /^[0-9a-f]{32}$/i.test(b.clientId);
}

export class PairRoom {
  constructor(state) { this.storage = state.storage; }

  async fetch(request) {
    if (request.method === "GET") {
      const data = await this.storage.get("data");
      if (!data) return reply(200, { pending: true });
      await this.storage.delete("data");
      return reply(200, data);
    }
    const data = await request.json();
    if (await this.storage.get("used")) return reply(409, { error: "used" });
    await this.storage.put("used", true);
    await this.storage.put("data", data);
    await this.storage.setAlarm(Date.now() + TTL_MS);
    return reply(204);
  }

  async alarm() { await this.storage.deleteAll(); }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const m = pathname.match(/^\/api\/pair\/([^/]*)$/);
    if (!m) return reply(404, { error: "not found" });
    if (!/^[\w-]{22}$/.test(m[1])) return reply(400, { error: "bad id" });
    if (request.method !== "GET" && request.method !== "POST") return reply(405, { error: "method" });

    const room = env.PAIR.get(env.PAIR.idFromName(m[1]));
    if (request.method === "GET") return room.fetch(new Request(request.url));
    if (+request.headers.get("content-length") > MAX_BODY) return reply(413, { error: "too large" });
    const text = await request.text();
    if (text.length > MAX_BODY) return reply(413, { error: "too large" });
    let body;
    try { body = JSON.parse(text); } catch { return reply(400, { error: "bad json" }); }
    if (!valid(body)) return reply(400, { error: "bad fields" });
    return room.fetch(new Request(request.url, { method: "POST", body: JSON.stringify({ code: body.code, clientId: body.clientId }) }));
  }
};
