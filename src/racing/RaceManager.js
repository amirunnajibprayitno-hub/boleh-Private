// Logika balapan: hitung mundur, checkpoint berurutan, posisi, dan hasil akhir.
import { RaceTimer } from './RaceTimer.js';

const RACE_REWARDS = [300, 180, 120, 60];

export class RaceManager {
  constructor(checkpoints, emit = () => {}) {
    this.checkpoints = checkpoints;
    this.emit = emit;
    this.timer = new RaceTimer();
    this.mode = 'free';
    this.racers = [];
    this.countdown = 0;
    this.phase = 'idle';
  }

  // `external`: hitung mundur dan waktu diatur server (multiplayer), dimulai lewat go().
  setup(mode, racers, { external = false } = {}) {
    this.mode = mode;
    this.external = external;
    this.timer.reset();
    this.racers = racers.map((r) => ({ next: 0, finishTime: null, ...r }));
    if (external && mode !== 'free') {
      this.phase = 'waiting';
    } else if (mode === 'free') {
      this.phase = 'idle';
      this.countdown = 0;
    } else {
      this.phase = 'countdown';
      this.countdown = 3.999;
      this.lastCount = 4;
    }
  }

  get player() {
    return this.racers.find((r) => r.isPlayer);
  }

  get total() {
    return this.checkpoints.length;
  }

  get locked() {
    return this.phase === 'countdown' || this.phase === 'waiting';
  }

  go() {
    if (this.phase !== 'waiting') return;
    this.phase = 'running';
    this.timer.start();
  }

  nextCheckpoint(racer = this.player) {
    return racer ? this.checkpoints[racer.next] ?? null : null;
  }

  step(dt) {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      const n = Math.max(0, Math.floor(this.countdown));
      if (n < this.lastCount) {
        this.lastCount = n;
        this.emit('count', n);
      }
      if (n === 0) {
        this.phase = 'running';
        this.timer.start();
      }
      return;
    }
    if (this.phase !== 'running' && this.phase !== 'finished') return;
    if (this.phase === 'running') this.timer.tick(dt);
    else this.afterFinish += dt;

    for (const racer of this.racers) {
      // Kemajuan pemain jarak jauh ditentukan server.
      if (racer.finishTime !== null || racer.remote) continue;
      const cp = this.checkpoints[racer.next];
      if (!cp.contains(racer.physics.x, racer.physics.z)) continue;
      racer.next++;
      if (racer.next === this.checkpoints.length) {
        racer.finishTime = this.timer.ms + Math.round((this.afterFinish || 0) * 1000);
        if (racer.isPlayer) this.finish(racer);
      } else if (racer.isPlayer) {
        this.emit('checkpoint', racer.next);
      }
    }
  }

  // Urutan posisi: yang sudah finish, lalu checkpoint terbanyak, lalu jarak terdekat.
  standings() {
    const distance = (r) => {
      const cp = this.checkpoints[r.next];
      return cp ? Math.hypot(cp.x - r.physics.x, cp.z - r.physics.z) : 0;
    };
    return [...this.racers].sort((a, b) => {
      if (a.finishTime !== null || b.finishTime !== null) {
        return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity);
      }
      return b.next - a.next || distance(a) - distance(b);
    });
  }

  position() {
    return this.standings().findIndex((r) => r.isPlayer) + 1;
  }

  finish(racer) {
    const position = this.position();
    this.timer.stop();
    this.phase = 'finished';
    this.afterFinish = 0;
    const reward = this.mode === 'race' ? RACE_REWARDS[position - 1] ?? 40 : 100;
    this.emit('finish', {
      mode: this.mode,
      time: racer.finishTime,
      position,
      reward,
      standings: this.standings().map((r, i) => ({
        position: i + 1, name: r.name, time: r.finishTime, isPlayer: !!r.isPlayer
      }))
    });
  }

  stop() {
    this.phase = 'idle';
    this.timer.reset();
    this.racers = [];
    this.afterFinish = 0;
  }
}
