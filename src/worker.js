// 静态网页之外，只做一件事：把手机拿到的一次性登录码转给车机。
// 登录码没有车机里的 PKCE verifier 就换不到凭证。这里不记录任何内容。

import { sameName } from "../public/js/lyrics-parse.js";

const TTL_MS = 10 * 60 * 1000, MAX_BODY = 4096, MAX_DIFF_MS = 3000;
const NETEASE_HEADERS = { "user-agent": "Mozilla/5.0", referer: "https://music.163.com/" };
const reply = (status, body, cache = "no-store") => new Response(body ? JSON.stringify(body) : null, {
  status, headers: { "content-type": "application/json", "cache-control": cache, "x-content-type-options": "nosniff" }
});

// 网易云的接口不允许浏览器跨站访问，所以由这里代查。只返回歌名、歌手、时长都对得上的那首，避免拿到翻唱。
async function netease(url, fetch) {
  const title = url.searchParams.get("title") || "", artist = url.searchParams.get("artist") || "", ms = +url.searchParams.get("ms");
  if (!title || title.length > 200 || !artist || artist.length > 200 || !Number.isInteger(ms) || ms <= 0 || ms > 3600000) return reply(400, { error: "bad query" });
  const get = async (path, params) => {
    const r = await fetch("https://music.163.com/api/" + path + "?" + new URLSearchParams(params), { headers: NETEASE_HEADERS });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  };
  try {
    const found = await get("cloudsearch/pc", { s: title + " " + artist, type: 1, limit: 20 });
    const songs = (found && found.result && found.result.songs) || [];
    const best = songs
      .filter(s => s && sameName(s.name, title) && (s.ar || []).some(a => sameName(a.name, artist)) && Math.abs(s.dt - ms) <= MAX_DIFF_MS)
      .sort((a, b) => Math.abs(a.dt - ms) - Math.abs(b.dt - ms))[0];
    if (!best) return reply(404, { error: "not found" });
    const lyric = await get("song/lyric", { id: best.id, lv: 1, yv: 1, tv: -1 });
    const lrc = (lyric.lrc && lyric.lrc.lyric) || "", yrc = (lyric.yrc && lyric.yrc.lyric) || "";
    if (!lrc && !yrc) return reply(404, { error: "no lyrics" });
    return reply(200, { id: best.id, name: best.name, artist: best.ar.map(a => a.name).join("、"), ms: best.dt, lrc, yrc }, "public, max-age=86400");
  } catch { return reply(502, { error: "upstream" }); }
}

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
    const url = new URL(request.url), { pathname } = url;
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (pathname === "/api/netease") return request.method === "GET" ? netease(url, env.FETCH || fetch) : reply(405, { error: "method" });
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
