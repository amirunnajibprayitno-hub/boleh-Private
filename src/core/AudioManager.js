// Seluruh audio disintesis dengan Web Audio API, tanpa berkas eksternal.
// Bila Web Audio tidak tersedia, semua metode menjadi no-op dan game tetap berjalan.
export class AudioManager {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.musicTimer = null;
    this.musicWanted = false;
    this.lastCrash = 0;
    this.gear = 0;
  }

  // Harus dipanggil dari interaksi pengguna (aturan autoplay browser).
  unlock() {
    try {
      if (!this.ctx) this.init();
      if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
      if (this.musicWanted && !this.musicTimer) this.startMusic();
    } catch (error) {
      console.warn('Audio tidak tersedia.', error);
      this.ctx = null;
    }
  }

  init() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    const ctx = new Context();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.music = ctx.createGain();
    this.sfx = ctx.createGain();
    this.ambient = ctx.createGain();
    this.music.connect(this.master);
    this.sfx.connect(this.master);
    this.ambient.connect(this.master);
    this.master.connect(ctx.destination);
    this.applyVolumes();

    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = noise;

    // Mesin: tiga osilator melalui filter low-pass.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 500;
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.sfx);
    this.engineOscillators = [
      ['sawtooth', 1, 0.5], ['square', 0.5, 0.35], ['sawtooth', 1.51, 0.15]
    ].map(([type, ratio, level]) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      const gain = ctx.createGain();
      gain.gain.value = level;
      osc.connect(gain).connect(this.engineFilter);
      osc.start();
      return { osc, ratio };
    });

    // Decit ban/rem: noise berulang lewat band-pass.
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1500;
    band.Q.value = 6;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    source.connect(band).connect(this.skidGain).connect(this.sfx);
    source.start();
  }

  applyVolumes() {
    if (!this.ctx) return;
    this.master.gain.value = this.settings.master;
    this.music.gain.value = this.settings.music * 0.5;
    this.sfx.gain.value = this.settings.sfx;
    this.ambient.gain.value = this.settings.ambient;
  }

  // Lapisan suara alam: angin, riak danau, dan air terjun (noise berulang tersaring).
  createNatureLayers() {
    const layer = (type, frequency, q, lfoRate) => {
      const source = this.ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      source.playbackRate.value = 0.7 + Math.random() * 0.3;
      const filter = this.ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const swell = this.ctx.createGain();
      swell.gain.value = 1;
      if (lfoRate) {
        const lfo = this.ctx.createOscillator();
        const depth = this.ctx.createGain();
        lfo.frequency.value = lfoRate;
        depth.gain.value = 0.55;
        lfo.connect(depth).connect(swell.gain);
        lfo.start();
      }
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(swell).connect(gain).connect(this.ambient);
      source.start();
      return gain;
    };
    this.nature = {
      wind: layer('lowpass', 340, 0.8, 0.13),
      water: layer('bandpass', 620, 0.9, 0.42),
      waterfall: layer('bandpass', 1300, 0.35, 0),
      nextBird: 0
    };
  }

  // levels = {wind, water, waterfall, birds} 0..1, atau null untuk hening.
  updateAmbient(levels) {
    if (!this.ctx || (!levels && !this.nature)) return;
    if (!this.nature) this.createNatureLayers();
    const now = this.ctx.currentTime;
    const scale = { wind: 0.22, water: 0.17, waterfall: 0.5 };
    for (const name of Object.keys(scale)) {
      this.nature[name].gain.setTargetAtTime((levels?.[name] ?? 0) * scale[name], now, 0.4);
    }
    if (levels?.birds && this.settings.ambient > 0 && now > this.nature.nextBird) {
      this.nature.nextBird = now + 1.5 + Math.random() * 4;
      const base = 2200 + Math.random() * 1600;
      const notes = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < notes; i++) {
        this.tone(base * (1 + i * 0.08), 0.09, {
          gain: 0.05 * levels.birds, delay: i * 0.13, to: this.ambient, slide: base * 1.35
        });
      }
    }
  }

  updateEngine(physics, throttle, active) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.05);
      this.skidGain.gain.setTargetAtTime(0, now, 0.03);
      return;
    }
    // Simulasi 6 gigi agar nada naik-turun saat berakselerasi.
    const span = physics.spec.topSpeed / 3.6 / 6;
    const speed = physics.speed;
    this.gear = Math.min(5, Math.floor(speed / span));
    const within = Math.min(1, speed / span - this.gear);
    const rpm = speed < 0.5 ? (throttle ? 0.35 : 0.05) : 0.25 + within * 0.7;
    const frequency = 42 + rpm * 115 + this.gear * 5;
    for (const { osc, ratio } of this.engineOscillators) osc.frequency.setTargetAtTime(frequency * ratio, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(280 + rpm * 900 + throttle * 700, now, 0.08);
    this.engineGain.gain.setTargetAtTime(0.09 + throttle * 0.11 + rpm * 0.04, now, 0.08);
    const skid = physics.drifting ? 0.2 : physics.braking && speed > 9 ? 0.1 : 0;
    this.skidGain.gain.setTargetAtTime(skid, now, 0.05);
  }

  tone(frequency, duration, { type = 'sine', gain = 0.3, delay = 0, to = this.sfx, slide = 0 } = {}) {
    if (!this.ctx) return;
    const start = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const envelope = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, start + duration);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(envelope).connect(to);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  burst(duration, frequency, gain, { type = 'lowpass', delay = 0, to = this.sfx } = {}) {
    if (!this.ctx) return;
    const start = this.ctx.currentTime + delay;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter).connect(envelope).connect(to);
    source.start(start);
    source.stop(start + duration);
  }

  click() {
    this.tone(660, 0.07, { type: 'square', gain: 0.12, slide: 990 });
  }

  crash(strength) {
    if (!this.ctx || this.ctx.currentTime - this.lastCrash < 0.25) return;
    this.lastCrash = this.ctx.currentTime;
    const level = Math.min(1, strength / 18);
    this.burst(0.35, 900, 0.25 + level * 0.6);
    this.tone(110, 0.25, { type: 'triangle', gain: 0.2 + level * 0.4, slide: 40 });
  }

  countdown(value) {
    if (value > 0) this.tone(520, 0.22, { type: 'square', gain: 0.18 });
    else this.tone(1040, 0.5, { type: 'square', gain: 0.22 });
  }

  checkpoint() {
    this.tone(880, 0.12, { gain: 0.25 });
    this.tone(1320, 0.18, { gain: 0.25, delay: 0.09 });
  }

  victory() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
      this.tone(f, i === 5 ? 0.6 : 0.18, { type: 'triangle', gain: 0.35, delay: i * 0.14 })
    );
  }

  // Musik menu: progresi sederhana yang dijadwalkan sedikit di depan.
  startMusic() {
    this.musicWanted = true;
    if (!this.ctx || this.musicTimer) return;
    const chords = [[110, 220, 261.6, 329.6], [87.3, 174.6, 220, 261.6], [130.8, 196, 261.6, 329.6], [98, 196, 246.9, 293.7]];
    const step = 60 / 104 / 2;
    let index = 0;
    let next = this.ctx.currentTime + 0.05;
    this.musicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      next = Math.max(next, this.ctx.currentTime);
      while (next < this.ctx.currentTime + 0.3) {
        const chord = chords[Math.floor(index / 16) % 4];
        const delay = next - this.ctx.currentTime;
        const to = this.music;
        if (index % 16 === 0) {
          chord.slice(1).forEach((f) => this.tone(f, step * 15, { type: 'triangle', gain: 0.12, delay, to }));
        }
        this.tone(chord[0] * (index % 8 === 6 ? 1.5 : 1), step * 0.8, { type: 'sawtooth', gain: 0.1, delay, to });
        if (index % 4 === 0) this.tone(150, 0.14, { gain: 0.5, delay, to, slide: 45 });
        if (index % 2 === 1) this.burst(0.05, 7000, 0.12, { type: 'highpass', delay, to });
        if (index % 3 === 0) this.tone(chord[1 + ((index / 3) % 3)] * 2, step, { gain: 0.07, delay, to });
        next += step;
        index++;
      }
    }, 90);
  }

  stopMusic() {
    this.musicWanted = false;
    clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  suspend() {
    if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
  }
}
