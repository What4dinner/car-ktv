import { store } from "./store.js";
import { AuthError, accessToken, authorizeUrl, challengeOf, dropAccess, isClientId, random, redeem, redirectUri, signedIn, signOut } from "./auth.js";
import { checkCode, makePairState, newPairId, pairUrl, parsePairHash, parsePairState, sendCode, waitForCode } from "./pairing.js";
import { DEMO_MS, demoLines, demoTrack } from "./demo.js";
import { DEFAULT_PALETTE, extractPalette } from "./palette.js";
import { THEMES, themeVars } from "./themes.js";
import { loadLyrics } from "./lyrics-sources.js";
import { LyricView } from "./lyric-view.js";
import { Clock } from "./clock.js";
import qrcode from "../vendor/qrcode.js";

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(done => setTimeout(done, ms));
const POLL_MS = 3000;
let pairing = new AbortController();

function show(page) {
  for (const id of ["home", "connect", "sent", "player"]) $(id).hidden = id !== page;
  if (page !== "home") pairing.abort();
}
function error(id, text) { $(id).hidden = !text; $(id).textContent = text || ""; }

/* ---------- 主题 ---------- */
let palette = DEFAULT_PALETTE, theme = THEMES.some(t => t.id === store.get("theme")) ? store.get("theme") : "flow";
function paint(id = theme) {
  const root = document.documentElement;
  root.dataset.theme = id;
  for (const [k, v] of Object.entries(themeVars(id, palette))) root.style.setProperty(k, v);
  for (const b of $("themes").children) b.setAttribute("aria-pressed", b.dataset.id === theme);
}
for (const t of THEMES) {
  const b = document.createElement("button");
  b.textContent = t.name; b.dataset.id = t.id;
  b.onclick = () => { theme = t.id; store.set("theme", theme); paint(); view.relayout(); };
  $("themes").append(b);
}
function loadCover(images) {
  const url = images && images.length ? (images[1] || images[0]).url : "", art = $("art");
  if (!url) { art.removeAttribute("src"); palette = DEFAULT_PALETTE; return paint(); }
  art.src = url;
  const img = new Image(), t = track;
  const done = p => { if (track === t) { palette = p; paint(); } };
  img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      const c = document.createElement("canvas"); c.width = c.height = 48;
      const g = c.getContext("2d"); g.drawImage(img, 0, 0, 48, 48);
      done(extractPalette(g.getImageData(0, 0, 48, 48).data));
    } catch { done(DEFAULT_PALETTE); }
  };
  img.onerror = () => done(DEFAULT_PALETTE);
  img.src = url;
}

/* ---------- 歌词 ---------- */
const view = new LyricView($("stage"));
const sample = new LyricView($("home-stage"), { size: () => Math.min($("home-stage").clientWidth * .078, 58) });
const clock = new Clock(), cache = new Map();
let track = null, search = new AbortController(), cands = [], current = null, waiting = null, picked = false, lastPos = 0;
let offset = +store.get("offset") || 0;
view.scale = Math.min(1.8, Math.max(.6, +store.get("scale") || 1));

