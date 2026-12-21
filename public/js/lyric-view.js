import { groups, fillAt } from "./karaoke.js";

const LEAD_MS = 3500, GAP_MS = 4000, BROWSE_MS = 5000, INTRO_MS = 4500;
const still = matchMedia("(prefers-reduced-motion: reduce)");
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

export class LyricView {
  constructor(root, { size = () => Math.min(root.clientWidth * .066, root.clientHeight * .108) } = {}) {
    this.root = root; this.size = size; this.scale = 1; this.moved = 0;
    this.list = root.appendChild(make("div", "list"));
    this.setLines([]);
    new ResizeObserver(() => this.relayout()).observe(root);
    if (document.fonts) document.fonts.addEventListener("loadingdone", () => this.relayout());
    this.listenDrag();
  }

  setLines(lines, { plain = false, durationMs = 0 } = {}) {
    this.lines = lines; this.plain = plain; this.duration = durationMs;
    this.focus = -1; this.shift = 0; this.ratio = 0; this.touched = -Infinity;
    this.list.textContent = "";
    this.list.classList.toggle("plain", plain);
    this.rows = lines.map(line => {
      const el = make("div", "ln"), units = [];
      if (plain) el.textContent = line.text;
      else for (const g of groups(line)) {
        const box = make("span", "g");
        for (const u of g.units) {
          const s = make("span", "u", u.text);
          s.dataset.t = u.text; box.append(s);
          units.push({ ...u, el: s, p: 0, lift: false });
        }
        el.append(box);
        if (g.space) el.append(" ");
      }
      if (line.sub) el.append(make("div", "sub", line.sub));
      this.list.append(el);
      return { el, units, line, top: 0, mid: 0 };
    });
    this.dots = make("div", "dots"); this.dots.hidden = true;
    for (let i = 0; i < 3; i++) this.dots.append(make("i"));
    this.list.append(this.dots);
    this.relayout();
  }

  relayout() {
    if (!this.root.clientHeight) return;
    this.root.style.setProperty("--fs", (this.size() * this.scale).toFixed(1) + "px");
    for (const r of this.rows) { r.top = r.el.offsetTop; r.mid = r.top + r.el.offsetHeight / 2; }
    this.height = this.list.offsetHeight;
    this.place();
  }

  listenDrag() {
    let y = null;
    const end = () => { y = null; this.list.classList.remove("drag"); };
    this.root.addEventListener("pointerdown", e => { y = e.clientY; this.moved = 0; });
    this.root.addEventListener("pointermove", e => {
      if (y === null) return;
      const d = e.clientY - y; this.moved += Math.abs(d); y = e.clientY;
      if (this.moved > 10) { this.list.classList.add("drag"); this.browse(d); }
    });
    for (const t of ["pointerup", "pointercancel", "pointerleave"]) this.root.addEventListener(t, end);
    this.root.addEventListener("wheel", e => this.browse(-e.deltaY), { passive: true });
  }
  browse(d) {
    if (!this.rows.length) return;
    const h = this.root.clientHeight, y = Math.max(h * .4 - this.height, Math.min(h * .6, this.y + d));
    this.shift += y - this.y;
    this.touched = performance.now(); this.place();
  }

  place() {
    if (!this.rows.length) return;
    const h = this.root.clientHeight;
    const anchor = this.plain ? h * .3 - Math.max(0, this.height - h * .4) * this.ratio : h * .4 - this.rows[Math.max(0, this.focus)].mid;
    this.y = anchor + this.shift;
    this.list.style.transform = `translateY(${this.y.toFixed(1)}px)`;
  }

  // 返回 { between: 现在换歌词不会打断演唱, intro: 离第一句还早 }
  render(t) {
    const L = this.lines;
    if (!L.length) return { between: true, intro: false };
    if (this.shift && performance.now() - this.touched > BROWSE_MS) { this.shift = 0; this.place(); }
    if (this.plain) {
      this.ratio = this.duration ? Math.min(1, Math.max(0, t / this.duration)) : 0;
      this.place();
      return { between: true, intro: false };
    }
    let i = -1;
    while (i + 1 < L.length && L[i + 1].start <= t) i++;
    const next = L[i + 1], over = i < 0 || t > L[i].end;
    const f = i < 0 || (over && next && t > L[i].end + 300 && next.start - t < LEAD_MS) ? i + 1 : i;
    const changed = f !== this.focus;
    if (changed) this.setFocus(f);
    this.fill(this.rows[f], t);

    const left = L[f].start - t, dots = left > 0 && (f === 0 ? L[0].start > 2000 : L[f].start - L[f - 1].end >= GAP_MS);
    this.dots.hidden = !dots;
    if (dots) {
      this.dots.style.top = this.rows[f].top + "px";
      [...this.dots.children].forEach((d, n) => d.classList.toggle("lit", n < Math.ceil(left / 1000)));
    }
    return { between: changed || over, intro: i < 0 && L[0].start - t > INTRO_MS };
  }

  setFocus(f) {
    const old = this.rows[this.focus];
    if (old) for (const u of old.units) this.paint(u, 0, 0);
    this.focus = f;
    this.rows.forEach((r, n) => {
      const d = f - n, cls = "ln" + (d === 0 ? " on" : d > 2 ? " p3" : d > 0 ? " p" + d : "");
      if (r.el.className !== cls) r.el.className = cls;
    });
    this.place();
  }

  fill(row, t) {
    for (const u of row.units) {
      const p = fillAt(row.line, u, t);
      this.paint(u, p, u.long && p > 0 && p < 1 && !still.matches ? Math.sin(p * Math.PI) : 0);
    }
  }
  paint(u, p, lift) {
    if (u.p !== p) { u.p = p; u.el.style.setProperty("--p", p.toFixed(3)); }
    if (lift) {
      u.lift = true;
      u.el.style.transform = `translateY(${(-.08 * lift).toFixed(3)}em) scale(${(1 + .07 * lift).toFixed(3)})`;
      u.el.style.filter = `drop-shadow(0 0 ${(.22 * lift).toFixed(3)}em var(--glow))`;
    } else if (u.lift) { u.lift = false; u.el.style.transform = u.el.style.filter = ""; }
  }
}
