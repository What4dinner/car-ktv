// 把各种歌词格式转成统一的句子列表。时间单位是毫秒。
// Line = { start, end, text, sub, words: [{ text, start, end }] | null }

const LAST_LINE_MS = 5000;
const squash = s => s.replace(/\s+/g, " ").trim();
const stamp = (m, s) => Math.round((+m * 60 + +s) * 1000);

function parseWords(raw, shift) {
  const words = [];
  const lead = raw.slice(0, raw.indexOf("<"));
  for (const m of raw.matchAll(/<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g)) {
    const at = Math.max(0, stamp(m[1], m[2]) - shift);
    const prev = words.at(-1);
    if (prev && prev.end === null) prev.end = at;
    if (/\S/.test(m[3])) words.push({ text: m[3], start: at, end: null });
    else if (m[3] && prev && !/\s$/.test(prev.text)) prev.text += " ";
  }
  if (words.length && lead.trim()) words[0].text = lead.trimStart() + words[0].text;
  return words.length ? words : null;
}

export function parseLrc(text) {
  const at = new Map();
  let shift = 0;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const o = raw.match(/^\[offset:\s*([+-]?\d+)\]/i);
    if (o) { shift = +o[1]; continue; }
    const m = raw.match(/^((?:\s*\[\d+:\d+(?:[.:]\d+)?\])+)(.*)$/);
    if (!m) continue;
    const stamps = [...m[1].matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)];
    const plain = squash(m[2].replace(/<\d+:\d+(?:\.\d+)?>/g, ""));
    for (const s of stamps) {
      const start = Math.max(0, stamp(s[1], s[2] + "." + (s[3] || 0)) - shift);
      if (!at.has(start)) at.set(start, []);
      // 逐字时间是绝对时间，一行重复多次时只对单一时间有效
      if (plain) at.get(start).push({ text: plain, words: stamps.length === 1 && m[2].includes("<") ? parseWords(m[2], shift) : null });
    }
  }
  const times = [...at.keys()].sort((a, b) => a - b), out = [];
  times.forEach((start, i) => {
    const [main, ...rest] = at.get(start);
    if (!main) return;
    let end = times[i + 1] ?? start + LAST_LINE_MS;
    const last = main.words && main.words.at(-1);
    if (last) { if (last.end === null) last.end = Math.max(end, last.start); else end = last.end; }
    out.push({ start, end, text: main.text, sub: rest.map(r => r.text).join(" "), words: main.words });
  });
  return out;
}

export function parseLyricsPlus(json) {
  if (!json || !Array.isArray(json.lyrics)) return [];
  const out = [];
  for (const l of json.lyrics) {
    if (!l || !Number.isFinite(l.time) || typeof l.text !== "string" || !l.text.trim()) continue;
    const all = (Array.isArray(l.syllabus) ? l.syllabus : []).filter(s => s && Number.isFinite(s.time) && typeof s.text === "string");
    const mainPart = all.filter(s => !s.isBackground), back = all.filter(s => s.isBackground);
    const words = mainPart.map(s => ({ text: s.text, start: s.time, end: s.time + Math.max(0, s.duration || 0) }));
    const text = squash(words.length ? words.map(w => w.text).join("") : l.text);
    if (!text) continue;
    out.push({
      start: words.length ? words[0].start : l.time,
      end: words.length ? Math.max(...words.map(w => w.end)) : l.time + (l.duration || LAST_LINE_MS),
      text, sub: words.length ? squash(back.map(s => s.text).join("")) : "", words: words.length ? words : null
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

// 网易云逐字格式：[行开始,行时长](字开始,字时长,0)字(…)字
export function parseYrc(text) {
  const out = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const m = raw.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!m) continue;
    const parts = m[3].split(/\((\d+),(\d+),-?\d+\)/), words = [];
    for (let i = 1; i + 2 < parts.length; i += 3) if (parts[i + 2]) words.push({ text: parts[i + 2], start: +parts[i], end: +parts[i] + +parts[i + 1] });
    const sung = words.filter(w => /\S/.test(w.text)), line = squash(words.map(w => w.text).join(""));
    if (!sung.length || !line) continue;
    out.push({ start: sung[0].start, end: Math.max(...sung.map(w => w.end)), text: line, sub: "", words });
  }
  return out.sort((a, b) => a.start - b.start);
}

export const parsePlain = text => String(text || "").split(/\r?\n/).map(squash).filter(Boolean)
  .map(t => ({ start: 0, end: 0, text: t, sub: "", words: null }));

export const cleanTitle = s => s.replace(/\s+[-–—]\s+.*$/, "").replace(/\s*[(\[（【].*?[)\]）】]/g, "").trim() || s;
export const norm = s => (s || "").toLowerCase().normalize("NFKC").replace(/[\s\p{P}\p{S}]/gu, "");

// 名字是否指同一首歌或同一个人：包含关系，或简繁体之间一半以上的汉字相同
const han = s => new Set(s.match(/\p{Script=Han}/gu) || []);
export function sameName(a, b) {
  const x = norm(cleanTitle(a || "")), y = norm(cleanTitle(b || ""));
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const p = han(x), q = han(y);
  return p.size > 1 && q.size > 1 && [...p].filter(c => q.has(c)).length / Math.min(p.size, q.size) >= .5;
}

const ROLE = "作?詞|作?词|作?曲|填词|填詞|谱曲|詞曲|词曲|编曲|編曲|改编|制作人?|製作人?|监制|監製|出品人?|发行|發行|混音|母带|母帶|录音|錄音|和声|和聲|吉他|贝斯|貝斯|鼓|钢琴|鋼琴|键盘|弦乐|弦樂|企划|統籌|统筹|配唱|OP|SP|ISRC";
const CREDIT = new RegExp(`^(?:(?:${ROLE})[^:：]{0,14}[:：]|(?:lyrics?|music|written|composed|produced|arranged|composer|lyricist|producer|arranger|mixed|mastered)(?:\\s+by)?\\s*[:：])`, "i");
const HEAD = 12;

// 有些来源把“歌名 - 歌手”“词：某某”放在歌词开头。只在开头查找，最后一条名单之前的都去掉。
export function stripCredits(lines, track) {
  const title = norm(cleanTitle(track.title)), names = track.artists.map(norm).filter(Boolean);
  let cut = 0;
  lines.slice(0, HEAD).forEach((l, i) => {
    const t = l.text;
    const isTitle = i < 2 && title && /\s[-–—]\s/.test(t) && norm(t).startsWith(title);
    const isArtist = i < 2 && t.split(/[/、,，&]/).map(norm).some(p => names.includes(p)) && t.length < 60;
    if (CREDIT.test(t) || isTitle || isArtist) cut = i + 1;
  });
  return cut < lines.length ? lines.slice(cut) : lines;
}
