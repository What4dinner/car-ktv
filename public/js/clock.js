// 用每隔几秒一次的 Spotify 进度，推算连续的播放位置。
const JUMP_MS = 1000, NOISE_MS = 40, SLOW_RTT_MS = 1200;

export class Clock {
  constructor() { this.base = 0; this.at = 0; this.fix = 0; this.span = 1; this.playing = false; }

  position(now) {
    if (!this.playing) return this.base;
    const el = Math.max(0, now - this.at);
    return this.base + el + this.fix * Math.min(1, el / this.span);
  }

  sync(pos, playing, { rtt = 0, now, force = false }) {
    const target = pos + (playing ? rtt / 2 : 0), current = this.position(now), err = target - current;
    if (force || !playing || !this.playing || Math.abs(err) >= JUMP_MS) return this.set(target, 0, playing, now);
    if (rtt > SLOW_RTT_MS || Math.abs(err) < NOISE_MS) return;
    this.set(current, err, true, now);
  }

  set(base, fix, playing, now) {
    // 每毫秒最多修正 1/3 毫秒，所以慢下来时也不会倒退
    Object.assign(this, { base, fix, playing, at: now, span: Math.max(600, Math.abs(fix) * 3) });
  }
}
