import { parseLrc, parseLyricsPlus, parsePlain, parseYrc, stripCredits, cleanTitle, norm, sameName } from "./lyrics-parse.js";
export { cleanTitle };

const LRCLIB = "https://lrclib.net/api/";
const LYRICSPLUS = "https://lyricsplus.binimum.org/v2/lyrics/get";
const NETEASE = "/api/netease";
export const NETEASE_NAME = "网易云音乐 NetEase";
const OVERRUN_MS = 5000, DRIFT_MS = 4000, MAX_CANDS = 8;
const LEVEL = { word: 0, line: 1, plain: 2 };

async function getJson(url, { fetch, signal, timeout }) {
  const ctl = new AbortController(), stop = () => ctl.abort();
  const timer = setTimeout(stop, timeout);
  signal.addEventListener("abort", stop);
  try {
    const r = await fetch(url, { signal: ctl.signal, referrerPolicy: "no-referrer" });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally { clearTimeout(timer); signal.removeEventListener("abort", stop); }
}

const fits = (lines, track) => lines.length > 0 && lines.at(-1).start <= track.ms + OVERRUN_MS;

function fromLrclib(x, track) {
  if (!x) return null;
  const base = { id: "lrclib-" + x.id, source: "LRCLIB", title: x.trackName || track.title, artist: x.artistName || "", trusted: true };
  const timed = x.syncedLyrics ? stripCredits(parseLrc(x.syncedLyrics), track) : [];
  if (fits(timed, track)) return { ...base, level: timed.some(l => l.words) ? "word" : "line", lines: timed };
  const plain = parsePlain(x.plainLyrics);
  return plain.length ? { ...base, level: "plain", lines: plain } : null;
}

function pickLrclib(list, track) {
  const seen = new Set(), names = track.artists.map(norm).filter(Boolean);
  return list.filter(x => x && !seen.has(x.id) && seen.add(x.id)).map(x => {
    const diff = Math.abs((x.duration || 0) - track.ms / 1000), a = norm(x.artistName);
    const same = !!a && names.some(n => a.includes(n) || n.includes(a));
    return { x, diff, same, score: (x.syncedLyrics ? 40 : 0) + (same ? 25 : 0) - Math.min(diff, 30) * 2 };
    // 歌手名对不上（例如 Jay Chou / 周杰倫）时，只接受时长几乎一致的版本
  }).filter(c => c.same || c.diff <= 2).sort((a, b) => b.score - a.score)
    .map(c => { const r = fromLrclib(c.x, track); return r && { ...r, near: c.diff <= 2 && r.level !== "plain" }; }).filter(Boolean);
}

const han = s => new Set(s.match(/\p{Script=Han}/gu) || []);
// 歌名缺失时不算不符
const sameTitle = (a, b) => !norm(cleanTitle(a)) || !norm(cleanTitle(b)) || sameName(a, b);

// 网易云经过自己的服务器查询：Worker 已核对歌名、歌手和时长
function fromNetease(j, track) {
  if (!j) return null;
  const words = stripCredits(parseYrc(j.yrc), track), lines = words.length ? words : stripCredits(parseLrc(j.lrc), track);
  if (!fits(lines, track)) return null;
  return { id: "netease", source: NETEASE_NAME, title: j.name || track.title, artist: j.artist || "", level: words.length ? "word" : "line", trusted: true, lines };
}

function fromLyricsPlus(j, track) {
  const meta = j && j.metadata || {};
  if (meta.title && !sameTitle(meta.title, track.title)) return null;
  const lines = stripCredits(parseLyricsPlus(j), track);
  if (!fits(lines, track)) return null;
  return { id: "plus", source: "LyricsPlus" + (meta.source ? " / " + meta.source : ""), title: meta.title || track.title,
    artist: meta.artist || track.artists.join("、"), level: lines.some(l => l.words) ? "word" : "line", trusted: true, lines };
}

// 用 LRCLIB 的开头定位正文：去掉之前的人名片头，并检查两边的时间是否是同一个录音
function align(cand, ref) {
  if (!similar(cand.lines, ref.lines)) return { ...cand, trusted: false };
  for (let i = 0; i < Math.min(15, cand.lines.length); i++) {
    const hit = ref.lines.slice(0, 4).find(r => similar([cand.lines[i]], [r], .6));
    if (hit) return { ...cand, lines: cand.lines.slice(i), trusted: !ref.near || Math.abs(hit.start - cand.lines[i].start) <= DRIFT_MS };
  }
  return cand;
}

const bag = lines => new Set(lines.map(l => l.text.toLowerCase()).join(" ").match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{N}']+/gu) || []);
function similar(a, b, min = .45) {
  const x = bag(a), y = bag(b), n = Math.min(x.size, y.size);
  return !n || [...x].filter(w => y.has(w)).length / n >= min;
}

export async function loadLyrics(track, { fetch, signal, onUpdate }) {
  const names = track.artists.map(norm).filter(Boolean), title = cleanTitle(track.title), artist = track.artists[0] || "";
  let raw = [], plus = null, ne = null, failed = false, sent = "";
  const ask = (url, params, timeout) => getJson(url + "?" + new URLSearchParams(params), { fetch, signal, timeout }).catch(() => { failed = true; return null; });
  const askPlus = async by => {
    plus = fromLyricsPlus(await ask(LYRICSPLUS, { title, artist: by, album: track.album || "", duration: Math.round(track.ms / 1000) }, 8000), track);
  };
  const askNe = async by => {
    ne = fromNetease(await ask(NETEASE, { title, artist: by, ms: track.ms }, 8000), track) || ne;
  };
  const emit = done => {
    if (signal.aborted) return;
    const libs = pickLrclib(raw, track);
    const ref = libs.find(c => names.some(n => norm(c.artist).includes(n)));
    const extra = [plus, ne].filter(Boolean).map(c => ref ? align(c, ref) : c);
    const texts = new Set();
    const cands = [...extra, ...libs].sort((a, b) => b.trusted - a.trusted || LEVEL[a.level] - LEVEL[b.level])
      .filter(c => { const k = c.level + c.lines.map(l => l.start + l.text).join("\n"); return !texts.has(k) && texts.add(k); }).slice(0, MAX_CANDS);
    const key = cands.map(c => c.id + c.level).join();
    if (!done && (!cands.length || key === sent)) return;
    sent = key;
    onUpdate({ cands, failed, done });
  };

  const lib = (async () => {
    const exact = ask(LRCLIB + "get", { track_name: track.title, artist_name: artist, album_name: track.album || "", duration: Math.round(track.ms / 1000) }, 12000);
    const search = ask(LRCLIB + "search", { track_name: title, artist_name: artist }, 12000);
    raw = [await exact]; emit(false);
    raw = raw.concat(await search || []);
    if (!raw.some(x => x && x.syncedLyrics) && !signal.aborted) raw = raw.concat(await ask(LRCLIB + "search", { track_name: title }, 12000) || []);
    emit(false);
  })();
  await Promise.all([lib, askPlus(artist).then(() => emit(false)), askNe(artist).then(() => emit(false))]);

  // Spotify 常把中文歌手显示成英文名，逐字来源用英文名查不到：反查中文名再试一次
  const word = c => c && c.level === "word";
  if ((!word(plus) || !word(ne)) && !signal.aborted) {
    const known = x => names.some(n => norm(x.artistName).includes(n));
    const find = () => raw.filter(x => x && x.artistName && !known(x) && Math.abs((x.duration || 0) - track.ms / 1000) <= 2)
      .sort((a, b) => han(b.artistName).size - han(a.artistName).size)[0];
    if (!find() && han(title).size && !han(artist).size) raw = raw.concat(await ask(LRCLIB + "search", { track_name: title }, 12000) || []);
    const other = find(), first = plus;
    if (other) {
      await Promise.all([word(plus) ? null : askPlus(other.artistName), word(ne) ? null : askNe(other.artistName)]);
      if (!plus || (first && plus.level !== "word")) plus = first;
    }
  }
  emit(true);
}
