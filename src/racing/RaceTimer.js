// Waktu dihitung dari langkah simulasi, sehingga jeda otomatis tidak ikut terhitung.
export class RaceTimer {
  constructor() {
    this.reset();
  }

  reset() {
    this.seconds = 0;
    this.running = false;
  }

  start() {
    this.running = true;
  }

  stop() {
    this.running = false;
  }

  tick(dt) {
    if (this.running) this.seconds += dt;
  }

  get ms() {
    return Math.round(this.seconds * 1000);
  }

  static format(ms) {
    const total = Math.max(0, Math.round(ms / 10));
    const minutes = Math.floor(total / 6000);
    const seconds = Math.floor(total / 100) % 60;
    const centi = total % 100;
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(minutes)}:${pad(seconds)}.${pad(centi)}`;
  }
}
