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
import { STRINGS, pickLang, translate } from "./i18n.js";

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(done => setTimeout(done, ms));
const POLL_MS = 3000;
let pairing = new AbortController();

function show(page) {
  for (const id of ["home", "connect", "sent", "player"]) $(id).hidden = id !== page;
  $("lang").hidden = page === "player";
  if (page !== "home") pairing.abort();
}
/* ---------- 语言 ---------- */
let lang = pickLang(store.get("lang"), navigator.languages || [navigator.language]);
const t = (key, vars) => translate(lang, key, vars);
// 把 {code} 之类的数字加粗显示
function withBold(el, key, value) {
  const [a, b = ""] = t(key, { code: "\u0000" }).split("\u0000"), em = document.createElement("b");
  em.textContent = value; el.replaceChildren(a, em, b);
}
const redraw = [];
function applyLang() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll("[data-i18n-label]")) el.setAttribute("aria-label", t(el.dataset.i18nLabel));
  for (const el of document.querySelectorAll("[data-i18n-ph]")) el.placeholder = t(el.dataset.i18nPh);
  $("lang").textContent = $("lang-bar").textContent = t("otherLang");
  for (const f of redraw) f();
}
function switchLang() { lang = lang === "zh" ? "en" : "zh"; store.set("lang", lang); applyLang(); }
$("lang").onclick = $("lang-bar").onclick = switchLang;

function error(id, text) { $(id).hidden = !text; $(id).textContent = text || ""; }