const notice = text => { $("notice").textContent = text || ""; };
function use(c) {
  current = c; waiting = null;
  if (c) view.setLines(c.lines, { plain: c.level === "plain", durationMs: track.ms }); else view.setLines([]);
  notice(""); credit();
}
function credit() {
  const how = { word: "逐字", line: "逐行，每个字的快慢是估算的", plain: "没有时间信息，按进度大致滚动" };
  $("credit").textContent = current ? `${current.source} · ${how[current.level]} · ${current.artist} – ${current.title}` : "";
  $("artist").textContent = track ? track.artists.join("、") + (current && current.level === "plain" ? " · 歌词没有时间信息" : "") : "";
  $("alt").disabled = cands.length < 2;
}
function gotLyrics({ cands: list, failed, done }, t) {
  if (track !== t) return;
  cands = list;
  if (done && (list.length || !failed)) { cache.set(t.key, list); if (cache.size > 60) cache.delete(cache.keys().next().value); }
  if (!list.length) {
    if (!done) return;
    notice(failed ? "歌词服务暂时连不上，10 秒后重试" : "没找到这首歌的歌词");
    if (failed) sleep(10000).then(() => { if (track === t && !current) findLyrics(t); });
    return;
  }
  // 更好的版本等到两句之间再换，不打断正在唱的一句
  const best = list[0];
  if (!current) use(best);
  else if (!picked) waiting = best.id === current.id && best.lines.length === current.lines.length ? null : best;
  credit();
}
function findLyrics(t) {
  search.abort(); search = new AbortController();
  if (cache.has(t.key)) return gotLyrics({ cands: cache.get(t.key), failed: false, done: true }, t);
  notice("正在找歌词…");
  loadLyrics(t, { fetch: (...a) => fetch(...a), signal: search.signal, onUpdate: u => gotLyrics(u, t) })
    .catch(() => gotLyrics({ cands: [], failed: true, done: true }, t));
}
function setTrack(t, images) {
  track = t; cands = []; picked = false; use(null);
  $("title").textContent = $("intro-title").textContent = t.title;
  $("intro-artist").textContent = t.artists.join("、");
  loadCover(images);
}
function clearTrack() {
  search.abort(); track = null; cands = []; use(null);
  clock.sync(0, false, { now: 0, force: true });
  $("title").textContent = "";
}
function idle(text) {
  if (track) { clearTrack(); loadCover(null); }
  notice(text);
}

