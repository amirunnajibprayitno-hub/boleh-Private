// Tingkat ancaman naik bertahap dari gabungan waktu bertahan, skor, lolos, dan near miss.
import { THREAT } from './config.js';

export class ThreatSystem {
  constructor(config = THREAT) {
    this.config = config;
    this.reset();
  }

  reset() {
    this.level = 1;
    this.levelTime = 0;
    this.points = 0;
  }

  get current() {
    return this.config.levels[this.level - 1];
  }

  get next() {
    return this.config.levels[this.level] ?? null;
  }

  // Kemajuan menuju level berikutnya (0..1) untuk HUD.
  get progress() {
    if (!this.next) return 1;
    const from = this.current.points;
    const byPoints = (this.points - from) / (this.next.points - from);
    const byTime = this.levelTime / Math.max(1, this.next.minTime);
    return Math.max(0, Math.min(1, byPoints, byTime));
  }

  // Hanya mencatat kemajuan; dipakai sendiri saat level ditentukan server.
  track(dt, { time, score, escapes, nearMisses }) {
    const w = this.config.weights;
    this.levelTime += dt;
    this.points = time * w.time + score * w.score + escapes * w.escape + nearMisses * w.nearMiss;
  }

  // Mengembalikan definisi level baru bila naik, selain itu null.
  update(dt, data) {
    this.track(dt, data);
    const next = this.next;
    if (!next || this.points < next.points || this.levelTime < next.minTime) return null;
    this.level++;
    this.levelTime = 0;
    return next;
  }

  force(level) {
    this.level = Math.max(1, Math.min(this.config.levels.length, level));
    this.levelTime = 0;
    this.points = this.current.points;
    return this.current;
  }
}
