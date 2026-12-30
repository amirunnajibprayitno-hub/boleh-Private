// Satu requestAnimationFrame: fisika langkah tetap 1/120 dtk, render dengan interpolasi.
export const FIXED_STEP = 1 / 120;

export class GameLoop {
  constructor({ fixed, render }) {
    this.fixed = fixed;
    this.render = render;
    this.frame = null;
    this.last = 0;
    this.accumulator = 0;
    this.tick = this.tick.bind(this);
  }

  start() {
    if (this.frame !== null) return; // cegah loop ganda
    this.last = performance.now();
    this.accumulator = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  stop() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  tick(now) {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.accumulator += dt;
    while (this.accumulator >= FIXED_STEP) {
      this.fixed(FIXED_STEP);
      this.accumulator -= FIXED_STEP;
    }
    this.render(this.accumulator / FIXED_STEP, dt);
  }
}