/* ---------- 主题 ---------- */
let palette = DEFAULT_PALETTE, theme = THEMES.some(t => t.id === store.get("theme")) ? store.get("theme") : "flow";
function paint(id = theme) {
  const root = document.documentElement;
  root.dataset.theme = id;
  for (const [k, v] of Object.entries(themeVars(id, palette))) root.style.setProperty(k, v);
  for (const b of $("themes").children) b.setAttribute("aria-pressed", b.dataset.id === theme);
}
for (const { id } of THEMES) {
  const b = document.createElement("button");
  b.dataset.id = id; b.dataset.i18n = "theme_" + id;
  b.onclick = () => { theme = id; store.set("theme", theme); paint(); view.relayout(); };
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

let noticeKey = "";
const notice = key => { noticeKey = key || ""; $("notice").textContent = noticeKey && t(noticeKey); };
redraw.push(() => { notice(noticeKey); credit(); });
function use(c) {
  current = c; waiting = null;
  if (c) view.setLines(c.lines, { plain: c.level === "plain", durationMs: track.ms }); else view.setLines([]);
  notice(""); credit();
}
function credit() {
  const demo = current && current.id === "demo";
  $("credit").textContent = current ? `${demo ? t("demoSource") : current.source} · ${t("level_" + current.level)} · ${current.artist} – ${demo ? t("demoTitle") : current.title}` : "";
  $("artist").textContent = track ? track.artists.join(lang === "zh" ? "、" : ", ") + (current && current.level === "plain" ? " · " + t("plainNote") : "") : "";
  if (track && track.key === "demo") $("title").textContent = $("intro-title").textContent = t("demoTitle");
  $("alt").disabled = cands.length < 2;
}
function gotLyrics({ cands: list, failed, done }, t) {
  if (track !== t) return;
  cands = list;
  if (done && (list.length || !failed)) { cache.set(t.key, list); if (cache.size > 60) cache.delete(cache.keys().next().value); }
  if (!list.length) {
    if (!done) return;
    notice(failed ? "retrying" : "noLyrics");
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
  notice("finding");
  loadLyrics(t, { fetch: (...a) => fetch(...a), signal: search.signal, onUpdate: u => gotLyrics(u, t) })
    .catch(() => gotLyrics({ cands: [], failed: true, done: true }, t));
}
function setTrack(t, images) {
  track = t; cands = []; picked = false; use(null);
  $("title").textContent = $("intro-title").textContent = t.key === "demo" ? translate(lang, "demoTitle") : t.title;
  $("intro-artist").textContent = t.artists.join(lang === "zh" ? "、" : ", ");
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
  if (r.status === 403) throw new AuthError(t("forbidden"));
  if (r.status === 429) return (+r.headers.get("Retry-After") || 10) * 1000;
  if (r.status !== 204 && !r.ok) throw new Error("HTTP " + r.status);
  const now = performance.now(), j = r.status === 204 ? null : await r.json();
  if (!alive()) return 0;
  if (!j || !j.item) { idle("playSomething"); return POLL_MS; }
  if (j.item.type !== "track") { idle("notSong"); return POLL_MS; }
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
      if (e instanceof AuthError) { signOut(); return void home(t("reconnect", { msg: e.message })); }
      wait = Math.min(POLL_MS * ++fails, 15000);
      if (!track) notice("network");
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
  else { $("quit").textContent = t("quit"); delete $("quit").dataset.armed; }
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
  if (!$("quit").dataset.armed) { $("quit").dataset.armed = "1"; $("quit").textContent = t("quitConfirm"); return; }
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
let redrawQr = () => {};
redraw.push(() => redrawQr());
async function home(err) {
  stop(); palette = DEFAULT_PALETTE; show("home"); paint("flow"); error("home-err", err);
  sample.setLines(demoLines);
  pairing.abort();
  const mine = pairing = new AbortController(), gone = () => mine.signal.aborted;
  $("qr").replaceChildren(); $("qr-note").textContent = ""; redrawQr = () => {};
  if (!window.crypto || !crypto.subtle) { (redrawQr = () => { $("qr-note").textContent = t("needHttps"); })(); return; }
  const id = newPairId(), verifier = random(48), challenge = await challengeOf(verifier);
  if (gone()) return;
  drawQr(pairUrl(redirectUri(), id, challenge));
  (redrawQr = () => withBold($("qr-note"), "checkNote", checkCode(id)))();
  const got = await waitForCode(id, mine.signal);
  if (gone()) return;
  if (!got) { (redrawQr = () => { $("qr").textContent = t("qrExpired"); $("qr-note").textContent = ""; })(); return; }
  (redrawQr = () => { $("qr-note").textContent = t("received"); })();
  try { await redeem(got.code, got.clientId, verifier); }
  catch (e) { if (!gone()) home(t("loginFailed", { msg: e.message })); return; }
  if (!gone()) start();
}
function player() { show("player"); showOffset(); paint(); view.relayout(); bar(true); }
function start() { stop(); player(); idle("connecting"); run(); }
$("qr").onclick = () => home();
$("manual").onclick = () => connect(null);
$("demo").onclick = () => {
  stop(); setTrack(demoTrack);
  clock.sync(0, true, { now: performance.now(), force: true });
  cands = [{ id: "demo", source: "演示", title: demoTrack.title, artist: demoTrack.artists[0], level: "word", lines: demoLines }];
  player(); use(cands[0]);
};

/* ---------- 连接教程（手机扫码后，或车机手动输入） ---------- */
let pair = null, redrawConnect = () => {};
redraw.push(() => redrawConnect());
function connect(p, err) {
  pair = p; stop(); show("connect"); error("connect-err", err);
  (redrawConnect = () => {
    $("connect-title").textContent = t(p ? "connectTitleCar" : "connectTitle");
    if (p) withBold($("check"), "checkAsk", checkCode(p.id));
    checkCid();
  })();
  $("check").hidden = !p;
  $("ruri").textContent = redirectUri(); $("back").hidden = !!p;
  const known = isClientId(store.get("cid"));
  $("cid").value = store.get("cid") || ""; checkCid();
  $("quick").hidden = !known; $("steps").hidden = known;
  $("connect").scrollTop = 0;
}
function checkCid() {
  const v = $("cid").value.trim(), ok = isClientId(v);
  $("login").disabled = !ok;
  $("cid-note").textContent = !v ? "" : ok ? t("cidOk") : t("cidLength", { n: v.length });
}
async function login() {
  const clientId = $("cid").value.trim();
  if (!window.crypto || !crypto.subtle) return error("connect-err", t("needHttpsLogin"));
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
  try { await navigator.clipboard.writeText(text); button.textContent = t("copied"); }
  catch { button.textContent = t("copyFail"); }
  setTimeout(() => { button.textContent = t("copy"); }, 1600);
}
$("cid").oninput = checkCid;
$("login").onclick = $("quick-login").onclick = login;
$("show-steps").onclick = () => { $("quick").hidden = true; $("steps").hidden = false; };
for (const b of document.querySelectorAll("[data-copy]")) b.onclick = () => copy(b.dataset.copy, b);
$("copy-ruri").onclick = () => copy(redirectUri(), $("copy-ruri"));
$("back").onclick = () => home();
addEventListener("hashchange", () => { const p = parsePairHash(location.hash); if (p) connect(p); });

let redrawSent = () => {};
redraw.push(() => redrawSent());
async function finishPhone(p, code) {
  show("sent");
  const say = (title, text) => { (redrawSent = () => { $("sent-title").textContent = t(title); $("sent-text").textContent = text ? t(text) : ""; })(); };
  say("sentWait");
  try { await sendCode(p.id, code, p.clientId); say("sentOk", "sentOkText"); }
  catch (e) { say("sentFail", STRINGS.en[e.message] ? e.message : "pairFailed"); }
}

(async function boot() {
  // Spotify 不接受 localhost 作为回调地址，本地开发用 127.0.0.1
  if (location.hostname === "localhost") return location.replace(location.href.replace("//localhost", "//127.0.0.1"));
  applyLang();
  requestAnimationFrame(frame);
  const q = new URLSearchParams(location.search), p = parsePairHash(location.hash);
  if (q.has("code") || q.has("error")) {
    history.replaceState(null, "", redirectUri());
    const back = parsePairState(q.get("state")), denied = q.get("error");
    if (back) {
      store.set("cid", back.clientId);
      if (!denied) return finishPhone(back, q.get("code"));
      return connect(back, denied === "access_denied" ? t("cancelled") : t("spotifyError", { msg: denied }));
    }
    const verifier = store.get("verifier"), state = store.get("state");
    store.del("verifier", "state");
    if (denied) return connect(null, denied === "access_denied" ? t("cancelled") : t("spotifyError", { msg: denied }));
    if (!state || q.get("state") !== state) return home(t("stateExpired"));
    try { await redeem(q.get("code"), store.get("cid"), verifier); } catch (e) { return connect(null, t("loginFailed", { msg: e.message })); }
    return start();
  }
  if (p) return connect(p);
  if (signedIn()) start(); else home();
})();
