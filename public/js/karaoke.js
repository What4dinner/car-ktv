// 把一句歌词拆成可以逐个填色的小单位。估算规则来自 VideoLyrics 的 getKaraokeTokens。

const LONG_MS = 1000, LONG_MAX_LETTERS = 12;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]/u;
const CLOSING = /^[\p{Pe}\p{Pf}\p{Po}\p{Pd}~～…]+$/u;

function split(text) {
  const out = [];
  let buf = "";
  for (const ch of text) {
    if (CJK.test(ch) || /\s/.test(ch)) { if (buf) out.push(buf); buf = ""; out.push(ch); }
    else buf += ch;
  }
  if (buf) out.push(buf);
  return out;
}

function estimate(line) {
  const parts = split(line.text), sung = parts.filter(p => /\S/.test(p));
  const total = Math.max(350, line.end - line.start);
  const span = Math.min(total * .84, Math.max(500, sung.length * 260 + 180));
  const weight = sung.reduce((n, p) => n + Math.max(2, p.length), 0) || 1;
  let t = line.start;
  return parts.map(text => {
    const start = t;
    if (/\S/.test(text)) t += span * Math.max(2, text.length) / weight;
    return { text, start, end: t };
  });
}

// 返回 [{ units: [{ text, start, end, long }], space }]。组内不换行，space 表示组后有空格。
export function groups(line) {
  const out = [];
  let open = null;
  const close = space => { if (open) { open.space = open.space || space; open = null; } else if (space && out.length) out.at(-1).space = true; };
  for (const w of line.words && line.words.length ? line.words : estimate(line)) {
    const letters = Array.from(w.text).filter(c => /\S/.test(c)).length;
    if (!letters) { close(true); continue; }
    const long = !!line.words && w.end - w.start >= LONG_MS && letters <= LONG_MAX_LETTERS;
    const step = (w.end - w.start) / letters;
    let done = 0;
    for (const part of split(w.text)) {
      if (/\s/.test(part)) { close(true); continue; }
      for (const text of long ? Array.from(part) : [part]) {
        const n = Array.from(text).length, unit = { text, start: w.start + step * done, end: w.start + step * (done + n), long };
        done += n;
        if (CLOSING.test(text) && !(out.at(-1) && out.at(-1).space) && out.length) {
          const prev = out.at(-1).units.at(-1);
          prev.text += text; prev.end = unit.end;
        } else if (CJK.test(text)) {
          close(false); out.push({ units: [unit], space: false });
        } else {
          if (!open) { open = { units: [], space: false }; out.push(open); }
          open.units.push(unit);
        }
      }
    }
  }
  return out;
}

// 没有逐字时间的句子整行一起亮
export const fillAt = (line, unit, t) => line.words ? progress(unit, t) : t >= line.start ? 1 : 0;
export const progress = (unit, t) => t <= unit.start ? 0 : t >= unit.end ? 1 : (t - unit.start) / (unit.end - unit.start);