/* ---------- Spotify 播放状态 ---------- */
let session = 0;
async function poll(alive) {
  const token = await accessToken(), t0 = performance.now();
  const r = await fetch("https://api.spotify.com/v1/me/player/currently-playing?additional_types=track", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
  if (r.status === 401) { dropAccess(); return 1000; }
  if (r.status === 403) throw new AuthError("这个账号没有权限。请在应用的 User Management 里加上它，并确认建应用的账号有 Premium。");
  if (r.status === 429) return (+r.headers.get("Retry-After") || 10) * 1000;
  if (r.status !== 204 && !r.ok) throw new Error("HTTP " + r.status);
  const now = performance.now(), j = r.status === 204 ? null : await r.json();
  if (!alive()) return 0;
  if (!j || !j.item) { idle("在 Spotify 放一首歌，歌词会自动出现"); return POLL_MS; }
  if (j.item.type !== "track") { idle("现在播放的不是歌曲"); return POLL_MS; }
  const it = j.item, key = it.id || it.uri, fresh = !track || track.key !== key;
  if (fresh) {
    setTrack({ key, title: it.name, artists: it.artists.map(a => a.name), album: it.album ? it.album.name : "", ms: it.duration_ms }, it.album && it.album.images);
    findLyrics(track);
  }
  clock.sync(j.progress_ms || 0, j.is_playing, { rtt: now - t0, now, force: fresh });
  const left = track.ms - clock.position(performance.now());
  return j.is_playing && left > 0 && left < POLL_MS ? left + 400 : POLL_MS;
}
async function run() {
  const me = ++session, alive = () => me === session;
  let fails = 0;
  while (alive()) {
    let wait;
    try { wait = await poll(alive); fails = 0; }
    catch (e) {
      if (!alive()) return;
      if (e instanceof AuthError) { signOut(); return void home("需要重新连接 Spotify：" + e.message); }
      wait = Math.min(POLL_MS * ++fails, 15000);
      if (!track) notice("网络不稳定，正在重试…");
    }
    await sleep(wait);
  }
}
function stop() { session++; clearTrack(); }

/* ---------- 每帧 ---------- */
function frame(now) {
  requestAnimationFrame(frame);
  if (!$("home").hidden) return void sample.render(now % DEMO_MS);
  if ($("player").hidden) return;
  let intro = false;
  if (track) {
    let pos = Math.min(clock.position(now), track.ms);
    if (track.key === "demo") pos = clock.position(now) % DEMO_MS;
    const s = view.render(pos + offset);
    intro = s.intro;
    if (waiting && (s.between || Math.abs(pos - lastPos) > 1500)) use(waiting);
    lastPos = pos;
  }
  $("player").classList.toggle("intro", intro);
}

/* ---------- 控制条 ---------- */
let barTimer;
function bar(open) {
  clearTimeout(barTimer);
  $("bar").classList.toggle("off", !open);
  if (open) barTimer = setTimeout(() => bar(false), 5000);
  else { $("quit").textContent = "退出"; delete $("quit").dataset.armed; }
}
$("player").addEventListener("click", e => {
  if (e.target.closest("#bar")) return bar(true);
  if (view.moved <= 10) bar($("bar").classList.contains("off"));
});
addEventListener("keydown", () => { if (!$("player").hidden) bar(true); });
const showOffset = () => { $("off").textContent = (offset > 0 ? "+" : "") + (offset / 1000).toFixed(1) + "s"; };
const nudge = d => { offset = Math.max(-10000, Math.min(10000, offset + d)); store.set("offset", offset); showOffset(); };
const resize = d => { view.scale = Math.max(.6, Math.min(1.8, +(view.scale + d).toFixed(1))); store.set("scale", view.scale); view.relayout(); };
$("small").onclick = () => resize(-.1);
$("big").onclick = () => resize(.1);
$("later").onclick = () => nudge(-100);
$("sooner").onclick = () => nudge(100);
$("alt").onclick = () => {
  const i = cands.findIndex(c => current && c.id === current.id);
  picked = true; use(cands[(i + 1) % cands.length]);
};
$("quit").onclick = () => {
  if (track && track.key === "demo") return void home();
  if (!$("quit").dataset.armed) { $("quit").dataset.armed = "1"; $("quit").textContent = "再点一次退出登录"; return; }
  signOut(); home();
};

/* ---------- 车机首页 ---------- */
function drawQr(text) {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), ns = "http://www.w3.org/2000/svg";
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", `0 0 ${n} ${n}`); svg.setAttribute("shape-rendering", "crispEdges");
  path.setAttribute("d", d); svg.append(path);
  $("qr").replaceChildren(svg);
}
async function home(err) {
  stop(); palette = DEFAULT_PALETTE; show("home"); paint("flow"); error("home-err", err);
  sample.setLines(demoLines);
  pairing.abort();
  const mine = pairing = new AbortController(), gone = () => mine.signal.aborted;
  $("qr").replaceChildren(); $("qr-note").textContent = "";
  if (!window.crypto || !crypto.subtle) { $("qr-note").textContent = "请用 https 网址打开，才能连接 Spotify。"; return; }
  const id = newPairId(), verifier = random(48), challenge = await challengeOf(verifier);
  if (gone()) return;
  drawQr(pairUrl(redirectUri(), id, challenge));
  const code = document.createElement("b"); code.textContent = checkCode(id);
  $("qr-note").replaceChildren("核对码 ", code, "，手机上会显示同样的数字");
  const got = await waitForCode(id, mine.signal);
  if (gone()) return;
  if (!got) { $("qr").textContent = "二维码过期了，点这里刷新"; $("qr-note").textContent = ""; return; }
  $("qr-note").textContent = "收到，正在登录…";
  try { await redeem(got.code, got.clientId, verifier); }
  catch (e) { if (!gone()) home("登录没有成功：" + e.message); return; }
  if (!gone()) start();
}
function player() { show("player"); showOffset(); paint(); view.relayout(); bar(true); }
function start() { stop(); player(); idle("正在连接 Spotify…"); run(); }
$("qr").onclick = () => home();
$("manual").onclick = () => connect(null);
$("demo").onclick = () => {
  stop(); setTrack(demoTrack);
  clock.sync(0, true, { now: performance.now(), force: true });
  cands = [{ id: "demo", source: "演示", title: demoTrack.title, artist: demoTrack.artists[0], level: "word", lines: demoLines }];
  player(); use(cands[0]);
};

