// Suara khusus pengejaran, semuanya disintesis: sirene per faksi, mesin pengejar, dan efek satu kali.
const SIRENS = {
  // [nada rendah, nada tinggi, periode (detik), bentuk, halus]
  police: { low: 640, high: 1240, period: 1.25, type: 'sawtooth', smooth: true, gain: 0.11 },
  fbi: { low: 720, high: 1520, period: 0.34, type: 'square', smooth: true, gain: 0.06 },
  military: { low: 294, high: 370, period: 0.9, type: 'sawtooth', smooth: false, gain: 0.13 },
  alien: { low: 210, high: 940, period: 2.1, type: 'sine', smooth: true, gain: 0.16 }
};

export class PursuitAudio {
  constructor(audio) {
    this.audio = audio;
    this.time = 0;
    this.nodes = null;
    this.lastHorn = 0;
  }

  build() {
    const { ctx, sfx } = this.audio;
    if (!ctx || this.nodes) return;
    const voice = (type, frequency) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2600;
      osc.connect(filter).connect(gain).connect(sfx);
      osc.start();
      return { osc, gain };
    };
    // Desis nitro: noise berulang lewat band-pass, terdengar selama nitro aktif.
    const source = ctx.createBufferSource();
    source.buffer = this.audio.noise;
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1500;
    const hiss = ctx.createGain();
    hiss.gain.value = 0;
    source.connect(band).connect(hiss).connect(sfx);
    source.start();
    this.nodes = {
      siren: voice('sawtooth', 640),
      engine: voice('sawtooth', 70),
      traffic: voice('triangle', 55),
      nitro: { osc: source, gain: hiss }
    };
  }

  // Sirene mengikuti pengejar terdekat; kerasnya menurut jarak.
  update(dt, { family, distance, speed = 0, traffic = 999, active, frozen = false, nitro = false }) {
    this.build();
    if (!this.nodes) return;
    const { ctx } = this.audio;
    const now = ctx.currentTime;
    const { siren, engine, traffic: hum, nitro: hiss } = this.nodes;
    hiss.gain.gain.setTargetAtTime(active && nitro ? 0.16 : 0, now, 0.08);
    this.time += dt;
    const near = active && family ? Math.max(0, 1 - distance / 240) ** 1.4 : 0;
    const def = SIRENS[family] ?? SIRENS.police;
    if (siren.osc.type !== def.type) siren.osc.type = def.type;
    const phase = (this.time % def.period) / def.period;
    const wave = def.smooth ? 0.5 - 0.5 * Math.cos(phase * Math.PI * 2) : phase < 0.5 ? 0 : 1;
    siren.osc.frequency.setTargetAtTime(def.low + (def.high - def.low) * wave, now, 0.02);
    siren.gain.gain.setTargetAtTime(frozen ? 0 : def.gain * near, now, 0.1);
    engine.osc.frequency.setTargetAtTime(45 + Math.abs(speed) * 2.2 + (family === 'alien' ? 90 : 0), now, 0.08);
    engine.gain.gain.setTargetAtTime(active && !frozen ? 0.09 * Math.max(0, 1 - distance / 70) : 0, now, 0.08);
    hum.osc.frequency.setTargetAtTime(52 + Math.max(0, 30 - traffic), now, 0.1);
    hum.gain.gain.setTargetAtTime(active ? 0.06 * Math.max(0, 1 - traffic / 30) : 0, now, 0.1);
  }

  silence() {
    if (!this.nodes) return;
    const now = this.audio.ctx.currentTime;
    for (const node of Object.values(this.nodes)) node.gain.gain.setTargetAtTime(0, now, 0.05);
  }

  dispose() {
    if (!this.nodes) return;
    for (const node of Object.values(this.nodes)) {
      node.osc.stop();
      node.gain.disconnect();
    }
    this.nodes = null;
  }

  pickup(type) {
    const audio = this.audio;
    [660, 880, 1320].forEach((f, i) => audio.tone(f, 0.16, { type: 'triangle', gain: 0.22, delay: i * 0.06 }));
    if (type === 'freeze') {
      audio.burst(0.9, 5200, 0.25, { type: 'highpass' });
      audio.tone(1800, 0.8, { type: 'sine', gain: 0.18, slide: 340 });
    } else if (type === 'shield') {
      audio.tone(180, 0.7, { type: 'sawtooth', gain: 0.14, slide: 760 });
    } else if (type === 'nitro' || type === 'speed') {
      audio.burst(0.8, 900, 0.5, { type: 'bandpass' });
      audio.tone(120, 0.6, { type: 'sawtooth', gain: 0.2, slide: 480 });
    } else if (type === 'slowmo') {
      audio.tone(620, 0.9, { type: 'sine', gain: 0.22, slide: 110 });
    } else if (type === 'repair') {
      audio.tone(520, 0.4, { type: 'square', gain: 0.1, delay: 0.2, slide: 780 });
    }
  }

  powerEnd() {
    this.audio.tone(420, 0.25, { type: 'triangle', gain: 0.14, slide: 210 });
  }

  drop() {
    this.audio.tone(1500, 0.9, { type: 'sine', gain: 0.08, slide: 420 });
  }

  levelUp(level) {
    const base = 300 + level * 60;
    for (let i = 0; i < 3; i++) {
      this.audio.tone(base, 0.22, { type: 'square', gain: 0.14, delay: i * 0.32 });
      this.audio.tone(base * 1.5, 0.22, { type: 'square', gain: 0.1, delay: i * 0.32 + 0.12 });
    }
  }

  popup(multiplier) {
    this.audio.tone(520 + multiplier * 130, 0.1, { type: 'triangle', gain: 0.14, slide: 900 + multiplier * 150 });
  }

  shieldHit() {
    this.audio.tone(900, 0.18, { type: 'sine', gain: 0.25, slide: 300 });
  }

  pulseWarn() {
    this.audio.tone(260, 1.3, { type: 'sine', gain: 0.18, slide: 1500 });
  }

  pulse() {
    this.audio.burst(0.5, 700, 0.6);
    this.audio.tone(150, 0.5, { type: 'sine', gain: 0.4, slide: 40 });
  }

  horn() {
    const now = this.audio.ctx?.currentTime ?? 0;
    if (now - this.lastHorn < 1.5) return;
    this.lastHorn = now;
    this.audio.tone(392, 0.35, { type: 'square', gain: 0.07 });
    this.audio.tone(494, 0.35, { type: 'square', gain: 0.07 });
  }

  gameOver() {
    [392, 330, 262, 196].forEach((f, i) => this.audio.tone(f, 0.4, { type: 'sawtooth', gain: 0.18, delay: i * 0.22 }));
  }
}
