// 不用 Cloudflare 时的服务器：托管 public/ 并提供同样的 /api/pair 接口。
// 配对数据只存在内存里，重启后丢失（最多影响正在扫码的那一次）。
// 用法：node server/node-server.js   环境变量 PORT（默认 8787）、HOST（默认 127.0.0.1）
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, normalize, extname, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import worker, { PairRoom } from "../src/worker.js";

const PUBLIC = fileURLToPath(new URL("../public/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const MAX_BODY = 8192;

// 读取 Cloudflare 的 _headers 文件（只用到 "/*" 这一段），让两种部署的安全响应头一致
async function loadHeaders(dir) {
  const out = {};
  try {
    let on = false;
    for (const line of (await readFile(join(dir, "_headers"), "utf8")).split(/\r?\n/)) {
      if (/^\S/.test(line)) on = line.trim() === "/*";
      else if (on && line.includes(":")) { const i = line.indexOf(":"); out[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
    }
  } catch { /* 没有 _headers 就不加 */ }
  return out;
}

function staticAssets(dir, headersPromise) {
  return {
    async fetch(request) {
      let path;
      try { path = decodeURIComponent(new URL(request.url).pathname); } catch { return new Response("Bad request", { status: 400 }); }
      if (path.endsWith("/")) path += "index.html";
      const file = normalize(join(dir, path));
      if (!file.startsWith(dir) || path.includes("\\") || /(^|[/\\])_headers$/.test(path)) return new Response("Not found", { status: 404 });
      try {
        const body = await readFile(file);
        return new Response(body, { headers: { ...await headersPromise, "content-type": TYPES[extname(file)] || "application/octet-stream" } });
      } catch { return new Response("Not found", { status: 404 }); }
    }
  };
}

// 内存版的 Durable Object：每个配对号一个 PairRoom，没有数据时不保留
function memoryRooms() {
  const rooms = new Map();
  const make = name => {
    const data = new Map(), entry = { timer: null };
    const storage = {
      get: async k => data.get(k), put: async (k, v) => { data.set(k, v); },
      delete: async k => { data.delete(k); }, deleteAll: async () => { data.clear(); },
      setAlarm: async when => {
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => entry.fire(), Math.max(0, when - Date.now()));
        entry.timer.unref?.();
      }
    };
    entry.room = new PairRoom({ storage });
    entry.fire = async () => { clearTimeout(entry.timer); await entry.room.alarm(); rooms.delete(name); };
    entry.empty = () => data.size === 0;
    return entry;
  };
  const namespace = {
    idFromName: name => name,
    get: name => ({
      async fetch(request) {
        const entry = rooms.get(name) || make(name);
        const response = await entry.room.fetch(request);
        if (entry.empty()) rooms.delete(name); else rooms.set(name, entry);
        return response;
      }
    })
  };
  return { rooms, namespace, expire: () => Promise.all([...rooms.values()].map(e => e.fire())) };
}

export function createHandler({ publicDir = PUBLIC } = {}) {
  const dir = normalize(publicDir.endsWith(sep) ? publicDir : publicDir + sep);
  const { rooms, namespace, expire } = memoryRooms();
  const env = { PAIR: namespace, ASSETS: staticAssets(dir, loadHeaders(dir)) };
  return { rooms, expire, handle: request => worker.fetch(request, env) };
}

export function startServer({ port = 8787, host = "127.0.0.1", publicDir } = {}) {
  const { handle } = createHandler({ publicDir });
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY) { res.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const hasBody = !["GET", "HEAD"].includes(req.method);
      const response = await handle(new Request(`http://${req.headers.host || "localhost"}${req.url}`, {
        method: req.method, headers: req.headers, body: hasBody ? Buffer.concat(chunks) : undefined
      }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(req.method === "HEAD" ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  return new Promise(done => server.listen(port, host, () => done(server)));
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const port = +process.env.PORT || 8787, host = process.env.HOST || "127.0.0.1";
  startServer({ port, host }).then(() => console.log(`Car KTV: http://${host}:${port}/`));
}