/* ---------- 连接教程（手机扫码后，或车机手动输入） ---------- */
let pair = null;
function connect(p, err) {
  pair = p; stop(); show("connect"); error("connect-err", err);
  $("connect-title").textContent = p ? "把车机连上 Spotify" : "连接 Spotify";
  $("check").hidden = !p; if (p) $("check-code").textContent = checkCode(p.id);
  $("ruri").textContent = redirectUri(); $("back").hidden = !!p;
  const known = isClientId(store.get("cid"));
  $("cid").value = store.get("cid") || ""; checkCid();
  $("quick").hidden = !known; $("steps").hidden = known;
  $("connect").scrollTop = 0;
}
function checkCid() {
  const v = $("cid").value.trim(), ok = isClientId(v);
  $("login").disabled = !ok;
  $("cid-note").textContent = !v ? "" : ok ? "格式正确" : `应该是 32 位，只含数字和字母 a 到 f。现在是 ${v.length} 位。`;
}
async function login() {
  const clientId = $("cid").value.trim();
  if (!window.crypto || !crypto.subtle) return error("connect-err", "登录需要 https 网址。");
  store.set("cid", clientId);
  let challenge, state;
  if (pair) { challenge = pair.challenge; state = makePairState(pair, clientId); }
  else {
    const verifier = random(48);
    state = random(24); challenge = await challengeOf(verifier);
    store.set("verifier", verifier); store.set("state", state);
  }
  location.assign(authorizeUrl({ clientId, redirectUri: redirectUri(), challenge, state }));
}
async function copy(text, button) {
  try { await navigator.clipboard.writeText(text); button.textContent = "已复制"; }
  catch { button.textContent = "请长按复制"; }
  setTimeout(() => { button.textContent = "复制"; }, 1600);
}
$("cid").oninput = checkCid;
$("login").onclick = $("quick-login").onclick = login;
$("show-steps").onclick = () => { $("quick").hidden = true; $("steps").hidden = false; };
for (const b of document.querySelectorAll("[data-copy]")) b.onclick = () => copy(b.dataset.copy, b);
$("copy-ruri").onclick = () => copy(redirectUri(), $("copy-ruri"));
$("back").onclick = () => home();
addEventListener("hashchange", () => { const p = parsePairHash(location.hash); if (p) connect(p); });

async function finishPhone(p, code) {
  show("sent");
  try {
    await sendCode(p.id, code, p.clientId);
    $("sent-title").textContent = "好了，看车机屏幕";
    $("sent-text").textContent = "放一首歌就能开始唱。这个页面可以关掉了。";
  } catch (e) { $("sent-title").textContent = "没有连上"; $("sent-text").textContent = e.message; }
}

(async function boot() {
  // Spotify 不接受 localhost 作为回调地址，本地开发用 127.0.0.1
  if (location.hostname === "localhost") return location.replace(location.href.replace("//localhost", "//127.0.0.1"));
  requestAnimationFrame(frame);
  const q = new URLSearchParams(location.search), p = parsePairHash(location.hash);
  if (q.has("code") || q.has("error")) {
    history.replaceState(null, "", redirectUri());
    const back = parsePairState(q.get("state")), denied = q.get("error");
    if (back) {
      store.set("cid", back.clientId);
      if (!denied) return finishPhone(back, q.get("code"));
      return connect(back, denied === "access_denied" ? "你在 Spotify 上点了取消，可以再试一次。" : "Spotify 返回错误：" + denied);
    }
    const verifier = store.get("verifier"), state = store.get("state");
    store.del("verifier", "state");
    if (denied) return connect(null, "Spotify 没有授权：" + denied);
    if (!state || q.get("state") !== state) return home("登录信息已失效，请重新连接。");
    try { await redeem(q.get("code"), store.get("cid"), verifier); } catch (e) { return connect(null, "登录没有成功：" + e.message); }
    return start();
  }
  if (p) return connect(p);
  if (signedIn()) start(); else home();
})();
