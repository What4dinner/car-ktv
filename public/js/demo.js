// 演示用的自编歌词，逐字时间按字数分配，句尾拖长
const DEMO = [["海风从车窗吹进来", 3, 6.8], ["前面的路慢慢亮起来", 7.2, 11], ["你起个头 我就接下一句", 11.4, 15.4],
  ["Every mile has a melody we can sing along", 20.5, 25.2, "每一公里都有我们的旋律"], ["唱错了也没有关系", 25.7, 29.3],
  ["再来一遍 从头开始", 29.7, 33.5], ["把音量再开大一点", 33.9, 37.6]];

export const DEMO_MS = 40000;
export const demoTrack = { key: "demo", title: "演示歌曲", artists: ["Car KTV"], album: "", ms: DEMO_MS };
export const demoLines = DEMO.map(([text, a, b, sub = ""]) => {
  const latin = /[a-z]/i.test(text), parts = latin ? text.split(/(?<= )/) : [...text];
  const weight = parts.map((p, i) => i === parts.length - 1 ? (latin ? 9 : 4) : p.trim() ? (latin ? p.length : 1) : .3);
  const total = weight.reduce((x, y) => x + y);
  let t = a * 1000;
  const words = parts.map((p, i) => { const start = t; t += (b - a) * 1000 * weight[i] / total; return { text: p, start, end: t }; });
  return { start: a * 1000, end: b * 1000, text, sub, words };
});
